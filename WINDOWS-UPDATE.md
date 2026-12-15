# Delhi website update

On the computer hosting the website, stop the previous server and back up its folder. Extract this release to a fresh folder. Follow WINDOWS.md for setup and key generation. Keep existing credentials private. Use Node.js 24.

Set these values in .env before starting the website for the existing tunnel.

    RAIL_GEOMETRY_MODE=local
    PUBLIC_APP_BASE_URL=https://flavorful-canine-dodgy.ngrok-free.dev
    PORT=4000
    PAYMENT_PROVIDER=mock
    PAYMENT_DEMO_MODE=true

Run npm ci, npm test, npm run build and npm start. Keep the website tunnel pointing at http://127.0.0.1:4000. Leave the WhatsApp webhook on its separate tunnel. No railway map download is needed.

Open /station/NDLS on the display and enter STATION_QR_KEY privately. Open /book on a phone over HTTPS. With precise GPS enabled near New Delhi station, direct booking requires the QR. Scan the rotating code to lock the origin to New Delhi. Inside the Delhi map, direct booking needs clearance from stations (200 m) and railway tracks (150 m), including GPS uncertainty. Location is checked again at mock payment. Test a track between stations at 28.64851, 77.219955. See README.md for limitations.
