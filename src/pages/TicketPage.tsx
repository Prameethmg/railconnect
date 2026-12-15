import { useEffect, useRef, useState } from 'react'
import { AlertCircle, ArrowRight, Check, Download, LoaderCircle, Printer, TrainFront } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import { getDigitalTicket } from '../services/paymentService'
import { trainCategoryLabel } from '../types/booking'
import type { DigitalTicket } from '../types/payments'
import { formatPaise } from '../utils/currency'
import { buildTicketSvg } from '../utils/ticketDocument'

function formatTimestamp(value: string) {
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

export function TicketPage() {
  const { id = '' } = useParams()
  const [ticket, setTicket] = useState<DigitalTicket | null>(null)
  const [error, setError] = useState('')
  const [downloadError, setDownloadError] = useState('')
  const qrRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!id) return
    const controller = new AbortController()
    getDigitalTicket(id, controller.signal)
      .then(setTicket)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Unable to load this ticket.')
        }
      })
    return () => controller.abort()
  }, [id])

  function downloadTicket() {
    if (!ticket) return
    const qrSvg = qrRef.current?.querySelector('svg')?.outerHTML ?? ''
    if (!qrSvg) {
      setDownloadError('The ticket QR image is not available. Refresh the ticket and try again.')
      return
    }
    const svg = buildTicketSvg(ticket, qrSvg)
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
    const url = window.URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${ticket.referenceNumber}.svg`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => window.URL.revokeObjectURL(url), 1000)
    setDownloadError('')
  }

  if (error || !id) {
    return (
      <main className="site-container flow-page">
        <div className="state-card state-card--error" role="alert">
          <AlertCircle size={18} />
          <div><strong>Ticket unavailable</strong><p>{error || 'A ticket reference is required.'}</p></div>
        </div>
        <Link className="secondary-button flow-back" to="/">Return to booking</Link>
      </main>
    )
  }
  if (!ticket) {
    return (
      <main className="site-container flow-page">
        <div className="loading-state" role="status"><LoaderCircle size={18} className="loading-icon" /> Loading secure ticket…</div>
      </main>
    )
  }

  const hasConfirmedDelivery =
    ticket.notification.status === 'delivered' && !ticket.notification.demoMode
  const notificationText = ticket.notification.demoMode
    ? ticket.notification.status === 'delivered'
      ? 'Demo delivery acknowledged — no Arattai message was sent.'
      : 'Demo delivery simulation only — no Arattai message was sent.'
    : hasConfirmedDelivery
      ? 'Arattai delivery confirmed.'
      : !ticket.notification.hasMessagingIdentity
        ? 'No verified Arattai identity is linked. Delivery has not been sent.'
        : 'Arattai notification is pending. Delivery is not confirmed.'
  const notificationTitle = hasConfirmedDelivery
    ? 'Delivery confirmed'
    : ticket.notification.demoMode
      ? 'Demo messaging status'
      : 'Messaging status'

  return (
    <main className="site-container flow-page ticket-page">
      {downloadError && <p className="form-error" role="alert"><AlertCircle size={15} />{downloadError}</p>}

      <article className="digital-ticket">
        <header className="wallet-pass-header">
          <div className="wallet-pass-brand"><TrainFront size={19} aria-hidden="true" /><strong>RailConnect</strong><span>Demo · Not valid for travel</span></div>
          <div className="ticket-route" aria-label="Ticket route">
            <div><strong className="route-code">{ticket.sourceId}</strong><span>{ticket.sourceName}</span></div>
            <ArrowRight size={21} aria-hidden="true" />
            <div><strong className="route-code">{ticket.destinationId}</strong><span>{ticket.destinationName}</span></div>
          </div>
        </header>
        <div className="wallet-pass-body">
          <div className="ticket-reference">
            <span>TICKET REFERENCE</span>
            <strong>{ticket.referenceNumber}</strong>
          </div>
        <div className="ticket-detail-grid">
          <div><span>Train type</span><strong>{trainCategoryLabel(ticket.trainCategory)}</strong><small>No specific train reserved</small></div>
          <div><span>Journey date</span><strong>{ticket.journeyDate}</strong></div>
          <div><span>Passengers</span><strong>{ticket.adultCount} adult{ticket.adultCount === 1 ? '' : 's'} · {ticket.childCount} child{ticket.childCount === 1 ? '' : 'ren'}</strong></div>
          <div><span>Travel class</span><strong>{ticket.className}</strong></div>
          <div><span>Fare paid</span><strong>{formatPaise(ticket.totalFarePaise)}</strong></div>
          <div><span>Booking date</span><strong>{formatTimestamp(ticket.bookingDate)}</strong></div>
          <div><span>Issued</span><strong>{formatTimestamp(ticket.issuedAt)}</strong></div>
          <div><span>Payment status</span><strong className="ticket-payment-confirmed">DEMO PAYMENT CONFIRMED</strong></div>
        </div>
        <div className="ticket-perforation" aria-hidden="true" />
        <div className="ticket-qr-section">
          <div ref={qrRef}><QRCodeSVG value={ticket.qrIdentifier} size={188} level="M" marginSize={4} title="Demonstration ticket identifier QR code" /></div>
          <div><strong>Demonstration ticket identifier</strong><span>{ticket.qrIdentifier}</span><p>This QR is not a railway ticket validation code.</p></div>
        </div>
        <div className={`ticket-notification${hasConfirmedDelivery ? ' ticket-notification--delivered' : ''}`}>
          <strong>{hasConfirmedDelivery && <Check size={14} aria-hidden="true" />}{notificationTitle}</strong>
          <p>{notificationText}</p>
        </div>
        <p className="ticket-disclaimer">This is a fictional demonstration document. It is not issued by Indian Railways and is not valid for travel.</p>
        </div>
      </article>
      <button type="button" className="secondary-button wallet-print" onClick={() => window.print()}><Printer size={15} /> Print ticket</button>
      <div className="ticket-actions passenger-dock">
        <button type="button" className="secondary-button" onClick={downloadTicket} aria-label="Download ticket image"><Download size={17} /> Download</button>
        <Link className="primary-button" to="/book">Book another</Link>
      </div>
    </main>
  )
}
