# RailConnect

A mobile-first unreserved railway booking portal built with React, Vite, TypeScript, Tailwind CSS, React Router, Lucide, Node.js, Express, and SQLite (`better-sqlite3`).

## Development

Requirements: Node.js 20 LTS (20.19+ recommended). On Node 24, `better-sqlite3` may require the Visual Studio C++ Build Tools if a prebuilt binary is unavailable.

```sh
npm install
npm run dev
```

`npm run dev` starts the Vite frontend and Express API together. The frontend is served at `http://127.0.0.1:5173`; Vite proxies `/api` requests to the backend on port `4000`. Run `npm run dev:web` or `npm run dev:api` to start either service separately.

After `npm run build`, the Express API can serve the built frontend from `dist/` when started with `npm start`. The API remains available at `/api/*`.

Vite and Express listen on loopback. For Windows setup, location zones, staff access keys, and the controlled HTTPS phone demo, see [Windows setup](./WINDOWS.md).

The home page (`/`) is a short demonstration entry point. The `/book` page offers browser location eligibility or a station QR. Station query parameters can prefill route choices but grant no booking authorization.

## Offline railway geometry

Location eligibility uses only a local, compact spatial index at booking time: it makes no public map request. The index is intentionally fail-closed: a location is eligible only when it is inside a declared, complete coverage area with enough source-data padding for the track-exclusion radius and reported GPS accuracy. Missing, malformed, incomplete, or outside coverage returns no booking session; it is never interpreted as an empty world map.

