import type { Proximity } from '../../src/types/proximity.js'
import { delhiStations } from '../config/delhiStations.js'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { paymentConfig } from '../config/payments.js'
import { stationQrConfig } from '../config/stationQr.js'
import { database } from '../db/database.js'
import { StationQrServiceError, validateStationQrToken } from './stationQrService.js'
import { createBookingSessionCredential } from './sessionTokenService.js'
import { listStations, listSupportedDestinationRoutes } from '../repositories/railwayRepository.js'
import type { Station } from '../../src/types/booking.js'
import { RailwayGeometryError, measureRailwayProximity } from './railGeometryService.js'

const SESSION_TOKEN_LIFETIME_MS = paymentConfig.bookingSessionTtlSeconds * 1000
const NOTIFICATION_LEASE_SECONDS = 60
const MAX_NOTIFICATION_ATTEMPTS = 8

interface ChannelIdentityRow {
  id: string
  userId: string
}

interface PendingNotificationRow {
  outboxId: string
  eventType: 'ticket.issued'
  payloadJson: string
  attemptCount: number
  channel: 'arattai'
  providerUserId: string
  ticketId: string
  ticketReference: string
  qrIdentifier: string
  sourceId: string
  sourceName: string
  destinationId: string
  destinationName: string
  trainId: string
  trainNumber: string
  trainName: string
  trainCategory: string
  journeyDate: string
  adultCount: number
  childCount: number
  className: string
  totalFarePaise: number
  issuedAt: string
}

interface NotificationLeaseRow {
  status: 'pending' | 'processing' | 'delivered' | 'failed'
  attemptCount: number
  leaseTokenHash: string | null
  leaseExpiresAt: string | null
}

export class IntegrationServiceError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly proximity?: Proximity,
  ) {
    super(message)
    this.name = 'IntegrationServiceError'
  }
}

const findChannelIdentity = database.prepare<
  [string, string],
  ChannelIdentityRow
>(`
  SELECT id, user_id AS userId
  FROM channel_identities
  WHERE channel = ? AND provider_user_id = ?
`)

const insertUser = database.prepare(`
  INSERT INTO users (id, created_at, updated_at) VALUES (?, ?, ?)
`)

const insertChannelIdentity = database.prepare(`
  INSERT INTO channel_identities (
    id, user_id, channel, provider_user_id, verified_at, created_at
  ) VALUES (?, ?, 'arattai', ?, ?, ?)
`)

const insertBookingSession = database.prepare(`
  INSERT INTO booking_sessions (
    session_id, token_hash, booking_id, user_id, channel_identity_id,
    source_id, destination_id, created_at, expires_at, status, eligibility
  ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, 'active', ?)
`)

const selectEligibleNotifications = database.prepare<
  [string, string, number],
  PendingNotificationRow
>(`
  SELECT
    notification.outbox_id AS outboxId,
    notification.event_type AS eventType,
    notification.payload_json AS payloadJson,
    notification.attempt_count AS attemptCount,
    identity.channel,
    identity.provider_user_id AS providerUserId,
    ticket.ticket_id AS ticketId,
    ticket.reference_number AS ticketReference,
    ticket.qr_identifier AS qrIdentifier,
    booking.source_id AS sourceId,
    source.name AS sourceName,
    booking.destination_id AS destinationId,
    destination.name AS destinationName,
    train.id AS trainId,
    train.number AS trainNumber,
    train.name AS trainName,
    train.category AS trainCategory,
    booking.journey_date AS journeyDate,
    booking.adult_count AS adultCount,
    booking.child_count AS childCount,
    booking.class_name AS className,
    booking.total_fare_paise AS totalFarePaise,
    ticket.issued_at AS issuedAt
  FROM notification_outbox AS notification
  JOIN channel_identities AS identity
    ON identity.id = notification.channel_identity_id
  JOIN bookings AS booking ON booking.booking_id = notification.booking_id
  JOIN tickets AS ticket ON ticket.ticket_id = notification.ticket_id
  JOIN stations AS source ON source.id = booking.source_id
  JOIN stations AS destination ON destination.id = booking.destination_id
  JOIN trains AS train ON train.id = booking.train_id
  JOIN payments AS payment ON payment.payment_id = ticket.payment_id
  WHERE notification.channel_identity_id IS NOT NULL
    AND payment.status = 'succeeded'
    AND notification.attempt_count < ${MAX_NOTIFICATION_ATTEMPTS}
    AND (
      (notification.status = 'pending' AND notification.available_at <= ?)
      OR (notification.status = 'processing' AND notification.lease_expires_at <= ?)
    )
  ORDER BY notification.created_at, notification.outbox_id
  LIMIT ?
`)

