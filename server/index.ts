import 'dotenv/config'
import { spawn } from 'node:child_process'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createElement } from 'react'
import express, { type ErrorRequestHandler, type RequestHandler } from 'express'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { QRCodeSVG } from 'qrcode.react'
import { renderToStaticMarkup } from 'react-dom/server'
import { databasePath, getDatabaseHealth } from './db/database.js'
import { seedDemoData } from './db/seedDemo.js'
import {
  BookingServiceError,
  createBookingIntent,
  createFareQuote,
  getBookingIntent,
  resolveBookingSession,
  updateBookingIntent,
} from './services/bookingService.js'
import {
  PaymentServiceError,
  createPaymentOrder,
  getPaymentStatus,
  simulateMockPaymentAction,
} from './services/paymentService.js'
import {
  getAuthorizedTicket,
  getTicketForNotification,
  verifyTicketForInspector,
} from './services/ticketService.js'
import { getDemoDashboard } from './services/dashboardService.js'
import { buildTicketSvg } from '../src/utils/ticketDocument.js'
import {
  IntegrationServiceError,
  acknowledgeTicketNotification,
  claimPendingTicketNotifications,
  createArattaiBookingSession,
  createStationQrBookingSession,
  createLocationBookingSession,
} from './services/integrationService.js'
import { requireArattaiIntegration } from './services/integrationAuth.js'
import { parcelRoutes } from './parcelRoutes.js'
import {
  StationQrServiceError,
  generateStationQrTokens,
  getStationQrTokenMetadata,
  validateStationQrToken,
} from './services/stationQrService.js'
import {
  findStation,
  listEligibleTrains,
  listStations,
} from './repositories/railwayRepository.js'

seedDemoData()

const app = express()
const port = Number(process.env.PORT ?? 4000)
const allowedOrigins = new Set(
  (process.env.CORS_ORIGIN ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
)

function getBearerSessionToken(authorization: string | undefined) {
  return authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1]
}

function requireStaff(setting: string): RequestHandler {
  return (request, response, next) => {
    response.setHeader('Cache-Control', 'no-store')
    const key = process.env[setting]
    const provided = request.get('authorization')?.match(/^Bearer (\S+)$/)?.[1]
    const digest = (value: string) => createHash('sha256').update(value).digest()
    if (!key || key.length < 32 || !provided || !timingSafeEqual(digest(key), digest(provided))) {
      response.status(401).json({ error: 'A valid staff access key is required.' })
      return
    }
    next()
  }
}

app.use((request, response, next) => {
  const origin = request.get('origin')
  if (origin && allowedOrigins.has(origin)) {
    response.setHeader('Access-Control-Allow-Origin', origin)
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS')
    response.setHeader(
      'Access-Control-Allow-Headers',
      'Authorization, Content-Type, X-Notification-Lease-Token',
    )
    response.setHeader('Access-Control-Max-Age', '600')
    response.setHeader('Vary', 'Origin')
  }
  if (request.method === 'OPTIONS') {
    response.status(204).end()
    return
  }
  next()
})

app.use((_request, response, next) => {
  response.setHeader('Referrer-Policy', 'no-referrer')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  next()
})
if (process.env.RUN_WHATSAPP === 'true') {
  for (const key of ['WA_TOKEN', 'WA_PHONE_ID', 'WA_VERIFY_TOKEN', 'WA_APP_SECRET']) {
    if (!process.env[key]?.trim()) throw new Error('Missing ' + key)
  }
  // The private parcel API and its child bot share a key for this process lifetime.
  process.env.WHATSAPP_PARCEL_KEY = process.env.WHATSAPP_PARCEL_KEY?.trim() || randomBytes(32).toString('hex')
  const bot = spawn('bun', ['src/server.ts'], {
    cwd: resolve('whatsapp'), stdio: 'inherit',
    env: {
      ...process.env, DATABASE_PATH: databasePath, PORT: '3101',
      RAILCONNECT_PARCEL_API_ORIGIN: `http://127.0.0.1:${port}`,
    },
  })
  bot.on('exit', () => {
    console.error('WhatsApp process stopped. Restarting the service is required.')
    process.exit(1)
  })
  process.on('exit', () => bot.kill())
  process.on('SIGTERM', () => process.exit(0))
  // Preserve the original request bytes for Meta's webhook signature.
  app.all('/webhook', express.raw({ type: '*/*', limit: '1mb' }), async (request, response) => {
    if (!['GET', 'POST'].includes(request.method)) return response.sendStatus(405)
    const upstream = await fetch('http://127.0.0.1:3101' + request.originalUrl, {
      method: request.method,
      headers: { 'x-hub-signature-256': request.get('x-hub-signature-256') ?? '' },
      body: request.method === 'POST' ? request.body : undefined,
      signal: AbortSignal.timeout(8000),
    })
    response.status(upstream.status).type('text/plain').send(await upstream.text())
  })
}
app.use(express.json({ limit: '16kb' }))
app.use('/api', parcelRoutes(requireStaff))

