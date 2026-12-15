import { getBookingLocation } from '../services/location'
import { useEffect, useState } from 'react'
import { AlertCircle, Check, LoaderCircle, RefreshCw, ShieldAlert } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { saveTicketSessionToken } from '../services/bookingService'
import { getPaymentStatus, simulateMockPayment } from '../services/paymentService'
import type { MockPaymentOutcome, PaymentStatusResponse } from '../types/payments'
import { formatPaise } from '../utils/currency'

export function PaymentStatusPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const bookingId = searchParams.get('bookingId') ?? ''
  const paymentId = searchParams.get('paymentId') ?? ''
  const [payment, setPayment] = useState<PaymentStatusResponse | null>(null)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [busy, setBusy] = useState(false)
  const [refreshVersion, setRefreshVersion] = useState(0)

  useEffect(() => {
    if (!bookingId || !paymentId) return

    let active = true
    let timer: number | undefined
    const controller = new AbortController()
    async function refresh() {
      try {
        const result = await getPaymentStatus(paymentId, bookingId, controller.signal)
        if (!active) return
        setPayment(result)
        setError('')
        if (result.ticketId) saveTicketSessionToken(result.ticketId, bookingId)
        if (result.status === 'created' || result.status === 'pending') {
          timer = window.setTimeout(() => setRefreshVersion((version) => version + 1), 2000)
        }
      } catch (cause) {
        if (active && !controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Unable to retrieve payment status.')
        }
      }
    }
    void refresh()
    return () => {
      active = false
      controller.abort()
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [bookingId, paymentId, refreshVersion])

  useEffect(() => {
    const ticketId = payment?.ticketId
    if (payment?.status !== 'succeeded' || !ticketId) return
    const timer = window.setTimeout(
      () => navigate(`/ticket/${encodeURIComponent(ticketId)}`, { replace: true }),
      1200,
    )
    return () => window.clearTimeout(timer)
  }, [navigate, payment?.status, payment?.ticketId])

  async function handleMockOutcome(outcome: MockPaymentOutcome) {
    if (!payment || busy) return
    setBusy(true)
    setActionError('')
    try {
      const location = outcome === 'success' && payment.requiresLocation ? await getBookingLocation() : undefined
      const result = await simulateMockPayment(payment.paymentId, bookingId, outcome, location)
      setPayment(result)
      if (result.ticketId) saveTicketSessionToken(result.ticketId, bookingId)
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Unable to complete this demo payment action.')
    } finally {
      setBusy(false)
    }
  }

  const isPending = payment?.status === 'created' || payment?.status === 'pending'
  const title = payment?.status === 'succeeded'
    ? 'Payment confirmed'
    : payment?.status === 'failed'
      ? 'Payment failed'
      : payment?.status === 'cancelled'
        ? 'Payment cancelled'
        : 'Payment processing'

  return (
    <main className="site-container flow-page payment-status-page">
      <section className={`payment-status-card${payment?.status === 'succeeded' ? ' payment-status-card--success' : ''}`}>
        <div className={`payment-status-icon${payment?.status === 'succeeded' ? ' payment-status-icon--success' : ''}`}>
          {payment?.status === 'succeeded'
            ? <Check size={25} />
            : payment?.status === 'failed' || payment?.status === 'cancelled'
              ? <ShieldAlert size={25} />
              : <LoaderCircle size={28} className="loading-icon" aria-hidden="true" />}
        </div>
        <span className="flow-eyebrow">PAYMENT STATUS</span>
        <h1>{title}</h1>
        {error || !bookingId || !paymentId ? (
          <div className="state-card state-card--error" role="alert">
            <AlertCircle size={18} />
            {error || 'A secure booking and payment reference are required.'}
          </div>
        ) : !payment ? (
          <div className="loading-state" role="status"><LoaderCircle size={18} className="loading-icon" /> Retrieving payment status…</div>
        ) : (
          <>
            <p className="payment-status-lead">
              {payment.status === 'succeeded'
                ? 'The backend verified this demonstration payment and issued a digital demo ticket.'
                : payment.status === 'failed'
                  ? 'No ticket was issued. You can return to checkout and start another payment attempt.'
                  : payment.status === 'cancelled'
                    ? 'This payment attempt was cancelled. No ticket was issued.'
                    : 'This payment has not been confirmed. No ticket has been issued.'}
            </p>
            <strong className="payment-amount">{formatPaise(payment.amountPaise)}</strong>
            <div className="payment-status-details">
              <div><span>Payment reference</span><strong>{payment.paymentId}</strong></div>
              <div><span>Provider</span><strong>{payment.provider === 'mock' ? 'DEMO PAYMENT PROVIDER' : 'PAYMENT PROVIDER'}</strong></div>
              <div><span>Current status</span><strong>{payment.status.toUpperCase()}</strong></div>
            </div>
          </>
        )}

        {payment?.status === 'succeeded' && payment.ticketId && (
          <>
            <Link className="primary-button primary-button--link" to={`/ticket/${encodeURIComponent(payment.ticketId)}`}>
              View digital demo ticket
            </Link>
            <p className="payment-note" role="status">Opening your secure demo ticket…</p>
          </>
        )}
        {payment && isPending && payment.demoActionsEnabled && (
          <div className="mock-payment-controls passenger-dock">
            <div>
              <h2>Demo controls</h2>
              <p>Simulated UPI payment. No money is collected.</p>
              {payment.requiresLocation && <p>We’ll check your location again before issuing the ticket.</p>}
            </div>
            {actionError && <p className="form-error" role="alert"><AlertCircle size={15} />{actionError}</p>}
            <button type="button" className="primary-button" disabled={busy} onClick={() => handleMockOutcome('success')}>
              {busy ? 'Processing demo result…' : 'Complete demo payment'}
            </button>
            <details className="payment-tests"><summary>Other demo outcomes</summary>
            <div className="mock-payment-controls__secondary">
              <button type="button" className="secondary-button" disabled={busy} onClick={() => handleMockOutcome('failed')}>
                Simulate failure
              </button>
              <button type="button" className="secondary-button" disabled={busy} onClick={() => handleMockOutcome('cancelled')}>
                Simulate cancellation
              </button>
              <button type="button" className="secondary-button" disabled={busy} onClick={() => handleMockOutcome('pending')}>
                Keep pending
              </button>
            </div></details>
          </div>
        )}
        {payment && isPending && !payment.demoActionsEnabled && (
          <p className="payment-note">Waiting for verified payment confirmation from the configured provider.</p>
        )}
        {payment && (payment.status === 'failed' || payment.status === 'cancelled') && (
          <Link
            className="primary-button primary-button--link"
            to={`/checkout?bookingId=${encodeURIComponent(bookingId)}`}
          >
            Return to checkout
          </Link>
        )}
        {payment && isPending && (
          <button
            type="button"
            className="secondary-button payment-refresh"
            disabled={busy}
            onClick={() => setRefreshVersion((version) => version + 1)}
          >
            <RefreshCw size={15} /> Check payment status
          </button>
        )}
        <p className="payment-note">A booking reference or payment status alone is not a valid travel ticket.</p>
      </section>
    </main>
  )
}
