import { Minus, Plus, UserRound } from 'lucide-react'

interface PassengerSelectorProps {
  adultCount: number
  childCount: number
  minAdults: number
  maxPassengers: number
  onAdultCountChange: (count: number) => void
  onChildCountChange: (count: number) => void
}

export function PassengerSelector({
  adultCount,
  childCount,
  minAdults,
  maxPassengers,
  onAdultCountChange,
  onChildCountChange,
}: PassengerSelectorProps) {
  const passengerCount = adultCount + childCount
  const atLimit = passengerCount >= maxPassengers

  return (
    <div className="passenger-selector">
      <div className="passenger-selector__intro">
        <span className="passenger-icon"><UserRound size={17} /></span>
        <div>
          <strong>Passengers</strong>
          <small>{passengerCount} of {maxPassengers} maximum</small>
        </div>
      </div>
      <div className="passenger-rows">
        <PassengerCounter
          label="Adult"
          count={adultCount}
          decrementDisabled={adultCount <= minAdults}
          incrementDisabled={atLimit}
          onDecrement={() => onAdultCountChange(adultCount - 1)}
          onIncrement={() => onAdultCountChange(adultCount + 1)}
        />
        <PassengerCounter
          label="Child"
          count={childCount}
          decrementDisabled={childCount <= 0}
          incrementDisabled={atLimit}
          onDecrement={() => onChildCountChange(childCount - 1)}
          onIncrement={() => onChildCountChange(childCount + 1)}
        />
      </div>
    </div>
  )
}

interface PassengerCounterProps {
  label: string
  count: number
  decrementDisabled: boolean
  incrementDisabled: boolean
  onDecrement: () => void
  onIncrement: () => void
}

function PassengerCounter({
  label,
  count,
  decrementDisabled,
  incrementDisabled,
  onDecrement,
  onIncrement,
}: PassengerCounterProps) {
  return (
    <div className="passenger-counter">
      <strong>{label}</strong>
      <div className="stepper">
        <button type="button" onClick={onDecrement} disabled={decrementDisabled} aria-label={`Remove ${label.toLowerCase()}`}>
          <Minus size={14} />
        </button>
        <span aria-live="polite">{count}</span>
        <button type="button" onClick={onIncrement} disabled={incrementDisabled} aria-label={`Add ${label.toLowerCase()}`}>
          <Plus size={14} />
        </button>
      </div>
    </div>
  )
}
