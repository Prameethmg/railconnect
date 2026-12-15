// The booking page that opens inside WhatsApp. Each link carries a random token standing for one phone.
import { randomBytes } from "node:crypto";
import { bookOrder, recentTrips, type Out, type Ticket } from "./bot.ts";
import type { Lang } from "./data.ts";
import { ticketPng } from "./ticket.ts";

type Link = { phone: string; lang: Lang; chat?: string; at: number; tickets: Map<string, Ticket> };
// ponytail: in memory, so a restart expires every link. Move to SQLite if that matters.
const links = new Map<string, Link>();
const DAY = 24 * 60 * 60 * 1000;

/** `chat` is the bot's own number, so the page can lead back to it. */
export function portalLink(base: string, phone: string, lang: Lang, chat?: string) {
  const token = randomBytes(16).toString("base64url");
  links.set(token, { phone, lang, chat, at: Date.now(), tickets: new Map() });
  return `${base}/book/${token}`;
}

export function portalApi(deliver: (phone: string, outs: Out[]) => Promise<void>) {
  const find = (req: Bun.BunRequest<string>) => {
    const link = links.get((req.params as Record<string, string>).token ?? "");
    return link && Date.now() - link.at < DAY ? link : undefined;
  };
  const expired = () => new Response("Link expired", { status: 404 });
  return {
    GET(req: Bun.BunRequest<string>) {
      const link = find(req);
      return link ? Response.json({ lang: link.lang, chat: link.chat, recent: recentTrips(link.phone) }) : expired();
    },
    async POST(req: Bun.BunRequest<string>) {
      const link = find(req);
      if (!link) return expired();
      const order: any = await req.json().catch(() => null);
      const key = String(order?.key);
      let ticket = link.tickets.get(key); // a repeated request must not book twice
      if (!ticket) {
        const made = order && bookOrder(link.phone, link.lang, order);
        if (!made) return new Response("Not valid", { status: 400 });
        ticket = made.ticket as Ticket;
        link.tickets.set(key, ticket);
        await deliver(link.phone, made.outs).catch((e) => console.error(e)); // in the chat before the page goes back to it
      }
      return Response.json({ png: `data:image/png;base64,${Buffer.from(await ticketPng(link.lang, ticket)).toString("base64")}` });
    },
  };
}