app.get('/api/health', (_request, response) => {
  response.json({
    status: 'ok',
    service: 'railconnect-api',
    database: getDatabaseHealth(),
  })
})

app.get('/api/stations', (_request, response) => {
  response.json(listStations())
})

app.get('/api/stations/:code', (request, response) => {
  const code = request.params.code.trim().toUpperCase()
  if (!/^[A-Z0-9]{2,5}$/.test(code)) {
    response.status(400).json({ error: 'Provide a valid station code.' })
    return
  }
  const station = findStation(code)
  if (!station) {
    response.status(404).json({ error: `Station ${code} was not found.` })
    return
  }
  response.json(station)
})

app.post('/api/stations/:code/qr-tokens/rotate', requireStaff('STATION_QR_KEY'), (request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  try {
    response.json(generateStationQrTokens(request.params.code))
  } catch (error) {
    if (error instanceof StationQrServiceError) {
      response.status(error.statusCode).json({ error: error.message })
      return
    }
    throw error
  }
})

app.get('/api/stations/:code/qr-tokens', requireStaff('STATION_QR_KEY'), (request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  try {
    response.json(getStationQrTokenMetadata(request.params.code))
  } catch (error) {
    if (error instanceof StationQrServiceError) {
      response.status(error.statusCode).json({ error: error.message })
      return
    }
    throw error
  }
})

app.post('/api/station-qr/validate', (request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  try {
    response.json(validateStationQrToken(request.body?.token))
  } catch (error) {
    if (error instanceof StationQrServiceError) {
      response.status(error.statusCode).json({ error: error.message })
      return
    }
    throw error
  }
})

app.post('/api/station-qr/booking-sessions', (request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  try {
    response.status(201).json(createStationQrBookingSession(request.body?.token))
  } catch (error) {
    if (error instanceof IntegrationServiceError) {
      response.status(error.statusCode).json({ error: error.message })
      return
    }
    throw error
  }
})

app.post('/api/location/booking-sessions', async (request, response, next) => {
  response.setHeader('Cache-Control', 'no-store')
  try {
    response.status(201).json(await createLocationBookingSession(request.body))
  } catch (error) {
    if (error instanceof IntegrationServiceError) {
      response.status(error.statusCode).json({ error: error.message, proximity: error.proximity })
      return
    }
    next(error)
  }
})

app.get('/api/trains', (request, response) => {
  const from = request.query.from ?? request.query.sourceId
  const to = request.query.to ?? request.query.destinationId
  if (typeof from !== 'string' || typeof to !== 'string') {
    response.status(400).json({ error: 'Provide both from and to station codes.' })
    return
  }
  const sourceId = from.trim().toUpperCase()
  const destinationId = to.trim().toUpperCase()
  if (!/^[A-Z0-9]{2,5}$/.test(sourceId) || !/^[A-Z0-9]{2,5}$/.test(destinationId)) {
    response.status(400).json({ error: 'Provide valid from and to station codes.' })
    return
  }
  if (sourceId === destinationId) {
    response.status(400).json({ error: 'Source and destination stations must be different.' })
    return
  }
  if (!findStation(sourceId) || !findStation(destinationId)) {
    response.status(404).json({ error: 'A requested station code was not found.' })
    return
  }
  response.json(listEligibleTrains(sourceId, destinationId))
})

