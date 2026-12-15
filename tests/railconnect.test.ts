import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { once } from 'node:events'

process.env.DATABASE_PATH = ':memory:'
process.env.NODE_ENV = 'development'
process.env.PAYMENT_PROVIDER = 'mock'
process.env.RAIL_GEOMETRY_MODE = 'zones'

const { database } = await import('../server/db/database.js')
const { seedDemoData } = await import('../server/db/seedDemo.js')
const { createBookingIntent } = await import('../server/services/bookingService.js')
const { createFareQuote } = await import('../server/services/bookingService.js')
const {
  createPaymentOrder,
  simulateMockPaymentAction,
} = await import('../server/services/paymentService.js')
const {
  IntegrationServiceError,
  acknowledgeTicketNotification,
  claimPendingTicketNotifications,
  createArattaiBookingSession,
  createStationQrBookingSession,
  createLocationBookingSession,
} = await import('../server/services/integrationService.js')
const {
  clearRailwayGeometryCacheForTests,
  railGeometryCellKeyForTests,
  setRailwayGeometryForTests,
} = await import('../server/services/railGeometryService.js')
const {
  getAuthorizedTicket,
  getTicketForNotification,
  verifyTicketForInspector,
} = await import('../server/services/ticketService.js')
const {
  StationQrServiceError,
  generateStationQrTokens,
  validateStationQrToken,
} = await import('../server/services/stationQrService.js')

seedDemoData()
after(() => database.close())

const bookingRequest = {
  sourceId: 'SBC',
  destinationId: 'MYS',
  journeyDate: '2026-12-11',
  adultCount: 1,
  childCount: 1,
}

process.env.BOOKING_ZONES_JSON = JSON.stringify({
  allowed: [{ latitude: 13, longitude: 77, radiusMeters: 2000 }],
  restricted: [{ latitude: 13, longitude: 77, radiusMeters: 100 }],
})

function demoFix() {
  return { latitude: 13.009, longitude: 77, accuracy: 10, timestamp: Date.now() }
}

async function locationToken() {
  return (await createLocationBookingSession(demoFix())).sessionToken
}

test('location eligibility rejects missing configuration, restricted areas and invalid fixes', async () => {
  const config = process.env.BOOKING_ZONES_JSON!
  delete process.env.BOOKING_ZONES_JSON
  try {
    await assert.rejects(() => createLocationBookingSession(demoFix()), { statusCode: 503 })
  } finally {
    process.env.BOOKING_ZONES_JSON = config
  }
  await assert.rejects(() => createLocationBookingSession({ ...demoFix(), latitude: 13 }), { statusCode: 403 })
  await assert.rejects(() => createLocationBookingSession({ ...demoFix(), latitude: 14 }), { statusCode: 403 })
  await assert.rejects(() => createLocationBookingSession({ ...demoFix(), accuracy: 200 }), { statusCode: 400 })
  await assert.rejects(() => createLocationBookingSession({ ...demoFix(), timestamp: 0 }), { statusCode: 400 })
  assert.throws(() => createBookingIntent(bookingRequest), { statusCode: 401 })
})

test('local railway geometry rejects nearby tracks across cells and fails closed outside incomplete coverage', async () => {
  const previousMode = process.env.RAIL_GEOMETRY_MODE
  const nearbyPoint = { latitude: 13.009, longitude: 77, accuracy: 10, timestamp: Date.now() }
  const adjacentCellTrack = [13.0201, 77, 13.021, 77] as [number, number, number, number]
  const farTrack = [13.05, 77, 13.06, 77] as [number, number, number, number]
  const fixture = (complete = true) => ({
    schemaVersion: 1 as const,
    generatedAt: '2026-12-14T00:00:00.000Z',
    cellSizeDegrees: 0.02,
    source: {
      name: 'OpenStreetMap data via Geofabrik',
      attribution: '© OpenStreetMap contributors',
      license: 'ODbL-1.0',
      extracts: [{ url: 'https://download.geofabrik.de/example.osm.pbf', sha256: 'a'.repeat(64) }],
    },
    coverage: [{
      id: 'test-coverage',
      bounds: { south: 12.8, west: 76.8, north: 13.2, east: 77.2 },
      paddingMeters: 1_000,
      complete,
      sourceExtract: 'test',
    }],
    cells: {
      [railGeometryCellKeyForTests({ latitude: 13.05, longitude: 77 }, 0.02)]: [farTrack],
    },
  })
  process.env.RAIL_GEOMETRY_MODE = 'local'
  try {
    clearRailwayGeometryCacheForTests()
    setRailwayGeometryForTests(fixture())
    await createLocationBookingSession(nearbyPoint)

    clearRailwayGeometryCacheForTests()
    const acrossBoundary = fixture()
    acrossBoundary.cells[railGeometryCellKeyForTests({ latitude: 13.0201, longitude: 77 }, 0.02)] = [adjacentCellTrack]
    setRailwayGeometryForTests(acrossBoundary)
    await assert.rejects(
      () => createLocationBookingSession({ latitude: 13.0199, longitude: 77, accuracy: 10, timestamp: Date.now() }),
      { statusCode: 403 },
    )

    clearRailwayGeometryCacheForTests()
    setRailwayGeometryForTests(fixture(false))
    await assert.rejects(() => createLocationBookingSession(nearbyPoint), { statusCode: 503 })

    clearRailwayGeometryCacheForTests()
    setRailwayGeometryForTests(fixture())
    await assert.rejects(
      () => createLocationBookingSession({ latitude: 14, longitude: 77, accuracy: 10, timestamp: Date.now() }),
      { statusCode: 503 },
    )
  } finally {
    process.env.RAIL_GEOMETRY_MODE = previousMode
    clearRailwayGeometryCacheForTests()
  }
})

