import { apiRequest } from './apiClient'
import { getBookingSessionToken, getTicketSessionToken } from './bookingService'
import type {
  DigitalTicket,
  MockPaymentOutcome,
  PaymentOrderResponse,
  PaymentStatusResponse,
} from '../types/payments'

function sessionAuthorization(bookingId: string) {
  const sessionToken = getBookingSessionToken(bookingId)
  if (!sessionToken) throw new Error('Your secure booking session has expired. Start a new booking.')
  return { Authorization: `Bearer ${sessionToken}` }
}

export function createPaymentOrder(
  bookingId: string,
  signal?: AbortSignal,
): Promise<PaymentOrderResponse> {
  return apiRequest<PaymentOrderResponse>(
    `/api/bookings/${encodeURIComponent(bookingId)}/payment-orders`,
    {
      method: 'POST',
      headers: sessionAuthorization(bookingId),
      signal,
    },
  )
}

export async function getPaymentStatus(
  paymentId: string,
  bookingId: string,
  signal?: AbortSignal,
): Promise<PaymentStatusResponse> {
  return apiRequest<PaymentStatusResponse>(
    `/api/payments/${encodeURIComponent(paymentId)}`,
    { headers: sessionAuthorization(bookingId), signal },
  )
}

export function simulateMockPayment(
  paymentId: string,
  bookingId: string,
  outcome: MockPaymentOutcome,
  location?: { latitude: number; longitude: number; accuracy: number; timestamp: number },
): Promise<PaymentStatusResponse> {
  return apiRequest<PaymentStatusResponse>(
    `/api/payments/${encodeURIComponent(paymentId)}/mock-action`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...sessionAuthorization(bookingId),
      },
      body: JSON.stringify({ outcome, location }),
    },
  )
}

export async function getDigitalTicket(
  ticketId: string,
  signal?: AbortSignal,
): Promise<DigitalTicket> {
  const sessionToken = getTicketSessionToken(ticketId)
  if (!sessionToken) throw new Error('This ticket is not available in the current secure session.')
  return apiRequest<DigitalTicket>(
    `/api/tickets/${encodeURIComponent(ticketId)}`,
    { headers: { Authorization: `Bearer ${sessionToken}` }, signal },
  )
}
