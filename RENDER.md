# Deploy RailConnect on Render

The website and WhatsApp bot share one free Render web service. Express serves the site and forwards /webhook to the Bun bot in whatsapp/. Both processes use the same booking database.

1. Open [Render Blueprints](https://dashboard.render.com/blueprints), choose New Blueprint and connect Prameethmg/railconnect on main. Use render.yaml at the repository root.
2. Verify that the preview shows one Free web service and no persistent disk. If a paid instance appears, cancel and reopen the Blueprint using the latest main commit.
3. Enter WA_PHONE_ID, WA_TOKEN, WA_APP_SECRET and WA_VERIFY_TOKEN in the Render prompts. Use the values from your local bot .env and a valid long-lived Meta system user token with access to the WhatsApp number. A temporary testing token will expire. Never commit credentials. Render generates separate station, admin and inspector keys.
4. Deploy and wait for Live. Open the assigned HTTPS URL and /api/health. By default both QR and WhatsApp links use RENDER_EXTERNAL_URL automatically. Leave PUBLIC_APP_BASE_URL unset unless using a custom website domain.
5. In Meta's WhatsApp webhook configuration, replace the old ngrok callback with the assigned HTTPS address followed by /webhook. Use the same WA_VERIFY_TOKEN. Verify and save, then ensure messages is subscribed.
6. Send Hi from a registered WhatsApp test recipient. Use a new Open booking button, complete the simulated payment and check for the ticket in that chat. Do this before shutting down the local tunnels. Old buttons still point at ngrok. If verification fails, leave the local tunnels running and restore the previous callback.

## Manual web service

Use the Node runtime, main branch and an empty root directory. Set Build Command to `npm run build:render` and Start Command to `node --import tsx server/index.ts`. Use the environment variables listed in render.yaml. Keep the build tools installed because the website needs Vite and Node types and the server loads tsx.

## Wake the demo

The [free service](https://render.com/docs/free) sleeps after 15 minutes without incoming traffic. Before testing WhatsApp, open /api/health on the Render URL and wait for the JSON status to show ok. Then send Hi and open a fresh booking button.

Both SQLite files live in temporary storage under /tmp. Sleep, restarts and deployments can erase bookings, tickets and links. Download tickets you want to keep. This demo uses simulated payments and fictional tickets.

## Local combined test

Use Node 24 and Bun. Run npm ci and npm run build at the root. Run bun install --frozen-lockfile and bun run check in whatsapp/. Run npm test from the root. To run both services locally set RUN_WHATSAPP=true, WA_PORTAL=on, WA_FLOWS=off, PUBLIC_APP_BASE_URL=http://127.0.0.1:4000 and the four WhatsApp settings in the root .env. Run npm start at the root. The internal bot port is 3101.
