import { lazy, Suspense, useLayoutEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { SiteHeader } from './components/SiteHeader'
import { BookingPage } from './pages/BookingPage'
import { ConfirmationPage } from './pages/ConfirmationPage'
import { CheckoutPage } from './pages/CheckoutPage'
import { HomePage } from './pages/HomePage'
import { PaymentStatusPage } from './pages/PaymentStatusPage'
import { TrainIntro } from './components/TrainIntro'

const StationDisplayPage = lazy(() => import('./pages/StationDisplayPage').then(({ StationDisplayPage }) => ({ default: StationDisplayPage })))
const TicketPage = lazy(() => import('./pages/TicketPage').then(({ TicketPage }) => ({ default: TicketPage })))
const InspectorPage = lazy(() => import('./pages/InspectorPage').then(({ InspectorPage }) => ({ default: InspectorPage })))
const AdminPage = lazy(() => import('./pages/AdminPage').then(({ AdminPage }) => ({ default: AdminPage })))
const ParcelPage = lazy(() => import('./pages/ParcelPages').then(module => ({ default: module.ParcelPage })))
const ParcelTrackPage = lazy(() => import('./pages/ParcelPages').then(module => ({ default: module.ParcelTrackPage })))

function PassengerPageScroll() {
  const { pathname } = useLocation()

  useLayoutEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  return null
}

function AppShell({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation()
  const isStaffSurface = /^\/(station\/|admin(?:\/|$)|inspector(?:\/|$))/.test(pathname)
  return <div className={isStaffSurface ? 'min-h-screen bg-white' : 'mobile-app-shell'}>{children}</div>
}

function App() {
  return (
    <BrowserRouter>
      <PassengerPageScroll />
      <AppShell>
        <SiteHeader />
        <TrainIntro />
        <Suspense fallback={<main className="site-container flow-page"><p role="status" className="loading-state">Loading RailConnect…</p></main>}>
          <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/book" element={<BookingPage />} />
          <Route path="/parcel" element={<ParcelPage />} />
          <Route path="/parcel/track" element={<ParcelTrackPage />} />
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route path="/payment-status" element={<PaymentStatusPage />} />
          <Route path="/ticket/:id" element={<TicketPage />} />
          <Route path="/station/:stationCode" element={<StationDisplayPage />} />
          <Route path="/booking/confirmation" element={<ConfirmationPage />} />
          <Route path="/inspector" element={<InspectorPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </AppShell>
    </BrowserRouter>
  )
}

export default App
