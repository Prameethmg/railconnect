import type { Proximity } from '../types/proximity'
import { getBookingLocation } from '../services/location'
import { useEffect, useMemo, useState } from 'react'
import { AlertCircle, ArrowRight, CalendarDays, ChevronRight, Clock3, LocateFixed, LoaderCircle, QrCode, ShieldCheck } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { JourneyRoute } from '../components/JourneyRoute'
import { PassengerSelector } from '../components/PassengerSelector'
import { createBooking, getBookingSessionToken, resolveBookingSession, saveBookingSessionToken, updateBooking } from '../services/bookingService'
import { getStations, requestFareQuote } from '../services/railwayService'
import { createStationQrBookingSession } from '../services/stationQrService'
import { TRAIN_CATEGORIES, trainCategoryLabel, type TrainCategory, type FareQuote, type Station } from '../types/booking'
import { formatPaise } from '../utils/currency'
import { apiRequest } from '../services/apiClient'
import { StationQrScanner } from '../components/StationQrScanner'

function today() { return new Date().toISOString().slice(0, 10) }
function formatRemaining(seconds: number) { return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` }

function distanceLabel(meters: number) {
  if (meters < 1000) return meters + ' m'
  return (meters / 1000).toFixed(meters < 100000 ? 2 : 0) + ' km'
}

export function BookingPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const qrToken = searchParams.get('token')
  const sessionParam = searchParams.get('session')
  const editBookingId = searchParams.get('bookingId')
  const scannerRequested = searchParams.get('method') === 'station'
  const [stations, setStations] = useState<Station[]>([])
  const [sourceId, setSourceId] = useState(searchParams.get('from') ?? '')
  const [destinationId, setDestinationId] = useState(searchParams.get('to') ?? '')
  const [journeyDate, setJourneyDate] = useState(searchParams.get('journeyDate') ?? today())
  const [trainCategory, setTrainCategory] = useState<TrainCategory>(() => TRAIN_CATEGORIES.find(category => category === searchParams.get('trainCategory')) ?? 'Passenger/MEMU')
  const [adultCount, setAdultCount] = useState(1)
  const [childCount, setChildCount] = useState(0)
  const [quote, setQuote] = useState<FareQuote | null>(null)
  const [loading, setLoading] = useState(true)
  const [quoteLoading, setQuoteLoading] = useState(false)
  const [locked, setLocked] = useState(false)
  const [token, setToken] = useState('')
  const [sessionExpiresAt, setSessionExpiresAt] = useState('')
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null)
  const [qrDestinations, setQrDestinations] = useState<Station[]>()
  const [authorizing, setAuthorizing] = useState(false)
  const [proximity, setProximity] = useState<Proximity>()
  const [scanRequired, setScanRequired] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const source = useMemo(() => stations.find((station) => station.id === sourceId), [stations, sourceId])
  const destination = useMemo(() => stations.find((station) => station.id === destinationId), [stations, destinationId])
  const passengerCount = adultCount + childCount
  const maxPassengers = quote?.maxPassengers ?? 6

  useEffect(() => {
    if (!sessionExpiresAt) { setRemainingSeconds(null); return }
    const update = () => setRemainingSeconds(Math.max(0, Math.ceil((Date.parse(sessionExpiresAt) - Date.now()) / 1000)))
    update()
    const timer = window.setInterval(update, 1_000)
    return () => window.clearInterval(timer)
  }, [sessionExpiresAt])

  useEffect(() => {
    if (remainingSeconds !== 0 || !token) return
    setToken('')
    setSessionExpiresAt('')
    setError('Your booking session has expired. Start a new location check or scan a fresh station QR.')
  }, [remainingSeconds, token])

  useEffect(() => {
    getStations().then(setStations).catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : 'Unable to load stations.')
    }).finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    if (!qrToken) return
    setLoading(true)
    createStationQrBookingSession(qrToken).then((session) => {
      setToken(session.sessionToken)
      setSessionExpiresAt(session.expiresAt)
      setSourceId(session.source.id)
      setDestinationId('')
      setQrDestinations(session.destinations)
      setSearchParams({}, { replace: true })
    }).catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : 'This station QR could not start a booking.')
    }).finally(() => setLoading(false))
  }, [qrToken, setSearchParams])

  useEffect(() => {
    if (!sessionParam) return
    setLoading(true)
    resolveBookingSession(sessionParam).then((session) => {
      setToken(sessionParam)
      setSessionExpiresAt(session.expiresAt)
      setSourceId(session.source.id)
      setDestinationId(session.bookingId || session.eligibility === 'route' ? session.destination.id : '')
      setLocked(Boolean(session.bookingId) || session.eligibility === 'route')
      setQrDestinations(session.eligibility === 'station' ? session.destinations : undefined)
      if (session.bookingId) {
        saveBookingSessionToken(session.bookingId, sessionParam)
        navigate(`/checkout?bookingId=${encodeURIComponent(session.bookingId)}`, { replace: true })
      } else {
        setSearchParams({}, { replace: true })
      }
    }).catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : 'This booking session has expired.')
    }).finally(() => setLoading(false))
  }, [sessionParam, setSearchParams, navigate])

  useEffect(() => {
    if (!editBookingId || qrToken || sessionParam) return
    const credential = getBookingSessionToken(editBookingId)
    if (!credential) return
    let cancelled = false
    resolveBookingSession(credential).then(({ booking, expiresAt }) => {
      if (cancelled || booking?.bookingId !== editBookingId) return
      setSourceId(booking.sourceId)
      setDestinationId(booking.destinationId)
      setJourneyDate(booking.journeyDate)
      setTrainCategory(booking.trainCategory)
      setAdultCount(booking.adultCount)
      setChildCount(booking.childCount)
      setLocked(true)
      setToken(credential)
      setSessionExpiresAt(expiresAt)
    }).catch((cause: unknown) => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : 'Unable to reopen booking.')
    })
    return () => { cancelled = true }
  }, [editBookingId, qrToken, sessionParam])

  useEffect(() => {
    if (!token || !sourceId || !destinationId || sourceId === destinationId) {
      setQuote(null)
      return
    }
    const controller = new AbortController()
    setQuote(null)
    setQuoteLoading(true)
    setError('')
    requestFareQuote({ sourceId, destinationId, adultCount, childCount, trainCategory }, controller.signal)
      .then(value => { if (!controller.signal.aborted) setQuote(value) })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Unable to calculate fare.')
      })
      .finally(() => { if (!controller.signal.aborted) setQuoteLoading(false) })
    return () => controller.abort()
  }, [token, sourceId, destinationId, adultCount, childCount, trainCategory])

  async function authorizeLocation() {
    setScanRequired(false)
    setProximity(undefined)
    setError('')
    setAuthorizing(true)
    try {
      const location = await getBookingLocation()
      const { sessionToken, expiresAt, proximity } = await apiRequest<{ sessionToken: string; expiresAt: string; proximity: Proximity }>('/api/location/booking-sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(location),
      })
      setProximity(proximity)
      if (editBookingId) setSearchParams({}, { replace: true })
      setToken(sessionToken)
      setSessionExpiresAt(expiresAt)
    } catch (cause) {
      setProximity((cause as { proximity?: Proximity })?.proximity)
      if ((cause as { status?: number })?.status === 403) setScanRequired(true)
      setError(cause instanceof Error ? cause.message : 'Location permission was denied or a reliable fix was unavailable.')
    } finally {
      setAuthorizing(false)
    }
  }

  async function authorizeStationQr(tokenValue: string) {
    setError('')
    setAuthorizing(true)
    try {
      const session = await createStationQrBookingSession(tokenValue)
      setToken(session.sessionToken)
      setSessionExpiresAt(session.expiresAt)
      setSourceId(session.source.id)
      setDestinationId('')
      setQrDestinations(session.destinations)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'This station QR could not start a booking.')
    } finally {
      setAuthorizing(false)
    }
  }

  function changeAdults(count: number) { setAdultCount(Math.max(1, Math.min(count, maxPassengers - childCount))) }
  function changeChildren(count: number) { setChildCount(Math.max(0, Math.min(count, maxPassengers - adultCount))) }

  async function continueToPayment() {
    if (!quote || quoteLoading || quote.trainCategory !== trainCategory || quote.sourceId !== sourceId || quote.destinationId !== destinationId || quote.adultCount !== adultCount || quote.childCount !== childCount || !source || !destination || !journeyDate) return
    setSubmitting(true)
    setError('')
    try {
      const request = { sourceId: source.id, destinationId: destination.id, journeyDate, adultCount, childCount, trainCategory }
      const booking = editBookingId ? await updateBooking(editBookingId, request) : await createBooking(request, token)
      if (!editBookingId) saveBookingSessionToken(booking.bookingId, token)
      navigate(`/checkout?bookingId=${encodeURIComponent(booking.bookingId)}`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to prepare payment.')
    } finally { setSubmitting(false) }
  }

  return (
    <main className="site-container booking-page passenger-booking">
      <div className="page-title">
        <span className="flow-eyebrow">UNRESERVED · SECOND CLASS</span>
        <h1>{token ? 'Plan your journey' : 'Book an unreserved ticket'}</h1>
        <p>{token ? 'Choose your stations, train category and passengers.' : 'Start with a location check or a rotating station QR.'} A seat is not reserved.</p>
      </div>
      {sessionStorage.getItem('railconnect.whatsapp') && <p className="coverage-note">Your ticket will be sent to the WhatsApp chat that opened this link.</p>}
      {proximity && <section className="gps-distances" aria-label="Last location check" role="status">
        <div><span>Nearest station</span><strong>{distanceLabel(proximity.stationMeters)}</strong><span>{proximity.stationName}</span></div>
        <div><span>Nearest track</span><strong>{distanceLabel(proximity.trackMeters)}</strong><span>Railway line</span></div>
        <small>GPS accuracy ±{proximity.accuracy} m · {proximity.outsideCoverage ? 'Remote demo · Distances refer to the Delhi map only. Local tracks are not checked.' : 'Estimated straight-line distances at last check'}</small>
      </section>}
      {loading && <div className="loading-state"><LoaderCircle size={19} className="loading-icon" /> Opening secure booking…</div>}
      {error && <div className="state-card state-card--error" role="alert"><AlertCircle size={18} /><div><strong>Booking needs attention</strong><p>{error}</p></div></div>}
      {!loading && !token && <section className="booking-entry" aria-label="Booking methods">
        <div className="booking-methods">
          <div className="booking-method-panel">
            <LocateFixed className="method-icon" size={21} />
            <h2>Outside the station</h2>
            <p>Test Delhi routes from anywhere. Near a Delhi station or track, scan the station QR.</p>
            <button className="primary-button" disabled={authorizing} onClick={authorizeLocation}>
              {authorizing ? 'Checking location…' : 'Check my location'} <ArrowRight size={17} />
            </button>
          </div>
          <div className="booking-method-panel" id="station-qr">
            <QrCode className="method-icon" size={21} />
            <h2>At the station</h2>
            <p>Scan the current QR on the station display.</p>
            <StationQrScanner key={String(scanRequired)} autoOpen={scannerRequested || scanRequired} onToken={authorizeStationQr} />
          </div>
        </div>
        <p className="coverage-note"><ShieldCheck size={17} /> GPS accuracy counts toward both limits. We check again before ticket issue. Track data © OpenStreetMap contributors.</p>
      </section>}
      {!loading && token && <div className="booking-layout">
        <div className="booking-main">
          <JourneyRoute source={source} destination={destination} stations={stations} sourceCode={sourceId} destinationCode={destinationId} fieldsLocked={locked} sourceLocked={Boolean(qrDestinations)} eligibleDestinations={qrDestinations} onSourceChange={(code) => { setSourceId(code); setDestinationId('') }} onDestinationChange={setDestinationId} />
          <section className="content-card journey-date-card">
            <div className="section-title"><span className="section-step">01</span><div><h2>Journey date</h2><p>Select the date you plan to travel.</p></div></div>
            <label className="date-field"><CalendarDays size={18} /><span className="date-field__copy"><small>TRAVEL DATE</small><strong>{journeyDate}</strong></span><input type="date" min={today()} value={journeyDate} onChange={(event) => setJourneyDate(event.target.value)} /></label>
          </section>
          <section className="content-card">
            <div className="section-title"><span className="section-step">02</span><div><h2>Train type</h2><p>Choose the fare category, not a specific train.</p></div></div>
            <fieldset className="train-category-options" aria-label="Train type">
              {TRAIN_CATEGORIES.map(category => <label key={category} className={`train-category-option${trainCategory === category ? ' selected' : ''}`}>
                <input type="radio" name="trainCategory" value={category} checked={trainCategory === category} onChange={() => { setQuote(null); setTrainCategory(category) }}/>
                <span><strong>{trainCategoryLabel(category)}</strong><small>{category === 'Superfast' ? 'Superfast fare and applicable surcharge' : category === 'Mail/Express' ? 'Mail and express fare' : 'Ordinary passenger fare'}</small></span>
              </label>)}
            </fieldset>
          </section>
          <section className="content-card passenger-section">
            <div className="section-title"><span className="section-step">03</span><div><h2>Passengers and class</h2><p>Second Class — Unreserved</p></div></div>
            <PassengerSelector adultCount={adultCount} childCount={childCount} minAdults={1} maxPassengers={maxPassengers} onAdultCountChange={changeAdults} onChildCountChange={changeChildren} />
            <p className="fare-rule-note">{quote?.ruleDescription ?? 'Select a valid route to calculate the demonstration fare.'}</p>
          </section>
          <p className="demo-disclaimer"><ShieldCheck size={16} /> Station QR links create a private, time-limited session. Fares and railway data in this student prototype are fictional.</p>
        </div>
        <aside className="booking-summary">
          <div className="summary-header"><div><span className="summary-kicker">UNRESERVED TICKET</span><h2>Review your trip</h2></div><span className="demo-tag">DEMO</span></div>
          {remainingSeconds !== null && <div className={`session-countdown${remainingSeconds < 60 ? ' session-countdown--urgent' : ''}`}><Clock3 size={16} /><span>Session expires in <strong>{formatRemaining(remainingSeconds)}</strong></span></div>}
          <div className="summary-detail"><span>From</span><strong>{source?.name ?? 'Select station'}</strong></div>
          <div className="summary-detail"><span>To</span><strong>{destination?.name ?? 'Select destination'}</strong></div>
          <div className="summary-detail"><span>Passengers</span><strong>{passengerCount}</strong></div>
          <div className="summary-detail"><span>Train type</span><strong>{trainCategoryLabel(trainCategory)}</strong></div>
          <div className="summary-detail"><span>Class</span><strong>Second Class — Unreserved</strong></div><div className="summary-divider" />
          <div className="fare-row"><span>Base fare</span><strong>{quoteLoading ? 'Calculating…' : quote ? formatPaise(quote.baseFarePaise) : '—'}</strong></div>
          <div className="fare-row"><span>Applicable surcharge</span><strong>{quoteLoading ? '…' : quote ? formatPaise(quote.surchargePaise) : '—'}</strong></div>
          <div className="fare-total"><span>Total payable</span><strong>{quoteLoading ? '…' : quote ? formatPaise(quote.totalFarePaise) : '—'}</strong></div>
          <button className="primary-button desktop-payment" type="button" disabled={!quote || quoteLoading || submitting || quote.trainCategory !== trainCategory || quote.sourceId !== sourceId || quote.destinationId !== destinationId || quote.adultCount !== adultCount || quote.childCount !== childCount} onClick={continueToPayment}>{submitting ? 'Preparing checkout…' : 'Continue to simulated UPI'}<ChevronRight size={18} /></button>
          <p className="unreserved-note">Payment confirmation is required before a digital ticket is issued.</p>
        </aside>
        <div className="mobile-payment-bar">
          <div><small>{remainingSeconds === null ? 'TOTAL PAYABLE' : `SESSION ${formatRemaining(remainingSeconds)}`}</small><strong>{quote ? formatPaise(quote.totalFarePaise) : '—'}</strong></div>
          <button className="primary-button" type="button" disabled={!quote || quoteLoading || submitting} onClick={continueToPayment}>{submitting ? 'Preparing…' : 'Continue to payment'}</button>
        </div>
      </div>}
    </main>
  )
}
