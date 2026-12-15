import { createHash } from 'node:crypto'
import { readFile, writeFile, rename } from 'node:fs/promises'
import { resolve } from 'node:path'

type Segment = [number, number, number, number]
type Way = { tags: Record<string, string>; geometry: { lat: number; lon: number }[] }
const query = '[out:json][timeout:60];way["railway"="rail"](28.36,76.78,28.94,77.41);out geom;'
const url = 'https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(query)
async function download() {
  const response = await fetch(url, { headers: { 'User-Agent': 'RailConnectStudentDemo/1.0 (Delhi offline railway dataset)' } })
  if (!response.ok) throw new Error('Overpass returned ' + response.status)
  return Buffer.from(await response.arrayBuffer())
}
const raw = process.argv[2] ? await readFile(process.argv[2]) : await download()
const data = JSON.parse(raw.toString('utf8'))
if (data.remark || !Array.isArray(data.elements) || !data.osm3s?.timestamp_osm_base) {
  throw new Error(data.remark || 'Invalid railway extract')
}
const cells: Record<string, Segment[]> = {}
const cellSizeDegrees = 0.02
const cell = (n: number) => Math.floor(n / cellSizeDegrees)
let count = 0
for (const { tags, geometry } of data.elements as Way[]) {
  if (tags.railway !== 'rail' || /metro|dmrc|subway/i.test(JSON.stringify(tags))) continue
  if (!geometry || geometry.length < 2) throw new Error('Incomplete way')
  for (let i = 1; i < geometry.length; i++) {
    const a = geometry[i - 1], b = geometry[i]
    const segment: Segment = [a.lat, a.lon, b.lat, b.lon]
    if (!segment.every(Number.isFinite)) throw new Error('Missing coordinate')
    for (let y = cell(Math.min(a.lat,b.lat)); y <= cell(Math.max(a.lat,b.lat)); y++) {
      for (let x = cell(Math.min(a.lon,b.lon)); x <= cell(Math.max(a.lon,b.lon)); x++) {
        const key = y + ':' + x
        ;(cells[key] ??= []).push(segment)
      }
    }
    count++
  }
}
// Reject empty or severely truncated refreshes before replacing the working map.
if (count < 5000 || Object.keys(cells).length < 100) throw new Error('Incomplete Delhi track extract')
const index = {
  schemaVersion: 1, generatedAt: new Date().toISOString(), cellSizeDegrees,
  source: { name: 'OpenStreetMap via Overpass', attribution: '© OpenStreetMap contributors',
    license: 'ODbL-1.0', timestamp: data.osm3s.timestamp_osm_base,
    extracts: [{ url, sha256: createHash('sha256').update(raw).digest('hex') }] },
  coverage: [{ id: 'delhi-rail', sourceExtract: 'overpass', complete: true, paddingMeters: 1000,
    bounds: { south: 28.38, west: 76.80, north: 28.92, east: 77.39 } }],
  cells,
}
const path = resolve('server/data/railway-geometry.json')
await writeFile(path + '.tmp', JSON.stringify(index))
await rename(path + '.tmp', path)
console.log(count, 'track segments in', Object.keys(cells).length, 'cells')