app.post(['/api/fares/calculate', '/api/fares/quote'], (request, response) => {
  try {
    response.json(createFareQuote(request.body))
  } catch (error) {
    if (error instanceof BookingServiceError) {
      response.status(error.statusCode).json({ error: error.message })
      return
    }
    throw error
  }
})

app.post('/api/bookings', (request, response) => {
  try {
    response.setHeader('Cache-Control', 'no-store')
    const authorization = request.get('authorization')
    if (!getBearerSessionToken(authorization)) {
      response.status(401).json({ error: 'A valid booking session is required.' })
      return
    }
    response.status(201).json(
      createBookingIntent(request.body, getBearerSessionToken(authorization), request.body?.whatsappToken, request.body?.language),
    )
  } catch (error) {
    if (error instanceof BookingServiceError) {
      response.status(error.statusCode).json({ error: error.message })
      return
    }
    throw error
  }
})

app.patch('/api/bookings/:bookingId', (request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  if (!/^RC-[A-F0-9]{12,32}$/.test(request.params.bookingId)) {
    response.status(404).json({ error: 'Booking was not found.' })
    return
  }
  try {
    const sessionToken = getBearerSessionToken(request.get('authorization'))
    if (!sessionToken) {
      response.status(401).json({ error: 'A valid booking session is required.' })
      return
    }
    response.json(updateBookingIntent(request.params.bookingId, request.body, sessionToken))
  } catch (error) {
    if (error instanceof BookingServiceError) {
      response.status(error.statusCode).json({ error: error.message })
      return
    }
    throw error
  }
})

app.get('/api/bookings/:bookingId', (request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  const sessionToken = getBearerSessionToken(request.get('authorization'))
  if (!sessionToken) {
    response.status(401).json({ error: 'A valid booking session is required.' })
    return
  }
  if (!/^RC-[A-F0-9]{12,32}$/.test(request.params.bookingId)) {
    response.status(404).json({ error: 'Booking was not found.' })
    return
  }
  const booking = getBookingIntent(request.params.bookingId, sessionToken)
  if (!booking) {
    response.status(404).json({ error: 'Booking was not found.' })
    return
  }
  response.json(booking)
})

app.post('/api/booking-sessions/resolve', (request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  try {
    response.json(resolveBookingSession(request.body?.sessionToken))
  } catch (error) {
    if (error instanceof BookingServiceError) {
      response.status(error.statusCode).json({ error: error.message })
      return
    }
    throw error
  }
})

app.post('/api/bookings/:bookingId/payment-orders', async (request, response, next) => {
  response.setHeader('Cache-Control', 'no-store')
  if (!/^RC-[A-F0-9]{12,32}$/.test(request.params.bookingId)) {
    response.status(404).json({ error: 'Booking was not found.' })
    return
  }
  try {
    response.status(201).json(
      await createPaymentOrder(
        request.params.bookingId,
        getBearerSessionToken(request.get('authorization')),
      ),
    )
  } catch (error) {
    if (error instanceof PaymentServiceError) {
      response.status(error.statusCode).json({ error: error.message })
      return
    }
    next(error)
  }
})

app.get('/api/payments/:paymentId', async (request, response, next) => {
  response.setHeader('Cache-Control', 'no-store')
  if (!/^PAY-[A-F0-9]{24}$/.test(request.params.paymentId)) {
    response.status(404).json({ error: 'Payment was not found.' })
    return
  }
  try {
    response.json(
      await getPaymentStatus(
        request.params.paymentId,
        getBearerSessionToken(request.get('authorization')),
      ),
    )
  } catch (error) {
    if (error instanceof PaymentServiceError) {
      response.status(error.statusCode).json({ error: error.message })
      return
    }
    next(error)
  }
})

app.post('/api/payments/:paymentId/mock-action', async (request, response, next) => {
  response.setHeader('Cache-Control', 'no-store')
  if (!/^PAY-[A-F0-9]{24}$/.test(request.params.paymentId)) {
    response.status(404).json({ error: 'Payment was not found.' })
    return
  }
  try {
    response.json(
      await simulateMockPaymentAction(
        request.params.paymentId,
        getBearerSessionToken(request.get('authorization')),
        request.body?.outcome,
        request.body?.location,
      ),
    )
  } catch (error) {
    if (error instanceof PaymentServiceError) {
      response.status(error.statusCode).json({ error: error.message })
      return
    }
    next(error)
  }
})

