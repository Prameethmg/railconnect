import { checkBookingLocation, IntegrationServiceError } from './integrationService.js'
import { randomUUID } from 'node:crypto'
import { paymentConfig } from '../config/payments.js'
import { database } from '../db/database.js'
import type {
  MockPaymentOutcome,
  PaymentProviderName,
  PaymentStatusResponse,
} from '../../src/types/payments.js'
import type { FareQuoteRequest } from '../../src/types/booking.js'
import { BookingServiceError, createFareQuote } from './bookingService.js'
import { hashBookingSessionToken } from './sessionTokenService.js'
import {
  createPaymentProvider,
  MockPaymentProvider,
  PaymentProviderUnavailableError,
  type ProviderPaymentRecord,
  type VerifiedPaymentResult,
} from './paymentProvider.js'
import { issueTicketForPayment } from './ticketService.js'

interface AuthorizedBookingRow extends FareQuoteRequest {
  bookingId: string
  baseFarePaise: number
  surchargePaise: number
  totalFarePaise: number
  status: 'payment_pending' | 'paid' | 'cancelled'
}

interface PaymentRow extends ProviderPaymentRecord {
  eligibility?: string
  bookingId: string
  provider: PaymentProviderName
  idempotencyKey: string
  amountPaise: number
  currency: 'INR'
  createdAt: string
  updatedAt: string
  ticketId: string | null
}

export class PaymentServiceError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message)
    this.name = 'PaymentServiceError'
  }
}

const findAuthorizedBooking = database.prepare<
  [string, string, string],
  AuthorizedBookingRow
>(`
  SELECT
    booking.booking_id AS bookingId,
    booking.train_id AS trainId,
    train.category AS trainCategory,
    booking.source_id AS sourceId,
    booking.destination_id AS destinationId,
    booking.adult_count AS adultCount,
    booking.child_count AS childCount,
    booking.base_fare_paise AS baseFarePaise,
    booking.surcharge_paise AS surchargePaise,
    booking.total_fare_paise AS totalFarePaise,
    booking.status
  FROM bookings AS booking
  JOIN trains AS train ON train.id = booking.train_id
  JOIN booking_sessions AS session ON session.booking_id = booking.booking_id
  WHERE booking.booking_id = ?
    AND session.token_hash = ?
    AND session.expires_at > ?
    AND session.status = 'active'
`)

const findOpenPayment = database.prepare<[string], PaymentRow>(`
  SELECT
    payment.payment_id AS paymentId,
    payment.booking_id AS bookingId,
    payment.provider,
    payment.provider_order_id AS providerOrderId,
    payment.provider_payment_id AS providerPaymentId,
    payment.idempotency_key AS idempotencyKey,
    payment.amount_paise AS amountPaise,
    payment.currency,
    payment.status,
    payment.created_at AS createdAt,
    payment.updated_at AS updatedAt,
    ticket.ticket_id AS ticketId
  FROM payments AS payment
  LEFT JOIN tickets AS ticket ON ticket.payment_id = payment.payment_id
  WHERE payment.booking_id = ? AND payment.status IN ('created', 'pending')
  ORDER BY payment.created_at DESC
  LIMIT 1
`)

const insertPayment = database.prepare(`
  INSERT INTO payments (
    payment_id, booking_id, provider, provider_order_id, idempotency_key,
    amount_paise, currency, status, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, 'INR', 'created', ?, ?)
`)

const updatePaymentOrder = database.prepare(`
  UPDATE payments
  SET provider_order_id = ?, status = 'pending', updated_at = ?
  WHERE payment_id = ? AND status = 'created'
`)

const failPaymentOrder = database.prepare(`
  UPDATE payments
  SET status = 'failed', failure_code = ?, updated_at = ?
  WHERE payment_id = ? AND status = 'created'
`)

const findPaymentForSession = database.prepare<
  [string, string, string],
  PaymentRow
>(`
  SELECT
    session.eligibility,
    payment.payment_id AS paymentId,
    payment.booking_id AS bookingId,
    payment.provider,
    payment.provider_order_id AS providerOrderId,
    payment.provider_payment_id AS providerPaymentId,
    payment.idempotency_key AS idempotencyKey,
    payment.amount_paise AS amountPaise,
    payment.currency,
    payment.status,
    payment.created_at AS createdAt,
    payment.updated_at AS updatedAt,
    ticket.ticket_id AS ticketId
  FROM payments AS payment
  JOIN booking_sessions AS session ON session.booking_id = payment.booking_id
  LEFT JOIN tickets AS ticket ON ticket.payment_id = payment.payment_id
  WHERE payment.payment_id = ?
    AND session.token_hash = ?
    AND session.expires_at > ?
    AND session.status = 'active'
`)

