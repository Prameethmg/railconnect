import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { TrainProfile } from './TrainProfile'

/** A local vector scene keeps the opening animation reliable even without network assets. */
export function TrainIntro() {
  const { pathname, search } = useLocation()
  const [visible, setVisible] = useState(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false
    if (pathname === '/' && search === '?intro=replay') return true
    if ((pathname !== '/' && pathname !== '/book') || search) return false
    try {
      return sessionStorage.getItem('railconnect:intro-seen') !== 'yes'
    } catch {
      return true
    }
  })

  useEffect(() => {
    if (!visible) return
    try { sessionStorage.setItem('railconnect:intro-seen', 'yes') } catch { /* Storage is optional. */ }
    const dismiss = () => setVisible(false)
    const timer = window.setTimeout(dismiss, 1850)
    window.addEventListener('pointerdown', dismiss, { once: true })
    window.addEventListener('keydown', dismiss, { once: true })
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pointerdown', dismiss)
      window.removeEventListener('keydown', dismiss)
    }
  }, [visible])

  if (!visible) return null

  return (
    <div className="rc-intro" aria-hidden="true">
      <div className="rc-intro-scene">
        <div className="rc-intro-track" />
        <div className="rc-intro-speed" />
        <TrainProfile />
        <div className="rc-intro-foreground" />
      </div>
      <div className="rc-intro-copy">
        <span>RailConnect</span>
        <small>Student prototype</small>
      </div>
    </div>
  )
}
