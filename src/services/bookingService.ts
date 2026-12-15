import { apiRequest } from './apiClient'
import type {
  Booking,
  BookingRequest,
  BookingSessionResolution,
  BookingSessionResponse,
} from '../types/booking'

const sessionStoragePrefix = 'railconnect.booking-session.'
const ticketStoragePrefix = 'railconnect.ticket-session.'
const handoffSessionStorageKey = 'railconnect.handoff-session'

export function saveBookingSessionToken(bookingId: string, sessionToken: string) {
  window.sessionStorage.setItem(`${sessionStoragePrefix}${bookingId}`, sessionToken)
}

export function getBookingSessionToken(bookingId: string) {
  return window.sessionStorage.getItem(`${sessionStoragePrefix}${bookingId}`)
}

export function saveTicketSessionToken(ticketId: string, bookingId: string) {
  const sessionToken = getBookingSessionToken(bookingId)
  if (!sessionToken) throw new Error('The secure booking session is missing for this ticket.')
  window.sessionStorage.setItem(`${ticketStoragePrefix}${ticketId}`, sessionToken)
}

export function getTicketSessionToken(ticketId: string) {
  return window.sessionStorage.getItem(`${ticketStoragePrefix}${ticketId}`)
}

export function saveHandoffSessionToken(sessionToken: string) {
  window.sessionStorage.setItem(handoffSessionStorageKey, sessionToken)
}

export function getHandoffSessionToken() {
  return window.sessionStorage.getItem(handoffSessionStorageKey)
}

export function clearHandoffSessionToken() {
  window.sessionStorage.removeItem(handoffSessionStorageKey)
}

export async function createBooking(
  request: BookingRequest,
  sessionToken?: string | null,
): Promise<BookingSessionResponse> {
  const token = sessionToken ?? getHandoffSessionToken()
  const whatsappToken = sessionStorage.getItem('railconnect.whatsapp')
  const result = await apiRequest<BookingSessionResponse>('/api/bookings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ ...request, whatsappToken, language: document.documentElement.lang }),
  })
  if (whatsappToken) sessionStorage.removeItem('railconnect.whatsapp')
  return result
}

export function updateBooking(
  bookingId: string,
  request: BookingRequest,
): Promise<Booking> {
  const sessionToken = getBookingSessionToken(bookingId)
  if (!sessionToken) throw new Error('Your secure booking session has expired. Start a new booking.')
  return apiRequest<Booking>(`/api/bookings/${encodeURIComponent(bookingId)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${sessionToken}`,
    },
    body: JSON.stringify(request),
  })
}

export function resolveBookingSession(
  sessionToken: string,
  signal?: AbortSignal,
): Promise<BookingSessionResolution> {
  return apiRequest<BookingSessionResolution>('/api/booking-sessions/resolve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionToken }),
    signal,
  })
}

export function getBooking(bookingId: string, signal?: AbortSignal): Promise<Booking> {
  const sessionToken = getBookingSessionToken(bookingId)
  return apiRequest<Booking>(`/api/bookings/${encodeURIComponent(bookingId)}`, {
    headers: sessionToken ? { Authorization: `Bearer ${sessionToken}` } : undefined,
    signal,
  })
}
