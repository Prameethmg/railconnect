import { createHash, randomUUID } from 'node:crypto'
import { database } from '../db/database.js'
import { paymentConfig } from '../config/payments.js'
import { hashBookingSessionToken } from './sessionTokenService.js'
import type { DigitalTicket } from '../../src/types/payments.js'

interface TicketRow {
  ticketId: string
  referenceNumber: string
  qrIdentifier: string
  bookingId: string
  sourceId: string
  sourceName: string
  destinationId: string
  destinationName: string
  trainId: string
  trainNumber: string
  trainName: string
  trainCategory: string
  adultCount: number
  childCount: number
  passengerCount: number
  className: string
  baseFarePaise: number
  surchargePaise: number
  totalFarePaise: number
  journeyDate: string
  bookingDate: string
  issuedAt: string
  paymentStatus: 'succeeded'
  isDemo: number
  notificationStatus: 'pending' | 'processing' | 'delivered' | 'failed'
  whatsapp: number
  hasMessagingIdentity: number
  deliveredAt: string | null
}

const findTicketForBooking = database.prepare<[string], { ticketId: string }>(`
  SELECT ticket_id AS ticketId
  FROM tickets
  WHERE booking_id = ?
`)

const findNotificationIdentity = database.prepare<
  [string],
  { channelIdentityId: string | null }
>(`
  SELECT channel_identity_id AS channelIdentityId
  FROM bookings
  WHERE booking_id = ?
`)

const insertTicket = database.prepare(`
  INSERT INTO tickets (
    ticket_id, reference_number, booking_id, payment_id, qr_identifier, issued_at, created_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?)
`)

const insertTicketNotification = database.prepare(`
  INSERT INTO notification_outbox (
    outbox_id, event_type, booking_id, ticket_id, channel_identity_id,
    payload_json, status, attempt_count, available_at, created_at
  ) VALUES (?, 'ticket.issued', ?, ?, ?, ?, 'pending', 0, ?, ?)
`)

const ticketSelect = `
  SELECT
    ticket.ticket_id AS ticketId,
    ticket.reference_number AS referenceNumber,
    ticket.qr_identifier AS qrIdentifier,
    booking.booking_id AS bookingId,
    booking.source_id AS sourceId,
    source.name AS sourceName,
    booking.destination_id AS destinationId,
    destination.name AS destinationName,
    train.id AS trainId,
    train.number AS trainNumber,
    train.name AS trainName,
    train.category AS trainCategory,
    booking.adult_count AS adultCount,
    booking.child_count AS childCount,
    booking.adult_count + booking.child_count AS passengerCount,
    booking.class_name AS className,
    booking.base_fare_paise AS baseFarePaise,
    booking.surcharge_paise AS surchargePaise,
    booking.total_fare_paise AS totalFarePaise,
    booking.journey_date AS journeyDate,
    booking.created_at AS bookingDate,
    ticket.issued_at AS issuedAt,
    payment.status AS paymentStatus,
    payment.provider = 'mock' AS isDemo,
    notification.status AS notificationStatus,
    EXISTS(SELECT 1 FROM whatsapp_links w WHERE w.booking_id = booking.booking_id) AS whatsapp,
    booking.channel_identity_id IS NOT NULL AS hasMessagingIdentity,
    notification.delivered_at AS deliveredAt
  FROM tickets AS ticket
  JOIN bookings AS booking ON booking.booking_id = ticket.booking_id
  JOIN payments AS payment ON payment.payment_id = ticket.payment_id
  JOIN trains AS train ON train.id = booking.train_id
  JOIN stations AS source ON source.id = booking.source_id
  JOIN stations AS destination ON destination.id = booking.destination_id
  JOIN notification_outbox AS notification ON notification.ticket_id = ticket.ticket_id
  JOIN booking_sessions AS session ON session.booking_id = booking.booking_id
`

const findAuthorizedTicket = database.prepare<[string, string, string], TicketRow>(`
  ${ticketSelect}
  WHERE ticket.ticket_id = ?
    AND session.token_hash = ?
    AND session.expires_at > ?
    AND session.status = 'active'
    AND payment.status = 'succeeded'
`)

const findTicketForNotification = database.prepare<[string, string, string], TicketRow>(`
  ${ticketSelect}
  WHERE notification.outbox_id = ?
    AND notification.status = 'processing'
    AND notification.lease_token_hash = ?
    AND notification.lease_expires_at > ?
    AND payment.status = 'succeeded'
`)

