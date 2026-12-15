import { createHash } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { createOSMStream } from 'osm-pbf-parser-node'

type Bounds = { south: number; west: number; north: number; east: number }
type Region = { id: string; sourceExtract: string; bounds: Bounds }
type Segment = [number, number, number, number]

const CELL_SIZE_DEGREES = 0.02
const COVERAGE_PADDING_METERS = 1_000
const ALLOWED_RAILWAYS = new Set(['rail', 'light_rail', 'subway', 'tram'])

const regions: Region[] = [
  // Bounds include a 1 km extraction buffer; runtime only authorizes points inside the padded interior.
    { id: 'iit-delhi-demo', sourceExtract: 'northern-zone', bounds: { south: 28.50, west: 77.12, north: 28.64, east: 77.28 } },
]

function usage(): never {
  throw new Error('Usage: npm run rail:prepare -- --central <central-zone.osm.pbf> --northern <northern-zone.osm.pbf> [--output server/data/railway-geometry.json]')
}

function argument(name: string) {
  const index = process.argv.indexOf(name)
  return index === -1 ? undefined : process.argv[index + 1]
}

function cellKey(latitude: number, longitude: number) {
  return `${Math.floor(latitude / CELL_SIZE_DEGREES)}:${Math.floor(longitude / CELL_SIZE_DEGREES)}`
}

function segmentTouchesBounds(segment: Segment, bounds: Bounds) {
  const [aLat, aLon, bLat, bLon] = segment
  return Math.max(Math.min(aLat, bLat), bounds.south) <= Math.min(Math.max(aLat, bLat), bounds.north) &&
    Math.max(Math.min(aLon, bLon), bounds.west) <= Math.min(Math.max(aLon, bLon), bounds.east)
}

function addSegment(cells: Record<string, Segment[]>, segment: Segment) {
  const [aLat, aLon, bLat, bLon] = segment
  const minimumLatitude = Math.floor(Math.min(aLat, bLat) / CELL_SIZE_DEGREES)
  const maximumLatitude = Math.floor(Math.max(aLat, bLat) / CELL_SIZE_DEGREES)
  const minimumLongitude = Math.floor(Math.min(aLon, bLon) / CELL_SIZE_DEGREES)
  const maximumLongitude = Math.floor(Math.max(aLon, bLon) / CELL_SIZE_DEGREES)
  for (let latitude = minimumLatitude; latitude <= maximumLatitude; latitude += 1) {
    for (let longitude = minimumLongitude; longitude <= maximumLongitude; longitude += 1) {
      const key = `${latitude}:${longitude}`
      ;(cells[key] ??= []).push(segment)
    }
  }
}

function nodeReferences(item: Record<string, unknown>) {
  const references = item.refs ?? item.nodes
  return Array.isArray(references) && references.every((reference) => Number.isSafeInteger(reference))
    ? references as number[]
    : []
}

function itemTags(item: Record<string, unknown>) {
  return item.tags && typeof item.tags === 'object' ? item.tags as Record<string, unknown> : {}
}

function nodeCoordinate(item: Record<string, unknown>) {
  const latitude = item.lat ?? item.latitude
  const longitude = item.lon ?? item.longitude
  return Number.isFinite(latitude) && Number.isFinite(longitude)
    ? { latitude: Number(latitude), longitude: Number(longitude) }
    : undefined
}

async function railwayWaysIn(file: string) {
  const ways: number[][] = []
  for await (const raw of createOSMStream(file, { withTags: { node: false, way: ['railway'], relation: false }, withInfo: false })) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    if (item.type !== 'way' || !ALLOWED_RAILWAYS.has(String(itemTags(item).railway))) continue
    const references = nodeReferences(item)
    if (references.length >= 2) ways.push(references)
  }
  return ways
}

async function referencedNodesIn(file: string, wanted: Set<number>) {
  const nodes = new Map<number, { latitude: number; longitude: number }>()
  for await (const raw of createOSMStream(file, { withTags: false, withInfo: false })) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    if (item.type !== 'node' || !Number.isSafeInteger(item.id) || !wanted.has(item.id as number)) continue
    const coordinate = nodeCoordinate(item)
    if (coordinate) nodes.set(item.id as number, coordinate)
  }
  return nodes
}

async function sha256(file: string) {
  const { createReadStream } = await import('node:fs')
  const hash = createHash('sha256')
  await new Promise<void>((resolvePromise, reject) => {
    createReadStream(file).on('data', (chunk) => hash.update(chunk)).on('end', resolvePromise).on('error', reject)
  })
  return hash.digest('hex')
}

async function processExtract(file: string, sourceExtract: string, cells: Record<string, Segment[]>) {
  if (!existsSync(file) || statSync(file).size === 0) throw new Error(`Missing or empty ${sourceExtract} source PBF: ${file}`)
 console.log(`[${sourceExtract}] Reading railway ways...`)

const ways = await railwayWaysIn(file)
console.log(`[${sourceExtract}] Railway ways found: ${ways.length}`)

const wanted = new Set(ways.flat())
console.log(`[${sourceExtract}] Required nodes: ${wanted.size}`)

const nodes = await referencedNodesIn(file, wanted)
console.log(`[${sourceExtract}] Resolved nodes: ${nodes.size}`)
  let added = 0
  for (const way of ways) {
    for (let index = 1; index < way.length; index += 1) {
      const start = nodes.get(way[index - 1])
      const end = nodes.get(way[index])
      if (!start || !end) continue
      const segment: Segment = [start.latitude, start.longitude, end.latitude, end.longitude]
      if (!regions.some((region) => region.sourceExtract === sourceExtract && segmentTouchesBounds(segment, region.bounds))) continue
      addSegment(cells, segment)
      added += 1
    }
  }
  if (!added) throw new Error(`No supported railway segments were found for the ${sourceExtract} demo coverage.`)
  return { sourceExtract, segments: added, sha256: await sha256(file) }
}

const northern = argument('--northern')
const output = argument('--output') ?? 'server/data/railway-geometry-candidate.json'
if (!northern) usage()
const cells: Record<string, Segment[]> = {}
const northernResult = await processExtract(
  resolve(northern), 'northern-zone', cells
)
for (const region of regions) {
  const segmentCount = Object.values(cells).flat().filter((segment) => segmentTouchesBounds(segment, region.bounds)).length
  if (segmentCount === 0) throw new Error(`No railway geometry intersects ${region.id}; coverage will not be marked complete.`)
}

const geometry = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  cellSizeDegrees: CELL_SIZE_DEGREES,
  source: {
    name: 'OpenStreetMap data via Geofabrik',
    attribution: '© OpenStreetMap contributors',
    license: 'ODbL-1.0',
    extracts: [
      
      { url: 'https://download.geofabrik.de/asia/india/northern-zone-latest.osm.pbf', sha256: northernResult.sha256 },
    ],
  },
  coverage: regions.map((region) => ({ ...region, paddingMeters: COVERAGE_PADDING_METERS, complete: true })),
  cells,
}

await mkdir(dirname(resolve(output)), { recursive: true })
await writeFile(resolve(output), `${JSON.stringify(geometry)}\n`)
console.log(`Wrote ${output}: ${Object.keys(cells).length} cells; ${northernResult.segments} source segments.`)