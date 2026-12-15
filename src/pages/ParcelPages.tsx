import { createContext, useContext, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { currentLanguage, setLanguage } from '../language'
import { apiRequest } from '../services/apiClient'
import { getStations } from '../services/railwayService'
import type { Station } from '../types/booking'
import { hasDelivery, hasPickup, parcelCategories, type ParcelMode, type ParcelQuote, type ParcelView } from '../types/parcel'
import { formatPaise } from '../utils/currency'
import './parcel.css'

const modeLabels: Record<ParcelMode, string> = {
  'door-door': 'Door to Door', 'door-station': 'Door to Station',
  'station-door': 'Station to Door', 'station-station': 'Station to Station',
}
const stageLabels: Record<string, string> = {
  confirmed: 'Booking confirmed', 'pickup-scheduled': 'Pickup scheduled', 'picked-up': 'Parcel picked up',
  'at-origin': 'Received at origin railway station', accepted: 'Parcel verified and accepted',
  dispatched: 'Dispatched by rail', 'at-destination': 'Arrived at destination railway station',
  'out-for-delivery': 'Out for delivery', delivered: 'Delivered', 'ready-for-collection': 'Ready for collection',
  collected: 'Collected',
}
const storageKey = 'railconnect.parcel.'
function request<T>(path: string, body?: object, token?: string) {
  const headers: Record<string, string> = {}
  if (body) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`
  return apiRequest<T>('/api' + path, {
    method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined,
  })
}

function revealError(node: HTMLParagraphElement | null) {
  node?.scrollIntoView({ block: 'center' })
}

function errorText(error: unknown) { return error instanceof Error ? error.message : 'Something went wrong.' }
function Money({ amount }: { amount: number }) {
  return <strong translate="no">{formatPaise(amount)}</strong>
}
function Breakdown({ quote }: { quote: ParcelQuote }) {
  return <dl className="parcel-breakdown">
    <dt>Rail transportation</dt><dd><Money amount={quote.rail} /></dd>
    <dt>Doorstep pickup</dt><dd><Money amount={quote.pickup} /></dd>
    <dt>Doorstep delivery</dt><dd><Money amount={quote.delivery} /></dd>
    <dt>Packaging</dt><dd><Money amount={quote.packaging} /></dd>
    <dt>Total estimate</dt><dd><Money amount={quote.total} /></dd>
  </dl>
}

type Errors = Record<string, string>
const FieldErrors = createContext<Errors>({})
const quoteFields = ['sourceId', 'destinationId', 'quantity', 'weight', 'length', 'width', 'height', 'packaging']

function validate(form: HTMLFormElement, estimate: boolean) {
  const errors: Errors = {}
  const data = new FormData(form)
  for (const field of form.elements) {
    if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement)) continue
    const { name, value, validity } = field
    if (!field.required || (estimate && !quoteFields.includes(name))) continue
    if (validity.badInput) errors[name] = 'Enter a number.'
    else if (validity.valueMissing || !value.trim()) errors[name] = name === 'declared' ? 'Confirm the declaration.' : 'Required'
    else if (name === 'destinationId' && data.get('sourceId') === value) errors[name] = 'Choose a different station.'
    else if (field.type === 'tel' && (!/^\+?[0-9][0-9 ()-]*$/.test(value.trim()) || !/^\d{8,15}$/.test(value.replace(/\D/g, '')))) errors[name] = 'Enter 8 to 15 digits.'
    else if (name === 'parcelId' && !/^PCL-[A-F0-9]{24}$/i.test(value.trim())) errors[name] = 'Enter the full PCL- code.'
    else if (name === 'trackingKey' && !/^[\w-]{43}$/.test(value.trim())) errors[name] = 'Copy the full private key.'
    else if (!validity.valid) errors[name] = field.validationMessage
  }
  return errors
}

function useValidation() {
  const [errors, setErrors] = useState<Errors>({})
  const stage = useRef<boolean | null>(null)
  function check(form: HTMLFormElement, estimate = false) {
    stage.current = estimate
    const issues = validate(form, estimate)
    setErrors(issues)
    const [name] = Object.keys(issues)
    if (!name) return true
    const first = form.elements.namedItem(name)
    if (first instanceof HTMLElement) {
      first.focus({ preventScroll: true })
      first.scrollIntoView({ block: 'center' })
    }
    return false
  }
  function refresh(form: HTMLFormElement) {
    if (stage.current !== null) setErrors(validate(form, stage.current))
  }
  return { errors, check, refresh }
}

function FieldError({ name }: { name: string }) {
  const message = useContext(FieldErrors)[name]
  return message ? <small className="field-error" id={'error-' + name}>{message}</small> : null
}

function fieldProps(errors: Errors, name: string) {
  return { name, 'aria-invalid': !!errors[name], 'aria-describedby': errors[name] ? 'error-' + name : undefined }
}

function Input({ name, label, type = 'text', min, max, step, maxLength }: {
  name: string; label: string; type?: string; min?: number; max?: number; step?: number; maxLength?: number
}) {
  return <label><span>{label}</span><input required {...fieldProps(useContext(FieldErrors), name)} type={type} min={min} max={max} step={step}
    maxLength={maxLength} defaultValue={name === 'quantity' ? '1' : undefined} /><FieldError name={name} /></label>
}

export function ParcelPage() {
  const { errors, check, refresh } = useValidation()
  const form = useRef<HTMLFormElement>(null)
  const quoteRevision = useRef(0)
  const [stations, setStations] = useState<Station[]>([])
  const [mode, setMode] = useState<ParcelMode>('door-door')
  const estimateTitle = useRef<HTMLHeadingElement>(null)
  const [quotes, setQuotes] = useState<ParcelQuote[]>([])
  useEffect(() => {
    if (quotes.length) {
      estimateTitle.current?.focus({ preventScroll: true })
      estimateTitle.current?.scrollIntoView({ block: 'start' })
    }
  }, [quotes])
  const [created, setCreated] = useState<{ accessToken: string; parcel: ParcelView }>()
  const [handoff] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('wa'))
  const missingLink = !handoff && new URLSearchParams(window.location.search).get('from') === 'whatsapp'
  const [sessionReady, setSessionReady] = useState(!handoff && !missingLink)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => { getStations().then(setStations).catch(error => setError(errorText(error))) }, [])
  useEffect(() => {
    if (!handoff) return
    let active = true
    request<{ language: ParcelView['language'] }>('/parcels/resolve-session', {}, handoff).then(({ language }) => {
      if (active) { setLanguage(language); setSessionReady(true) }
    }).catch(error => { if (active) setError(errorText(error)) })
    return () => { active = false }
  }, [handoff])

  function values() {
    const data = new FormData(form.current!)
    const number = (name: string) => Number(data.get(name))
    return {
      ...Object.fromEntries(data), sourceId: data.get('sourceId'), destinationId: data.get('destinationId'),
      mode, language: currentLanguage(), sessionToken: handoff ?? undefined,
      quantity: number('quantity'), weight: number('weight'), length: number('length'),
      width: number('width'), height: number('height'), packaging: data.has('packaging'), declared: data.has('declared'),
    }
  }

  async function compare(event: FormEvent) {
    event.preventDefault()
    if (!form.current || !check(form.current, true)) return
    if (quotes.length) {
      estimateTitle.current?.focus()
      return
    }
    setBusy(true)
    setError('')
    const revision = quoteRevision.current
    try {
      const { sourceId, destinationId, quantity, weight, length, width, height, packaging } = values()
      const result = await request<ParcelQuote[]>('/parcels/quotes', { sourceId, destinationId, quantity, weight, length, width, height, packaging })
      if (revision === quoteRevision.current) setQuotes(result)
    } catch (error) { setError(errorText(error)) }
    finally { setBusy(false) }
  }

  async function book() {
    if (!quotes.length || !form.current || !check(form.current)) return
    setBusy(true)
    setError('')
    try {
      const result = await request<{ accessToken: string; parcel: ParcelView }>('/parcels', values())
      sessionStorage.setItem(storageKey + result.parcel.id, result.accessToken)
      if (handoff) window.history.replaceState(window.history.state, '', window.location.pathname)
      setCreated(result)
    } catch (error) { setError(errorText(error)) }
    finally { setBusy(false) }
  }

  async function pay(outcome: string) {
    if (!created) return
    setBusy(true)
    setError('')
    try {
      const parcel = await request<ParcelView>(`/parcels/${created.parcel.id}/mock-payment`, { outcome }, created.accessToken)
      setCreated({ ...created, parcel })
    } catch (error) { setError(errorText(error)) }
    finally { setBusy(false) }
  }

  return <main className="site-container flow-page parcel-page">
    <header className="page-title">
      <h1>Send a Parcel</h1>
      <p>Demo prices only. No parcel will be collected or sent.</p>
    </header>
    {missingLink && <p role="alert" className="form-error">WhatsApp link incomplete. Open a new parcel link from the chat.</p>}
    {handoff && sessionReady && <p role="status">WhatsApp connected. After payment, send your parcel ID in the same chat if the receipt is missing.</p>}
    {error && <p ref={revealError} className="form-error" role="alert">{error}</p>}
    {!created && <FieldErrors.Provider value={errors}><form noValidate ref={form} className="content-card parcel-form" onSubmit={compare} onChange={event => {
      refresh(event.currentTarget)
      const target = event.target
      if ((target instanceof HTMLInputElement || target instanceof HTMLSelectElement) &&
          quoteFields.includes(target.name)) {
        quoteRevision.current += 1
        setQuotes([])
      }
    }}>
      <fieldset><legend>1. Delivery route</legend>
      <label><span>Delivery mode</span><select value={mode} onChange={event => setMode(event.target.value as ParcelMode)}>
        {Object.entries(modeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <div className="parcel-grid">
        {[['sourceId', 'Origin station'], ['destinationId', 'Destination station']].map(([name, label]) =>
          <label key={name}><span>{label}</span><select {...fieldProps(errors, name)} required defaultValue="">
            <option value="">Select a station</option>
            {stations.map(station => <option key={station.id} value={station.id}>{station.name} ({station.id})</option>)}
          </select><FieldError name={name} /></label>)}
      </div>
      </fieldset>
      <fieldset><legend>2. Parcel details per item</legend>
        <label><span>Parcel category</span><select name="category">{parcelCategories.map(category => <option key={category} value={category}>
          {{ documents: 'Documents', clothing: 'Clothing', household: 'Household goods', other: 'Other' }[category]}
        </option>)}</select></label>
        <div className="parcel-grid">
          <Input name="quantity" label="Quantity" type="number" min={1} max={10} />
          <Input name="weight" label="Weight (kg)" type="number" min={0.1} max={35} step={0.1} />
          <Input name="length" label="Length (cm)" type="number" min={1} max={150} />
          <Input name="width" label="Width (cm)" type="number" min={1} max={150} />
          <Input name="height" label="Height (cm)" type="number" min={1} max={150} />
        </div>
        <label className="parcel-check"><input name="packaging" type="checkbox" /><span>Request packaging assistance</span></label>
      </fieldset>
      <button className="primary-button" formNoValidate disabled={busy || !sessionReady}>Compare delivery estimates</button>
      <div hidden={!quotes.length} className="parcel-options">
      <h2 ref={estimateTitle} tabIndex={-1}>3. Choose a delivery option</h2>
      {quotes.map(quote => <details key={quote.mode} open={quote.mode === mode}>
        <summary><span>{modeLabels[quote.mode]}</span> <Money amount={quote.total} /></summary>
        <p><span>Simulated delivery duration (days)</span>: <span translate="no">{quote.days}</span></p>
        <Breakdown quote={quote} />
        <button className="secondary-button" type="button" disabled={mode === quote.mode} onClick={() => setMode(quote.mode)}>{mode === quote.mode ? "Selected" : "Select this mode"}</button>
      </details>)}
      <p><strong>Selected delivery</strong> · {modeLabels[mode]}</p>
      <fieldset><legend>4. Sender and receiver</legend><div className="parcel-grid">
        <Input name="senderName" label="Sender name" maxLength={100} />
        <Input name="senderPhone" label="Sender phone" type="tel" maxLength={24} />
        <Input name="receiverName" label="Receiver name" maxLength={100} />
        <Input name="receiverPhone" label="Receiver phone" type="tel" maxLength={24} />
      </div>
      {hasPickup(mode) && <Input name="pickupAddress" label="Pickup address" maxLength={300} />}
      {hasDelivery(mode) && <Input name="deliveryAddress" label="Delivery address" maxLength={300} />}
        <Input name="contents" label="Declare parcel contents" maxLength={240} />
        <label className="parcel-check"><input {...fieldProps(errors, "declared")} type="checkbox" required /><span>I confirm the contents declaration is accurate.<FieldError name="declared" /></span></label>
      </fieldset>
      <button className="primary-button" type="button" disabled={busy} onClick={book}>Continue to payment</button>
      </div>
    </form></FieldErrors.Provider>}
    {created && <section className="content-card parcel-form">
      {created.parcel.receiptId ? <>
        <Receipt parcel={created.parcel} />
        <label><span>Private tracking key</span><input readOnly value={created.accessToken} translate="no" /></label>
        <p>Keep this key to track the parcel on another device.</p>
        <Link to={'/parcel/track?id=' + created.parcel.id} className="primary-button">Track this parcel</Link>
      </> : <>
        <h2>Demo payment</h2>
        <p>No money will be collected.</p>
        <Breakdown quote={created.parcel.quote} />
        <p role="status">{paymentLabels[created.parcel.paymentStatus]}</p>
        <button className="primary-button" disabled={busy} onClick={() => pay('success')}>Complete demo payment</button>
        <details className="payment-tests"><summary>Other demo outcomes</summary>
        <button className="secondary-button" disabled={busy} onClick={() => pay('failed')}>Simulate failure</button>
        <button className="secondary-button" disabled={busy} onClick={() => pay('cancelled')}>Simulate cancellation</button>
        </details>
      </>}
    </section>}
  </main>
}

const paymentLabels = {
  pending: 'Payment pending', succeeded: 'Mock payment confirmed',
  failed: 'Payment failed', cancelled: 'Payment cancelled',
}

function Receipt({ parcel }: { parcel: ParcelView }) {
  return <>
    <h2>Digital parcel receipt</h2>
    <p>Prototype receipt. No parcel will be transported.</p>
    <dl className="parcel-breakdown">
      <dt>Parcel booking ID</dt><dd translate="no">{parcel.id}</dd>
      <dt>Receipt ID</dt><dd translate="no">{parcel.receiptId}</dd>
      <dt>Route</dt><dd translate="no">{parcel.sourceId} → {parcel.destinationId}</dd>
      <dt>Delivery mode</dt><dd>{modeLabels[parcel.quote.mode]}</dd>
      <dt>Simulated delivery duration (days)</dt><dd translate="no">{parcel.quote.days}</dd>
      <dt>Mock payment confirmed</dt><dd><Money amount={parcel.quote.total} /></dd>
    </dl>
    {parcel.logistics?.pickup && <p>Simulated pickup team assigned</p>}
    {parcel.logistics?.delivery && <p>Simulated delivery team assigned</p>}
  </>
}

export function ParcelTrackPage() {
  const [params] = useSearchParams()
  const { errors, check, refresh } = useValidation()
  const [id, setId] = useState(params.get('id') ?? '')
  const [key, setKey] = useState('')
  const [staff, setStaff] = useState('')
  const [parcel, setParcel] = useState<ParcelView>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const next = parcel?.stages[parcel.events.length]
  const storedKey = (id: string) => sessionStorage.getItem(storageKey + id) ?? ''

  async function track(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!check(event.currentTarget)) return
    setBusy(true)
    setError('')
    setParcel(undefined)
    try {
      const reference = id.trim().toUpperCase()
      const result = await request<ParcelView>(`/parcels/${encodeURIComponent(reference)}`, undefined, key.trim() || storedKey(reference))
      setLanguage(result.language)
      setParcel(result)
    } catch (error) { setError(errorText(error)) }
    finally { setBusy(false) }
  }

  async function advance() {
    if (!parcel || !next) return
    setBusy(true)
    setError('')
    try { setParcel(await request(`/parcels/${parcel.id}/demo-advance`, { expectedStage: next }, staff.trim())) }
    catch (error) { setError(errorText(error)) }
    finally { setBusy(false) }
  }

  return <main className="site-container flow-page parcel-page">
    <header className="page-title"><h1>Track a parcel</h1><p>Enter the parcel ID from your demo receipt.</p></header>
    {error && <p ref={revealError} role="alert" className="form-error">{error}</p>}
    <FieldErrors.Provider value={errors}><form noValidate onChange={event => refresh(event.currentTarget)} onSubmit={track} className="content-card parcel-form">
      <label><span>Parcel booking ID</span><input {...fieldProps(errors, "parcelId")} required maxLength={28} value={id} onChange={event => setId(event.target.value)} /><FieldError name="parcelId" /></label>
      {!storedKey(id.trim().toUpperCase()) && <label><span>Private tracking key</span><input {...fieldProps(errors, "trackingKey")} type="password" required maxLength={43} value={key} onChange={event => setKey(event.target.value)} /><FieldError name="trackingKey" /></label>}
      <button className="primary-button" disabled={busy}>Look up parcel</button>
    </form></FieldErrors.Provider>
    {parcel && <section className="content-card parcel-form">
      {parcel.receiptId ? <>
        <Receipt parcel={parcel} />
        <h2>Tracking history</h2>
        <ol className="parcel-timeline">{parcel.stages.map((stage, index) => <li key={stage}>
          <span>{stageLabels[stage]}</span> {parcel.events[index]
            ? <time translate="no" dateTime={parcel.events[index].occurredAt}>{new Date(parcel.events[index].occurredAt).toLocaleString(parcel.language === 'en' ? 'en-IN' : parcel.language)}</time>
            : <small>Pending</small>}
        </li>)}</ol>
        {next && <details><summary>Staff demo controls</summary>
          <label><span>Admin key</span><input autoComplete="off" type="password" value={staff} onChange={event => setStaff(event.target.value)} /></label>
          <button type="button" className="secondary-button" disabled={busy || !staff.trim()} onClick={advance}>Advance one tracking stage</button>
        </details>}
      </> : <p>{paymentLabels[parcel.paymentStatus]}</p>}
    </section>}
  </main>
}
