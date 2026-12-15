import { Check, Clock3, TrainFront } from 'lucide-react'
import type { TrainService } from '../types/booking'
import { formatPaise } from '../utils/currency'

interface TrainCardProps {
  train: TrainService
  selected: boolean
  onSelect: () => void
}

export function TrainCard({ train, selected, onSelect }: TrainCardProps) {
  return (
    <button
      className={`train-card${selected ? ' train-card--selected' : ''}`}
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
    >
      <span className="train-card__select" aria-hidden="true">
        {selected && <Check size={13} strokeWidth={3} />}
      </span>
      <span className="train-card__content">
        <span className="train-card__top">
          <span>
            <span className="train-card__name"><TrainFront size={17} /> {train.name}</span>
            <span className="train-card__number">Train no. {train.number}</span>
          </span>
          <span className="train-card__category">{train.category}</span>
        </span>
        <span className="train-card__times">
          <span><strong>{train.departure}</strong><small>Departure</small></span>
          <span className="train-card__duration"><i /><Clock3 size={13} /> {train.duration}<i /></span>
          <span><strong>{train.arrival}</strong><small>Arrival</small></span>
        </span>
        <span className="train-card__bottom">
          <span className="unreserved-tag">{train.className}</span>
          <span className="train-card__fares">
            Adult {formatPaise(train.adultBaseFarePaise)}
            <span aria-hidden="true"> · </span>
            Child {formatPaise(train.childBaseFarePaise)}
          </span>
        </span>
        {train.isDemo && <span className="demo-label">Fictional demonstration schedule and fares</span>}
      </span>
    </button>
  )
}
