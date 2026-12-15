import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import type { ParcelMode, ParcelQuote, ParcelView } from '../src/types/parcel.js'

process.env.DATABASE_PATH = ':memory:'
process.env.PORT = '0'
process.env.NODE_ENV = 'development'
process.env.RUN_WHATSAPP = 'false'
process.env.PAYMENT_PROVIDER = 'mock'
process.env.ADMIN_KEY = randomBytes(32).toString('base64url')
process.env.WHATSAPP_PARCEL_KEY = randomBytes(32).toString('base64url')

test('isolated parcel HTTP workflow, modes and authorization', async () => {
  const { server } = await import('../server/index.js')
  if (!server.listening) await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const base = `http://127.0.0.1:${address.port}/api`
  async function request(path: string, body?: object, token?: string) {
    const res = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: res.status, cache: res.headers.get('cache-control'), body: await res.json() }
  }
  try {
    const { body: stations } = await request('/stations')
    const input = {
      sourceId: stations[0].id, destinationId: stations[1].id, quantity: 2,
      weight: 2, length: 25, width: 20, height: 10, packaging: true,
      senderName: 'Private Sender', senderPhone: '12025550101', receiverName: 'Private Receiver',
      receiverPhone: '12025550102', pickupAddress: 'Private pickup address',
      deliveryAddress: 'Private delivery address', category: 'clothing', declared: true,
      contents: 'Two shirts', language: 'en',
    }
    const quotes = await request('/parcels/quotes', input)
    assert.equal(quotes.status, 200)
    assert.equal(quotes.body.length, 4)
    assert.equal((await request('/parcels/quotes', { ...input, weight: -1 })).status, 400)
    assert.equal((await request('/parcels/quotes', { ...input, destinationId: input.sourceId })).status, 400)
    assert.equal((await request('/parcels', { ...input, mode: 'door-door', pickupAddress: '' })).status, 400)
    assert.equal((await request('/parcels', { ...input, mode: 'door-door', declared: false })).status, 400)
    const prefix = '/integrations/whatsapp/parcels'
    const integrationKey = process.env.WHATSAPP_PARCEL_KEY
    const recipient = '12025550103'
    assert.equal((await request(prefix + '/sessions', { recipient, language: 'kn' }, process.env.ADMIN_KEY)).status, 401)
    const session = await request(prefix + '/sessions', { recipient, language: 'kn' }, integrationKey)
    assert.equal(session.status, 201)
    assert.match(session.body.bookingPath, /^\/parcel#wa=[\w-]{43}$/)
    assert.equal((await request('/parcels/resolve-session', {}, session.body.sessionToken)).body.language, 'kn')
    for (const quote of quotes.body as ParcelQuote[]) {
      const mode: ParcelMode = quote.mode
      const linked = mode === 'door-door'
      const created = await request('/parcels', { ...input, mode, ...(linked ? { sessionToken: session.body.sessionToken } : {}) })
      assert.equal(created.status, 201)
      assert.equal(created.cache, 'no-store')
      const parcel: ParcelView = created.body.parcel
      const key = created.body.accessToken
      const api = '/parcels/' + parcel.id
      assert.deepEqual(parcel.quote, quote)
      assert.equal(quote.total, quote.rail + quote.pickup + quote.delivery + quote.packaging)
      assert.equal(quote.packaging, 8000)
      assert.equal(parcel.language, linked ? 'kn' : 'en')
      assert.equal((await request(api)).status, 404)
      assert.equal((await request(api + '/mock-payment', { outcome: 'success' })).status, 404)
      assert.equal((await request(api + '/demo-advance', { expectedStage: 'confirmed' }, process.env.ADMIN_KEY)).status, 404)
      assert.equal((await request(prefix + '/confirm', { recipient, parcelId: parcel.id }, integrationKey)).status, 404)
      if (linked) assert.equal((await request('/parcels', { ...input, mode, sessionToken: session.body.sessionToken })).status, 401)
      for (const outcome of ['failed', 'cancelled']) {
        const unsuccessful = await request(api + '/mock-payment', { outcome }, key)
        assert.equal(unsuccessful.body.paymentStatus, outcome)
        assert.equal(unsuccessful.body.receiptId, null)
      }
      const [first, second] = await Promise.all([1, 2].map(() => request(api + '/mock-payment', { outcome: 'success' }, key)))
      const paid: ParcelView = first.body
      assert.match(paid.receiptId ?? '', /^PR-/)
      assert.equal(first.body.receiptId, second.body.receiptId)
      assert.deepEqual(paid.events.map(event => event.stage), ['confirmed'])
      assert.equal(paid.stages.includes('picked-up'), mode.startsWith('door-'))
      assert.equal(paid.stages.at(-1), mode.endsWith('-door') ? 'delivered' : 'collected')
      assert.equal((await request(api + '/demo-advance', { expectedStage: paid.stages[1] }, key)).status, 401)
      assert.equal((await request(api + '/demo-advance', { expectedStage: paid.stages.at(-1) }, process.env.ADMIN_KEY)).status, 409)
      for (const expectedStage of paid.stages.slice(1)) {
        const advanced = await request(api + '/demo-advance', { expectedStage }, process.env.ADMIN_KEY)
        assert.equal(advanced.status, 200)
        assert.equal(advanced.body.events.at(-1).stage, expectedStage)
      }
      const tracked = await request(api, undefined, key)
      assert.equal(tracked.body.events.length, paid.stages.length)
      assert.doesNotMatch(JSON.stringify(tracked.body), /Private|12025550101|Two shirts/)
      assert.equal((await request(prefix + '/track', { recipient: '12025550104', parcelId: parcel.id }, integrationKey)).status, 404)
      const confirmation = await request(prefix + '/confirm', { recipient, parcelId: parcel.id }, integrationKey)
      assert.equal(confirmation.status, linked ? 200 : 404)
      if (linked) {
        assert.equal(confirmation.body.receiptId, paid.receiptId)
        assert.equal((await request(prefix + '/confirm', { recipient, sessionId: session.body.sessionId }, integrationKey)).body.receiptId, paid.receiptId)
        const tracking = await request(prefix + '/track', { recipient, parcelId: parcel.id }, integrationKey)
        assert.equal(tracking.body.language, 'kn')
        assert.equal(tracking.body.events.at(-1).stage, 'delivered')
      }
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  }
})