const findTicketForInspection = database.prepare<[string], TicketRow>(`
  ${ticketSelect}
  WHERE ticket.qr_identifier = ? AND payment.status = 'succeeded'
`)

function mapTicket(row: TicketRow): DigitalTicket {
  return {
    ticketId: row.ticketId,
    referenceNumber: row.referenceNumber,
    qrIdentifier: row.qrIdentifier,
    bookingId: row.bookingId,
    sourceId: row.sourceId,
    sourceName: row.sourceName,
    destinationId: row.destinationId,
    destinationName: row.destinationName,
    trainId: row.trainId,
    trainNumber: row.trainNumber,
    trainName: row.trainName,
    trainCategory: row.trainCategory,
    adultCount: row.adultCount,
    childCount: row.childCount,
    passengerCount: row.passengerCount,
    className: row.className,
    baseFarePaise: row.baseFarePaise,
    surchargePaise: row.surchargePaise,
    totalFarePaise: row.totalFarePaise,
    journeyDate: row.journeyDate,
    bookingDate: row.bookingDate,
    issuedAt: row.issuedAt,
    paymentStatus: row.paymentStatus,
    isDemo: row.isDemo === 1,
    notification: {
      status: row.notificationStatus,
      whatsapp: row.whatsapp === 1,
      hasMessagingIdentity: row.hasMessagingIdentity === 1 || row.whatsapp === 1,
      demoMode: paymentConfig.demoActionsEnabled,
      deliveredAt: row.deliveredAt,
    },
  }
}

export function issueTicketForPayment(
  bookingId: string,
  paymentId: string,
  issuedAt: string,
): string {
  const existing = findTicketForBooking.get(bookingId)
  if (existing) return existing.ticketId

  const identity = findNotificationIdentity.get(bookingId)
  if (!identity) throw new Error('The paid booking was not found while issuing its ticket.')

  const ticketId = `TKT-${randomUUID().replace(/-/g, '').slice(0, 20).toUpperCase()}`
  const referenceNumber = `RCT-${issuedAt.slice(0, 10).replace(/-/g, '')}-${randomUUID()
    .replace(/-/g, '')
    .slice(0, 8)
    .toUpperCase()}`
  const qrIdentifier = `DEMO-${ticketId}`
  const outboxId = `NTF-${randomUUID().replace(/-/g, '').slice(0, 20).toUpperCase()}`
  const payload = JSON.stringify({
    eventType: 'ticket.issued',
    bookingReference: bookingId,
    ticketReference: referenceNumber,
    ticketId,
  })

  insertTicket.run(ticketId, referenceNumber, bookingId, paymentId, qrIdentifier, issuedAt, issuedAt)
  insertTicketNotification.run(
    outboxId,
    bookingId,
    ticketId,
    identity.channelIdentityId,
    payload,
    issuedAt,
    issuedAt,
  )
  return ticketId
}

export function getAuthorizedTicket(
  ticketId: string,
  sessionToken: unknown,
): DigitalTicket | undefined {
  const tokenHash = hashBookingSessionToken(sessionToken)
  if (!tokenHash) return undefined

  const row = findAuthorizedTicket.get(ticketId, tokenHash, new Date().toISOString())
  if (!row) return undefined
  return mapTicket(row)
}

export function getTicketForNotification(
  outboxId: string,
  leaseToken: unknown,
): DigitalTicket | undefined {
  if (typeof leaseToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(leaseToken)) {
    return undefined
  }
  const leaseTokenHash = createHash('sha256').update(leaseToken).digest('hex')
  const row = findTicketForNotification.get(
    outboxId,
    leaseTokenHash,
    new Date().toISOString(),
  )
  return row ? mapTicket(row) : undefined
}

/** Inspector validation intentionally uses the QR identifier, never a passenger session token. */
export function verifyTicketForInspector(qrIdentifier: unknown): DigitalTicket | undefined {
  if (typeof qrIdentifier !== 'string' || !/^DEMO-TKT-[A-F0-9]{20}$/.test(qrIdentifier)) {
    return undefined
  }
  const row = findTicketForInspection.get(qrIdentifier)
  return row ? mapTicket(row) : undefined
}
