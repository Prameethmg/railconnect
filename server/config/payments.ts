import type { PaymentProviderName } from '../../src/types/payments.js'

function parseBoolean(name: string, value: string | undefined, defaultValue: boolean) {
  if (value === undefined || value === '') return defaultValue
  if (value === 'true') return true
  if (value === 'false') return false
  throw new Error(`${name} must be "true" or "false".`)
}

function parsePositiveInteger(name: string, value: string | undefined, defaultValue: number) {
  const rawValue = value ?? String(defaultValue)
  const parsedValue = Number(rawValue)
  if (!/^\d+$/.test(rawValue) || !Number.isSafeInteger(parsedValue) || parsedValue < 1) {
    throw new Error(`${name} must be a positive whole number.`)
  }
  return parsedValue
}

const providerValue = process.env.PAYMENT_PROVIDER ?? 'mock'
if (providerValue !== 'mock' && providerValue !== 'razorpay') {
  throw new Error('PAYMENT_PROVIDER must be "mock" or "razorpay".')
}

const nodeEnvironment = process.env.NODE_ENV ?? 'development'
const demoMode = parseBoolean('PAYMENT_DEMO_MODE', process.env.PAYMENT_DEMO_MODE, false)
const arattaiIntegrationToken = process.env.ARATTAI_INTEGRATION_TOKEN?.trim() ?? ''
if (arattaiIntegrationToken && arattaiIntegrationToken.length < 32) {
  throw new Error('ARATTAI_INTEGRATION_TOKEN must contain at least 32 characters.')
}

export const paymentConfig = {
  provider: providerValue as PaymentProviderName,
  demoActionsEnabled: providerValue === 'mock' && (nodeEnvironment === 'development' || demoMode),
  bookingSessionTtlSeconds: parsePositiveInteger(
    'BOOKING_SESSION_TTL_SECONDS',
    process.env.BOOKING_SESSION_TTL_SECONDS,
    600,
  ),
  arattaiIntegrationToken,
}
