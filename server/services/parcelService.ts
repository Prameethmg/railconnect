import { createHash, randomBytes } from 'node:crypto'
import { database } from '../db/database.js'
import { listStations } from '../repositories/railwayRepository.js'
import { paymentConfig } from '../config/payments.js'
import { MockPaymentProvider } from './paymentProvider.js'
import { hasDelivery, hasPickup, parcelCategories, parcelModes, type ParcelLanguage, type ParcelMode, type ParcelQuote, type ParcelView } from '../../src/types/parcel.js'

export class ParcelError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

type Fields = Record<string, unknown>
type Row = {
  id: string; language: ParcelLanguage; source_id: string; destination_id: string;
  quote_json: string; receipt_id: string | null; payment_status: ParcelView['paymentStatus']
}
type Session = { session_id: string; recipient: string; language: ParcelLanguage }
const provider = new MockPaymentProvider()
const token = () => randomBytes(32).toString('base64url')
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const newId = (prefix: string) => prefix + randomBytes(12).toString('hex').toUpperCase()
const now = () => new Date().toISOString()
const missing = () => new ParcelError(404, 'Parcel not found.')

export function fields(value: unknown): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ParcelError(400, 'Invalid parcel details.')
  return value as Fields
}

function stringField(value: unknown, max: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new ParcelError(400, 'Invalid parcel details.')
  }
  return value.trim()
}

function numberField(value: unknown, min: number, max: number) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new ParcelError(400, 'Invalid parcel details.')
  }
  return value
}

function languageField(value: unknown): ParcelLanguage {
  if (value === 'en' || value === 'hi' || value === 'kn') return value
  throw new ParcelError(400, 'Unsupported language.')
}

function phone(value: unknown) {
  const result = stringField(value, 24)
  if (!/^\+?[0-9][0-9 ()-]*$/.test(result)) throw new ParcelError(400, 'Invalid phone number.')
  const digits = result.replace(/\D/g, '')
  if (digits.length < 8 || digits.length > 15) throw new ParcelError(400, 'Invalid phone number.')
  return digits
}

function dimensions(input: Fields) {
  const sourceId = stringField(input.sourceId, 12)
  const destinationId = stringField(input.destinationId, 12)
  const stations = listStations()
  if (sourceId === destinationId || !stations.some(s => s.id === sourceId) || !stations.some(s => s.id === destinationId)) {
    throw new ParcelError(400, 'Choose two different supported stations.')
  }
  const quantity = numberField(input.quantity, 1, 10)
  if (!Number.isInteger(quantity) || typeof input.packaging !== 'boolean') throw new ParcelError(400, 'Invalid parcel details.')
  const weight = numberField(input.weight, 0.1, 35)
  const length = numberField(input.length, 1, 150)
  const width = numberField(input.width, 1, 150)
  const height = numberField(input.height, 1, 150)
  return { sourceId, destinationId, quantity, weight, length, width, height, packaging: input.packaging }
}

export function quoteParcels(raw: unknown): ParcelQuote[] {
  const input = dimensions(fields(raw))
  const billedKg = Math.ceil(Math.max(input.weight, input.length * input.width * input.height / 5000) * input.quantity)
  const rail = 5000 + billedKg * 1200
  return parcelModes.map(mode => {
    const pickup = hasPickup(mode) ? 9000 : 0
    const delivery = hasDelivery(mode) ? 11000 : 0
    const packaging = input.packaging ? 4000 * input.quantity : 0
    return { mode, rail, pickup, delivery, packaging, total: rail + pickup + delivery + packaging, days: 2 + Number(!!pickup) + Number(!!delivery) }
  })
}

export function parcelStages(mode: ParcelMode) {
  return [
    'confirmed', ...(hasPickup(mode) ? ['pickup-scheduled', 'picked-up'] : []),
    'at-origin', 'accepted', 'dispatched', 'at-destination',
    ...(hasDelivery(mode) ? ['out-for-delivery', 'delivered'] : ['ready-for-collection', 'collected']),
  ]
}

function view(row: Row): ParcelView {
  const quote = JSON.parse(row.quote_json) as ParcelQuote
  const events = database.prepare<[string], { stage: string; occurredAt: string }>(
    'SELECT stage, occurred_at AS occurredAt FROM parcel_tracking_events WHERE parcel_id = ? ORDER BY sequence',
  ).all(row.id)
  return {
    id: row.id, language: row.language, sourceId: row.source_id, destinationId: row.destination_id,
    quote, paymentStatus: row.payment_status, receiptId: row.receipt_id, stages: parcelStages(quote.mode), events,
    logistics: row.receipt_id ? {
      pickup: hasPickup(quote.mode) ? 'DEMO-PICKUP' : null,
      delivery: hasDelivery(quote.mode) ? 'DEMO-DELIVERY' : null,
    } : null,
  }
}

export function createMessagingSession(raw: unknown) {
  const input = fields(raw)
  const language = languageField(input.language)
  const recipient = phone(input.recipient)
  const sessionToken = token()
  const sessionId = newId('PWS-')
  const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString()
  database.transaction(() => {
    database.prepare('DELETE FROM parcel_messaging_sessions WHERE expires_at <= ?').run(now())
    database.prepare('INSERT INTO parcel_messaging_sessions VALUES (?, ?, ?, ?, ?)').run(hash(sessionToken), sessionId, recipient, language, expiresAt)
  })()
  return { sessionId, sessionToken, expiresAt, language, bookingPath: '/parcel#wa=' + sessionToken }
}

