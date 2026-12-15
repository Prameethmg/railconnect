import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { database } from '../db/database.js'
import {
  StationQrConfigurationError,
  createStationQrLink,
  stationQrConfig,
} from '../config/stationQr.js'
import {
  findStation,
  listSupportedDestinationRoutes,
} from '../repositories/railwayRepository.js'
import type { Station } from '../../src/types/booking.js'
import type {
  StationQrBatch,
  StationQrTokenMetadata,
  StationQrValidation,
} from '../../src/types/stationQr.js'

interface StationQrTokenRow {
  id: string
  sourceId: string
  destinationId: string
  destinationName: string
  destinationShortName: string
  createdAt: string
  expiresAt: string
  status: 'active' | 'expired' | 'revoked'
}

interface StationQrValidationRow {
  id: string
  sourceId: string
  sourceName: string
  sourceShortName: string
  destinationId: string
  destinationName: string
  destinationShortName: string
  expiresAt: string
  status: 'active' | 'expired' | 'revoked'
}

export class StationQrServiceError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message)
    this.name = 'StationQrServiceError'
  }
}

const insertQrToken = database.prepare(`
  INSERT INTO station_qr_tokens (
    id, token_hash, source_station_code, destination_station_code,
    created_at, expires_at, status, station_only
  ) VALUES (?, ?, ?, ?, ?, ?, 'active', 1)
`)

const signingKey = process.env.STATION_QR_KEY ?? randomBytes(32)
const currentStationQr = database.prepare<[string, string], {
  id: string; createdAt: string; expiresAt: string; tokenHash: string
}>(`
  SELECT id, created_at AS createdAt, expires_at AS expiresAt, token_hash AS tokenHash
  FROM station_qr_tokens
  WHERE source_station_code = ? AND expires_at > ? AND status = 'active' AND station_only = 1
  LIMIT 1
`)

function stationToken(id: string) {
  return createHmac('sha256', signingKey).update(id).digest('base64url')
}

const expireElapsedQrTokens = database.prepare(`
  UPDATE station_qr_tokens
  SET status = 'expired'
  WHERE status = 'active' AND expires_at <= ?
`)

const listCurrentQrTokenMetadata = database.prepare<[string, string, string], StationQrTokenRow>(`
  SELECT
    token.id,
    token.source_station_code AS sourceId,
    token.destination_station_code AS destinationId,
    destination.name AS destinationName,
    destination.short_name AS destinationShortName,
    token.created_at AS createdAt,
    token.expires_at AS expiresAt,
    token.status
  FROM station_qr_tokens AS token
  JOIN stations AS destination ON destination.id = token.destination_station_code
  WHERE token.source_station_code = ?
    AND token.status = 'active'
    AND token.expires_at > ?
    AND token.id = (
      SELECT latest.id
      FROM station_qr_tokens AS latest
      WHERE latest.source_station_code = token.source_station_code
        AND latest.destination_station_code = token.destination_station_code
        AND latest.status = 'active'
        AND latest.expires_at > ?
      ORDER BY latest.created_at DESC, latest.id DESC
      LIMIT 1
    )
  ORDER BY destination.name
`)

const findQrToken = database.prepare<[string], StationQrValidationRow>(`
  SELECT
    token.id,
    token.source_station_code AS sourceId,
    source.name AS sourceName,
    source.short_name AS sourceShortName,
    token.destination_station_code AS destinationId,
    destination.name AS destinationName,
    destination.short_name AS destinationShortName,
    token.expires_at AS expiresAt,
    token.status
  FROM station_qr_tokens AS token
  JOIN stations AS source ON source.id = token.source_station_code
  JOIN stations AS destination ON destination.id = token.destination_station_code
  WHERE token.token_hash = ?
`)

const expireQrToken = database.prepare(`
  UPDATE station_qr_tokens
  SET status = 'expired'
  WHERE id = ? AND status = 'active'
`)

function stationFromRow(id: string, name: string, shortName: string): Station {
  return { id, name, shortName }
}

