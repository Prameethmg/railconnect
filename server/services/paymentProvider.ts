import { createHash, randomUUID } from 'node:crypto'
import type {
  MockPaymentOutcome,
  PaymentProviderName,
  PaymentStatus,
} from '../../src/types/payments.js'

export interface ProviderPaymentRecord {
  paymentId: string
  providerOrderId: string
  providerPaymentId: string | null
  status: PaymentStatus
}

export interface PaymentOrderResult {
  providerOrderId: string
}

export interface VerifiedPaymentResult {
  provider: PaymentProviderName
  providerEventId: string
  eventType: string
  paymentId: string
  providerOrderId: string
  providerPaymentId: string | null
  outcome: PaymentStatus
  payloadHash: string
}

export class PaymentProviderUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PaymentProviderUnavailableError'
  }
}

export interface PaymentProvider {
  readonly name: PaymentProviderName
  createPaymentOrder(paymentId: string, amountPaise: number): Promise<PaymentOrderResult>
  retrievePaymentStatus(payment: ProviderPaymentRecord): Promise<PaymentStatus>
  processVerifiedPaymentResult(rawResult: unknown, signature?: string): Promise<VerifiedPaymentResult>
  handleFailedOrCancelledPayment(rawResult: unknown, signature?: string): Promise<VerifiedPaymentResult>
}

interface MockProviderEvent {
  kind: 'railconnect.mock-payment-result'
  paymentId: string
  providerOrderId: string
  providerEventId: string
  outcome: PaymentStatus
  providerPaymentId: string | null
}

function isMockProviderEvent(value: unknown): value is MockProviderEvent {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const event = value as Record<string, unknown>
  return event.kind === 'railconnect.mock-payment-result' &&
    typeof event.paymentId === 'string' &&
    typeof event.providerOrderId === 'string' &&
    typeof event.providerEventId === 'string' &&
    (event.outcome === 'succeeded' ||
      event.outcome === 'failed' ||
      event.outcome === 'pending' ||
      event.outcome === 'cancelled') &&
    (event.providerPaymentId === null || typeof event.providerPaymentId === 'string')
}

export class MockPaymentProvider implements PaymentProvider {
  readonly name = 'mock' as const

  async createPaymentOrder(paymentId: string, _amountPaise: number): Promise<PaymentOrderResult> {
    return { providerOrderId: `mock-order-${paymentId}-${randomUUID()}` }
  }

  async retrievePaymentStatus(payment: ProviderPaymentRecord): Promise<PaymentStatus> {
    return payment.status
  }

  createSimulatedResult(
    paymentId: string,
    providerOrderId: string,
    outcome: MockPaymentOutcome,
  ): MockProviderEvent {
    const mappedOutcome: PaymentStatus = outcome === 'success' ? 'succeeded' : outcome
    return {
      kind: 'railconnect.mock-payment-result',
      paymentId,
      providerOrderId,
      providerEventId: `mock:${paymentId}:${mappedOutcome}`,
      outcome: mappedOutcome,
      providerPaymentId: mappedOutcome === 'succeeded' ? `demo-payment-${paymentId}` : null,
    }
  }

  async processVerifiedPaymentResult(rawResult: unknown): Promise<VerifiedPaymentResult> {
    if (!isMockProviderEvent(rawResult) || rawResult.outcome !== 'succeeded') {
      throw new PaymentProviderUnavailableError('The mock provider result could not be verified.')
    }
    return this.toVerifiedResult(rawResult)
  }

  async handleFailedOrCancelledPayment(rawResult: unknown): Promise<VerifiedPaymentResult> {
    if (
      !isMockProviderEvent(rawResult) ||
      (rawResult.outcome !== 'failed' && rawResult.outcome !== 'cancelled')
    ) {
      throw new PaymentProviderUnavailableError('The mock failure result could not be verified.')
    }
    return this.toVerifiedResult(rawResult)
  }

  async processMockPendingResult(rawResult: unknown): Promise<VerifiedPaymentResult> {
    if (!isMockProviderEvent(rawResult) || rawResult.outcome !== 'pending') {
      throw new PaymentProviderUnavailableError('The mock pending result could not be verified.')
    }
    return this.toVerifiedResult(rawResult)
  }

  private toVerifiedResult(event: MockProviderEvent): VerifiedPaymentResult {
    return {
      provider: this.name,
      providerEventId: event.providerEventId,
      eventType: `payment.${event.outcome}`,
      paymentId: event.paymentId,
      providerOrderId: event.providerOrderId,
      providerPaymentId: event.providerPaymentId,
      outcome: event.outcome,
      payloadHash: createHash('sha256').update(JSON.stringify(event)).digest('hex'),
    }
  }
}

class UnavailableRazorpayProvider implements PaymentProvider {
  readonly name = 'razorpay' as const

  async createPaymentOrder(): Promise<PaymentOrderResult> {
    throw new PaymentProviderUnavailableError(
      'Razorpay is not configured. Add the teammate-owned Razorpay adapter before enabling it.',
    )
  }

  async retrievePaymentStatus(): Promise<PaymentStatus> {
    throw new PaymentProviderUnavailableError('The Razorpay status adapter is not configured.')
  }

  async processVerifiedPaymentResult(): Promise<VerifiedPaymentResult> {
    throw new PaymentProviderUnavailableError('The Razorpay webhook verifier is not configured.')
  }

  async handleFailedOrCancelledPayment(): Promise<VerifiedPaymentResult> {
    throw new PaymentProviderUnavailableError('The Razorpay webhook verifier is not configured.')
  }
}

export function createPaymentProvider(providerName: PaymentProviderName): PaymentProvider {
  if (providerName === 'mock') return new MockPaymentProvider()
  return new UnavailableRazorpayProvider()
}
