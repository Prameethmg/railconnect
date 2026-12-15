import { ArrowDownRight, ArrowRight, ExternalLink, LocateFixed, Package, Search, QrCode, RotateCcw, ShieldAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { RAILMADAD_URL } from '../config/assistance'

export function HomePage() {
  return (
    <main className="site-container home-page">
      <section className="home-entry" aria-labelledby="home-heading">
        <div className="home-hero-title">
          <span>RailConnect demo</span>
          <h1 id="home-heading">Rail tickets and parcels.</h1>
        </div>
        <div className="home-entry__copy">
          <h2>What would you like to do?</h2>
          <div className="home-entry__actions">
            <Link className="primary-button home-action" to="/book">
              <LocateFixed size={20} aria-hidden="true" />
              <span><strong>Book a ticket</strong><small>Use your location for a Delhi route</small></span>
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
            <Link className="secondary-button home-action" to="/book?method=station">
              <QrCode size={20} aria-hidden="true" />
              <span><strong>Scan station QR</strong><small>Scan the code at your station</small></span>
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
            <Link className="secondary-button home-action" to="/parcel">
              <Package size={20} aria-hidden="true" />
              <span><strong>Send a parcel</strong><small>Choose stations and check the price</small></span>
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
            <Link className="secondary-button home-action" to="/parcel/track">
              <Search size={20} aria-hidden="true" />
              <span><strong>Track a parcel</strong><small>Find your delivery status</small></span>
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
        </div>
        <figure className="home-photo">
          <img src="/images/delhi-railway-platform.jpg" alt="Passengers stepping off a train at Hazrat Nizamuddin Railway Station in Delhi" fetchPriority="high" width="1600" height="900" />

        </figure>
      </section>
      <section className="home-assistance" aria-labelledby="home-assistance-title">
        <h2 id="home-assistance-title">Safety &amp; assistance</h2>
        <a className="home-assistance__report" href={RAILMADAD_URL} target="_blank" rel="noopener noreferrer">
          <ShieldAlert size={20} aria-hidden="true" />
          <span><strong>Report a railway issue</strong><small>Open official RailMadad</small></span>
          <ExternalLink size={16} aria-hidden="true" />
        </a>
        <div className="home-assistance__numbers">
          <a href="tel:112">Emergency <strong>112</strong></a>
          <a href="tel:139">Railway help <strong>139</strong></a>
        </div>
      </section>
      <aside className="home-service-note" id="service-note">
        <p><strong>For demonstration only.</strong> Fares are fictional, payments are simulated, and demo tickets are invalid for travel.</p>
        <details><summary>Demo tools</summary>
          <strong><span aria-hidden="true" /> Hazrat Nizamuddin, New Delhi</strong>
            <span>oatsy40 / <a href="https://commons.wikimedia.org/wiki/File:A_train_in_India.jpg">Wikimedia Commons</a> / <a href="https://creativecommons.org/licenses/by/2.0/">CC BY 2.0</a> · cropped</span>
        <Link to="/station/NDLS">View New Delhi sample station display <ArrowDownRight size={15} /></Link>
        <a className="home-replay" href="/?intro=replay"><RotateCcw size={15} aria-hidden="true" /> Replay train intro</a>
        </details>
      </aside>
    </main>
  )
}
