# RailConnect

See [Deploy the website and WhatsApp bot on Render](RENDER.md) for the single-service deployment and webhook setup.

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

## Delhi station proximity

Use HTTPS or localhost and allow precise GPS. The server checks both the start of a direct booking and the final mock payment. It requires fixes no older than 30 seconds with accuracy of 100 m or better. A fix must clear both the 200 m radius around 46 Delhi railway station points from [DataMeet](https://github.com/datameet/railways/blob/master/stations.json) and the 150 m buffer along mapped railway tracks. Reported uncertainty is added to each limit. Mock payments allow remote testing of Delhi routes outside map coverage. Distances refer only to mapped Delhi infrastructure. Missing or incomplete map data still blocks direct booking. A valid rotating station QR remains a separate booking method.

The bundled offline track index is derived from [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL 1.0 via Overpass. It covers the Delhi bounding box and a surrounding margin, not the exact administrative boundary. The query selects railway=rail and filters Metro tags. Run npm run rail:update and restart to refresh. Passenger coordinates are never sent to Overpass. RAIL_GEOMETRY_MODE=local uses station and track checks together. Legacy stations mode also checks tracks.

Map data and GPS can be inaccurate. This prototype cannot prove boarding, prevent spoofed coordinates or detect a shared valid QR. Routes, fares and schedules are fictional.

Example routes

```text
http://127.0.0.1:5173/book?from=NDLS&to=NZM
http://127.0.0.1:5173/book?from=NDLS&to=DLI
http://127.0.0.1:5173/book?from=NZM&to=NDLS
http://127.0.0.1:5173/book?from=NDLS&to=DEC
```

Station monitors use `/station/:stationCode`, for example `http://127.0.0.1:4000/station/NDLS`. Each authenticated display shows one station QR and refreshes it at expiry.

Available passenger pages: `/`, `/book`, `/checkout`, `/payment-status`, `/ticket/:id`, and `/station/:stationCode`. Route QR links open `/book?token=...`; the session token is validated before the journey is populated.

## SQLite and demonstration data

- The backend creates `server/data/railconnect.db` automatically, or uses the path configured by `DATABASE_PATH`.
- Foreign keys and WAL journaling are enabled.
- Numbered SQL migrations in `server/db/migrations/` are recorded in `schema_migrations`, applied transactionally, and skipped after successful application.
- `server/db/seedDemo.ts` idempotently seeds demonstration stations, eligible trains, ordered train stops, route fares, and schedules on backend startup. Re-run it with `npm run db:seed-demo`.
- The schema includes users, channel identities, stations, trains, stops, routes, fare rules, QR tokens, booking sessions, bookings, payments, tickets, a notification outbox, and webhook event records.
- Delhi examples include New Delhi (NDLS), Old Delhi (DLI), Hazrat Nizamuddin (NZM) and Anand Vihar Terminal (ANVT).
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
- `POST /api/location/booking-sessions` checks a fresh, sufficiently accurate location against the Delhi station radius and issues an opaque session only on success.
- `GET /api/trains?from=NDLS&to=NZM` returns eligible trains in the requested direction with route-specific departure/arrival times, durations, and fares.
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
