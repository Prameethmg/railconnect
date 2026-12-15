import { Database } from "bun:sqlite";
import type { Input, Out } from "./bot.ts";
import type { Lang } from "./data.ts";
import { T } from "./i18n.ts";
import { parcelStages, parcelText } from "./parcelMessages.ts";

const parcelID = /^PCL-[A-F0-9]{24}$/;
const sessionID = /^PWS-[A-F0-9]{24}$/;
const receiptID = /^PR-[A-F0-9]{24}$/;
const customerWindow = 23 * 60 * 60_000;
const trackingWindow = 10 * 60_000;
const retryDelay = 15_000;
const message = (body: string): Out => ({ kind: "text", body });
const trustedTransport = (url: URL) =>
  url.protocol === "https:" || (url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname));

export function serviceMenu(out: Out, lang: Lang): Out {
  if (out.kind !== "buttons" || !out.buttons.some(b => b.id === "book")) return out;
  return { kind: "list", body: out.body, button: T[lang].choose,
    rows: [out.buttons[0]!, ...parcelMenu(lang).buttons, ...out.buttons.slice(1)] };
}

export function parcelMenu(lang: Lang): Extract<Out, {kind: "buttons"}> {
  const t = parcelText[lang];
  return {
    kind: "buttons", body: t.menu,
    buttons: [{ id: "parcel:send", title: t.book }, { id: "parcel:track", title: t.track }],
  };
}

type QueueRow = { session_id: string; recipient: string; lang: Lang };
type Deliver = (recipient: string, out: Out) => Promise<void>;