const claimNotification = database.prepare(`
  UPDATE notification_outbox
  SET status = 'processing',
      attempt_count = attempt_count + 1,
      lease_token_hash = ?,
      lease_expires_at = ?
  WHERE outbox_id = ?
    AND channel_identity_id IS NOT NULL
    AND attempt_count < ${MAX_NOTIFICATION_ATTEMPTS}
    AND (
      (status = 'pending' AND available_at <= ?)
      OR (status = 'processing' AND lease_expires_at <= ?)
    )
`)

const findNotificationLease = database.prepare<
  [string],
  NotificationLeaseRow
>(`
  SELECT status, attempt_count AS attemptCount,
         lease_token_hash AS leaseTokenHash, lease_expires_at AS leaseExpiresAt
  FROM notification_outbox
  WHERE outbox_id = ?
`)

const findDeliveredNotification = database.prepare<
  [string],
  { status: 'delivered' }
>(`
  SELECT status FROM notification_outbox
  WHERE outbox_id = ? AND status = 'delivered'
`)

const acknowledgeNotification = database.prepare(`
  UPDATE notification_outbox
  SET status = ?, available_at = ?, lease_token_hash = NULL,
      lease_expires_at = NULL, last_error = ?, delivered_at = ?
  WHERE outbox_id = ?
`)

function createBookingLink(sessionToken: string) {
  const baseUrl = new URL(stationQrConfig.publicAppBaseUrl)
  const path = baseUrl.pathname.endsWith('/')
    ? `${baseUrl.pathname}book`
    : `${baseUrl.pathname}/book`
  const link = new URL(path, baseUrl.origin)
  link.searchParams.set('session', sessionToken)
  return link.toString()
}

export function createArattaiBookingSession(
  routeToken: unknown,
  verifiedChannelUserId: unknown,
) {
  const identityHasControlCharacters = typeof verifiedChannelUserId === 'string' &&
    [...verifiedChannelUserId].some((character) => {
      const codePoint = character.codePointAt(0) ?? 0
      return codePoint <= 0x1f || codePoint === 0x7f
    })
  if (
    typeof verifiedChannelUserId !== 'string' ||
    verifiedChannelUserId.trim().length === 0 ||
    verifiedChannelUserId.trim().length > 256 ||
    identityHasControlCharacters
  ) {
    throw new IntegrationServiceError('A verified Arattai user identity is required.', 400)
  }

  let route
  try {
    route = validateStationQrToken(routeToken)
  } catch (error) {
    if (error instanceof StationQrServiceError) {
      throw new IntegrationServiceError(error.message, error.statusCode)
    }
    throw error
  }

  const providerUserId = verifiedChannelUserId.trim()
  const now = new Date().toISOString()
  const expiresAt = new Date(Date.now() + SESSION_TOKEN_LIFETIME_MS).toISOString()
  const sessionId = `bs-${randomUUID()}`
  const { token, tokenHash } = createBookingSessionCredential()
  let identity = findChannelIdentity.get('arattai', providerUserId)

  const persistSession = database.transaction(() => {
    if (!identity) {
      const userId = `usr-${randomUUID()}`
      const identityId = `chn-${randomUUID()}`
      insertUser.run(userId, now, now)
      insertChannelIdentity.run(identityId, userId, providerUserId, now, now)
      identity = { id: identityId, userId }
    }
    const resolvedIdentity = identity

    insertBookingSession.run(
      sessionId,
      tokenHash,
      resolvedIdentity.userId,
      resolvedIdentity.id,
      route.source.id,
      route.destination.id,
      now,
      expiresAt,
      'station',
    )
  })
  persistSession()

  return {
    sessionId,
    bookingUrl: createBookingLink(token),
    sessionToken: token,
    source: route.source,
    destination: route.destination,
    destinations: route.destinations,
    expiresAt,
  }
}

/** A browser fallback for a scanned station QR. No messaging identity is
 * required, but the route is bound to a fresh opaque, time-limited session. */
export function createStationQrBookingSession(routeToken: unknown) {
  let route
  try {
    route = validateStationQrToken(routeToken)
  } catch (error) {
    if (error instanceof StationQrServiceError) {
      throw new IntegrationServiceError(error.message, error.statusCode)
    }
    throw error
  }

  return { ...createGuestSession(route.source, route.destination, 'station'), destinations: route.destinations }
}

