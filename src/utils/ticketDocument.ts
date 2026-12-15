import { trainCategoryLabel } from '../types/booking.js'
import type { DigitalTicket } from '../types/payments.js'
import { formatPaise } from './currency.js'

function escapeXml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function wrapText(value: string, maximumCharacters: number) {
  const words = value.trim().split(/\s+/)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word
    if (line && candidate.length > maximumCharacters) {
      lines.push(line)
      line = word
    } else {
      line = candidate
    }
  }
  if (line) lines.push(line)
  return lines.length > 0 ? lines : ['—']
}

function renderLines(
  value: string,
  x: number,
  y: number,
  maximumCharacters = 38,
  anchor: 'start' | 'end' = 'start',
) {
  const lines = wrapText(value, maximumCharacters)
    .map((line, index) =>
      `<tspan x="${x}" dy="${index === 0 ? 0 : 20}">${escapeXml(line)}</tspan>`,
    )
    .join('')
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" fill="#102A43" font-family="Arial, sans-serif" font-size="16" font-weight="600">${lines}</text>`
}

function renderField(x: number, y: number, label: string, value: string) {
  return `<text x="${x}" y="${y}" fill="#475569" font-family="Arial, sans-serif" font-size="13">${escapeXml(label.toUpperCase())}</text>${renderLines(value, x, y + 24)}`
}

function renderTimestamp(value: string) {
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

export function buildTicketSvg(ticket: DigitalTicket, qrSvgMarkup: string) {
  const qrSvg = qrSvgMarkup.includes('xmlns=')
    ? qrSvgMarkup
    : qrSvgMarkup.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')
  const passengerDescription =
    `${ticket.adultCount} adult${ticket.adultCount === 1 ? '' : 's'} · ` +
    `${ticket.childCount} child${ticket.childCount === 1 ? '' : 'ren'}`
  const messagingStatus = ticket.notification.whatsapp
    ? ticket.notification.status === 'delivered' ? 'Ticket submitted to WhatsApp.' : 'WhatsApp ticket'
    : ticket.notification.demoMode
    ? ticket.notification.status === 'delivered'
      ? 'Demo delivery acknowledged — no Arattai message was sent.'
      : 'Demo only — no Arattai message was sent.'
    : ticket.notification.status === 'delivered'
      ? 'Arattai delivery confirmed.'
      : 'Arattai delivery is not yet confirmed.'
  const fields = [
    renderField(70, 446, 'Train type', trainCategoryLabel(ticket.trainCategory)),
    renderField(440, 446, 'Journey date', ticket.journeyDate),
    renderField(70, 530, 'Passengers', passengerDescription),
    renderField(440, 530, 'Travel class', ticket.className),
    renderField(70, 614, 'Fare paid', formatPaise(ticket.totalFarePaise)),
    renderField(440, 614, 'Booking date', renderTimestamp(ticket.bookingDate)),
    renderField(70, 698, 'Ticket issued', renderTimestamp(ticket.issuedAt)),
    renderField(440, 698, 'Payment status', 'DEMO PAYMENT CONFIRMED'),
  ].join('')

  return `<svg xmlns="http://www.w3.org/2000/svg" width="840" height="1180" viewBox="0 0 840 1180" role="img" aria-labelledby="ticket-title ticket-description">
  <title id="ticket-title">RailConnect demonstration ticket ${escapeXml(ticket.referenceNumber)}</title>
  <desc id="ticket-description">A demonstration ticket that is not valid for travel.</desc>
  <rect width="840" height="1180" fill="#ffffff"/>
  <rect x="24" y="24" width="792" height="1132" fill="#ffffff" stroke="#d9e2ec" stroke-width="2"/>
  <rect x="54" y="54" width="732" height="66" fill="#fff7ed" stroke="#b54708" stroke-width="2"/>
  <text x="420" y="94" text-anchor="middle" fill="#7c2d12" font-family="Arial, sans-serif" font-size="21" font-weight="800">DEMO TICKET — NOT VALID FOR TRAVEL</text>
  <text x="70" y="173" fill="#102A43" font-family="Arial, sans-serif" font-size="29" font-weight="700">RailConnect</text>
  <text x="70" y="198" fill="#475569" font-family="Arial, sans-serif" font-size="15">Unreserved Railway Ticketing · DEMONSTRATION</text>
  <text x="70" y="237" fill="#475569" font-family="Arial, sans-serif" font-size="13" font-weight="700">TICKET REFERENCE</text>
  <text x="70" y="263" fill="#102A43" font-family="Arial, sans-serif" font-size="20" font-weight="700">${escapeXml(ticket.referenceNumber)}</text>
  <rect x="54" y="286" width="732" height="126" fill="#f7f9fb" stroke="#d9e2ec"/>
  <text x="78" y="318" fill="#475569" font-family="Arial, sans-serif" font-size="13" font-weight="700">FROM · ${escapeXml(ticket.sourceId)}</text>
  <text x="78" y="350" fill="#102A43" font-family="Arial, sans-serif" font-size="20" font-weight="700">${wrapText(ticket.sourceName, 25).map((line, index) => `<tspan x="78" dy="${index === 0 ? 0 : 23}">${escapeXml(line)}</tspan>`).join('')}</text>
  <text x="762" y="318" text-anchor="end" fill="#475569" font-family="Arial, sans-serif" font-size="13" font-weight="700">TO · ${escapeXml(ticket.destinationId)}</text>
  <text x="762" y="350" text-anchor="end" fill="#102A43" font-family="Arial, sans-serif" font-size="20" font-weight="700">${wrapText(ticket.destinationName, 25).map((line, index) => `<tspan x="762" dy="${index === 0 ? 0 : 23}">${escapeXml(line)}</tspan>`).join('')}</text>
  <path d="M70 426H770" stroke="#e2e8f0"/>
  ${fields}
  <text x="420" y="797" text-anchor="middle" fill="#102A43" font-family="Arial, sans-serif" font-size="15" font-weight="700">DEMONSTRATION TICKET IDENTIFIER</text>
  <g transform="translate(326 814)">${qrSvg}</g>
  <text x="420" y="1024" text-anchor="middle" fill="#334e68" font-family="Arial, sans-serif" font-size="14">${escapeXml(ticket.qrIdentifier)}</text>
  <rect x="54" y="1044" width="732" height="44" fill="#fffaf5" stroke="#e9c9ae"/>
  <text x="74" y="1072" fill="#704b2b" font-family="Arial, sans-serif" font-size="13">${escapeXml(messagingStatus)}</text>
  <text x="420" y="1120" text-anchor="middle" fill="#475569" font-family="Arial, sans-serif" font-size="12">This fictional document is not issued by Indian Railways and is not valid for travel.</text>
</svg>`
}
