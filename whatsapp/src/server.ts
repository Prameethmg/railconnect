import { existsSync, readFileSync } from "node:fs";
import { Database } from "bun:sqlite";
import { handle, selectedLanguage, type Input, type Out, type PortalLink } from "./bot.ts";
import { begin, converse } from "./chatform.ts";
import { getForm } from "./forms.ts";
import { portalApi, portalLink } from "./portal.ts";
import portalPage from "./portal.html";
import sim from "./sim.html";
import { ticketPng } from "./ticket.ts";
import { send, toInput, validSignature } from "./whatsapp.ts";
import { startWebsiteBookings } from "./websiteTickets.ts";
import { closeForm } from "./chatform.ts";
import { parcelIntegration, serviceMenu } from "./parcels.ts";

const { WA_TOKEN, WA_PHONE_ID, WA_APP_SECRET, WA_VERIFY_TOKEN, PORT = "3000" } = process.env;
const live = Boolean(WA_TOKEN);
if (live && !(WA_PHONE_ID && WA_APP_SECRET && WA_VERIFY_TOKEN)) {
  console.error("Live mode also needs WA_PHONE_ID, WA_APP_SECRET and WA_VERIFY_TOKEN in .env");
  process.exit(1);
}
// Flows need Meta's clearance. Without it the same questions are asked in chat.
let useFlows = process.env.WA_FLOWS === "on";
if (live && useFlows && !existsSync("flows.json")) {
  console.error("Run `bun run setup` once first: it creates the WhatsApp Flows.");
  process.exit(1);
}
const flowIds: Record<string, string> = live && useFlows ? JSON.parse(readFileSync("flows.json", "utf8")) : {};

// WhatsApp redelivers webhooks. ponytail: grows until restart, fine for a demo.
const seen = new Set<string>();

const websiteLink = live && process.env.WA_PORTAL === "on" ? startWebsiteBookings() : undefined;
const linkFor = (base: string): PortalLink | undefined => {
  if (process.env.WA_PORTAL !== "on") return undefined;
  if (live) return websiteLink;
  return (phone, lang) => portalLink(base, phone, lang);
};

async function deliver(phone: string, outs: Out[]) {
  for (const out of outs)
    try {
      await send(phone, out, flowIds);
    } catch (e) {
      if (out.kind !== "form" || !useFlows) throw e;
      // Meta refused the form: ask in chat, now and from here on.
      console.error(e);
      useFlows = false;
      await deliver(phone, begin(phone, [out]));
    }
}

function startParcels() {
  const key = process.env.WHATSAPP_PARCEL_KEY?.trim();
  if (!live || !key) return;
  let db: Database | undefined;
  try {
    db = new Database(process.env.DATABASE_PATH || process.env.DB_FILE || "railconnect.sqlite");
    return parcelIntegration({
      db, key, sharedDatabase: Boolean(process.env.DATABASE_PATH),
      apiOrigin: process.env.RAILCONNECT_PARCEL_API_ORIGIN ?? "http://127.0.0.1:4000",
      publicOrigin: process.env.PUBLIC_APP_BASE_URL || process.env.RENDER_EXTERNAL_URL || "http://127.0.0.1:4000",
      send: async (phone, out) => {
        const result = await send(phone, out, flowIds);
        if (!result?.messages?.[0]?.id) throw new Error("Missing WhatsApp receipt");
      },
    });
  } catch {
    db?.close();
    console.error("WhatsApp parcel integration unavailable");
  }
}

const parcels = startParcels();

if (parcels) {
  setInterval(() => parcels.pollOne().catch(() => console.error("Parcel confirmation queue unavailable")), 2000);
}

async function receive(body: any, base: string) {
  for (const entry of body.entry ?? [])
    for (const change of entry.changes ?? [])
      for (const msg of change.value?.messages ?? []) {
        if (seen.has(msg.id)) continue;
        seen.add(msg.id);
        const input = toInput(msg);
        const lang = selectedLanguage(msg.from);
        const parcelOuts = parcels && lang ? await parcels.handle(msg.from, input, lang) : undefined;
        if (parcelOuts) {
          closeForm(msg.from);
          await deliver(msg.from, parcelOuts);
          continue;
        }
        const outs = (useFlows ? handle : converse)(msg.from, input, linkFor(base));
        const nextLanguage = selectedLanguage(msg.from);
        await deliver(msg.from, parcels && nextLanguage ? outs.map(out => serviceMenu(out, nextLanguage)) : outs);
      }
}

const webhook = {
  GET(req: Request) {
    const q = new URL(req.url).searchParams;
    return q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === WA_VERIFY_TOKEN
      ? new Response(q.get("hub.challenge"))
      : new Response("Forbidden", { status: 403 });
  },
  async POST(req: Request) {
    const raw = await req.text();
    if (!validSignature(raw, req.headers.get("x-hub-signature-256"), WA_APP_SECRET!)) return new Response("Bad signature", { status: 401 });
    receive(JSON.parse(raw), `https://${req.headers.get("host")}`).catch((e) => console.error(e)); // answer Meta now, work after
    return new Response("OK");
  },
};

const simulator = {
  async POST(req: Request) {
    const input = (await req.json()) as Input;
    const outs = handle("simulator", input, linkFor(new URL(req.url).origin)).map(async (out) => {
      if (out.kind === "image")
        return { ...out, png: `data:image/png;base64,${Buffer.from(await ticketPng(out.lang, out.ticket)).toString("base64")}` };
      if (out.kind === "form") return { ...out, schema: getForm(out.form, out.lang) };
      return out;
    });
    return Response.json(await Promise.all(outs));
  },
};

const server = Bun.serve({
  port: Number(PORT),
  hostname: "127.0.0.1",
  development: !live,
  routes: {
    "/book/:token": portalPage,
    "/api/book/:token": portalApi(live ? deliver : async () => {}),
    ...(live ? { "/webhook": webhook } : { "/": sim, "/sim": simulator }),
  } as Record<string, any>,
  fetch: () => new Response("Not found", { status: 404 }),
});

console.log(live ? `WhatsApp bot is live. Webhook: ${server.url}webhook` : `Simulator: ${server.url}  (add WA_TOKEN to .env for real WhatsApp)`);
