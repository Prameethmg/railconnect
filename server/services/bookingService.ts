import { randomUUID } from 'node:crypto'
import { database } from '../db/database.js'
import { findDefaultUnreservedService, findStation, listSupportedDestinationRoutes } from '../repositories/railwayRepository.js'
import {
  hashBookingSessionToken,
} from './sessionTokenService.js'
import type {
  Booking,
  BookingRequest,
  BookingSessionResolution,
  BookingSessionResponse,
  FareQuote,
  FareQuoteRequest,
  TrainService,
  TrainCategory,
} from '../../src/types/booking.js'

type BookingRow = Booking

export class BookingServiceError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message)
    this.name = 'BookingServiceError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isValidJourneyDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function parseFareQuoteRequest(value: unknown): FareQuoteRequest {
  if (!isRecord(value)) {
    throw new BookingServiceError('Fare details must be provided as an object.', 400)
  }

  const { trainId, trainCategory, sourceId, destinationId, adultCount, childCount } = value
  if (
    (trainId !== undefined && (typeof trainId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(trainId))) ||
    typeof sourceId !== 'string' || !/^[a-zA-Z0-9]{2,5}$/.test(sourceId) ||
    typeof destinationId !== 'string' || !/^[a-zA-Z0-9]{2,5}$/.test(destinationId) ||
    typeof adultCount !== 'number' || !Number.isInteger(adultCount) ||
    typeof childCount !== 'number' || !Number.isInteger(childCount) ||
    adultCount < 1 || childCount < 0
  ) {
    throw new BookingServiceError('Please provide valid route and passenger details.', 400)
  }

  if (trainCategory !== undefined && trainCategory !== 'Passenger/MEMU' && trainCategory !== 'Mail/Express' && trainCategory !== 'Superfast') {
    throw new BookingServiceError('Select a valid train category: Ordinary, Mail/Express or Superfast.', 400)
  }
  return {
    trainCategory: trainCategory as TrainCategory | undefined,
    // Kept for database compatibility. calculateFare replaces this with the
    // route's demo fare record; it is not a passenger choice.
    trainId: typeof trainId === 'string' ? trainId : '',
    sourceId: sourceId.toUpperCase(),
    destinationId: destinationId.toUpperCase(),
    adultCount,
    childCount,
  }
}

function parseBookingRequest(value: unknown): BookingRequest {
  if (!isRecord(value) || !isValidJourneyDate(value.journeyDate)) {
    throw new BookingServiceError('Please provide a valid journey date.', 400)
  }
  return { ...parseFareQuoteRequest(value), journeyDate: value.journeyDate }
}

function createQuoteForTrain(request: FareQuoteRequest, train: TrainService): FareQuote {
  if (request.adultCount < train.minAdults) {
    throw new BookingServiceError(`At least ${train.minAdults} adult passenger is required.`, 400)
  }

  const passengerCount = request.adultCount + request.childCount
  if (passengerCount > train.maxPassengers) {
    throw new BookingServiceError(`This demonstration fare allows up to ${train.maxPassengers} passengers.`, 400)
  }

  const baseFarePaise =
    train.adultBaseFarePaise * request.adultCount +
    train.childBaseFarePaise * request.childCount

  return {
    ...request,
    passengerCount,
    className: train.className,
    adultBaseFarePaise: train.adultBaseFarePaise,
    childBaseFarePaise: train.childBaseFarePaise,
    baseFarePaise,
    surchargePaise: train.surchargePaise,
    totalFarePaise: baseFarePaise + train.surchargePaise,
    maxPassengers: train.maxPassengers,
    ruleDescription: train.ruleDescription,
    isDemo: train.isDemo,
  }
}

function calculateFare(request: FareQuoteRequest): { quote: FareQuote; train: TrainService } {
  if (request.sourceId === request.destinationId) {
    throw new BookingServiceError('Source and destination stations must be different.', 400)
  }
  if (!findStation(request.sourceId) || !findStation(request.destinationId)) {
    throw new BookingServiceError('A requested station code was not found.', 404)
  }
  const train = findDefaultUnreservedService(request.sourceId, request.destinationId, request.trainCategory)
  if (!train) {
    throw new BookingServiceError('No demo unreserved fare is available for the selected route and train category.', 404)
  }
  return { quote: createQuoteForTrain({ ...request, trainId: train.id, trainCategory: train.category }, train), train }
}

