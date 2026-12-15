import { delhiStations } from '../config/delhiStations.js'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { database } from './database.js'
import type { TrainCategory } from '../../src/types/booking.js'

interface DemoStop {
  stationId: string
  arrival: string | null
  departure: string | null
}

interface DemoTrain {
  id: string
  number: string
  name: string
  category: TrainCategory
  departure: string
  arrival: string
  frequency: string
  adultFarePerSegmentPaise: number
  surchargePaise: number
  stops: DemoStop[]
}

// Fictional fare catalogue, not a published railway timetable.
const demoTrains: DemoTrain[] = []
for (const [category, id, adultFare, surcharge] of [
  ['Passenger/MEMU', 'memu', 450, 200],
  ['Mail/Express', 'express', 800, 500],
  ['Superfast', 'superfast', 1125, 1000],
] as const) {
  for (const reverse of [false, true]) {
    const stations = reverse ? [...delhiStations].reverse() : delhiStations
    const time = (minutes: number) => new Date(minutes * 60000).toISOString().slice(11, 16)
    const start = (reverse ? 900 : 420) + 10 * demoTrains.length
    demoTrains.push({
      id: 'delhi-' + id + (reverse ? '-return' : ''),
      number: 'DEL-' + (101 + demoTrains.length),
      name: 'Delhi ' + category + ' Demonstration Service',
      category, departure: time(start), arrival: time(start + (stations.length - 1) * 8),
      frequency: 'Demonstration timetable', adultFarePerSegmentPaise: adultFare, surchargePaise: surcharge,
      stops: stations.map(({ id: stationId }, index) => ({
        stationId,
        arrival: index === 0 ? null : time(start + index * 8),
        departure: index === stations.length - 1 ? null : time(start + index * 8 + (index ? 1 : 0)),
      })),
    })
  }
}

function timeAsMinutes(value: string) {
  const [hours, minutes] = value.split(':').map(Number)
  return hours * 60 + minutes
}

function calculateDurationMinutes(sourceTime: string, destinationTime: string) {
  const duration = timeAsMinutes(destinationTime) - timeAsMinutes(sourceTime)
  if (duration <= 0) throw new Error('Demonstration train stop times must be in forward order.')
  return duration
}

export function seedDemoData() {
  const insertStation = database.prepare(
    'INSERT OR IGNORE INTO stations (id, name, short_name) VALUES (?, ?, ?)',
  )
  const insertTrain = database.prepare(`
    INSERT OR IGNORE INTO trains (
      id, number, name, category, departure, arrival, duration, frequency,
      unreserved_eligible, is_demo, data_source
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 'RailConnect fictional demonstration data')
  `)
  const deleteDemoStops = database.prepare('DELETE FROM train_stops WHERE train_id = ?')
  const deleteDemoRouteFares = database.prepare('DELETE FROM train_route_fares WHERE train_id = ?')
  const insertStop = database.prepare(`
    INSERT INTO train_stops (train_id, stop_order, station_id, arrival, departure)
    VALUES (?, ?, ?, ?, ?)
  `)
  const insertRoute = database.prepare(`
    INSERT OR IGNORE INTO routes (id, source_id, destination_id)
    VALUES (?, ?, ?)
  `)
  const insertRouteFare = database.prepare(`
    INSERT INTO train_route_fares (
      train_id, route_id, duration_minutes, class_name, adult_base_fare_paise,
      child_base_fare_paise, surcharge_paise, min_adults, max_passengers,
      rule_description, is_demo
    ) VALUES (?, ?, ?, 'Second Class — Unreserved', ?, ?, ?, 1, 6, ?, 1)
  `)
  const insertFareRule = database.prepare(`
    INSERT OR IGNORE INTO fare_rules (
      train_id, class_name, adult_base_fare_paise, child_base_fare_paise,
      surcharge_paise, min_adults, max_passengers, rule_description, is_demo
    ) VALUES (?, 'Second Class — Unreserved', ?, ?, ?, 1, 6, ?, 1)
  `)
  const ruleDescription =
    'Fictional demo fare only; child fare is configured at half the adult fare. Not an official railway fare.'

  database.transaction(() => {
    for (const { id, name } of delhiStations) insertStation.run(id, name, name)

    for (const train of demoTrains) {
      const durationMinutes = calculateDurationMinutes(train.departure, train.arrival)
      const duration = durationMinutes % 60 === 0
        ? `${durationMinutes / 60} hr`
        : `${Math.floor(durationMinutes / 60)} hr ${durationMinutes % 60} min`

      insertTrain.run(
        train.id,
        train.number,
        train.name,
        train.category,
        train.departure,
        train.arrival,
        duration,
        train.frequency,
      )
      deleteDemoStops.run(train.id)
      deleteDemoRouteFares.run(train.id)

      for (let stopIndex = 0; stopIndex < train.stops.length; stopIndex += 1) {
        const stop = train.stops[stopIndex]
        insertStop.run(train.id, stopIndex + 1, stop.stationId, stop.arrival, stop.departure)

        for (let destinationIndex = stopIndex + 1; destinationIndex < train.stops.length; destinationIndex += 1) {
          const destinationStop = train.stops[destinationIndex]
          const sourceTime = stop.departure ?? stop.arrival
          const destinationTime = destinationStop.arrival ?? destinationStop.departure
          if (!sourceTime || !destinationTime) {
            throw new Error(`Missing timetable data for ${stop.stationId}-${destinationStop.stationId}.`)
          }

          const routeId = `${stop.stationId}-${destinationStop.stationId}`
          const segmentCount = destinationIndex - stopIndex
          const adultFarePaise = train.adultFarePerSegmentPaise * segmentCount
          insertRoute.run(routeId, stop.stationId, destinationStop.stationId)
          insertRouteFare.run(
            train.id,
            routeId,
            calculateDurationMinutes(sourceTime, destinationTime),
            adultFarePaise,
            adultFarePaise / 2,
            train.surchargePaise,
            ruleDescription,
          )
        }
      }

      insertFareRule.run(
        train.id,
        train.adultFarePerSegmentPaise * (train.stops.length - 1),
        train.adultFarePerSegmentPaise * (train.stops.length - 1) / 2,
        train.surchargePaise,
        ruleDescription,
      )
    }
  })()
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  seedDemoData()
  console.log('RailConnect demonstration stations, routes, trains, stops, and fares are ready.')
  database.close()
}