const findPaymentById = database.prepare<[string], PaymentRow>(`
  SELECT
    payment.payment_id AS paymentId,
    payment.booking_id AS bookingId,
    payment.provider,
    payment.provider_order_id AS providerOrderId,
    payment.provider_payment_id AS providerPaymentId,
    payment.idempotency_key AS idempotencyKey,
    payment.amount_paise AS amountPaise,
    payment.currency,
    payment.status,
    payment.created_at AS createdAt,
    payment.updated_at AS updatedAt,
    ticket.ticket_id AS ticketId
  FROM payments AS payment
  LEFT JOIN tickets AS ticket ON ticket.payment_id = payment.payment_id
  WHERE payment.payment_id = ?
`)

const findWebhookEvent = database.prepare<[string, string], { found: number }>(`
  SELECT 1 AS found
  FROM webhook_events
  WHERE provider = ? AND provider_event_id = ?
`)

const insertWebhookEvent = database.prepare(`
  INSERT INTO webhook_events (
    webhook_event_id, provider, provider_event_id, payment_id, event_type,
    payload_hash, processing_status, received_at, processed_at
  ) VALUES (?, ?, ?, ?, ?, ?, 'processed', ?, ?)
  ON CONFLICT (provider, provider_event_id) DO NOTHING
`)

const updatePaymentFromResult = database.prepare(`
  UPDATE payments
  SET status = ?, provider_payment_id = ?, failure_code = ?, updated_at = ?, verified_at = ?
  WHERE payment_id = ?
`)

const markBookingPaid = database.prepare(`
  UPDATE bookings
  SET status = 'paid'
  WHERE booking_id = ? AND status <> 'paid'
`)

function paymentResponse(payment: PaymentRow): PaymentStatusResponse {
  return {
    paymentId: payment.paymentId,
    bookingId: payment.bookingId,
    provider: payment.provider,
    providerOrderId: payment.providerOrderId,
    amountPaise: payment.amountPaise,
    currency: payment.currency,
    status: payment.status,
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
    demoActionsEnabled: payment.provider === 'mock' && paymentConfig.demoActionsEnabled,
    ticketId: payment.ticketId,
    requiresLocation: payment.eligibility === 'location',
  }
}

function getAuthorizedPayment(paymentId: string, sessionToken: unknown) {
  const tokenHash = hashBookingSessionToken(sessionToken)
  if (!tokenHash) {
    throw new PaymentServiceError('A valid booking session is required.', 401)
  }
  const payment = findPaymentForSession.get(paymentId, tokenHash, new Date().toISOString())
  if (!payment) throw new PaymentServiceError('Payment was not found.', 404)
  return payment
}

function assertAuthoritativeBookingFare(booking: AuthorizedBookingRow) {
  let quote
  try {
    quote = createFareQuote({
      trainId: booking.trainId,
      trainCategory: booking.trainCategory,
      sourceId: booking.sourceId,
      destinationId: booking.destinationId,
      adultCount: booking.adultCount,
      childCount: booking.childCount,
    })
  } catch (error) {
    if (error instanceof BookingServiceError) {
      throw new PaymentServiceError(error.message, error.statusCode)
    }
    throw error
  }

  if (
    quote.baseFarePaise !== booking.baseFarePaise ||
    quote.surchargePaise !== booking.surchargePaise ||
    quote.totalFarePaise !== booking.totalFarePaise
  ) {
    throw new PaymentServiceError(
      'The fare has changed since this booking was prepared. Start a new booking to continue.',
      409,
    )
  }
  return quote
}

