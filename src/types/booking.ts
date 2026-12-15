export type TrainCategory = 'Passenger/MEMU' | 'Mail/Express' | 'Superfast'

export const TRAIN_CATEGORIES = ['Passenger/MEMU', 'Mail/Express', 'Superfast'] as const
export function trainCategoryLabel(category: string): string {
  return category === 'Passenger/MEMU' ? 'Ordinary (Passenger/MEMU)' : category
}

export interface Station {
  id: string
  name: string
  shortName: string
}

export interface TrainStop {
  trainId: string
  stationId: string
  stopOrder: number
  arrival: string | null
  departure: string | null
}

export interface Route {
  id: string
  sourceId: string
  destinationId: string
  durationMinutes: number
}

export interface Train {
  id: string
  number: string
  name: string
  category: TrainCategory
  departure: string
  arrival: string
  duration: string
  routeId: string
  sourceId: string
  destinationId: string
  route: Route
  className: string
  adultBaseFarePaise: number
  childBaseFarePaise: number
  surchargePaise: number
  minAdults: number
  maxPassengers: number
  ruleDescription: string
  isDemo: boolean
}

export type TrainService = Train

export interface PassengerDetails {
  adultCount: number
  childCount: number
  passengerCount: number
}

export interface FareQuoteRequest {
  /** Internal demo-fare metadata; passengers never select a train. */
  trainId?: string
  trainCategory?: TrainCategory
  sourceId: string
  destinationId: string
  adultCount: number
  childCount: number
}

export interface BookingRequest extends FareQuoteRequest {
  journeyDate: string
}

export interface FareBreakdown {
  className: string
  adultBaseFarePaise: number
  childBaseFarePaise: number
  baseFarePaise: number
  surchargePaise: number
  totalFarePaise: number
}

export interface FareQuote extends FareQuoteRequest, FareBreakdown {
  passengerCount: number
  maxPassengers: number
  ruleDescription: string
  isDemo: boolean
}

export interface Booking extends PassengerDetails, FareBreakdown {
  bookingId: string
  trainId: string
  trainNumber: string
  trainName: string
  trainCategory: TrainCategory
  sourceId: string
  sourceName: string
  destinationId: string
  destinationName: string
  journeyDate: string
  status: 'payment_pending' | 'paid' | 'cancelled'
  createdAt: string
}

export type BookingIntent = Booking

export interface BookingSessionResponse extends Booking {
  sessionToken: string
}

export interface BookingSessionResolution {
  eligibility: 'route' | 'station' | 'location'
  destinations: Station[]
  sessionId: string
  bookingId: string | null
  source: Station
  destination: Station
  expiresAt: string
  channelLinked: boolean
  booking?: Booking
}
