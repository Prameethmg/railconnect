import type { Station } from './booking.js'

export type StationQrLinkMode = 'direct' | 'arattai'
export type StationQrTokenStatus = 'active' | 'expired' | 'revoked'

export interface StationQrCode {
  id: string
  token: string
  sourceId: string
  destination: Station
  createdAt: string
  expiresAt: string
  bookingUrl: string
}

export interface StationQrTokenMetadata {
  id: string
  sourceId: string
  destination: Station
  createdAt: string
  expiresAt: string
  status: StationQrTokenStatus
}

export interface StationQrBatch {
  station: Station
  qrCodes: StationQrCode[]
  createdAt: string
  expiresAt: string
  refreshIntervalSeconds: number
  linkMode: StationQrLinkMode
}

export interface StationQrValidation {
  destinations: Station[]
  source: Station
  destination: Station
  expiresAt: string
}
