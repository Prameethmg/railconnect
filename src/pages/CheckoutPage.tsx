import { useEffect, useState } from 'react'
import { AlertCircle, ArrowLeft, ChevronRight, LoaderCircle, TrainFront } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { getBooking } from '../services/bookingService'
import { createPaymentOrder } from '../services/paymentService'
import { trainCategoryLabel, type Booking } from '../types/booking'
import { formatPaise } from '../utils/currency'

export function CheckoutPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const bookingId = searchParams.get('bookingId') ?? ''
  const [booking, setBooking] = useState<Booking | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!bookingId) return

    const controller = new AbortController()
    getBooking(bookingId, controller.signal)
      .then(setBooking)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Unable to load this booking.')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [bookingId])

  async function handlePayNow() {
    if (!booking || submitting) return
    setSubmitting(true)
    setError('')
    try {
      const order = await createPaymentOrder(booking.bookingId)
      navigate(
        `/payment-status?bookingId=${encodeURIComponent(booking.bookingId)}&paymentId=${encodeURIComponent(order.paymentId)}`,
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to start payment.')
    } finally {
      setSubmitting(false)
    }
  }

  if (bookingId && loading) {
    return (
      <main className="site-container flow-page">
        <div className="loading-state" role="status"><LoaderCircle size={18} className="loading-icon" /> Loading secure checkout…</div>
      </main>
    )
  }

  if (!booking) {
    return (
      <main className="site-container flow-page">
        <div className="state-card state-card--error" role="alert">
          <AlertCircle size={19} />
          <div><strong>Checkout unavailable</strong><p>{error || 'A booking reference is required to continue to checkout.'}</p></div>
        </div>
        <Link className="secondary-button flow-back" to="/"> <ArrowLeft size={15} /> Return to booking</Link>
      </main>
    )
  }

  const passengerDescription = [
    booking.adultCount > 0
      ? `${booking.adultCount} ${booking.adultCount === 1 ? 'adult' : 'adults'}`
      : '',
    booking.childCount > 0
      ? `${booking.childCount} ${booking.childCount === 1 ? 'child' : 'children'}`
      : '',
  ].filter(Boolean).join(' · ')
  const returnParams = new URLSearchParams({
    bookingId: booking.bookingId,
    from: booking.sourceId,
    to: booking.destinationId,
    trainCategory: booking.trainCategory,
    journeyDate: booking.journeyDate,
    adultCount: String(booking.adultCount),
    childCount: String(booking.childCount),
  })

  return (
    <main className="site-container flow-page checkout-page">
      <div className="flow-page__title">
        <span className="flow-eyebrow">SECURE BOOKING CHECKOUT</span>
        <h1>Review and pay</h1>
      </div>

      <div className="checkout-layout">
        <section className="flow-card checkout-details" aria-label="Booking details">
          <div className="checkout-route">
            <div>
              <strong className="route-code">{booking.sourceId}</strong>
              <span>{booking.sourceName}</span>
            </div>
            <TrainFront size={20} aria-hidden="true" />
            <div>
              <strong className="route-code">{booking.destinationId}</strong>
              <span>{booking.destinationName}</span>
            </div>
          </div>

          <div className="checkout-train">
            <span className="checkout-train__icon"><TrainFront size={19} /></span>
            <div>
              <span>TRAIN TYPE</span>
              <strong>{trainCategoryLabel(booking.trainCategory)}</strong>
              <small>Unreserved journey · No specific train reserved</small>
            </div>
          </div>

          <div className="checkout-detail-grid">
            <div><span>Journey date</span><strong>{booking.journeyDate}</strong></div>
            <div><span>Passengers</span><strong>{passengerDescription}</strong></div>
            <div><span>Travel class</span><strong>{booking.className}</strong></div>
            <div><span>Booking reference</span><strong>{booking.bookingId}</strong></div>
          </div>
          <p className="demo-disclaimer">
            Demo fares and schedules. Unreserved travel does not guarantee a seat.
          </p>
        </section>

        <aside className="flow-card checkout-summary" aria-label="Payment summary">
          <div className="flow-card__heading">
            <div><span className="flow-eyebrow">FARE SUMMARY</span><h2>Amount payable</h2></div>
            <span className="demo-tag">DEMO</span>
          </div>
          <div className="fare-row"><span>Base fare</span><strong>{formatPaise(booking.baseFarePaise)}</strong></div>
          <div className="fare-row"><span>Applicable surcharge</span><strong>{formatPaise(booking.surchargePaise)}</strong></div>
          <div className="fare-total"><span>Total payable</span><strong>{formatPaise(booking.totalFarePaise)}</strong></div>
          {error && <p className="form-error" role="alert"><AlertCircle size={15} />{error}</p>}
          <p className="payment-note">No real money is collected in the labelled mock payment flow.</p>
          <p className="unreserved-note">A digital demo ticket is issued only after backend payment confirmation.</p>
        </aside>
      </div>
      <Link
        className="secondary-button flow-back"
        to={`/book?${returnParams.toString()}`}
      >
        <ArrowLeft size={15} /> Back to journey
      </Link>
      <div className="passenger-dock checkout-dock">
        <div><small>Total payable</small><strong>{formatPaise(booking.totalFarePaise)}</strong></div>
        <button className="primary-button" type="button" onClick={handlePayNow} disabled={submitting || booking.status !== 'payment_pending'}>
          {submitting ? 'Preparing…' : 'Pay now'}
          {submitting ? <LoaderCircle size={17} className="loading-icon" /> : <ChevronRight size={18} />}
        </button>
      </div>
    </main>
  )
}