test('unreserved fare quotes do not require train selection and validate passengers', () => {
  const quote = createFareQuote(bookingRequest)
  assert.equal(quote.totalFarePaise, 2900)
  assert.equal(Number.isInteger(quote.totalFarePaise), true)
  assert.equal(createFareQuote({ ...bookingRequest, sourceId: 'MYS', destinationId: 'SBC' }).trainId.length > 0, true)
  assert.throws(
    () => createFareQuote({ ...bookingRequest, destinationId: 'SBC' }),
    { name: 'BookingServiceError', statusCode: 400 },
  )
  assert.throws(
    () => createFareQuote({ ...bookingRequest, destinationId: 'ZZZ' }),
    { name: 'BookingServiceError', statusCode: 404 },
  )
  assert.throws(
    () => createFareQuote({ ...bookingRequest, adultCount: 6, childCount: 1 }),
    { name: 'BookingServiceError', statusCode: 400 },
  )
})

test('station QR tokens resolve the database route and reject invalid or expired tokens', () => {
  const batch = generateStationQrTokens('SBC')
  assert.equal(batch.qrCodes.length, 1)
  const token = batch.qrCodes[0]
  assert.ok(token)
  assert.equal(generateStationQrTokens('SBC').qrCodes[0].token, token.token)
  assert.equal(Date.parse(batch.expiresAt) - Date.parse(batch.createdAt), 120_000)
  const scanned = validateStationQrToken(token.token)
  assert.equal(scanned.source.id, 'SBC')
  assert.ok(scanned.destinations.some((destination) => destination.id === 'MYS'))
  assert.throws(
    () => validateStationQrToken('A'.repeat(43)),
    (error: unknown) => error instanceof StationQrServiceError && error.statusCode === 404,
  )
  database.prepare('UPDATE station_qr_tokens SET expires_at = ? WHERE id = ?')
    .run(new Date(Date.now() - 1000).toISOString(), token.id)
  assert.throws(
    () => validateStationQrToken(token.token),
    (error: unknown) => error instanceof StationQrServiceError && error.statusCode === 410,
  )
  assert.equal(
    database.prepare('SELECT status FROM station_qr_tokens WHERE id = ?').get(token.id)?.status,
    'expired',
  )
})

test('a scanned station QR locks the source, supports multiple destinations and issues a paid ticket', async () => {
  const batch = generateStationQrTokens('SBC')
  const token = batch.qrCodes[0]
  assert.ok(token)
  const session = createStationQrBookingSession(token.token)
  assert.ok(Date.parse(session.expiresAt) - Date.now() > 599_000)
  const otherDestination = session.destinations.find(({ id }) => id !== 'MYS')
  assert.ok(otherDestination)
  const otherSession = createStationQrBookingSession(token.token)
  assert.equal(createBookingIntent({ ...bookingRequest, destinationId: otherDestination.id }, otherSession.sessionToken).destinationId, otherDestination.id)
  const booking = createBookingIntent(bookingRequest, session.sessionToken)
  assert.equal(booking.sourceId, 'SBC')
  assert.equal(booking.destinationId, 'MYS')
  const payment = await createPaymentOrder(booking.bookingId, session.sessionToken)
  assert.ok((await simulateMockPaymentAction(payment.paymentId, session.sessionToken, 'success')).ticketId)
  assert.throws(
    () => createBookingIntent({ ...bookingRequest, sourceId: 'MYS', destinationId: 'SBC' }, session.sessionToken),
    { name: 'BookingServiceError', statusCode: 403 },
  )
})