function createGuestSession(source: Station, destination: Station, eligibility: 'station' | 'location') {
  const now = new Date().toISOString()
  const expiresAt = new Date(Date.now() + SESSION_TOKEN_LIFETIME_MS).toISOString()
  const sessionId = `bs-${randomUUID()}`
  const userId = `usr-${randomUUID()}`
  const { token, tokenHash } = createBookingSessionCredential()

  database.transaction(() => {
    insertUser.run(userId, now, now)
    insertBookingSession.run(
      sessionId, tokenHash, userId, null, source.id, destination.id, now, expiresAt, eligibility,
    )
  })()

  return {
    sessionId,
    bookingUrl: createBookingLink(token),
    sessionToken: token,
    source,
    destination,
    expiresAt,
  }
}

interface Point { latitude: number; longitude: number }

interface Zone extends Point { radiusMeters: number }

function isPoint(value: unknown): value is Point {
  if (!value || typeof value !== 'object') return false
  const point = value as Point
  return Number.isFinite(point.latitude) && Math.abs(point.latitude) <= 90 &&
    Number.isFinite(point.longitude) && Math.abs(point.longitude) <= 180
}

function isZone(value: unknown): value is Zone {
  return isPoint(value) && Number.isFinite((value as Zone).radiusMeters) &&
    (value as Zone).radiusMeters > 0 && (value as Zone).radiusMeters <= 100_000
}

function distanceMeters(a: Point, b: Point) {
  const radians = Math.PI / 180
  const h = Math.sin((b.latitude - a.latitude) * radians / 2) ** 2 +
    Math.cos(a.latitude * radians) * Math.cos(b.latitude * radians) *
    Math.sin((b.longitude - a.longitude) * radians / 2) ** 2
  return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, h)))
}

function createDemoZoneLocationBookingSession(value: Point, accuracy: number) {
  let config: { allowed: Zone[]; restricted: Zone[] }
  try {
    config = JSON.parse(process.env.BOOKING_ZONES_JSON ?? '{}')
    if (![config.allowed, config.restricted].every(
      (zones) => Array.isArray(zones) && zones.length > 0 && zones.every(isZone),
    )) throw new Error('Invalid zones')
  } catch {
    throw new IntegrationServiceError('Location booking is disabled until demo zones are configured.', 503)
  }
  if (!config.allowed.some((zone) => distanceMeters(value, zone) + accuracy <= zone.radiusMeters) ||
      config.restricted.some((zone) => distanceMeters(value, zone) <= zone.radiusMeters + accuracy)) {
    throw new IntegrationServiceError('Location is outside the demo booking area or too close to a restricted zone.', 403)
  }
}

export async function checkBookingLocation(value: unknown) {
  if (!isPoint(value)) throw new IntegrationServiceError('A valid browser location is required.', 400)
  const { accuracy, timestamp } = value as Point & { accuracy: number; timestamp: number }
  const age = Date.now() - timestamp
  if (!Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 100 ||
      !Number.isFinite(timestamp) || age > 30_000 || age < -5_000) {
    throw new IntegrationServiceError('Get a fresh location fix accurate to 100 metres or better.', 400)
  }
  const nearest = delhiStations.map(station => ({
    station, meters: distanceMeters(value, station),
  })).reduce((a, b) => a.meters < b.meters ? a : b)
  if (process.env.RAIL_GEOMETRY_MODE === 'zones') createDemoZoneLocationBookingSession(value, accuracy)
  let track
  try {
    track = measureRailwayProximity(value, accuracy)
  } catch (error) {
    if (!(error instanceof RailwayGeometryError)) throw error
    throw new IntegrationServiceError(error.message, 503)
  }
  const proximity: Proximity = {
    stationName: nearest.station.name, stationMeters: Math.round(nearest.meters),
    trackMeters: Math.round(track.distanceMeters), accuracy: Math.ceil(accuracy),
    outsideCoverage: track.outsideCoverage,
  }
  if (track.outsideCoverage && !paymentConfig.demoActionsEnabled) {
    throw new IntegrationServiceError('Outside Delhi map coverage. Direct booking is unavailable. Scan a valid station QR to book.', 422, proximity)
  }
  if (nearest.meters <= 200 + accuracy) {
    throw new IntegrationServiceError(`You may be within 200 m of ${nearest.station.name}. Scan the station QR to book.`, 403, proximity)
  }
  if (track.nearTrack) {
    throw new IntegrationServiceError('Your GPS position is on or near a railway track. Scan a valid station QR at the station.', 403, proximity)
  }
  return proximity
}

export async function createLocationBookingSession(value: unknown) {
  const proximity = await checkBookingLocation(value)
  for (const source of listStations()) {
    const destination = listSupportedDestinationRoutes(source.id)[0]?.destination
    if (destination) return { ...createGuestSession(source, destination, 'location'), proximity }
  }
  throw new IntegrationServiceError('No demonstration routes are available.', 503)
}