export function parcelIntegration({
  db, apiOrigin, publicOrigin, key, send, fetcher = fetch, now = Date.now, sharedDatabase = false,
}: {
  db: Database; apiOrigin: string; publicOrigin: string; key: string; send: Deliver;
  sharedDatabase?: boolean; fetcher?: typeof fetch; now?: () => number;
}) {
  const publicURL = new URL(publicOrigin);
  const internalURL = new URL(apiOrigin);
  if (!trustedTransport(publicURL) || !trustedTransport(internalURL) ||
      publicURL.username || publicURL.password || internalURL.username || internalURL.password || key.length < 32) {
    throw new Error("Invalid parcel integration configuration");
  }
  db.exec(`PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS parcel_confirmation_queue (
      session_id TEXT PRIMARY KEY,
      recipient TEXT NOT NULL,
      lang TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      next_poll INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS parcel_confirmation_due ON parcel_confirmation_queue(next_poll);`);
  const waiting = new Map<string, number>();
  let polling = false;

  async function post(action: "sessions" | "confirm" | "track", body: object) {
    const url = new URL("/api/integrations/whatsapp/parcels/" + action, internalURL);
    const response = await fetcher(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(6000),
    });
    if (response.status === 404 && action !== "sessions") return null;
    if (!response.ok) throw new Error("Parcel API request failed");
    return await response.json() as Record<string, unknown>;
  }

  async function handle(recipient: string, input: Input, lang: Lang): Promise<Out[] | undefined> {
    if (!/^\d{8,15}$/.test(recipient)) return;
    const t = parcelText[lang];
    if (input.kind === "text") {
      const command = input.body.trim().toLowerCase();
      if (/^(parcel|parcels|पार्सल|ಪಾರ್ಸೆಲ್)$/.test(command)) {
        waiting.delete(recipient);
        return [parcelMenu(lang)];
      }
      if (/^(send|book) (a |my )?parcel$/.test(command) || command === t.book.toLowerCase())
        input = { kind: "tap", id: "parcel:send" };
      else if (/^track( (a |my )?parcel)?$/.test(command) || command === t.track.toLowerCase())
        input = { kind: "tap", id: "parcel:track" };
    }
    if (input.kind === "tap") {
      waiting.delete(recipient);
      if (input.id === "parcel:track") {
        waiting.set(recipient, now() + trackingWindow);
        return [message(t.prompt)];
      }
      if (input.id !== "parcel:send") return;
      try {
        const data = await post("sessions", { recipient, language: lang });
        const id = data?.sessionId;
        const path = data?.bookingPath;
        if (typeof id !== "string" || !sessionID.test(id) ||
            typeof path !== "string" || !/^\/parcel#wa=[\w-]{43}$/.test(path)) {
          throw new Error("Invalid parcel handoff response");
        }
        db.run("INSERT INTO parcel_confirmation_queue VALUES (?, ?, ?, ?, ?)",
          [id, recipient, lang, now() + customerWindow, now() + (sharedDatabase ? 0 : retryDelay)]);
        return [{ kind: "link", url: new URL(path.replace("#", "?from=whatsapp#"), publicURL).href, body: t.link, button: t.open }];
      } catch {
        return [message(t.unavailable)];
      }
    }
    if (input.kind !== "text") return;
    const expires = waiting.get(recipient);
    const value = input.body.trim();
    if (!expires && !parcelID.test(value.toUpperCase())) return;
    if ((expires && expires <= now() && !parcelID.test(value.toUpperCase())) || /^(hi|hello|hey|menu|back|cancel|start|language|मेनू|ಮೆನು|नमस्ते|ನಮಸ್ಕಾರ)[.!]*$/i.test(value)) {
      waiting.delete(recipient);
      return;
    }
    const id = value.toUpperCase();
    if (!parcelID.test(id)) return [message(t.invalid)];
    try {
      const data = await post("track", { recipient, parcelId: id });
      if (!data) return [message(t.missing)];
      const latest = Array.isArray(data.events) ? data.events.at(-1) : undefined;
      const stage = latest?.stage;
      if (data.id !== id || typeof stage !== "string" || !Object.hasOwn(parcelStages, stage)) {
        throw new Error("Invalid parcel tracking response");
      }
      const labels = parcelStages[stage as keyof typeof parcelStages];
      const label = labels[lang === "kn" ? 2 : lang === "hi" ? 1 : 0];
      waiting.delete(recipient);
      const total = (data.quote as { total?: number } | undefined)?.total;
      const receipt = typeof data.receiptId === "string" && receiptID.test(data.receiptId) &&
        typeof total === "number" && Number.isSafeInteger(total) && total >= 0
        ? "\n" + t.receipt + ": " + data.receiptId + "\n" + t.amount + ": ₹" + (total / 100).toFixed(2) + "\n" + t.demo : "";
      return [message(`${t.id}: ${id}\n${t.status}: ${label}${receipt}`)];
    } catch {
      return [message(t.unavailable)];
    }
  }

  async function pollOne() {
    if (polling) return;
    polling = true;
    try {
      const time = now();
      db.run("DELETE FROM parcel_confirmation_queue WHERE expires_at <= ?", [time]);
      const row = db.query<QueueRow, [number, number]>(`
        UPDATE parcel_confirmation_queue SET next_poll = ?
        WHERE session_id = (
          SELECT q.session_id FROM parcel_confirmation_queue q
          ${sharedDatabase ? "JOIN parcel_bookings b ON b.messaging_session_id=q.session_id AND b.messaging_recipient=q.recipient AND b.receipt_id IS NOT NULL" : ""}
          WHERE q.next_poll <= ? ORDER BY q.next_poll LIMIT 1
        )
        RETURNING session_id, recipient, lang
      `).get(time + retryDelay, time);
      if (!row) return;
      const result = await post("confirm", { recipient: row.recipient, sessionId: row.session_id });
      if (!result) return;
      const { id, receiptId, totalPaise } = result;
      if (result.simulated !== true || typeof id !== "string" || !parcelID.test(id) ||
          typeof receiptId !== "string" || !receiptID.test(receiptId) ||
          typeof totalPaise !== "number" || !Number.isSafeInteger(totalPaise) || totalPaise < 0) {
        throw new Error("Invalid parcel confirmation response");
      }
      const t = parcelText[row.lang];
      await send(row.recipient, message(
        `${t.paid}\n${t.id}: ${id}\n${t.receipt}: ${receiptId}\n${t.amount}: ₹${(totalPaise / 100).toFixed(2)}\n${t.demo}`,
      ));
      db.run("DELETE FROM parcel_confirmation_queue WHERE session_id = ?", [row.session_id]);
    } finally {
      polling = false;
    }
  }

  return { handle, pollOne };
}
