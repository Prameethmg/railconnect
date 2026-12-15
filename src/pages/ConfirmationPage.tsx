import { Navigate, useSearchParams } from 'react-router-dom'

export function ConfirmationPage() {
  const [searchParams] = useSearchParams()
  const bookingId = searchParams.get('bookingId')
  return (
    <Navigate
      to={bookingId ? `/checkout?bookingId=${encodeURIComponent(bookingId)}` : '/'}
      replace
    />
  )
}
