import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Expand, LoaderCircle, RefreshCw, ShieldAlert } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { rotateStationQrTokens } from '../services/stationQrService'
import type { StationQrBatch } from '../types/stationQr'

type DisplayResource =
  | { status: 'loading' }
  | { status: 'success'; key: string; data: StationQrBatch }
  | { status: 'error'; key: string; error: string }

function formatRefreshCountdown(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  const remainingSeconds = seconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`
}

function formatRefreshTime(value: string) {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(value))
}

export function StationDisplayPage() {
  const { stationCode: rawStationCode = '' } = useParams()
  const stationCode = rawStationCode.trim().toUpperCase()
  const [resource, setResource] = useState<DisplayResource>({ status: 'loading' })
  const [rotation, setRotation] = useState(0)
  const [completedRotation, setCompletedRotation] = useState(-1)
  const [now, setNow] = useState(0)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [fullscreenError, setFullscreenError] = useState('')
  const [key, setKey] = useState('')
  const [keyInput, setKeyInput] = useState('')
  const requestId = useRef(0)

  const qrData = resource.status === 'success' && resource.key === stationCode
    ? resource.data
    : null
  const error = resource.status === 'error' && resource.key === stationCode
    ? resource.error
    : ''
  const isRefreshing = completedRotation !== rotation
  const expiresAt = qrData ? Date.parse(qrData.expiresAt) : 0
  const secondsUntilRefresh = qrData
    ? Math.max(0, Math.ceil((expiresAt - now) / 1000))
    : 0
  const canDisplayCodes = Boolean(qrData && secondsUntilRefresh > 0)

  useEffect(() => {
    if (!key) return
    const currentRequestId = ++requestId.current
    const controller = new AbortController()
    rotateStationQrTokens(stationCode, key, controller.signal)
      .then((data) => {
        if (requestId.current !== currentRequestId) return
        setResource({ status: 'success', key: stationCode, data })
        setCompletedRotation(rotation)
        setNow(Date.now())
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted || requestId.current !== currentRequestId) return
        setResource({
          status: 'error',
          key: stationCode,
          error: cause instanceof Error ? cause.message : 'Unable to load station QR codes.',
        })
        setCompletedRotation(rotation)
      })
    return () => {
      requestId.current += 1
      controller.abort()
    }
  }, [rotation, stationCode, key])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!qrData || isRefreshing) return
    const timer = window.setTimeout(
      () => setRotation((current) => current + 1),
      Math.max(0, expiresAt - Date.now()),
    )
    return () => window.clearTimeout(timer)
  }, [expiresAt, isRefreshing, qrData])

  useEffect(() => {
    function syncFullscreenState() {
      setIsFullscreen(Boolean(document.fullscreenElement))
    }
    document.addEventListener('fullscreenchange', syncFullscreenState)
    return () => document.removeEventListener('fullscreenchange', syncFullscreenState)
  }, [])

  const retryRefresh = useCallback(() => {
    setRotation((current) => current + 1)
  }, [])

  async function toggleFullscreen() {
    setFullscreenError('')
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
      } else {
        await document.documentElement.requestFullscreen()
      }
    } catch (cause) {
      setFullscreenError(cause instanceof Error
        ? cause.message
        : 'Fullscreen mode is not available in this browser.')
    }
  }

  if (!key) return (
    <main className="site-container station-display">
      <form onSubmit={(event) => { event.preventDefault(); setKey(keyInput.trim()); setKeyInput('') }}>
        <label>Station display key <input type="password" required value={keyInput} onChange={(event) => setKeyInput(event.target.value)} /></label>
        <button className="primary-button">Open display</button>
      </form>
    </main>
  )

  if (resource.status === 'loading' && !qrData) {
    return (
      <main className="station-display site-container">
        <div className="loading-state" role="status">
          <LoaderCircle size={20} className="loading-icon" /> Loading station QR codes…
        </div>
      </main>
    )
  }

  if (error) {
    return (
      <main className="station-display site-container">
        <div className="station-display__error" role="alert">
          <ShieldAlert size={25} />
          <div>
            <h1>Station QR codes unavailable</h1>
            <p>{error}</p>
            <button type="button" className="secondary-button" onClick={() => setKey('')}>Enter another key</button>
            <button type="button" className="secondary-button" onClick={retryRefresh}>
              <RefreshCw size={15} /> Retry connection
            </button>
          </div>
        </div>
      </main>
    )
  }

  if (!qrData) return null

  const isLive = canDisplayCodes && !error
  const lastRefresh = formatRefreshTime(qrData.createdAt)

  return (
    <main className={`station-display site-container${isFullscreen ? ' station-display--fullscreen' : ''}`}>
      <div className="station-display__top">
        <div>
          <span className="station-display__eyebrow">STATION QR DISPLAY</span>
          <h1>{qrData.station.name} <span>({qrData.station.id})</span></h1>
          <p>Scan to start an unreserved booking from this station.</p>
        </div>
        <button type="button" className="secondary-button station-fullscreen" onClick={toggleFullscreen}>
          <Expand size={16} /> {isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
        </button>
      </div>

      <section className="station-display__intro" aria-labelledby="station-qr-heading">
        <div>
          <span className="station-display__eyebrow">UNRESERVED RAIL TRAVEL</span>
          <h2 id="station-qr-heading">Scan to Book Your General Ticket</h2>
        </div>
        <div className={`station-qr-status${isLive ? ' station-qr-status--live' : ''}`} role="status">
          <span aria-hidden="true" />
          {isRefreshing ? 'Refreshing QR codes…' : isLive ? 'QR codes active' : 'QR codes expired'}
        </div>
      </section>

      {canDisplayCodes ? (
        <div className="station-qr-grid">
          {qrData.qrCodes.map((qrCode) => (
            <article className="station-qr-card" key={qrCode.id}>
              <div className="station-qr-card__heading">
                <span>DEPARTURE STATION</span>
                <strong>{qrData.station.name}</strong>
              </div>
              <div className="station-qr-code">
                <QRCodeSVG
                  value={qrCode.bookingUrl}
                  size={280}
                  level="H"
                  marginSize={4}
                  title={`Booking QR for ${qrData.station.name}`}
                />
              </div>
              <p>Choose your destination after scanning.</p>
            </article>
          ))}
        </div>
      ) : (
        <div className="state-card state-card--error" role="status">
          <ShieldAlert size={19} />
          <div>
            <strong>These QR codes have expired</strong>
            <p>New route codes are being requested. Please wait for the display to refresh.</p>
          </div>
        </div>
      )}

      <section className="station-display__footer" aria-label="QR instructions and status">
        <div className="station-instructions">
          <h2>How to book</h2>
          {qrData.linkMode === 'arattai' ? (
            <ol>
              <li>Scan this station’s QR code.</li>
              <li>Open Arattai Business Chat and send the route token.</li>
              <li>Open the secure booking link returned in the chat.</li>
            </ol>
          ) : (
            <ol>
              <li>Scan this station’s QR code.</li>
              <li>Choose an eligible train and passenger count.</li>
              <li>Review the fare and continue to booking.</li>
            </ol>
          )}
          <p className="station-presence-note">
            A live QR can be shared. It cannot verify physical presence at the station.
          </p>
        </div>
        <div className="station-refresh-details">
          <div>
            <span>QR refresh in</span>
            <strong>{formatRefreshCountdown(secondsUntilRefresh)}</strong>
          </div>
          <div>
            <span>Last refreshed</span>
            <strong>{lastRefresh}</strong>
          </div>
          <div>
            <span>Refresh interval</span>
            <strong>{qrData.refreshIntervalSeconds} seconds</strong>
          </div>
        </div>
      </section>
      {fullscreenError && <p className="station-display__fullscreen-error" role="alert">{fullscreenError}</p>}
    </main>
  )
}