The supplied updater builds supported coverage for the Nagpur demo area and IIT Delhi demo area from the current authorized [Geofabrik Central Zone](https://download.geofabrik.de/asia/india/central-zone/) and [Northern Zone](https://download.geofabrik.de/asia/india/northern-zone/) extracts:

```powershell
npm.cmd run rail:update
```

It downloads about 552 MB of raw OSM PBF data, keeps those inputs under `server/data/osm-source/`, then writes the small runtime index to `server/data/railway-geometry.json`. The index records source hashes and the required ODbL attribution: **© OpenStreetMap contributors**. Do not claim coverage outside the two explicitly listed regions without adding a padded region, regenerating the index, and checking it. `rail:update` is resumable; it does not call any map service while a passenger books.

```text
http://127.0.0.1:5173/book?from=SBC&to=MYS
http://127.0.0.1:5173/book?from=SBC&to=MYA
http://127.0.0.1:5173/book?from=MYS&to=SBC
http://127.0.0.1:5173/book?from=SBC&to=MAD
```

Station monitors use `/station/:stationCode`, for example `http://127.0.0.1:4000/station/SBC`. Each authenticated display shows one station QR and refreshes it at expiry.

Available passenger pages: `/`, `/book`, `/checkout`, `/payment-status`, `/ticket/:id`, and `/station/:stationCode`. Route QR links open `/book?token=...`; the session token is validated before the journey is populated.

## SQLite and demonstration data

- The backend creates `server/data/railconnect.db` automatically, or uses the path configured by `DATABASE_PATH`.
- Foreign keys and WAL journaling are enabled.
- Numbered SQL migrations in `server/db/migrations/` are recorded in `schema_migrations`, applied transactionally, and skipped after successful application.
- `server/db/seedDemo.ts` idempotently seeds demonstration stations, eligible trains, ordered train stops, route fares, and schedules on backend startup. Re-run it with `npm run db:seed-demo`.
- The schema includes users, channel identities, stations, trains, stops, routes, fare rules, QR tokens, booking sessions, bookings, payments, tickets, a notification outbox, and webhook event records.
- Supported sample stations include KSR Bengaluru (SBC), Kengeri (KGI), Maddur (MAD), Mandya (MYA), and Mysuru Junction (MYS).
- Add new schema changes as a new numbered migration; do not edit an already-applied migration. SQL values use prepared statements.
- Store the database on persistent local disk for deployment. Do not put it on an ephemeral serverless filesystem or expose it through static web hosting. See [INTEGRATION.md](./INTEGRATION.md) for deployment and API details.
- Local `.db`, WAL, SHM, and journal files are excluded by `.gitignore`.

All displayed train schedules and fares are fictional demonstration data, not official railway information. Route fares are retrieved from SQLite. Passengers select a route, date, passenger count and fare category (Ordinary, Mail/Express or Superfast). The selected category uses an internal catalogue entry for fictional fare calculation; no specific train or seat is selected. The existing database stores the category via the catalogue foreign key; no schema reset is needed.

## Passenger booking flow

The booking page creates a pending booking and sends the passenger to `/checkout`. The checkout page retrieves private booking details with its short-lived session credential and requests a backend-calculated payment order. `/payment-status` shows the provider result; `/ticket/:id` retrieves an issued ticket only when the owning session credential is present.

The current provider is a clearly labelled mock available in development. It supports simulated success, failure, cancellation, and pending outcomes; no real money is collected. Only a backend-verified provider result issues a ticket. In the mock flow, the ticket and notification status clearly state that they are demonstrations and no Arattai message was sent.

All monetary fields are stored as integer paise. The browser never supplies the amount used to create a payment order.

## REST APIs

- `GET /api/health` reports SQLite connection, foreign-key, and journal status.
- `GET /api/stations` returns station names and codes.
- `GET /api/stations/:code` validates and retrieves an individual station.
- `POST /api/stations/:code/qr-tokens/rotate` returns the current station QR or issues one after expiry. The station key is required.
- `GET /api/stations/:code/qr-tokens` returns current token metadata with the station key.
- `POST /api/station-qr/validate` returns the source, eligible destinations, and expiry. Tokens remain reusable by multiple passengers until expiry.
- `POST /api/station-qr/booking-sessions` validates a scanned QR and issues an opaque session locked to the source.
- `POST /api/location/booking-sessions` checks a fresh, sufficiently accurate location against installed, local OSM railway geometry (or the legacy test-only zones mode) and issues an opaque session only on success.
- `GET /api/trains?from=SBC&to=MYS` returns eligible trains in the requested direction with route-specific departure/arrival times, durations, and fares.
- `POST /api/fares/calculate` validates the route and optional `trainCategory` (`Passenger/MEMU`, `Mail/Express`, `Superfast`) and calculates the authoritative fare from SQLite. New UI bookings always send a category; older requests without a category retain the original default-fare behaviour.
- `POST /api/bookings` requires a valid eligibility session, recalculates the fare, and associates a pending booking with that session.
- `PATCH /api/bookings/:bookingId` updates an unpaid booking only for its owning session, on the same route, and before any payment order exists.
- `GET /api/bookings/:bookingId` requires that session token as a Bearer credential; a booking ID alone never authorizes access.
- `POST /api/booking-sessions/resolve` validates the opaque token used by a future handoff link such as `/book?session=...`. Tokens are stored as SHA-256 hashes, expire after ten minutes by default, and are removed from the URL after resolution.
- `POST /api/bookings/:bookingId/payment-orders` creates or retrieves a payment order using the fare snapshot recalculated from SQLite.
- `GET /api/payments/:paymentId` returns private provider status for the owning booking session.
- `POST /api/payments/:paymentId/mock-action` simulates a payment result only in development or explicitly enabled demonstration mode.
- `GET /api/tickets/:ticketId` returns a ticket only to its owning booking session. Ticket issuance and notification-outbox creation are transactional and idempotent.
- `POST /api/inspector/verify` verifies paid tickets with the inspector key. Use `/inspector`.
- `GET /api/admin/dashboard` returns demo ticket and route totals with the admin key. Use `/admin`.
- Authenticated `/api/integrations/arattai/*` endpoints prepare verified-user booking sessions and lease/acknowledge pending ticket notification events. No messaging is sent by RailConnect.

Station QR tokens have their own configurable lifetime, separate from booking sessions. `.env.example` documents `STATION_QR_TOKEN_TTL_SECONDS` (120 seconds by default), `PUBLIC_APP_BASE_URL`, and `STATION_QR_LINK_MODE`. Direct web booking links are the default. To prepare an Arattai Click-to-Chat switch, set `STATION_QR_LINK_MODE=arattai` and provide the teammate-supplied `ARATTAI_CLICK_TO_CHAT_URL_TEMPLATE` with a `{token}` placeholder; no Arattai credentials, numbers, or API assumptions are included.

Razorpay and Arattai integrations are not connected. The future provider and outbox contracts, authentication requirements, and responsibility split are documented in [INTEGRATION.md](./INTEGRATION.md). A booking intent is not a ticket and does not reserve a seat. The app is ready for Arattai handoff links and notification delivery once verified credentials and webhook details are supplied; no message is sent in the current package.

For a separately hosted frontend/API, set `VITE_API_BASE_URL` to the API origin and configure `CORS_ORIGIN` to the exact frontend origin(s), comma-separated. Keep the SQLite database on persistent disk and never expose its directory through static hosting.

## Validation

```sh
npm run lint
npm test
npm run build
```
