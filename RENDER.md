# Deploy RailConnect on Render

This repository includes the website at the root and the Bun WhatsApp bot in whatsapp/. Render runs both processes in a single paid Node web service. The public Express server routes /webhook to the local bot. The bot uses the same booking database to send paid demo tickets to linked chats.

1. Open [Render Blueprints](https://dashboard.render.com/blueprints), choose New Blueprint and connect Prameethmg/railconnect on main. Use render.yaml at the repository root.
2. Review the price of 0.5c-512mb in Singapore plus a 1 GB persistent disk. The free web service sleeps when idle and cannot attach this disk. Keep a single instance.
3. Enter WA_PHONE_ID, WA_TOKEN, WA_APP_SECRET and WA_VERIFY_TOKEN in the Render prompts. Use the values from your local bot .env and a valid long-lived Meta system user token with access to the WhatsApp number. A temporary testing token will expire. Never commit credentials. Render generates separate station, admin and inspector keys.
4. Deploy and wait for Live. Open the assigned HTTPS URL and /api/health. By default both QR and WhatsApp links use RENDER_EXTERNAL_URL automatically. Leave PUBLIC_APP_BASE_URL unset unless using a custom website domain.
5. In Meta's WhatsApp webhook configuration, replace the old ngrok callback with the assigned HTTPS address followed by /webhook. Use the same WA_VERIFY_TOKEN. Verify and save, then ensure messages is subscribed.
6. Send Hi from a registered WhatsApp test recipient. Use a new Open booking button, complete the simulated payment and check for the ticket in that chat. Do this before shutting down the local tunnels. Old buttons still point at ngrok. If verification fails, leave the local tunnels running and restore the previous callback.

The disk starts empty. Previous PC bookings and linked sessions are not copied. Both SQLite databases persist under /var/data. A deploy or restart can interrupt an in-progress chat. This is a demo with simulated payments and fictional tickets. Check [Render disk limitations](https://render.com/docs/disks) and set up backups before storing important data.

## Local combined test

Use Node 24 and Bun. Run npm ci and npm run build at the root. Run bun install --frozen-lockfile and bun run check in whatsapp/. Run npm test from the root. To run both services locally set RUN_WHATSAPP=true, WA_PORTAL=on, WA_FLOWS=off, PUBLIC_APP_BASE_URL=http://127.0.0.1:4000 and the four WhatsApp settings in the root .env. Run npm start at the root. The internal bot port is 3101.
