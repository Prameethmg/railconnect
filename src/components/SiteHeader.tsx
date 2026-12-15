import { useSyncExternalStore } from 'react'
import { currentLanguage, setLanguage, subscribeLanguage, type Language } from '../language'
import { TrainFront } from 'lucide-react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { SafetyPanel } from './SafetyPanel'

export function SiteHeader() {
  const { pathname } = useLocation()
  const passenger = !/^\/(station\/|admin(?:\/|$)|inspector(?:\/|$))/.test(pathname)
  const language = useSyncExternalStore(subscribeLanguage, currentLanguage)

  return (
    <header className="site-header">
      <div className="site-container site-header__inner">
        <Link className="brand" to="/" aria-label="RailConnect home">
          <span className="brand__mark"><TrainFront size={21} strokeWidth={2.2} /></span>
          <span className="brand__copy">
            <strong>RailConnect</strong>
            <small>Unreserved rail · Student prototype</small>
          </span>
        </Link>
        <select className="language-select" translate="no" aria-label="Language / भाषा / ಭಾಷೆ"
          value={language} onChange={event => setLanguage(event.target.value as Language)}>
          <option value="en">English</option>
          <option value="hi">हिन्दी</option>
          <option value="kn">ಕನ್ನಡ</option>
        </select>
        <nav className="header-nav" aria-label="Main navigation">
          <Link className="header-nav__book" to="/book">Book a ticket</Link>
          <SafetyPanel key={pathname} />
        </nav>
      </div>
      {passenger && <nav className="service-nav" aria-label="Services">
        <NavLink to="/" end>Home</NavLink>
        <NavLink to="/book">Tickets</NavLink>
        <NavLink to="/parcel" end>Parcels</NavLink>
        <NavLink to="/parcel/track">Track parcel</NavLink>
      </nav>}
    </header>
  )
}
