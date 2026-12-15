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

const demoStations = [
  ['MAS', 'Chennai Central', 'Chennai Central'],
  ['MS', 'Chennai Egmore', 'Chennai Egmore'],
  ['TBM', 'Tambaram', 'Tambaram'],
  ['CGL', 'Chengalpattu', 'Chengalpattu'],
  ['SBC', 'KSR Bengaluru', 'Bengaluru'],
  ['KGI', 'Kengeri', 'Kengeri'],
  ['MAD', 'Maddur', 'Maddur'],
  ['MYA', 'Mandya', 'Mandya'],
  ['MYS', 'Mysuru Junction', 'Mysuru'],
] as const

const bengaluruMysuruStops: DemoStop[] = [
  { stationId: 'SBC', arrival: null, departure: '06:40' },
  { stationId: 'KGI', arrival: '07:10', departure: '07:11' },
  { stationId: 'MAD', arrival: '07:47', departure: '07:48' },
  { stationId: 'MYA', arrival: '08:05', departure: '08:06' },
  { stationId: 'MYS', arrival: '09:10', departure: null },
]

const demoTrains: DemoTrain[] = [
  {
    id: 'demo-sbc-mys-memu',
    number: 'DEMO-101',
    name: 'RailConnect MEMU Demonstration Service',
    category: 'Passenger/MEMU',
    departure: '06:40',
    arrival: '09:10',
    frequency: 'Demonstration timetable',
    adultFarePerSegmentPaise: 450,
    surchargePaise: 200,
    stops: bengaluruMysuruStops,
  },
  {
    id: 'demo-sbc-mys-express',
    number: 'DEMO-201',
    name: 'RailConnect Mail/Express Demonstration Service',
    category: 'Mail/Express',
    departure: '09:00',
    arrival: '11:15',
    frequency: 'Demonstration timetable',
    adultFarePerSegmentPaise: 800,
    surchargePaise: 500,
    stops: [
      { stationId: 'SBC', arrival: null, departure: '09:00' },
      { stationId: 'KGI', arrival: '09:27', departure: '09:28' },
      { stationId: 'MAD', arrival: '10:02', departure: '10:03' },
      { stationId: 'MYA', arrival: '10:19', departure: '10:20' },
      { stationId: 'MYS', arrival: '11:15', departure: null },
    ],
  },
  {
    id: 'demo-sbc-mys-superfast',
    number: 'DEMO-301',
    name: 'RailConnect Superfast Demonstration Service',
    category: 'Superfast',
    departure: '12:30',
    arrival: '14:30',
    frequency: 'Demonstration timetable',
    adultFarePerSegmentPaise: 1125,
    surchargePaise: 1000,
    stops: [
      { stationId: 'SBC', arrival: null, departure: '12:30' },
      { stationId: 'KGI', arrival: '12:54', departure: '12:55' },
      { stationId: 'MAD', arrival: '13:25', departure: '13:26' },
      { stationId: 'MYA', arrival: '13:40', departure: '13:41' },
      { stationId: 'MYS', arrival: '14:30', departure: null },
    ],
  },
  {
    id: 'demo-mys-sbc-memu',
    number: 'DEMO-401',
    name: 'RailConnect Mysuru Return MEMU Demonstration Service',
    category: 'Passenger/MEMU',
    departure: '15:10',
    arrival: '17:40',
    frequency: 'Demonstration timetable',
    adultFarePerSegmentPaise: 500,
    surchargePaise: 200,
    stops: [
      { stationId: 'MYS', arrival: null, departure: '15:10' },
      { stationId: 'MYA', arrival: '15:38', departure: '15:39' },
      { stationId: 'MAD', arrival: '16:12', departure: '16:13' },
      { stationId: 'KGI', arrival: '16:49', departure: '16:50' },
      { stationId: 'SBC', arrival: '17:40', departure: null },
    ],
  },
]

// Add return-direction category fare records. These are fictional catalogue
// entries only, never a train reservation or an actual timetable.
for (const [category, id, number, departure, arrival, adultFare, surcharge] of [
  ['Mail/Express', 'demo-mys-sbc-express', 'DEMO-501', '17:55', '20:10', 800, 500],
  ['Superfast', 'demo-mys-sbc-superfast', 'DEMO-601', '20:30', '22:30', 1125, 1000],
] as const) {
  const start = Number(departure.slice(0, 2)) * 60 + Number(departure.slice(3))
  const end = Number(arrival.slice(0, 2)) * 60 + Number(arrival.slice(3))
  const stations = ['MYS', 'MYA', 'MAD', 'KGI', 'SBC']
  const time = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`
  demoTrains.push({ id, number, name: `RailConnect Return ${category} Demonstration Service`, category, departure, arrival,
    frequency: 'Demonstration timetable', adultFarePerSegmentPaise: adultFare, surchargePaise: surcharge,
    stops: stations.map((stationId, i) => {
      const minute = start + Math.round((end - start) * i / (stations.length - 1))
      return { stationId, arrival: i === 0 ? null : time(minute), departure: i === stations.length - 1 ? null : time(minute + (i === 0 ? 0 : 1)) }
    }),
  })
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
    for (const station of demoStations) insertStation.run(...station)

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
