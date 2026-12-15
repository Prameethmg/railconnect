import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export interface GeoPoint { latitude: number; longitude: number }

type Bounds = { south: number; west: number; north: number; east: number }
type CompactRailSegment = [number, number, number, number]

interface CoverageArea {
  id: string
  bounds: Bounds
  /** The source data was extracted beyond `bounds` by this many metres. */
  paddingMeters: number
  complete: boolean
  sourceExtract: string
}

interface LocalRailGeometry {
  schemaVersion: 1
  generatedAt: string
  cellSizeDegrees: number
  source: {
    name: string
    attribution: string
    license: string
    extracts: Array<{ url: string; sha256: string }>
  }
  coverage: CoverageArea[]
  cells: Record<string, CompactRailSegment[]>
}

export class RailwayGeometryError extends Error {
  constructor(message: string, readonly reason: 'near-track' | 'unavailable') {
    super(message)
  }
}

const METRES_PER_DEGREE_LATITUDE = 111_320
let cachedGeometry: LocalRailGeometry | undefined
let testGeometry: LocalRailGeometry | undefined

function numberSetting(name: string, fallback: number, minimum: number, maximum: number) {
  const value = Number(process.env[name])
  return Number.isFinite(value) && value >= minimum && value <= maximum ? value : fallback
}

function isFiniteCoordinate(latitude: unknown, longitude: unknown) {
  return Number.isFinite(latitude) && Number.isFinite(longitude) &&
    Math.abs(latitude as number) <= 90 && Math.abs(longitude as number) <= 180
}

function isBounds(value: unknown): value is Bounds {
  if (!value || typeof value !== 'object') return false
  const bounds = value as Bounds
  return isFiniteCoordinate(bounds.south, bounds.west) && isFiniteCoordinate(bounds.north, bounds.east) &&
    bounds.south < bounds.north && bounds.west < bounds.east
}

function isSegment(value: unknown): value is CompactRailSegment {
  return Array.isArray(value) && value.length === 4 &&
    isFiniteCoordinate(value[0], value[1]) && isFiniteCoordinate(value[2], value[3])
}

function isLocalRailGeometry(value: unknown): value is LocalRailGeometry {
  if (!value || typeof value !== 'object') return false
  const geometry = value as Partial<LocalRailGeometry>
  return geometry.schemaVersion === 1 && typeof geometry.generatedAt === 'string' &&
    Number.isFinite(geometry.cellSizeDegrees) && geometry.cellSizeDegrees! >= 0.005 && geometry.cellSizeDegrees! <= 0.1 &&
    !!geometry.source && typeof geometry.source.name === 'string' &&
    geometry.source.attribution === '© OpenStreetMap contributors' && geometry.source.license === 'ODbL-1.0' &&
    Array.isArray(geometry.source.extracts) && geometry.source.extracts.every((extract) =>
      !!extract && typeof extract.url === 'string' && /^[a-f0-9]{64}$/i.test(extract.sha256),
    ) &&
    Array.isArray(geometry.coverage) && geometry.coverage.length > 0 && geometry.coverage.every((area) =>
      !!area && typeof area.id === 'string' && isBounds(area.bounds) &&
      Number.isFinite(area.paddingMeters) && area.paddingMeters >= 0 &&
      typeof area.complete === 'boolean' && typeof area.sourceExtract === 'string',
    ) &&
   !!geometry.cells && typeof geometry.cells === 'object' &&
Object.keys(geometry.cells).length > 0 &&
Object.values(geometry.cells).some((segments) =>
  Array.isArray(segments) && segments.length > 0
) &&
    Object.values(geometry.cells).every((segments) => Array.isArray(segments) && segments.every(isSegment))
}

function geometryFilePath() {
  return resolve(process.cwd(), process.env.RAIL_GEOMETRY_FILE ?? 'server/data/railway-geometry.json')
}

function unavailable(message: string): never {
  throw new RailwayGeometryError(message, 'unavailable')
}

function loadGeometry() {
  if (testGeometry) return testGeometry
  if (cachedGeometry) return cachedGeometry
  const file = geometryFilePath()
  if (!existsSync(file)) {
    unavailable('Local railway geometry is not installed. No booking was created; use the station QR or prepare an approved coverage extract.')
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (!isLocalRailGeometry(parsed)) throw new Error('invalid schema')
    cachedGeometry = parsed
    return cachedGeometry
  } catch {
    unavailable('Local railway geometry is invalid or incomplete. No booking was created; use the station QR or refresh the approved coverage extract.')
  }
}

function cellKey(point: GeoPoint, cellSizeDegrees: number) {
  return `${Math.floor(point.latitude / cellSizeDegrees)}:${Math.floor(point.longitude / cellSizeDegrees)}`
}

