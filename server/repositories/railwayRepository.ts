import { delhiCodes } from '../config/delhiStations.js'
import { database } from '../db/database.js'
import type {
  Route,
  Station,
  TrainCategory,
  TrainService,
  TrainStop,
} from '../../src/types/booking.js'

interface StationRow {
  id: string
  name: string
  shortName: string
}

interface TrainRow {
  id: string
  number: string
  name: string
  category: TrainCategory
  departure: string
  arrival: string
  durationMinutes: number
  routeId: string
  sourceId: string
  destinationId: string
  className: string
  adultBaseFarePaise: number
  childBaseFarePaise: number
  surchargePaise: number
  minAdults: number
  maxPassengers: number
  ruleDescription: string
  isDemo: number
}

interface TrainStopRow extends TrainStop {}

export interface SupportedDestinationRoute {
  routeId: string
  destination: Station
}

const listStationsStatement = database.prepare<[], StationRow>(`
  SELECT id, name, short_name AS shortName
  FROM stations
  ORDER BY name
`)

const findStationStatement = database.prepare<[string], StationRow>(`
  SELECT id, name, short_name AS shortName
  FROM stations
  WHERE id = ?
`)

const listEligibleTrainsStatement = database.prepare<[string, string], TrainRow>(`
  SELECT
    train.id,
    train.number,
    train.name,
    train.category,
    COALESCE(origin.departure, origin.arrival) AS departure,
    COALESCE(destination.arrival, destination.departure) AS arrival,
    route_fare.duration_minutes AS durationMinutes,
    route.id AS routeId,
    route.source_id AS sourceId,
    route.destination_id AS destinationId,
    route_fare.class_name AS className,
    route_fare.adult_base_fare_paise AS adultBaseFarePaise,
    route_fare.child_base_fare_paise AS childBaseFarePaise,
    route_fare.surcharge_paise AS surchargePaise,
    route_fare.min_adults AS minAdults,
    route_fare.max_passengers AS maxPassengers,
    route_fare.rule_description AS ruleDescription,
    train.is_demo AS isDemo
  FROM routes AS route
  JOIN train_route_fares AS route_fare ON route_fare.route_id = route.id
  JOIN trains AS train ON train.id = route_fare.train_id
  JOIN train_stops AS origin
    ON origin.train_id = train.id AND origin.station_id = route.source_id
  JOIN train_stops AS destination
    ON destination.train_id = train.id AND destination.station_id = route.destination_id
  WHERE route.source_id = ?
    AND route.destination_id = ?
    AND train.unreserved_eligible = 1
    AND origin.stop_order < destination.stop_order
  ORDER BY departure
`)

const findTrainStopRowsStatement = database.prepare<[string], TrainStopRow>(`
  SELECT
    train_id AS trainId,
    station_id AS stationId,
    stop_order AS stopOrder,
    arrival,
    departure
  FROM train_stops
  WHERE train_id = ?
  ORDER BY stop_order
`)

const listSupportedDestinationRoutesStatement = database.prepare<
  [string],
  { routeId: string; id: string; name: string; shortName: string }
>(`
  SELECT DISTINCT
    route.id AS routeId,
    destination.id,
    destination.name,
    destination.short_name AS shortName
  FROM routes AS route
  JOIN train_route_fares AS route_fare ON route_fare.route_id = route.id
  JOIN trains AS train ON train.id = route_fare.train_id
  JOIN stations AS destination ON destination.id = route.destination_id
  WHERE route.source_id = ?
    AND train.unreserved_eligible = 1
  ORDER BY destination.name
`)

function formatDuration(durationMinutes: number) {
  const hours = Math.floor(durationMinutes / 60)
  const minutes = durationMinutes % 60
  if (hours === 0) return `${minutes} min`
  return minutes === 0 ? `${hours} hr` : `${hours} hr ${minutes} min`
}

function mapTrainRow(train: TrainRow): TrainService {
  const route: Route = {
    id: train.routeId,
    sourceId: train.sourceId,
    destinationId: train.destinationId,
    durationMinutes: train.durationMinutes,
  }
  return {
    ...train,
    duration: formatDuration(train.durationMinutes),
    route,
    isDemo: train.isDemo === 1,
  }
}

export function listStations(): Station[] {
  return listStationsStatement.all().filter(station => delhiCodes.has(station.id))
}

export function findStation(code: string): Station | undefined {
  return delhiCodes.has(code.toUpperCase()) ? findStationStatement.get(code.toUpperCase()) : undefined
}

export function listEligibleTrains(sourceId: string, destinationId: string): TrainService[] {
  if (!delhiCodes.has(sourceId) || !delhiCodes.has(destinationId)) return []
  return listEligibleTrainsStatement.all(sourceId, destinationId).map(mapTrainRow)
}

export function listTrainStops(trainId: string): TrainStop[] {
  return findTrainStopRowsStatement.all(trainId)
}

export function listSupportedDestinationRoutes(sourceId: string): SupportedDestinationRoute[] {
  if (!delhiCodes.has(sourceId)) return []
  return listSupportedDestinationRoutesStatement.all(sourceId).map((row) => ({
    routeId: row.routeId,
    destination: {
      id: row.id,
      name: row.name,
      shortName: row.shortName,
    },
  }))
}

export function findEligibleTrain(
  trainId: string,
  sourceId: string,
  destinationId: string,
): TrainService | undefined {
  return listEligibleTrains(sourceId, destinationId).find((train) => train.id === trainId)
}

/**
 * Unreserved tickets apply to a route, not to a reserved seat on one train.
 * The catalogue entry is used only for demo fare metadata and is never shown
 * to, or selected by, the passenger.
 */
export function findDefaultUnreservedService(
  sourceId: string,
  destinationId: string,
  category?: TrainCategory,
): TrainService | undefined {
  return listEligibleTrains(sourceId, destinationId).find((train) => !category || train.category === category)
}