app.get('/api/tickets/:ticketId', (request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  if (!/^TKT-[A-F0-9]{20}$/.test(request.params.ticketId)) {
    response.status(404).json({ error: 'Ticket was not found.' })
    return
  }
  const ticket = getAuthorizedTicket(
    request.params.ticketId,
    getBearerSessionToken(request.get('authorization')),
  )
  if (!ticket) {
    response.status(404).json({ error: 'Ticket was not found.' })
    return
  }
  response.json(ticket)
})

app.post('/api/inspector/verify', requireStaff('INSPECTOR_KEY'), (request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  const ticket = verifyTicketForInspector(request.body?.qrIdentifier)
  if (!ticket) {
    response.status(404).json({ valid: false, reason: 'Ticket was not found or has not been paid.' })
    return
  }
  response.json({ valid: true, ticket })
})

app.get('/api/admin/dashboard', requireStaff('ADMIN_KEY'), (_request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  response.json(getDemoDashboard())
})

app.post('/api/integrations/arattai/booking-sessions', (request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  if (!requireArattaiIntegration(request, response)) return
  try {
    response.status(201).json(
      createArattaiBookingSession(
        request.body?.routeToken,
        request.body?.verifiedChannelUserId,
      ),
    )
  } catch (error) {
    if (error instanceof IntegrationServiceError) {
      response.status(error.statusCode).json({ error: error.message })
      return
    }
    throw error
  }
})

app.post('/api/integrations/arattai/notifications/claim', (request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  if (!requireArattaiIntegration(request, response)) return
  try {
    const limit = request.body?.limit === undefined ? 20 : request.body.limit
    response.json({ notifications: claimPendingTicketNotifications(limit) })
  } catch (error) {
    if (error instanceof IntegrationServiceError) {
      response.status(error.statusCode).json({ error: error.message })
      return
    }
    throw error
  }
})

app.get('/api/integrations/arattai/notifications/:outboxId/ticket', (request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  if (!requireArattaiIntegration(request, response)) return
  const ticket = getTicketForNotification(
    request.params.outboxId,
    request.get('x-notification-lease-token'),
  )
  if (!ticket) {
    response.status(404).json({ error: 'The leased ticket document was not found.' })
    return
  }

  const qrSvg = renderToStaticMarkup(
    createElement(QRCodeSVG, { value: ticket.qrIdentifier, size: 188, level: 'M' }),
  )
  response
    .type('image/svg+xml')
    .setHeader('Content-Disposition', `attachment; filename="${ticket.referenceNumber}.svg"`)
  response.send(buildTicketSvg(ticket, qrSvg))
})

app.post('/api/integrations/arattai/notifications/:outboxId/acknowledge', (request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  if (!requireArattaiIntegration(request, response)) return
  try {
    response.json(
      acknowledgeTicketNotification(
        request.params.outboxId,
        request.body?.leaseToken,
        request.body?.outcome,
        request.body?.error,
      ),
    )
  } catch (error) {
    if (error instanceof IntegrationServiceError) {
      response.status(error.statusCode).json({ error: error.message })
      return
    }
    throw error
  }
})

const frontendDistPath = fileURLToPath(new URL('../dist/', import.meta.url))
if (existsSync(frontendDistPath)) {
  app.use(express.static(frontendDistPath, { index: false }))
  app.get(/^(?!\/api(?:\/|$)).*/, (_request, response, next) => {
    response.sendFile(resolve(frontendDistPath, 'index.html'), (error) => {
      if (error) next(error)
    })
  })
}

const handleServerError: ErrorRequestHandler = (error, _request, response, _next) => {
  console.error('RailConnect API request failed:', error)
  response.status(500).json({ error: 'The request could not be completed. Please try again.' })
}

app.use(handleServerError)

export const server = app.listen(port, process.env.RENDER === 'true' ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`RailConnect API listening on http://localhost:${port}`)
})
