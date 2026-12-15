import { database } from '../db/database.js'

export function getDemoDashboard() {
  const totals = database.prepare<[], { issued: number; paid: number; pending: number }>(`
    SELECT
      (SELECT COUNT(*) FROM tickets) AS issued,
      (SELECT COUNT(*) FROM payments WHERE status = 'succeeded') AS paid,
      (SELECT COUNT(*) FROM bookings WHERE status = 'payment_pending') AS pending
  `).get()
  const routes = database.prepare<[], { route: string; tickets: number; revenuePaise: number }>(`
    SELECT source.id || ' → ' || destination.id AS route,
           COUNT(ticket.ticket_id) AS tickets,
           COALESCE(SUM(booking.total_fare_paise), 0) AS revenuePaise
    FROM tickets AS ticket
    JOIN bookings AS booking ON booking.booking_id = ticket.booking_id
    JOIN stations AS source ON source.id = booking.source_id
    JOIN stations AS destination ON destination.id = booking.destination_id
    GROUP BY route ORDER BY tickets DESC, route ASC LIMIT 8
  `).all()
  const categories = database.prepare<[], { category: string; tickets: number; revenuePaise: number }>(`
    SELECT train.category AS category, COUNT(ticket.ticket_id) AS tickets,
           COALESCE(SUM(booking.total_fare_paise), 0) AS revenuePaise
    FROM tickets AS ticket
    JOIN bookings AS booking ON booking.booking_id = ticket.booking_id
    JOIN trains AS train ON train.id = booking.train_id
    GROUP BY train.category ORDER BY train.category
  `).all()
  return { ...totals, routes, categories }
}
