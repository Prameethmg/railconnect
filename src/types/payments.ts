export type PaymentProviderName = 'mock' | 'razorpay'
export type PaymentStatus = 'created' | 'pending' | 'succeeded' | 'failed' | 'cancelled'
export type MockPaymentOutcome = 'success' | 'failed' | 'pending' | 'cancelled'

export interface PaymentOrderResponse {
  paymentId: string
  bookingId: string
  provider: PaymentProviderName
  providerOrderId: string
  amountPaise: number
  currency: 'INR'
  status: PaymentStatus
  createdAt: string
  updatedAt: string
  demoActionsEnabled: boolean
}

export interface PaymentStatusResponse extends PaymentOrderResponse {
  requiresLocation: boolean
  ticketId: string | null
}

export interface DigitalTicket {
  ticketId: string
  referenceNumber: string
  qrIdentifier: string
  bookingId: string
  sourceId: string
  sourceName: string
  destinationId: string
  destinationName: string
  trainId: string
  trainNumber: string
  trainName: string
  trainCategory: string
  adultCount: number
  childCount: number
  passengerCount: number
  className: string
  baseFarePaise: number
  surchargePaise: number
  totalFarePaise: number
  journeyDate: string
  bookingDate: string
  issuedAt: string
  paymentStatus: 'succeeded'
  isDemo: boolean
  notification: {
    status: 'pending' | 'processing' | 'delivered' | 'failed'
    whatsapp: boolean
    hasMessagingIdentity: boolean
    demoMode: boolean
    deliveredAt: string | null
  }
}
