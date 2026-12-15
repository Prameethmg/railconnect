export const parcelModes = ['door-door', 'door-station', 'station-door', 'station-station'] as const
export const parcelCategories = ['documents', 'clothing', 'household', 'other'] as const
export type ParcelMode = typeof parcelModes[number]
export type ParcelLanguage = 'en' | 'hi' | 'kn'
export const hasPickup = (mode: ParcelMode) => mode.startsWith('door-')
export const hasDelivery = (mode: ParcelMode) => mode.endsWith('-door')
export interface ParcelQuote {
  mode: ParcelMode
  rail: number
  pickup: number
  delivery: number
  packaging: number
  total: number
  days: number
}
export interface ParcelView {
  id: string
  language: ParcelLanguage
  sourceId: string
  destinationId: string
  quote: ParcelQuote
  paymentStatus: 'pending' | 'failed' | 'cancelled' | 'succeeded'
  receiptId: string | null
  logistics: { pickup: string | null; delivery: string | null } | null
  stages: string[]
  events: { stage: string; occurredAt: string }[]
}