function normalizeStationCode(value: string) {
  const code = value.trim().toUpperCase()
  if (!/^[A-Z0-9]{2,5}$/.test(code)) {
    throw new StationQrServiceError('Provide a valid station code.', 400)
  }
  return code
}

function getTokenHash(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) {
    throw new StationQrServiceError('This station QR token is invalid.', 404)
  }
  return createHash('sha256').update(value).digest('hex')
}

export function generateStationQrTokens(stationCode: string): StationQrBatch {
  const sourceId = normalizeStationCode(stationCode)
  const station = findStation(sourceId)
  if (!station) throw new StationQrServiceError(`Station ${sourceId} was not found.`, 404)

  const destinations = listSupportedDestinationRoutes(sourceId)
  if (destinations.length === 0) {
    throw new StationQrServiceError(`No eligible routes are configured for station ${sourceId}.`, 404)
  }

  const now = new Date().toISOString()
  const qrCode = database.transaction(() => {
    expireElapsedQrTokens.run(now)
    const active = currentStationQr.get(sourceId, now)
    const id = active?.id ?? randomUUID()
    const token = stationToken(id)
    const tokenHash = getTokenHash(token)
    if (active && active.tokenHash !== tokenHash) {
      throw new StationQrServiceError('QR key changed. Wait for the current code to expire.', 503)
    }
    const createdAt = active?.createdAt ?? now
    const expiresAt = active?.expiresAt ?? new Date(Date.parse(now) + stationQrConfig.tokenTtlSeconds * 1000).toISOString()
    const destination = destinations[0].destination
    try {
      const bookingUrl = createStationQrLink(token)
      if (!active) insertQrToken.run(id, tokenHash, sourceId, destination.id, createdAt, expiresAt)
      return {
        id,
        token,
        sourceId,
        destination,
        createdAt,
        expiresAt,
        bookingUrl,
      }
    } catch (error) {
      if (error instanceof StationQrConfigurationError) {
        throw new StationQrServiceError(error.message, 503)
      }
      throw error
    }
  }).immediate()

  return {
    station,
    qrCodes: [qrCode],
    createdAt: qrCode.createdAt,
    expiresAt: qrCode.expiresAt,
    refreshIntervalSeconds: stationQrConfig.tokenTtlSeconds,
    linkMode: stationQrConfig.linkMode,
  }
}

export function getStationQrTokenMetadata(stationCode: string): {
  station: Station
  tokens: StationQrTokenMetadata[]
} {
  const sourceId = normalizeStationCode(stationCode)
  const station = findStation(sourceId)
  if (!station) throw new StationQrServiceError(`Station ${sourceId} was not found.`, 404)
  const now = new Date().toISOString()
  const tokens = listCurrentQrTokenMetadata.all(sourceId, now, now).map((token) => ({
    id: token.id,
    sourceId: token.sourceId,
    destination: stationFromRow(
      token.destinationId,
      token.destinationName,
      token.destinationShortName,
    ),
    createdAt: token.createdAt,
    expiresAt: token.expiresAt,
    status: token.status,
  }))
  return { station, tokens }
}

export function validateStationQrToken(value: unknown): StationQrValidation {
  const tokenHash = getTokenHash(value)
  const token = findQrToken.get(tokenHash)
  if (!token) throw new StationQrServiceError('This station QR token is unknown or invalid.', 404)
  if (token.status !== 'active' || token.expiresAt <= new Date().toISOString()) {
    if (token.status === 'active') expireQrToken.run(token.id)
    throw new StationQrServiceError('This station QR token has expired.', 410)
  }

  return {
    source: stationFromRow(token.sourceId, token.sourceName, token.sourceShortName),
    destinations: listSupportedDestinationRoutes(token.sourceId).map(({ destination }) => destination),
    destination: stationFromRow(
      token.destinationId,
      token.destinationName,
      token.destinationShortName,
    ),
    expiresAt: token.expiresAt,
  }
}