const insertBooking = database.prepare(`
  INSERT INTO bookings (
    booking_id, train_id, source_id, destination_id, journey_date,
    adult_count, child_count, base_fare_paise, surcharge_paise,
    total_fare_paise, class_name, status, created_at, user_id, channel_identity_id
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`)

const updateUnpaidBooking = database.prepare(`
  UPDATE bookings
  SET train_id = ?, journey_date = ?, adult_count = ?, child_count = ?,
      base_fare_paise = ?, surcharge_paise = ?, total_fare_paise = ?, class_name = ?
  WHERE booking_id = ?
    AND status = 'payment_pending'
    AND NOT EXISTS (
      SELECT 1 FROM payments WHERE payments.booking_id = bookings.booking_id
    )
`)

const hasPaymentForBooking = database.prepare<[string], { found: number }>(`
  SELECT 1 AS found FROM payments WHERE booking_id = ? LIMIT 1
`)

const findSessionContext = database.prepare<
  [string, string],
  {
    sessionId: string
    bookingId: string | null
    userId: string
    channelIdentityId: string | null
    sourceId: string
    destinationId: string
    expiresAt: string
    eligibility: 'route' | 'station' | 'location'
  }
>(`
  SELECT
    session_id AS sessionId,
    booking_id AS bookingId,
    user_id AS userId,
    channel_identity_id AS channelIdentityId,
    source_id AS sourceId,
    destination_id AS destinationId,
    expires_at AS expiresAt,
    eligibility
  FROM booking_sessions
  WHERE token_hash = ? AND expires_at > ? AND status = 'active'
`)

const attachBookingToSession = database.prepare(`
  UPDATE booking_sessions
  SET booking_id = ?, source_id = ?, destination_id = ?
  WHERE token_hash = ? AND booking_id IS NULL AND expires_at > ? AND status = 'active'
`)

const removeExpiredSessions = database.prepare(`
  DELETE FROM booking_sessions WHERE expires_at <= ?
`)

const findBooking = database.prepare<[string], BookingRow>(`
  SELECT
    booking.booking_id AS bookingId,
    booking.train_id AS trainId,
    train.number AS trainNumber,
    train.name AS trainName,
    train.category AS trainCategory,
    booking.source_id AS sourceId,
    source.name AS sourceName,
    booking.destination_id AS destinationId,
    destination.name AS destinationName,
    booking.journey_date AS journeyDate,
    booking.adult_count AS adultCount,
    booking.child_count AS childCount,
    booking.adult_count + booking.child_count AS passengerCount,
    booking.class_name AS className,
    booking.base_fare_paise AS baseFarePaise,
    booking.surcharge_paise AS surchargePaise,
    booking.total_fare_paise AS totalFarePaise,
    booking.status,
    booking.created_at AS createdAt
  FROM bookings AS booking
  JOIN trains AS train ON train.id = booking.train_id
  JOIN stations AS source ON source.id = booking.source_id
  JOIN stations AS destination ON destination.id = booking.destination_id
  WHERE booking.booking_id = ?
`)

const findAuthorizedBooking = database.prepare<[string, string, string], BookingRow>(`
  SELECT
    booking.booking_id AS bookingId,
    booking.train_id AS trainId,
    train.number AS trainNumber,
    train.name AS trainName,
    train.category AS trainCategory,
    booking.source_id AS sourceId,
    source.name AS sourceName,
    booking.destination_id AS destinationId,
    destination.name AS destinationName,
    booking.journey_date AS journeyDate,
    booking.adult_count AS adultCount,
    booking.child_count AS childCount,
    booking.adult_count + booking.child_count AS passengerCount,
    booking.class_name AS className,
    booking.base_fare_paise AS baseFarePaise,
    booking.surcharge_paise AS surchargePaise,
    booking.total_fare_paise AS totalFarePaise,
    booking.status,
    booking.created_at AS createdAt
  FROM bookings AS booking
  JOIN booking_sessions AS session ON session.booking_id = booking.booking_id
  JOIN trains AS train ON train.id = booking.train_id
  JOIN stations AS source ON source.id = booking.source_id
  JOIN stations AS destination ON destination.id = booking.destination_id
  WHERE booking.booking_id = ?
    AND session.token_hash = ?
    AND session.expires_at > ?
    AND session.status = 'active'
`)

