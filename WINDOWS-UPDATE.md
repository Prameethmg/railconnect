# RailConnect railway-geometry update — Windows setup

This package preserves the public `/book` route, secure booking authorization, station QR flow, mock UPI flow, and the existing 10-minute server session. It adds locally stored OpenStreetMap railway-geometry checks, an in-page station QR camera scanner with fallbacks, a visible session countdown, and mobile payment controls.

## 1. Keep a backup and open the project

Do not replace your working copy until this copy passes the checks below. Extract the update somewhere new, then open PowerShell in the extracted `RailConnect-Final-Booking-update` folder (the one containing `package.json`).

## 2. Install dependencies

```powershell
npm.cmd ci
```

If npm says that `better-sqlite3` or `esbuild` needs script approval, run:

```powershell
npm.cmd approve-scripts better-sqlite3 esbuild
npm.cmd rebuild better-sqlite3 esbuild
```

## 3. Configure `.env`

For a new copy only:

```powershell
Copy-Item .env.example .env
notepad .env
```

For an existing working copy, retain your current `.env` and its three secret keys. Add or update these entries:

```env
RAIL_GEOMETRY_MODE=local
RAIL_GEOMETRY_FILE=server/data/railway-geometry.json
RAILWAY_TRACK_EXCLUSION_METERS=150
```

Keep `BOOKING_SESSION_TTL_SECONDS=600`, `PAYMENT_PROVIDER=mock`, your existing `PUBLIC_APP_BASE_URL`, and your existing `STATION_QR_KEY`, `ADMIN_KEY`, and `INSPECTOR_KEY`. Do not add secret keys to source control or screenshots.

Before starting the application, download and prepare the supported local geometry. This is a one-time or periodic maintenance task, not a passenger booking request:

```powershell
npm.cmd run rail:update
```

This uses the current, authorized Geofabrik Central Zone and Northern Zone OSM PBF extracts (about 552 MB total) and writes `server/data/railway-geometry.json`. Current supported areas are the padded Nagpur demo area and IIT Delhi demo area only. The runtime records **© OpenStreetMap contributors** attribution and ODbL 1.0 provenance in the index. If the download or preparation fails, no index is written and outside-station booking remains safely unavailable; passengers can still use the station QR route.

`RAIL_GEOMETRY_MODE=zones` is retained only for the older controlled demo-zone test setup; it is not the normal real-geometry mode.

## 4. Verify, build, and start

```powershell
npm.cmd test
npm.cmd run build
npm.cmd start
```

The checks should report 12 passing tests. The app then listens on `http://127.0.0.1:4000`.

To expose the already-configured public URL, keep this server running and start the existing tunnel in a second terminal:

```powershell
ngrok http --url=YOUR-EXISTING-NGROK-DOMAIN 4000
```

Use the same HTTPS domain (without `/book`) in `PUBLIC_APP_BASE_URL`. Your public booking link remains `https://YOUR-EXISTING-NGROK-DOMAIN/book`.

## 5. Device checks

1. Open `/book` over HTTPS on a phone inside the documented coverage area. Tap **Outside the station** and allow precise location. The browser tries up to three fresh fixes, selecting the best one. It rejects poor accuracy, outside/incomplete map coverage, or a point too close to mapped railway geometry.
2. At `/book`, tap **Scan station QR**. Grant camera permission and scan a freshly shown station QR. On supported browsers it scans in-page; otherwise choose a QR image or use the phone's normal camera to open the existing QR link. The established rotating-QR validation and source locking remain server-side.
3. Complete a mock payment and check that the countdown, mobile payment bar, ticket issuance, and `/book` deep links still work.

## Important limitation

Railway-geometry proximity is a conservative eligibility signal. GPS and map proximity cannot conclusively determine whether a person has boarded or is travelling on a train. Nearby roads, GPS error, incomplete map data, and spoofing remain limitations.
