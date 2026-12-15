# RailConnect parcel prototype

## Run locally without touching the passenger demo

Use PowerShell in the `RailConnect-Parcel` checkout. Use Node 24 and Bun. Run `npm.cmd ci` if dependencies are missing.

```powershell
npm.cmd test
npm.cmd run build
$env:DOTENV_CONFIG_PATH = '.env.parcel-local-unused'
$env:PORT = '43861'
$env:DATABASE_PATH = ':memory:'
$env:RUN_WHATSAPP = 'false'
$env:NODE_ENV = 'development'
$env:PAYMENT_PROVIDER = 'mock'
$env:ADMIN_KEY = node -p "require('node:crypto').randomBytes(32).toString('base64url')"
$env:WHATSAPP_PARCEL_KEY = node -p "require('node:crypto').randomBytes(32).toString('base64url')"
Write-Output "Local demo admin key: $env:ADMIN_KEY"
npm.cmd start
```

Open `http://127.0.0.1:43861/parcel`. Choose distinct listed stations, enter per-item measurements, compare estimates, then fill contact details and the required addresses for the chosen mode. After simulated payment, use **Track this parcel**, then **Look up parcel**. Under **Staff demo controls**, enter the temporary admin key and advance stages one at a time. Other tabs or devices need the private tracking key and parcel ID. The in-memory database resets on restart.

Use fictional names, numbers, addresses and contents at the presentation. A current SQLite deployment applies migration 009 additively at startup. Back up persistent databases before deployment. The existing Render configuration uses ephemeral storage under `/tmp`; a Render restart can erase records. Render will generate a separate parcel integration credential on Blueprint sync. Configure the matching secret on the trusted bot service only.

## WhatsApp bot setup

In the combined service, Express generates a temporary key at startup if none is configured and passes `WHATSAPP_PARCEL_KEY` to the bot and points it to the private loopback API. Set `PUBLIC_APP_BASE_URL` to the customer-facing HTTPS origin if the default Render URL is unsuitable. A separately started bot can use `RAILCONNECT_PARCEL_API_ORIGIN` to select the Express origin and must use the same key. With the key configured, the live bot adds **Send a Parcel** and **Track My Parcel** in the passenger menu. Type **parcel** for the two shortcuts or **menu** to leave tracking.

After a customer opens the handoff and pays on the website, the bot sends the parcel ID, receipt ID and simulated total to the originating chat. Pending confirmations survive bot restarts when the SQLite file survives. The worker checks within a 23-hour window from the handoff and retries temporary failures. After that window, the customer can still use tracking on demand. Network timeouts after Meta accepts a message can cause duplicate notifications on retry.

## WhatsApp API contract

All three routes use `POST`, JSON, and the following server-to-server headers. Use HTTPS on hosted deployments. The bot supplies the verified messaging sender's normalized WhatsApp recipient ID (8–15 digits); it must derive that ID from its authenticated webhook event rather than a chat message. The shared credential authorizes that trusted bot to act for its verified senders.

```http
Authorization: Bearer <WHATSAPP_PARCEL_KEY>
Content-Type: application/json
```

### 1. Create a secure booking handoff

`POST /api/integrations/whatsapp/parcels/sessions`

```json
{"recipient":"12025550103","language":"kn"}
```

201 example. Identifiers and token are illustrative.

```json
{
  "sessionId":"PWS-0123456789ABCDEF01234567",
  "sessionToken":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  "expiresAt":"2026-12-16T10:15:00.000Z",
  "language":"kn",
  "bookingPath":"/parcel#wa=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
}
```

Send the configured RailConnect public origin plus `bookingPath` to the same sender. Send the link only in their private chat. Store `sessionId` against that sender to retrieve confirmation. The token is a 15-minute, one-use capability and stays in the URL fragment until a draft is created. Its hash is stored server-side. The website resolves the language before booking and the server binds the parcel to the exact recipient of that handoff. Languages are `en`, `hi`, and `kn`.

### 2. Retrieve paid parcel confirmation

`POST /api/integrations/whatsapp/parcels/confirm`

```json
{"recipient":"12025550103","sessionId":"PWS-0123456789ABCDEF01234567"}
```

Alternatively send `parcelId` in place of `sessionId`. 200 example after mock payment:

```json
{
  "id":"PCL-0123456789ABCDEF01234567",
  "receiptId":"PR-0123456789ABCDEF01234567",
  "language":"kn",
  "totalPaise":29800,
  "simulated":true
}
```

This endpoint only reads an existing confirmation. It cannot finalize payment or issue receipts. A 404 means the paid record is unavailable to the given recipient. Prefer a user-triggered check or bounded polling, and use the actual response values in the confirmation message.

### 3. Look up tracking

`POST /api/integrations/whatsapp/parcels/track`

```json
{"recipient":"12025550103","parcelId":"PCL-0123456789ABCDEF01234567"}
```

200 example:

```json
{
  "id":"PCL-0123456789ABCDEF01234567",
  "language":"kn",
  "sourceId":"NDLS",
  "destinationId":"NZM",
  "quote":{"mode":"door-door","rail":9800,"pickup":9000,"delivery":11000,"packaging":0,"total":29800,"days":4},
  "paymentStatus":"succeeded",
  "receiptId":"PR-0123456789ABCDEF01234567",
  "logistics":{"pickup":"DEMO-PICKUP","delivery":"DEMO-DELIVERY"},
  "stages":["confirmed","pickup-scheduled","picked-up","at-origin","accepted","dispatched","at-destination","out-for-delivery","delivered"],
  "events":[{"stage":"confirmed","occurredAt":"2026-12-16T10:05:00.000Z"}]
}
```

The optional `sessionId` lookup works here too. Translate stage codes in the bot with the returned language, and use the last timestamped event as current status. All amounts are integer paise. Responses omit names, phones, addresses and contents. Invalid inputs return 400, missing or invalid service credentials return 401, and unavailable records return 404. Treat the parcel ID, browser tracking key and bot credential as distinct. The bot never needs the browser tracking key.

## Prototype boundaries

- The calculator uses a flat rail base and chargeable weight, plus optional doorstep and packaging fees. Durations, logistics allocations and progress are simulated. Station choices reuse the existing enabled station catalog.
- The prototype does not connect to carriers, official tariffs, or real payment gateways. WhatsApp sends a simulated receipt summary and returns tracking on request.
- Contact and address fields live in the server's SQLite file and never appear in tracking responses. A production rollout requires a defined retention policy, enhanced abuse controls and a review of storage protections before collecting real customer data.