function pointIsInside(bounds: Bounds, point: GeoPoint, paddingMeters: number) {
  const latitudePadding = paddingMeters / METRES_PER_DEGREE_LATITUDE
  const longitudePadding = paddingMeters /
    (METRES_PER_DEGREE_LATITUDE * Math.max(0.1, Math.cos(point.latitude * Math.PI / 180)))
  return point.latitude >= bounds.south + latitudePadding && point.latitude <= bounds.north - latitudePadding &&
    point.longitude >= bounds.west + longitudePadding && point.longitude <= bounds.east - longitudePadding
}

function coveredAreaFor(point: GeoPoint, coverage: CoverageArea[], requiredPaddingMeters: number) {
  const matching = coverage.find((area) => pointIsInside(area.bounds, point, requiredPaddingMeters))
  if (!matching) {
    unavailable('This location is outside the installed railway-geometry coverage. No booking was created; use the station QR or install coverage for this area.')
  }
  if (!matching.complete || matching.paddingMeters < requiredPaddingMeters) {
    unavailable('Installed railway geometry is incomplete at this location. No booking was created; use the station QR or refresh the approved coverage extract.')
  }
  return matching
}

function pointToSegmentMeters(point: GeoPoint, segment: CompactRailSegment) {
  const [startLatitude, startLongitude, endLatitude, endLongitude] = segment
  const latitudeScale = METRES_PER_DEGREE_LATITUDE
  const longitudeScale = METRES_PER_DEGREE_LATITUDE * Math.cos(point.latitude * Math.PI / 180)
  const startX = (startLongitude - point.longitude) * longitudeScale
  const startY = (startLatitude - point.latitude) * latitudeScale
  const endX = (endLongitude - point.longitude) * longitudeScale
  const endY = (endLatitude - point.latitude) * latitudeScale
  const deltaX = endX - startX
  const deltaY = endY - startY
  const lengthSquared = deltaX ** 2 + deltaY ** 2
  const ratio = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, -(startX * deltaX + startY * deltaY) / lengthSquared))
  return Math.hypot(startX + ratio * deltaX, startY + ratio * deltaY)
}

function nearbySegments(point: GeoPoint, geometry: LocalRailGeometry, searchRadiusMeters: number) {
  const latitudeCells = Math.ceil(searchRadiusMeters / (METRES_PER_DEGREE_LATITUDE * geometry.cellSizeDegrees)) + 1
  const longitudeCells = Math.ceil(searchRadiusMeters /
    (METRES_PER_DEGREE_LATITUDE * Math.max(0.1, Math.cos(point.latitude * Math.PI / 180)) * geometry.cellSizeDegrees)) + 1
  const baseLatitude = Math.floor(point.latitude / geometry.cellSizeDegrees)
  const baseLongitude = Math.floor(point.longitude / geometry.cellSizeDegrees)
  const segments = new Map<string, CompactRailSegment>()
  for (let latitude = baseLatitude - latitudeCells; latitude <= baseLatitude + latitudeCells; latitude += 1) {
    for (let longitude = baseLongitude - longitudeCells; longitude <= baseLongitude + longitudeCells; longitude += 1) {
      for (const segment of geometry.cells[`${latitude}:${longitude}`] ?? []) {
        segments.set(segment.join(','), segment)
      }
    }
  }
  return [...segments.values()]
}

/**
 * Verifies only against installed OSM-derived geometry. It never calls a map
 * service at booking time. A point without complete, padded local coverage fails closed.
 */
export async function verifyRailwayProximity(point: GeoPoint, accuracyMeters: number) {
  const geometry = loadGeometry()
  const exclusionMeters = numberSetting('RAILWAY_TRACK_EXCLUSION_METERS', 150, 20, 2_000)
  const requiredPaddingMeters = exclusionMeters + accuracyMeters
  coveredAreaFor(point, geometry.coverage, requiredPaddingMeters)
  const distanceMeters = nearbySegments(point, geometry, requiredPaddingMeters)
    .reduce((nearest, segment) => Math.min(nearest, pointToSegmentMeters(point, segment)), Number.POSITIVE_INFINITY)
  if (distanceMeters <= requiredPaddingMeters) {
    throw new RailwayGeometryError(
      'This location is too close to mapped railway track geometry for outside-station booking. Please use the station QR if eligible.',
      'near-track',
    )
  }
  return { nearestTrackDistanceMeters: Number.isFinite(distanceMeters) ? Math.round(distanceMeters) : null }
}

export function clearRailwayGeometryCacheForTests() {
  cachedGeometry = undefined
  testGeometry = undefined
}

/** Test-only hook; production data must be loaded from the local, attributed index. */
export function setRailwayGeometryForTests(geometry: LocalRailGeometry | undefined) {
  testGeometry = geometry
  cachedGeometry = undefined
}

export function railGeometryCellKeyForTests(point: GeoPoint, cellSizeDegrees: number) {
  return cellKey(point, cellSizeDegrees)
}