export async function createPaymentOrder(
  bookingId: string,
  sessionToken: unknown,
): Promise<PaymentStatusResponse> {
  const tokenHash = hashBookingSessionToken(sessionToken)
  if (!tokenHash) {
    throw new PaymentServiceError('A valid booking session is required.', 401)
  }
  const now = new Date().toISOString()
  const booking = findAuthorizedBooking.get(bookingId, tokenHash, now)
  if (!booking) throw new PaymentServiceError('Booking was not found.', 404)
  if (booking.status === 'paid') {
    throw new PaymentServiceError('This booking has already been paid.', 409)
  }
  if (booking.status !== 'payment_pending') {
    throw new PaymentServiceError('This booking can no longer be paid.', 409)
  }

  const quote = assertAuthoritativeBookingFare(booking)
  const provider = createPaymentProvider(paymentConfig.provider)
  if (provider.name === 'mock' && !paymentConfig.demoActionsEnabled) {
    throw new PaymentServiceError(
      'Mock payments are disabled outside development or explicit demonstration mode.',
      503,
    )
  }
  const existingPayment = findOpenPayment.get(bookingId)
  if (existingPayment) {
    try {
      await provider.retrievePaymentStatus(existingPayment)
    } catch (error) {
      if (error instanceof PaymentProviderUnavailableError) {
        throw new PaymentServiceError(error.message, 503)
      }
      throw error
    }
    return paymentResponse(existingPayment)
  }

  const paymentId = `PAY-${randomUUID().replace(/-/g, '').slice(0, 24).toUpperCase()}`
  const placeholderOrderId = `pending-order-${paymentId}`
  const idempotencyKey = `order-${paymentId}`
  database.transaction(() => {
    insertPayment.run(
      paymentId,
      bookingId,
      paymentConfig.provider,
      placeholderOrderId,
      idempotencyKey,
      quote.totalFarePaise,
      now,
      now,
    )
  })()

  let providerOrderId: string
  try {
    ({ providerOrderId } = await provider.createPaymentOrder(paymentId, quote.totalFarePaise))
  } catch (error) {
    failPaymentOrder.run(
      error instanceof PaymentProviderUnavailableError ? 'PROVIDER_UNAVAILABLE' : 'ORDER_CREATION_FAILED',
      new Date().toISOString(),
      paymentId,
    )
    if (error instanceof PaymentProviderUnavailableError) {
      throw new PaymentServiceError(error.message, 503)
    }
    throw error
  }

  const updatedAt = new Date().toISOString()
  updatePaymentOrder.run(providerOrderId, updatedAt, paymentId)
  const payment = findPaymentById.get(paymentId)
  if (!payment) throw new Error('Payment order was created but could not be retrieved.')
  return paymentResponse(payment)
}

function applyVerifiedResult(result: VerifiedPaymentResult) {
  const payment = findPaymentById.get(result.paymentId)
  if (!payment || payment.provider !== result.provider || payment.providerOrderId !== result.providerOrderId) {
    throw new PaymentServiceError('The verified payment does not match a known payment order.', 404)
  }

  const existingEvent = findWebhookEvent.get(result.provider, result.providerEventId)
  if (existingEvent) {
    const existingPayment = findPaymentById.get(result.paymentId)
    if (!existingPayment) throw new Error('Payment disappeared after processing a duplicate result.')
    return paymentResponse(existingPayment)
  }

  const now = new Date().toISOString()
  const transaction = database.transaction(() => {
    insertWebhookEvent.run(
      `WH-${randomUUID().replace(/-/g, '').slice(0, 24).toUpperCase()}`,
      result.provider,
      result.providerEventId,
      payment.paymentId,
      result.eventType,
      result.payloadHash,
      now,
      now,
    )

    const currentPayment = findPaymentById.get(result.paymentId)
    if (!currentPayment) throw new Error('Payment disappeared while processing its result.')

    if (result.outcome === 'succeeded') {
      if (currentPayment.status !== 'succeeded') {
        updatePaymentFromResult.run(
          'succeeded',
          result.providerPaymentId,
          null,
          now,
          now,
          currentPayment.paymentId,
        )
        markBookingPaid.run(currentPayment.bookingId)
      }
      return issueTicketForPayment(currentPayment.bookingId, currentPayment.paymentId, now)
    }

    if (
      result.outcome === 'failed' ||
      result.outcome === 'cancelled' ||
      result.outcome === 'pending'
    ) {
      if (currentPayment.status !== 'succeeded') {
        const failureCode = result.outcome === 'failed'
          ? 'PAYMENT_FAILED'
          : result.outcome === 'cancelled'
            ? 'PAYMENT_CANCELLED'
            : null
        updatePaymentFromResult.run(
          result.outcome,
          result.providerPaymentId,
          failureCode,
          now,
          null,
          currentPayment.paymentId,
        )
      }
      return null
    }

    throw new Error(`Unsupported verified payment outcome: ${result.outcome}`)
  })

  transaction()
  const updatedPayment = findPaymentById.get(result.paymentId)
  if (!updatedPayment) throw new Error('Payment was processed but could not be retrieved.')
  return paymentResponse(updatedPayment)
}