function activeSession(value: unknown) {
  if (typeof value !== 'string' || !/^[\w-]{43}$/.test(value)) throw new ParcelError(401, 'Parcel session expired or invalid.')
  const session = database.prepare<[string, string], Session>(
    'SELECT session_id, recipient, language FROM parcel_messaging_sessions WHERE token_hash = ? AND expires_at > ?',
  ).get(hash(value), now())
  if (!session) throw new ParcelError(401, 'Parcel session expired or invalid.')
  return session
}

export function getParcelSession(secret: unknown) {
  return { language: activeSession(secret).language }
}

export function createParcel(raw: unknown) {
  const input = fields(raw)
  const item = dimensions(input)
  const quote = quoteParcels(input).find(option => option.mode === input.mode)
  if (!quote || !parcelCategories.some(category => category === input.category) || input.declared !== true) {
    throw new ParcelError(400, 'Complete the parcel declaration.')
  }
  const details = {
    ...item, category: input.category, contents: stringField(input.contents, 240),
    sender: { name: stringField(input.senderName, 100), phone: phone(input.senderPhone) },
    receiver: { name: stringField(input.receiverName, 100), phone: phone(input.receiverPhone) },
    pickupAddress: hasPickup(quote.mode) ? stringField(input.pickupAddress, 300) : null,
    deliveryAddress: hasDelivery(quote.mode) ? stringField(input.deliveryAddress, 300) : null,
  }
  const id = newId('PCL-')
  const accessToken = token()
  return database.transaction(() => {
    const handoff = input.sessionToken === undefined ? null : activeSession(input.sessionToken)
    const language = handoff?.language ?? languageField(input.language)
    database.prepare(`INSERT INTO parcel_bookings
      (id,access_hash,messaging_recipient,messaging_session_id,language,source_id,destination_id,mode,details_json,quote_json,payment_status,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,'pending',?)`).run(id, hash(accessToken), handoff?.recipient ?? null, handoff?.session_id ?? null, language,
      item.sourceId, item.destinationId, quote.mode, JSON.stringify(details), JSON.stringify(quote), now())
    if (handoff) database.prepare('DELETE FROM parcel_messaging_sessions WHERE token_hash = ?').run(hash(String(input.sessionToken)))
    return { accessToken, parcel: getParcel(id, accessToken) }
  })()
}

function authorized(id: unknown, secret: unknown) {
  if (typeof id !== 'string' || !/^PCL-[A-F0-9]{24}$/.test(id) || typeof secret !== 'string' || !/^[\w-]{43}$/.test(secret)) throw missing()
  const row = database.prepare<[string, string], Row>('SELECT * FROM parcel_bookings WHERE id = ? AND access_hash = ?').get(id, hash(secret))
  if (!row) throw missing()
  return row
}

export function getParcel(id: unknown, secret: unknown) { return view(authorized(id, secret)) }

function ensureMock() {
  if (!paymentConfig.demoActionsEnabled) throw new ParcelError(403, 'Parcel demonstration controls are disabled.')
}

export async function payParcel(id: unknown, secret: unknown, raw: unknown) {
  ensureMock()
  const outcome = fields(raw).outcome
  if (outcome !== 'success' && outcome !== 'failed' && outcome !== 'cancelled') throw new ParcelError(400, 'Invalid mock payment outcome.')
  const parcel = getParcel(id, secret)
  if (parcel.receiptId) return parcel
  const { providerOrderId } = await provider.createPaymentOrder(parcel.id, parcel.quote.total)
  const event = provider.createSimulatedResult(parcel.id, providerOrderId, outcome)
  const result = outcome === 'success' ? await provider.processVerifiedPaymentResult(event) : await provider.handleFailedOrCancelledPayment(event)
  return database.transaction(() => {
    const latest = authorized(id, secret)
    if (latest.receipt_id) return view(latest)
    const receiptId = result.outcome === 'succeeded' ? newId('PR-') : null
    database.prepare('UPDATE parcel_bookings SET payment_status = ?, receipt_id = ? WHERE id = ?').run(result.outcome, receiptId, latest.id)
    if (receiptId) database.prepare('INSERT INTO parcel_tracking_events VALUES (?, 0, ?, ?)').run(latest.id, 'confirmed', now())
    return getParcel(id, secret)
  })()
}

export function advanceParcel(id: unknown, raw: unknown) {
  ensureMock()
  const stage = fields(raw).expectedStage
  if (typeof id !== 'string' || !/^PCL-[A-F0-9]{24}$/.test(id)) throw missing()
  return database.transaction(() => {
    const row = database.prepare<[string], Row>('SELECT * FROM parcel_bookings WHERE id = ? AND receipt_id IS NOT NULL').get(id)
    if (!row) throw missing()
    const parcel = view(row)
    const next = parcel.stages[parcel.events.length]
    if (!next || stage !== next) throw new ParcelError(409, 'Parcel stage changed or tracking is complete.')
    database.prepare('INSERT INTO parcel_tracking_events VALUES (?, ?, ?, ?)').run(id, parcel.events.length, next, now())
    return view(row)
  })()
}

export function lookupMessagingParcel(raw: unknown) {
  const input = fields(raw)
  const reference = stringField(input.parcelId ?? input.sessionId, 28)
  const bySession = input.parcelId === undefined
  if (!(bySession ? /^PWS-[A-F0-9]{24}$/ : /^PCL-[A-F0-9]{24}$/).test(reference) ||
    (input.parcelId !== undefined && input.sessionId !== undefined)) throw missing()
  const row = database.prepare<[string, string], Row>(
    bySession
      ? 'SELECT * FROM parcel_bookings WHERE messaging_session_id = ? AND messaging_recipient = ? AND receipt_id IS NOT NULL'
      : 'SELECT * FROM parcel_bookings WHERE id = ? AND messaging_recipient = ? AND receipt_id IS NOT NULL',
  ).get(reference, phone(input.recipient))
  if (!row) throw missing()
  return view(row)
}
