import { Router, type Request, type RequestHandler } from 'express'
import {
  advanceParcel, createMessagingSession, createParcel, getParcel, getParcelSession,
  lookupMessagingParcel, ParcelError, payParcel, quoteParcels,
} from './services/parcelService.js'

function endpoint(run: (request: Request) => unknown, status = 200): RequestHandler {
  return async (request, response, next) => {
    response.set('Cache-Control', 'no-store')
    try {
      response.status(status).json(await run(request))
    } catch (error) {
      if (error instanceof ParcelError) {
        response.status(error.status).json({ error: error.message })
      } else {
        next(error)
      }
    }
  }
}

const bearer = (request: Request) => request.get('authorization')?.match(/^Bearer ([\w-]{43})$/)?.[1]

export function parcelRoutes(requireStaff: (setting: string) => RequestHandler) {
  const router = Router()
  router.post('/parcels/quotes', endpoint(req => quoteParcels(req.body)))
  router.post('/parcels', endpoint(req => createParcel(req.body), 201))
  router.post('/parcels/resolve-session', endpoint(req => getParcelSession(bearer(req))))
  router.get('/parcels/:id', endpoint(req => getParcel(req.params.id, bearer(req))))
  router.post('/parcels/:id/mock-payment', endpoint(req => payParcel(req.params.id, bearer(req), req.body)))
  router.post('/parcels/:id/demo-advance', requireStaff('ADMIN_KEY'), endpoint(req => advanceParcel(req.params.id, req.body)))

  const whatsapp = Router()
  whatsapp.use(requireStaff('WHATSAPP_PARCEL_KEY'))
  whatsapp.post('/sessions', endpoint(req => createMessagingSession(req.body), 201))
  whatsapp.post('/confirm', endpoint(req => {
    const { id, receiptId, language, quote } = lookupMessagingParcel(req.body)
    return { id, receiptId, language, totalPaise: quote.total, simulated: true }
  }))
  whatsapp.post('/track', endpoint(req => lookupMessagingParcel(req.body)))
  router.use('/integrations/whatsapp/parcels', whatsapp)
  return router
}
