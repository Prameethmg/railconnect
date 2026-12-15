import { apiRequest } from './apiClient'
import type {
  StationQrBatch,
  StationQrTokenMetadata,
  StationQrValidation,
} from '../types/stationQr'
import type { BookingSessionResolution } from '../types/booking'

export function rotateStationQrTokens(
  stationCode: string,
  key: string,
  signal?: AbortSignal,
): Promise<StationQrBatch> {
  return apiRequest<StationQrBatch>(
    `/api/stations/${encodeURIComponent(stationCode)}/qr-tokens/rotate`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      signal,
    },
  )
}

export function getStationQrTokens(
  stationCode: string,
  signal?: AbortSignal,
): Promise<{ station: StationQrBatch['station']; tokens: StationQrTokenMetadata[] }> {
  return apiRequest<{
    station: StationQrBatch['station']
    tokens: StationQrTokenMetadata[]
  }>(`/api/stations/${encodeURIComponent(stationCode)}/qr-tokens`, { signal })
}

export function validateStationQrToken(
  token: string,
  signal?: AbortSignal,
): Promise<StationQrValidation> {
  return apiRequest<StationQrValidation>('/api/station-qr/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
    signal,
  })
}

export function createStationQrBookingSession(token: string): Promise<{
  sessionToken: string
  source: BookingSessionResolution['source']
  destination: BookingSessionResolution['destination']
  destinations: BookingSessionResolution['destination'][]
  expiresAt: string
}> {
  return apiRequest('/api/station-qr/booking-sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  })
}