const findBookingBySession = database.prepare<[string, string], BookingRow>(`
  SELECT
    booking.booking_id AS bookingId,
    booking.train_id AS trainId,
    train.number AS trainNumber,
    train.name AS trainName,
    train.category AS trainCategory,
    booking.source_id AS sourceId,
    source.name AS sourceName,
    booking.destination_id AS destinationId,
    destination.name AS destinationName,
    booking.journey_date AS journeyDate,
    booking.adult_count AS adultCount,
    booking.child_count AS childCount,
    booking.adult_count + booking.child_count AS passengerCount,
    booking.class_name AS className,
    booking.base_fare_paise AS baseFarePaise,
    booking.surcharge_paise AS surchargePaise,
    booking.total_fare_paise AS totalFarePaise,
    booking.status,
    booking.created_at AS createdAt
  FROM bookings AS booking
  JOIN booking_sessions AS session ON session.booking_id = booking.booking_id
  JOIN trains AS train ON train.id = booking.train_id
  JOIN stations AS source ON source.id = booking.source_id
  JOIN stations AS destination ON destination.id = booking.destination_id
  WHERE session.token_hash = ? AND session.expires_at > ? AND session.status = 'active'
`)

export function createFareQuote(value: unknown): FareQuote {
  return calculateFare(parseFareQuoteRequest(value)).quote
}

function bookingMatchesRequest(booking: Booking, request: BookingRequest) {
  return booking.sourceId === request.sourceId &&
    booking.destinationId === request.destinationId &&
    booking.journeyDate === request.journeyDate &&
    booking.adultCount === request.adultCount &&
    booking.childCount === request.childCount &&
    (!request.trainCategory || booking.trainCategory === request.trainCategory)
}

const attachWhatsApp = database.prepare(`
  UPDATE whatsapp_links SET booking_id = ?, language = COALESCE(?, language)
  WHERE token_hash = ? AND booking_id IS NULL AND expires_at > ?
`)

export function createBookingIntent(
  value: unknown,
  sessionToken?: unknown,
  whatsappToken?: unknown,
  language?: unknown,
): BookingSessionResponse {
  const request = parseBookingRequest(value)
  const { quote, train } = calculateFare(request)
  const createdAt = new Date().toISOString()
  const bookingId = `RC-${randomUUID().replace(/-/g, '').slice(0, 20).toUpperCase()}`

  {
    const tokenHash = hashBookingSessionToken(sessionToken)
    if (!tokenHash || typeof sessionToken !== 'string') {
      throw new BookingServiceError('A valid booking session is required.', 401)
    }

    const activeSession = findSessionContext.get(tokenHash, createdAt)
    if (!activeSession) {
      throw new BookingServiceError('This booking session is invalid or has expired.', 404)
    }
    if (
      (activeSession.eligibility !== 'location' && activeSession.sourceId !== request.sourceId) ||
      (activeSession.eligibility === 'route' && activeSession.destinationId !== request.destinationId)
    ) {
      throw new BookingServiceError('The selected journey does not match this booking session.', 403)
    }

    if (activeSession.bookingId) {
      const existingBooking = findBookingBySession.get(tokenHash, createdAt)
      if (!existingBooking) {
        throw new BookingServiceError('This booking session is no longer available.', 404)
      }
      if (!bookingMatchesRequest(existingBooking, request)) {
        throw new BookingServiceError('This booking session has already been used for another booking.', 409)
      }
      return { ...existingBooking, sessionToken }
    }

    database.transaction(() => {
      removeExpiredSessions.run(createdAt)
      insertBooking.run(
        bookingId,
        train.id,
        request.sourceId,
        request.destinationId,
        request.journeyDate,
        request.adultCount,
        request.childCount,
        quote.baseFarePaise,
        quote.surchargePaise,
        quote.totalFarePaise,
        quote.className,
        'payment_pending',
        createdAt,
        activeSession.userId,
        activeSession.channelIdentityId,
      )
      if (whatsappToken) {
        const hash = hashBookingSessionToken(whatsappToken)
        const lang = language === 'hi' || language === 'kn' || language === 'en' ? language : null
        if (!hash || attachWhatsApp.run(bookingId, lang, hash, createdAt).changes !== 1) {
          throw new BookingServiceError('Booking link expired. Open a new booking from WhatsApp.', 409)
        }
      }
      const result = attachBookingToSession.run(
        bookingId, request.sourceId, request.destinationId, tokenHash, createdAt,
      )
      if (result.changes !== 1) {
        throw new BookingServiceError('This booking session has already been used.', 409)
      }
    })()

    const linkedBooking = findBooking.get(bookingId)
    if (!linkedBooking) throw new Error('Booking was inserted but could not be retrieved.')
    return { ...linkedBooking, sessionToken }
  }

}