test('mock payment creates one ticket and rejects unauthorized ticket access', async () => {
  const booking = createBookingIntent(bookingRequest, await locationToken())
  const payment = await createPaymentOrder(booking.bookingId, booking.sessionToken)
  const pending = await simulateMockPaymentAction(payment.paymentId, booking.sessionToken, 'pending')
  assert.equal(pending.ticketId, null)
  const success = await simulateMockPaymentAction(payment.paymentId, booking.sessionToken, 'success')
  const duplicate = await simulateMockPaymentAction(payment.paymentId, booking.sessionToken, 'success')
  assert.ok(success.ticketId)
  assert.equal(duplicate.ticketId, success.ticketId)
  assert.equal(getAuthorizedTicket(success.ticketId, 'A'.repeat(43))?.ticketId, undefined)
  assert.equal(getAuthorizedTicket(success.ticketId, booking.sessionToken)?.ticketId, success.ticketId)
  assert.equal(
    database.prepare('SELECT COUNT(*) AS count FROM tickets WHERE booking_id = ?')
      .get(booking.bookingId)?.count,
    1,
  )
  assert.equal(verifyTicketForInspector(`DEMO-${success.ticketId}`)?.ticketId, success.ticketId)
  assert.equal(verifyTicketForInspector('DEMO-TKT-00000000000000000000'), undefined)
})

test('failed and cancelled mock payment outcomes do not issue tickets', async () => {
  for (const outcome of ['failed', 'cancelled'] as const) {
    const booking = createBookingIntent(bookingRequest, await locationToken())
    const payment = await createPaymentOrder(booking.bookingId, booking.sessionToken)
    const result = await simulateMockPaymentAction(payment.paymentId, booking.sessionToken, outcome)
    assert.equal(result.status, outcome)
    assert.equal(result.ticketId, null)
    assert.equal(
      database.prepare('SELECT COUNT(*) AS count FROM tickets WHERE booking_id = ?')
        .get(booking.bookingId)?.count,
      0,
    )
  }
})

test('checkout edits are blocked once a payment order exists', async () => {
  const booking = createBookingIntent(bookingRequest, await locationToken())
  await createPaymentOrder(booking.bookingId, booking.sessionToken)
  const { updateBookingIntent } = await import('../server/services/bookingService.js')
  assert.throws(
    () => updateBookingIntent(
      booking.bookingId,
      { ...bookingRequest, adultCount: 2 },
      booking.sessionToken,
    ),
    (error: unknown) => error instanceof Error && 'statusCode' in error && error.statusCode === 409,
  )
})

test('checkout updates an unpaid booking and recalculates its fare', async () => {
  const { updateBookingIntent } = await import('../server/services/bookingService.js')
  const booking = createBookingIntent(bookingRequest, await locationToken())
  const updated = updateBookingIntent(
    booking.bookingId,
    { ...bookingRequest, adultCount: 2 },
    booking.sessionToken,
  )
  assert.equal(updated.adultCount, 2)
  assert.equal(updated.totalFarePaise, 4700)
})

test('Arattai claims include ticket details and lease-protected image access', async () => {
  const batch = generateStationQrTokens('SBC')
  const token = batch.qrCodes[0]
  assert.ok(token)
  const session = createArattaiBookingSession(token.token, 'test-verified-arattai-user')
  const booking = createBookingIntent(bookingRequest, session.sessionToken)
  const payment = await createPaymentOrder(booking.bookingId, session.sessionToken)
  const result = await simulateMockPaymentAction(payment.paymentId, session.sessionToken, 'success')
  assert.ok(result.ticketId)

  const claims = claimPendingTicketNotifications(10)
  const notification = claims.find((item) => item.payload &&
    typeof item.payload === 'object' &&
    'bookingReference' in item.payload &&
    item.payload.bookingReference === booking.bookingId)
  assert.ok(notification)
  assert.equal(notification.ticket.totalFarePaise, 2900)
  assert.equal(notification.ticket.ticketId, result.ticketId)
  assert.equal(
    getTicketForNotification(notification.outboxId, 'A'.repeat(43)),
    undefined,
  )
  const documentTicket = getTicketForNotification(notification.outboxId, notification.leaseToken)
  assert.equal(documentTicket?.ticketId, result.ticketId)

  assert.throws(
    () => acknowledgeTicketNotification(
      notification.outboxId,
      'A'.repeat(43),
      'delivered',
      undefined,
    ),
    (error: unknown) => error instanceof IntegrationServiceError && error.statusCode === 409,
  )
  assert.equal(
    acknowledgeTicketNotification(notification.outboxId, notification.leaseToken, 'delivered', null).status,
    'delivered',
  )
  assert.equal(
    acknowledgeTicketNotification(notification.outboxId, notification.leaseToken, 'delivered', null).status,
    'delivered',
  )
  assert.equal(
    getTicketForNotification(notification.outboxId, notification.leaseToken),
    undefined,
  )
})


