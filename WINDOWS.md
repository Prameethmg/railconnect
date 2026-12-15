# RailConnect on Windows

Use Node.js 24 and PowerShell. Unzip into a fresh folder and open PowerShell in
the folder containing `package.json`. To update your existing Desktop checkout
instead, back up its SQLite database with the server stopped, then from that
checkout run `git apply --check <path-to-patch>` and `git apply <path-to-patch>`.
The migration expires existing station codes and revokes old active anonymous
sessions. Booking, payment, and ticket records remain in the database.

```powershell
npm ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm test
npm run build
notepad .env
```

Set `PUBLIC_APP_BASE_URL=http://127.0.0.1:4000` for local testing. Keep
`STATION_QR_TOKEN_TTL_SECONDS=120`, `BOOKING_SESSION_TTL_SECONDS=600`, and
`PAYMENT_PROVIDER=mock`. Generate three separate keys with the command below,
running it once for each of `STATION_QR_KEY`, `ADMIN_KEY`, and `INSPECTOR_KEY`.
Paste the results into your local `.env`.

```powershell
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

Configure both allowed and restricted circles on the server. This example uses
fictional demo boundaries. A reading and its accuracy radius must fit within
one allowed circle and stay clear of every restricted circle.

```dotenv
BOOKING_ZONES_JSON='{"allowed":[{"latitude":13,"longitude":77,"radiusMeters":2000}],"restricted":[{"latitude":13,"longitude":77,"radiusMeters":100}]}'
```

Run `npm start`. Open [the booking page](http://127.0.0.1:4000/book).

1. **Station QR.** Open [the SBC display](http://127.0.0.1:4000/station/SBC),
   enter the station key, and scan the single QR. For a same-PC check, decode
   the QR using a local scanner and open its URL on that PC. Confirm the
   source is fixed to SBC, select a destination and category, and complete
   simulated UPI. The display refreshes after 120 seconds.
2. **Outside station.** Open `/book`, select **Outside the station**, and grant
   location access. For a controlled local demo, open Edge DevTools → More tools
   → Sensors, choose a custom location at latitude 13.009 and longitude 77
   while using the example zones, then request location. Try latitude 13 to
   verify that the restricted circle blocks authorization. Complete mock UPI
   with the eligible location. Browser coordinates can be spoofed and live QR
   links can be shared. Neither method verifies boarding or physical presence.
3. **Staff.** Open [Inspector](http://127.0.0.1:4000/inspector) and enter the
   inspector key and issued ticket’s QR value. Open
   [Admin](http://127.0.0.1:4000/admin), enter the admin key, and select Refresh.

For a controlled phone demo, keep the teammate’s existing HTTPS `/book` link
and publish the **built Express app on loopback port 4000** behind your existing
HTTPS proxy. Set the public base URL to that existing HTTPS origin and use
`NODE_ENV=production` with `PAYMENT_DEMO_MODE=true`. Keep Vite on loopback and
off the tunnel. Keep staff routes private at the proxy where possible and
exclude request bodies, Authorization headers, and booking query strings from
proxy logs. Keep keys and SQLite files private.

Arattai keeps the existing authenticated endpoints and handoff contract. New
station handoffs include eligible destinations and the passenger chooses one
on the booking page. Existing linked route sessions retain their locked route.
