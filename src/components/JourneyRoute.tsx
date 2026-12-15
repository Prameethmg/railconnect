import { ArrowRight, MapPin } from 'lucide-react'
import type { Station } from '../types/booking'

interface JourneyRouteProps {
  source?: Station
  destination?: Station
  stations: Station[]
  sourceCode: string
  destinationCode: string
  fieldsLocked: boolean
  sourceLocked?: boolean
  eligibleDestinations?: Station[]
  onSourceChange: (code: string) => void
  onDestinationChange: (code: string) => void
}

export function JourneyRoute({
  source,
  destination,
  stations,
  sourceCode,
  destinationCode,
  fieldsLocked,
  sourceLocked,
  eligibleDestinations = stations,
  onSourceChange,
  onDestinationChange,
}: JourneyRouteProps) {
  return (
    <section className="journey-card" aria-label="Journey route">
      <div className="journey-card__heading">
        <div>
          <span className="eyebrow">JOURNEY ROUTE</span>
          <h2>Journey stations</h2>
        </div>
        <span className="route-source">{fieldsLocked ? 'QR route' : 'Choose route'}</span>
      </div>
      <div className="journey-stations">
        <div className="journey-station">
          <span className="station-label"><MapPin size={15} /> FROM</span>
          {fieldsLocked || sourceLocked ? (
            <strong>{source?.name ?? 'Unknown station'}</strong>
          ) : (
            <select
              className="station-select"
              aria-label="Source station"
              value={stations.some((station) => station.id === sourceCode) ? sourceCode : ''}
              onChange={(event) => onSourceChange(event.target.value)}
            >
              <option value="">Select source station</option>
              {stations.map((station) => (
                <option key={station.id} value={station.id}>{station.name} ({station.id})</option>
              ))}
            </select>
          )}
          <span className="station-code">Station code · {(source?.id ?? sourceCode) || '—'}</span>
        </div>
        <ArrowRight className="journey-direction" size={22} aria-hidden="true" />
        <div className="journey-station journey-station--destination">
          <span className="station-label"><MapPin size={15} /> TO</span>
          {fieldsLocked ? (
            <strong>{destination?.name ?? 'Unknown station'}</strong>
          ) : (
            <select
              className="station-select"
              aria-label="Destination station"
              value={eligibleDestinations.some((station) => station.id === destinationCode) ? destinationCode : ''}
              onChange={(event) => onDestinationChange(event.target.value)}
            >
              <option value="">Select destination station</option>
              {eligibleDestinations.filter((station) => station.id !== sourceCode).map((station) => (
                <option key={station.id} value={station.id}>{station.name} ({station.id})</option>
              ))}
            </select>
          )}
          <span className="station-code">Station code · {(destination?.id ?? destinationCode) || '—'}</span>
        </div>
      </div>
      <div className="route-readonly">
        {fieldsLocked
          ? 'Source and destination are fixed for this route-specific booking.'
          : 'Select your source and destination to calculate an unreserved route fare.'}
      </div>
    </section>
  )
}