export function claimPendingTicketNotifications(limit: number) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new IntegrationServiceError('Notification claim limit must be between 1 and 50.', 400)
  }

  const now = new Date().toISOString()
  const leaseExpiresAt = new Date(Date.now() + NOTIFICATION_LEASE_SECONDS * 1000).toISOString()
  const transaction = database.transaction(() => {
    const pending = selectEligibleNotifications.all(now, now, limit)
    const claims = []
    for (const notification of pending) {
      const leaseToken = randomBytes(32).toString('base64url')
      const leaseTokenHash = createHash('sha256').update(leaseToken).digest('hex')
      const result = claimNotification.run(leaseTokenHash, leaseExpiresAt, notification.outboxId, now, now)
      if (result.changes !== 1) continue
      claims.push({
        outboxId: notification.outboxId,
        eventType: notification.eventType,
        payload: JSON.parse(notification.payloadJson) as unknown,
        ticket: {
          ticketId: notification.ticketId,
          referenceNumber: notification.ticketReference,
          qrIdentifier: notification.qrIdentifier,
          source: { id: notification.sourceId, name: notification.sourceName },
          destination: {
            id: notification.destinationId,
            name: notification.destinationName,
          },
          trainCategory: notification.trainCategory,
          train: {
            id: notification.trainId,
            number: notification.trainNumber,
            name: notification.trainName,
            category: notification.trainCategory,
          },
          journeyDate: notification.journeyDate,
          passengers: {
            adults: notification.adultCount,
            children: notification.childCount,
            total: notification.adultCount + notification.childCount,
          },
          className: notification.className,
          totalFarePaise: notification.totalFarePaise,
          paymentStatus: 'succeeded' as const,
          issuedAt: notification.issuedAt,
          ticketDocumentPath: `/api/integrations/arattai/notifications/${encodeURIComponent(notification.outboxId)}/ticket`,
        },
        attemptCount: notification.attemptCount + 1,
        leaseToken,
        leaseExpiresAt,
        identity: {
          channel: notification.channel,
          providerUserId: notification.providerUserId,
        },
      })
    }
    return claims
  })
  return transaction()
}

export function acknowledgeTicketNotification(
  outboxId: string,
  leaseToken: unknown,
  outcome: unknown,
  errorMessage: unknown,
) {
  if (outcome !== 'delivered' && outcome !== 'retry' && outcome !== 'failed') {
    throw new IntegrationServiceError('Outcome must be delivered, retry, or failed.', 400)
  }
  if (
    errorMessage !== undefined &&
    errorMessage !== null &&
    (typeof errorMessage !== 'string' || errorMessage.length > 500)
  ) {
    throw new IntegrationServiceError('Notification error details must be 500 characters or fewer.', 400)
  }
  if (typeof leaseToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(leaseToken)) {
    throw new IntegrationServiceError('A valid notification lease token is required.', 400)
  }

  const current = findNotificationLease.get(outboxId)
  if (outcome === 'delivered' && findDeliveredNotification.get(outboxId)) {
    return { outboxId, status: 'delivered' as const }
  }
  const tokenHash = createHash('sha256').update(leaseToken).digest('hex')
  const now = new Date().toISOString()
  if (
    !current ||
    current.status !== 'processing' ||
    current.leaseTokenHash !== tokenHash ||
    !current.leaseExpiresAt ||
    current.leaseExpiresAt <= now
  ) {
    throw new IntegrationServiceError('This notification lease is invalid or has expired.', 409)
  }

  if (outcome === 'delivered') {
    acknowledgeNotification.run('delivered', now, null, now, outboxId)
    return { outboxId, status: 'delivered' as const }
  }

  if (outcome === 'failed' || current.attemptCount >= MAX_NOTIFICATION_ATTEMPTS) {
    acknowledgeNotification.run(
      'failed',
      now,
      typeof errorMessage === 'string' ? errorMessage : 'Delivery attempts were exhausted.',
      null,
      outboxId,
    )
    return { outboxId, status: 'failed' as const }
  }

  const backoffSeconds = Math.min(30 * (2 ** (current.attemptCount - 1)), 3600)
  const retryAt = new Date(Date.now() + backoffSeconds * 1000).toISOString()
  acknowledgeNotification.run(
    'pending',
    retryAt,
    typeof errorMessage === 'string' ? errorMessage : 'Delivery will be retried.',
    null,
    outboxId,
  )
  return { outboxId, status: 'pending' as const, retryAt }
}
