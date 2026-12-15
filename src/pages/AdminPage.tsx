import { useState } from 'react'
import { BarChart3, RefreshCw } from 'lucide-react'
import { getDashboard, type DashboardData } from '../services/operationsService'
import { trainCategoryLabel } from '../types/booking'
import { formatPaise } from '../utils/currency'

export function AdminPage() {
  const [data, setData] = useState<DashboardData | null>(null)
  const [error, setError] = useState('')
  const [key, setKey] = useState('')
  const load = () => { setError(''); setData(null); getDashboard(key.trim()).then(setData).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Unable to load dashboard.')) }
  return <main className="site-container booking-page">
    <div className="page-title"><h1>Railway demo dashboard</h1><p>Local prototype analytics only; this view is not connected to Indian Railways.</p></div>
    <label>Admin access key <input type="password" value={key} onChange={(event) => { setKey(event.target.value); setData(null) }} /></label>
    {error && <div className="state-card state-card--error"><div><strong>Dashboard unavailable</strong><p>{error}</p></div></div>}
    <section className="booking-layout"><div className="booking-main">
      <div className="content-card"><div className="section-title"><span className="section-step"><BarChart3 size={16}/></span><div><h2>Ticketing summary</h2><p>Current records in the local demo database.</p></div><button className="secondary-button" onClick={load}><RefreshCw size={15}/> Refresh</button></div>
      <div className="payment-summary"><div><small>Tickets issued</small><strong>{data?.issued ?? '—'}</strong></div><div><small>Successful payments</small><strong>{data?.paid ?? '—'}</strong></div><div><small>Pending checkout</small><strong>{data?.pending ?? '—'}</strong></div></div></div>
      <div className="content-card"><div className="section-title"><span className="section-step">02</span><div><h2>Demand by route</h2><p>Issued-ticket counts and demo revenue.</p></div></div>{data?.routes.length ? data.routes.map((route) => <div className="summary-detail" key={route.route}><span>{route.route}</span><strong>{route.tickets} tickets · {formatPaise(route.revenuePaise)}</strong></div>) : <p className="unreserved-note">No paid tickets yet. Complete a simulated payment to see demand data.</p>}</div>
      <div className="content-card"><div className="section-title"><span className="section-step">03</span><div><h2>Demand by train type</h2><p>Issued tickets and demonstration revenue by fare category.</p></div></div>{data?.categories?.length ? data.categories.map(category => <div className="summary-detail" key={category.category}><span>{trainCategoryLabel(category.category)}</span><strong>{category.tickets} tickets · {formatPaise(category.revenuePaise)}</strong></div>) : <p className="unreserved-note">No paid tickets yet.</p>}</div>
    </div></section>
  </main>
}
