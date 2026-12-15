import { timingSafeEqual } from 'node:crypto'
import type { Request, Response } from 'express'
import { paymentConfig } from '../config/payments.js'

export function requireArattaiIntegration(request: Request, response: Response): boolean {
  const expected = paymentConfig.arattaiIntegrationToken
  if (!expected) {
    response.status(503).json({ error: 'The Arattai integration service is not configured.' })
    return false
  }

  const authorization = request.get('authorization')
  const supplied = authorization?.match(/^Bearer ([A-Za-z0-9_-]+)$/)?.[1]
  if (!supplied) {
    response.status(401).json({ error: 'A valid integration service credential is required.' })
    return false
  }

  const expectedBuffer = Buffer.from(expected)
  const suppliedBuffer = Buffer.from(supplied)
  if (
    expectedBuffer.length !== suppliedBuffer.length ||
    !timingSafeEqual(expectedBuffer, suppliedBuffer)
  ) {
    response.status(401).json({ error: 'A valid integration service credential is required.' })
    return false
  }
  return true
}