test('all train categories quote, persist, and use the correct authoritative payment fare', async () => {
  const { getDemoDashboard } = await import('../server/services/dashboardService.js')
  const expected = { 'Passenger/MEMU': 2900, 'Mail/Express': 5300, 'Superfast': 7750 } as const
  for (const [trainCategory, fare] of Object.entries(expected)) {
    const request = { ...bookingRequest, trainCategory }
    const quote = createFareQuote(request)
    assert.equal(quote.trainCategory, trainCategory)
    assert.equal(quote.totalFarePaise, fare)
    const reverse = createFareQuote({ ...request, sourceId: 'MYS', destinationId: 'SBC' })
    assert.equal(reverse.trainCategory, trainCategory)
    const booking = createBookingIntent(request, await locationToken())
    assert.equal(booking.trainCategory, trainCategory)
    const order = await createPaymentOrder(booking.bookingId, booking.sessionToken)
    assert.equal(order.amountPaise, fare)
    const result = await simulateMockPaymentAction(order.paymentId, booking.sessionToken, 'success')
    assert.ok(result.ticketId)
    assert.equal(verifyTicketForInspector(`DEMO-${result.ticketId}`)?.trainCategory, trainCategory)
    assert.ok(getDemoDashboard().categories.some(row => row.category === trainCategory && row.tickets > 0))
  }
  assert.throws(() => createFareQuote({ ...bookingRequest, trainCategory: 'Fast' }), { statusCode: 400 })
})

test('loopback HTTP enforces staff keys and booking authorization', async () => {
  process.env.PORT = '0'
  process.env.STATION_QR_KEY = 'station-test-key-'.repeat(3)
  process.env.INSPECTOR_KEY = 'inspector-test-key-'.repeat(3)
  process.env.ADMIN_KEY = 'admin-test-key-'.repeat(3)
  const { server } = await import('../server/index.js')
  try {
    if (!server.listening) await once(server, 'listening')
    const address = server.address()
    assert.ok(address && typeof address === 'object')
    const base = `http://127.0.0.1:${address.port}`
    const request = (path: string, body?: object, key?: string) => fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(body && { 'Content-Type': 'application/json' }),
        ...(key && { Authorization: `Bearer ${key}` }),
      },
      body: body && JSON.stringify(body),
    })
    const stationEndpoint = '/api/stations/SBC/qr-tokens/rotate'
    assert.equal((await request(stationEndpoint, {})).status, 401)
    assert.equal((await request('/api/admin/dashboard', undefined, process.env.INSPECTOR_KEY)).status, 401)
    assert.equal((await request('/api/admin/dashboard', undefined, process.env.ADMIN_KEY)).status, 200)
    assert.equal((await request('/api/inspector/verify', { qrIdentifier: 'invalid' })).status, 401)
    assert.equal((await request('/api/inspector/verify', { qrIdentifier: 'invalid' }, process.env.INSPECTOR_KEY)).status, 404)
    assert.equal((await request('/api/bookings', bookingRequest)).status, 401)
    const rotated = await request(stationEndpoint, {}, process.env.STATION_QR_KEY)
    assert.equal(rotated.status, 200)
    const { qrCodes } = await rotated.json()
    const responses = await Promise.all([
      request('/api/station-qr/booking-sessions', { token: qrCodes[0].token }),
      request('/api/location/booking-sessions', demoFix()),
    ])
    for (const response of responses) {
      assert.equal(response.status, 201)
      const { sessionToken } = await response.json()
      const booking = await request('/api/bookings', bookingRequest, sessionToken)
      assert.equal(booking.status, 201)
      const { bookingId } = await booking.json()
      const orderPath = `/api/bookings/${bookingId}/payment-orders`
      assert.equal((await request(orderPath, {})).status, 401)
      const order = await request(orderPath, {}, sessionToken)
      assert.equal(order.status, 201)
      const { paymentId } = await order.json()
      const paid = await request(`/api/payments/${paymentId}/mock-action`, { outcome: 'success' }, sessionToken)
      assert.equal(paid.status, 200)
      assert.ok((await paid.json()).ticketId)
      database.prepare('UPDATE booking_sessions SET expires_at = ? WHERE booking_id = ?')
        .run(new Date(Date.now() - 1).toISOString(), bookingId)
      assert.ok([401, 404].includes((await request(orderPath, {}, sessionToken)).status))
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