export function updateBookingIntent(
  bookingId: string,
  value: unknown,
  sessionToken: unknown,
): Booking {
  const tokenHash = hashBookingSessionToken(sessionToken)
  if (!tokenHash) {
    throw new BookingServiceError('A valid booking session is required.', 401)
  }

  const request = parseBookingRequest(value)
  const now = new Date().toISOString()
  const session = findSessionContext.get(tokenHash, now)
  if (!session || session.bookingId !== bookingId) {
    throw new BookingServiceError('Booking was not found.', 404)
  }
  if (session.sourceId !== request.sourceId || session.destinationId !== request.destinationId) {
    throw new BookingServiceError('The selected journey does not match this booking session.', 403)
  }

  const currentBooking = findAuthorizedBooking.get(bookingId, tokenHash, now)
  if (!currentBooking) throw new BookingServiceError('Booking was not found.', 404)
  if (currentBooking.status !== 'payment_pending' || hasPaymentForBooking.get(bookingId)) {
    throw new BookingServiceError('This booking can no longer be changed.', 409)
  }

  const { quote, train } = calculateFare(request)
  const update = database.transaction(() => {
    const result = updateUnpaidBooking.run(
      train.id,
      request.journeyDate,
      request.adultCount,
      request.childCount,
      quote.baseFarePaise,
      quote.surchargePaise,
      quote.totalFarePaise,
      quote.className,
      bookingId,
    )
    if (result.changes !== 1) {
      throw new BookingServiceError('This booking can no longer be changed.', 409)
    }
  })
  update()

  const booking = findBooking.get(bookingId)
  if (!booking) throw new Error('Booking was updated but could not be retrieved.')
  return booking
}

export function getBookingIntent(bookingId: string, sessionToken: unknown): Booking | undefined {
  const tokenHash = hashBookingSessionToken(sessionToken)
  if (!tokenHash) return undefined
  return findAuthorizedBooking.get(bookingId, tokenHash, new Date().toISOString())
}

export function resolveBookingSession(sessionToken: unknown): BookingSessionResolution {
  const tokenHash = hashBookingSessionToken(sessionToken)
  if (!tokenHash) {
    throw new BookingServiceError('This booking session is invalid or has expired.', 404)
  }
  const now = new Date().toISOString()
  const session = findSessionContext.get(tokenHash, now)
  if (!session) {
    throw new BookingServiceError('This booking session is invalid or has expired.', 404)
  }
  const source = findStation(session.sourceId)
  const destination = findStation(session.destinationId)
  if (!source || !destination) {
    throw new BookingServiceError('This booking session route is no longer available.', 404)
  }
  const booking = session.bookingId
    ? findAuthorizedBooking.get(session.bookingId, tokenHash, now)
    : undefined
  if (session.bookingId && !booking) {
    throw new BookingServiceError('This booking session is no longer available.', 404)
  }

  return {
    sessionId: session.sessionId,
    bookingId: session.bookingId,
    source,
    destination,
    expiresAt: session.expiresAt,
    channelLinked: session.channelIdentityId !== null,
    eligibility: session.eligibility,
    destinations: listSupportedDestinationRoutes(source.id).map(({ destination }) => destination),
    ...(booking ? { booking } : {}),
  }
}