export async function processProviderPaymentResult(
  providerName: PaymentProviderName,
  rawResult: unknown,
  signature?: string,
) {
  const provider = createPaymentProvider(providerName)
  try {
    const result = await provider.processVerifiedPaymentResult(rawResult, signature)
    if (result.provider !== providerName) {
      throw new PaymentServiceError('The verified payment provider does not match the order.', 400)
    }
    return applyVerifiedResult(result)
  } catch (error) {
    if (error instanceof PaymentProviderUnavailableError) {
      throw new PaymentServiceError(error.message, 503)
    }
    throw error
  }
}

export async function processProviderFailureOrCancellation(
  providerName: PaymentProviderName,
  rawResult: unknown,
  signature?: string,
) {
  const provider = createPaymentProvider(providerName)
  try {
    const result = await provider.handleFailedOrCancelledPayment(rawResult, signature)
    if (result.provider !== providerName) {
      throw new PaymentServiceError('The verified payment provider does not match the order.', 400)
    }
    return applyVerifiedResult(result)
  } catch (error) {
    if (error instanceof PaymentProviderUnavailableError) {
      throw new PaymentServiceError(error.message, 503)
    }
    throw error
  }
}

export async function simulateMockPaymentAction(
  paymentId: string,
  sessionToken: unknown,
  outcome: MockPaymentOutcome,
  location?: unknown,
): Promise<PaymentStatusResponse> {
  if (!paymentConfig.demoActionsEnabled || paymentConfig.provider !== 'mock') {
    throw new PaymentServiceError('Mock payment actions are disabled.', 404)
  }

  const payment = getAuthorizedPayment(paymentId, sessionToken)
  if (outcome === 'success' && payment.status !== 'succeeded' && payment.eligibility === 'location') {
    try {
      await checkBookingLocation(location)
    } catch (error) {
      if (error instanceof IntegrationServiceError) throw new PaymentServiceError(error.message, error.statusCode)
      throw error
    }
  }
  if (payment.status === 'succeeded' && outcome !== 'success') {
    throw new PaymentServiceError('A successful payment cannot be changed.', 409)
  }
  if (
    (payment.status === 'failed' && outcome !== 'failed') ||
    (payment.status === 'cancelled' && outcome !== 'cancelled')
  ) {
    throw new PaymentServiceError('This payment attempt is already complete.', 409)
  }

  const provider = createPaymentProvider('mock')
  if (!(provider instanceof MockPaymentProvider)) {
    throw new PaymentServiceError('The mock payment provider is unavailable.', 503)
  }
  const mockEvent = provider.createSimulatedResult(
    payment.paymentId,
    payment.providerOrderId,
    outcome,
  )

  let verifiedResult: VerifiedPaymentResult
  try {
    if (outcome === 'failed' || outcome === 'cancelled') {
      verifiedResult = await provider.handleFailedOrCancelledPayment(mockEvent)
    } else if (outcome === 'pending') {
      verifiedResult = await provider.processMockPendingResult(mockEvent)
    } else {
      verifiedResult = await provider.processVerifiedPaymentResult(mockEvent)
    }
  } catch (error) {
    if (error instanceof PaymentProviderUnavailableError) {
      throw new PaymentServiceError(error.message, 400)
    }
    throw error
  }

  applyVerifiedResult(verifiedResult)
  const updatedPayment = findPaymentById.get(paymentId)
  if (!updatedPayment) throw new Error('Payment result was applied but could not be retrieved.')
  return paymentResponse({ ...updatedPayment, eligibility: payment.eligibility })
}

export async function getPaymentStatus(
  paymentId: string,
  sessionToken: unknown,
): Promise<PaymentStatusResponse> {
  const payment = getAuthorizedPayment(paymentId, sessionToken)
  const provider = createPaymentProvider(payment.provider)
  try {
    await provider.retrievePaymentStatus(payment)
  } catch (error) {
    if (error instanceof PaymentProviderUnavailableError) {
      throw new PaymentServiceError(error.message, 503)
    }
    throw error
  }
  return paymentResponse(payment)
}

