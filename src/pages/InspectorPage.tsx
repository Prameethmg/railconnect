import { useState } from 'react'
import { CheckCircle2, Search, XCircle } from 'lucide-react'
import { verifyTicket } from '../services/operationsService'
import { trainCategoryLabel } from '../types/booking'
import type { DigitalTicket } from '../types/payments'

export function InspectorPage() {
  const [identifier, setIdentifier] = useState('')
  const [key, setKey] = useState('')
  const [ticket, setTicket] = useState<DigitalTicket | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  async function verify() {
    setLoading(true); setError(''); setTicket(null)
    try { setTicket((await verifyTicket(identifier.trim(), key.trim())).ticket) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Ticket is invalid.') }
    finally { setLoading(false) }
  }
  return <main className="site-container booking-page">
    <div className="page-title"><h1>Inspector verification</h1><p>Paste the ticket QR value to validate this demonstration ticket.</p></div>
    <label>Inspector access key <input type="password" value={key} onChange={(event) => { setKey(event.target.value); setTicket(null) }} /></label>
    <section className="content-card"><div className="section-title"><span className="section-step">01</span><div><h2>Verify digital ticket</h2><p>Only paid tickets issued by this local demo will pass.</p></div></div>
      <div className="payment-actions"><input className="station-select" value={identifier} onChange={(event) => setIdentifier(event.target.value)} placeholder="DEMO-TKT-…" aria-label="Ticket QR value" /><button className="primary-button" onClick={verify} disabled={loading}>{loading ? 'Checking…' : 'Verify ticket'}<Search size={18}/></button></div>
      {error && <div className="state-card state-card--error"><XCircle size={18}/><div><strong>Not valid</strong><p>{error}</p></div></div>}
      {ticket && <div className="state-card"><CheckCircle2 size={20}/><div><strong>Valid paid ticket · {ticket.referenceNumber}</strong><p>{ticket.sourceName} ({ticket.sourceId}) → {ticket.destinationName} ({ticket.destinationId}) · {trainCategoryLabel(ticket.trainCategory)} · {ticket.passengerCount} passenger(s) · Journey {ticket.journeyDate}</p></div></div>}
    </section>
  </main>
}
