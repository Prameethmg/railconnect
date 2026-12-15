import { localizedSvg } from '../language'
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

  useEffect(() => {
    if (!ticket?.notification.whatsapp || !['pending','processing'].includes(ticket.notification.status)) return
    const timer = window.setTimeout(() => {
      getDigitalTicket(id).then(setTicket).catch(() => {})
    }, 3000)
    return () => window.clearTimeout(timer)
  }, [ticket, id])

  async function shareTicket() {
    if (!ticket) return
    const qr = qrRef.current?.querySelector('svg')?.outerHTML
    if (!qr) return
    const svg = localizedSvg(buildTicketSvg(ticket, qr))
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const context = canvas.getContext('2d')
      if (!context) throw new Error()
      context.drawImage(image, 0, 0)
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
      if (!blob) throw new Error()
      const files = [new File([blob], ticket.referenceNumber + '.png', { type: 'image/png' })]
      if (navigator.canShare?.({ files })) {
        await navigator.share({ files })
      } else {
        const target = URL.createObjectURL(files[0])
        const anchor = document.createElement('a')
        anchor.href = target
        anchor.download = files[0].name
        anchor.click()
        window.setTimeout(() => URL.revokeObjectURL(target), 1000)
      }
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === 'AbortError')) setDownloadError('Could not share the ticket. Please use Download.')
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  function downloadTicket() {
    if (!ticket) return
    const qrSvg = qrRef.current?.querySelector('svg')?.outerHTML ?? ''
    if (!qrSvg) {
      setDownloadError('The ticket QR image is not available. Refresh the ticket and try again.')
      return
    }
    const svg = localizedSvg(buildTicketSvg(ticket, qrSvg))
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
  const notificationText = ticket.notification.whatsapp
    ? ticket.notification.status === 'delivered' ? 'Ticket submitted to WhatsApp.'
      : ticket.notification.status === 'failed' ? 'WhatsApp delivery failed. Download your ticket below.'
      : 'Sending your ticket to WhatsApp…'
    : !ticket.notification.hasMessagingIdentity ? 'Choose WhatsApp in the share menu, or attach the downloaded image.'
    : ticket.notification.demoMode
    ? ticket.notification.status === 'delivered'
      ? 'Demo delivery acknowledged — no Arattai message was sent.'
      : 'Demo delivery simulation only — no Arattai message was sent.'
    : hasConfirmedDelivery
      ? 'Arattai delivery confirmed.'
      : !ticket.notification.hasMessagingIdentity
        ? 'No verified Arattai identity is linked. Delivery has not been sent.'
        : 'Arattai notification is pending. Delivery is not confirmed.'
  const notificationTitle = ticket.notification.whatsapp ? 'WhatsApp ticket' : hasConfirmedDelivery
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
          <button className="secondary-button" type="button" onClick={shareTicket}>Share ticket image</button>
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
