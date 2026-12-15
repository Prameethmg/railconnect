
import { useEffect, useRef, useState } from 'react'
import {
  ShieldCheck,
  PhoneCall,
  TrainFront,
  MessageSquareWarning,
  X,
} from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { RAILMADAD_URL } from '../config/assistance'

export function SafetyPanel() {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const trigger = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)

  function close() {
    setOpen(false)
    trigger.current?.focus()
  }

  useEffect(() => {
    if (open) closeButton.current?.focus()
  }, [open])

  if (
    pathname.startsWith('/admin') ||
    pathname.startsWith('/inspector') ||
    pathname.startsWith('/station/')
  ) return null

  return (
    <>
      <button
        type="button"
        className="safety-trigger"
        ref={trigger}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls="safety-panel"
      >
        <ShieldCheck size={20} />
        <span>Safety<span className="safety-trigger__desktop"> &amp; Assistance</span></span>
      </button>

      {open && (
        <section
          id="safety-panel"
          className="safety-panel"
          aria-label="Safety and assistance"
          onKeyDown={(event) => {
            if (event.key === 'Escape') close()
          }}
        >
          <div className="safety-heading">
            <h2>Safety & Assistance</h2>
            <button
              type="button"
              aria-label="Close safety panel"
              ref={closeButton}
              onClick={close}
            >
              <X size={22} />
            </button>
          </div>

          <p>
            Access assistance at any time.
            No ticket purchase required.
          </p>

          <a href="tel:112" className="safety-option">
            <PhoneCall size={24} color="#dc2626" />
            <div>
              <strong>Emergency Assistance</strong>
              <small>Police, medical and emergency — 112</small>
            </div>
          </a>

          <a href="tel:139" className="safety-option">
            <TrainFront size={24} color="#2563eb" />
            <div>
              <strong>Railway Assistance</strong>
              <small>Railway helpline — 139</small>
            </div>
          </a>

          <a
            href={RAILMADAD_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="safety-option"
          >
            <MessageSquareWarning
              size={24}
              color="#d97706"
            />
            <div>
              <strong>Report a Safety Concern</strong>
              <small>Open official RailMadad portal</small>
            </div>
          </a>

          <p className="safety-disclaimer">
            RailConnect provides access to official
            assistance services. It does not dispatch
            emergency responders.
          </p>
        </section>
      )}
    </>
  )
}
