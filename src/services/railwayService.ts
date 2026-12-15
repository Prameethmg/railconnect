import { apiRequest } from './apiClient'
import type { FareQuote, FareQuoteRequest, Station, TrainService } from '../types/booking'

export function getStations(signal?: AbortSignal): Promise<Station[]> {
  return apiRequest<Station[]>('/api/stations', { signal })
}

export function getStationByCode(code: string, signal?: AbortSignal): Promise<Station> {
  return apiRequest<Station>(`/api/stations/${encodeURIComponent(code)}`, { signal })
}

export function getEligibleTrains(
  sourceId: string,
  destinationId: string,
  signal?: AbortSignal,
): Promise<TrainService[]> {
  const params = new URLSearchParams({ from: sourceId, to: destinationId })
  return apiRequest<TrainService[]>(`/api/trains?${params}`, { signal })
}

export function requestFareQuote(
  request: FareQuoteRequest,
  signal?: AbortSignal,
): Promise<FareQuote> {
  return apiRequest<FareQuote>('/api/fares/calculate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal,
  })
}
