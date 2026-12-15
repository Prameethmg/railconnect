import { Database } from "bun:sqlite";
import { randomBytes, createHash } from "node:crypto";
import QRCode from "qrcode";
import sharp from "sharp";
import { graph } from "./whatsapp.ts";
import type { Lang } from "./data.ts";

type TicketRow = {
  id: string; recipient: string; language: Lang; reference: string; qr: string;
  origin: string; destination: string; journey: string; amount: number;
  adults: number; children: number; category: string; attempts: number;
};

export async function websiteTicketImage(row: TicketRow) {
  const qr = await QRCode.toBuffer(row.qr, { width: 330, margin: 4 });
  const lines = [
    "RailConnect | DEMO", row.reference, row.origin + " → " + row.destination,
    row.journey + " · " + row.category, "Adults: " + row.adults + "   Children: " + row.children,
    "INR " + (row.amount / 100).toFixed(2), "NOT VALID FOR TRAVEL",
  ];
  const svg = '<svg width="760" height="770" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="white"/>' +
    lines.map((line,i) => '<text x="380" y="' + (i === 6 ? 732 : 54 + i * 50) + '" text-anchor="middle" font-family="Arial" font-size="' + (i === 0 ? 34 : 25) + '" font-weight="bold" fill="' + (i === 6 ? '#ac2424' : '#123a54') + '">' + line.replaceAll('&','&amp;').replaceAll('<','&lt;') + '</text>').join('') + '</svg>';
  return sharp(Buffer.from(svg)).composite([{input:qr,top:340,left:215}]).png().toBuffer();
}

async function sendTicket(row: TicketRow) {
  const image = await websiteTicketImage(row);
  const form = new FormData();
  form.set("messaging_product", "whatsapp");
  form.set("file", new Blob([new Uint8Array(image)], {type:"image/png"}), "ticket.png");
  const phone = process.env.WA_PHONE_ID;
  const media = await graph(phone + "/media", form);
  const label = { en:"Payment successful · Demo ticket", hi:"भुगतान सफल · डेमो टिकट", kn:"ಪಾವತಿ ಯಶಸ್ವಿಯಾಗಿದೆ · ಡೆಮೊ ಟಿಕೆಟ್" }[row.language];
  const result = await graph(phone + "/messages", {
    messaging_product:"whatsapp", to:row.recipient, type:"image",
    image:{id:media.id,caption:label + "\n" + row.reference + "\n" + row.origin + " → " + row.destination}
  });
  if (!result.messages?.[0]?.id) throw new Error("Missing WhatsApp receipt");
}

export function websiteBookings(db: Database, send = sendTicket) {
  db.exec("PRAGMA busy_timeout = 3000");
  const pending = db.query<TicketRow, [string, string]>(`
    SELECT n.outbox_id id, w.recipient, w.language, t.reference_number reference,
      t.qr_identifier qr, s.name origin, d.name destination, b.journey_date journey,
      b.adult_count adults, b.child_count children, b.total_fare_paise amount,
      tr.category, n.attempt_count attempts
    FROM notification_outbox n JOIN whatsapp_links w ON w.booking_id=n.booking_id
    JOIN tickets t ON t.ticket_id=n.ticket_id JOIN payments p ON p.payment_id=t.payment_id
    JOIN bookings b ON b.booking_id=t.booking_id JOIN trains tr ON tr.id=b.train_id
    JOIN stations s ON s.id=b.source_id JOIN stations d ON d.id=b.destination_id
    WHERE p.status='succeeded' AND b.status='paid' AND n.channel_identity_id IS NULL AND
      ((n.status='pending' AND n.available_at<=?) OR (n.status='processing' AND n.lease_expires_at<?))
    ORDER BY n.created_at LIMIT 1`);
  const claim = db.transaction(() => {
    const now = new Date().toISOString();
    const row = pending.get(now,now);
    if(row) db.run("UPDATE notification_outbox SET status='processing',attempt_count=attempt_count+1,lease_expires_at=? WHERE outbox_id=?", [new Date(Date.now()+180000).toISOString(), row.id]);
    return row;
  });
  return {
    link(recipient: string, language: Lang) {
      const token = randomBytes(32).toString("base64url");
      db.run("DELETE FROM whatsapp_links WHERE booking_id IS NULL AND expires_at<=?",[new Date().toISOString()]);
      db.run("INSERT INTO whatsapp_links(token_hash,recipient,language,expires_at) VALUES(?,?,?,?)",[
        createHash("sha256").update(token).digest("hex"),recipient,language,new Date(Date.now()+1800000).toISOString()
      ]);
      const url = new URL(process.env.PUBLIC_APP_BASE_URL || process.env.RENDER_EXTERNAL_URL || "http://127.0.0.1:4000");
      url.searchParams.set("intro", "replay");
      url.hash = "wa=" + token + "&lang=" + language;
      return url.href;
    },
    async processOne() {
      const row = claim.immediate();
      if (!row) return;
      try {
        await send(row);
      } catch (error) {
        const code = String(error).match(/"code":(\d+)/)?.[1] ?? "transport";
        console.error("WhatsApp ticket delivery failed", code);
        db.run("UPDATE notification_outbox SET status=?,lease_expires_at=NULL,available_at=?,last_error=? WHERE outbox_id=?",[
          row.attempts >= 2 ? "failed" : "pending", new Date(Date.now()+15000).toISOString(),code,row.id
        ]);
        return;
      }
      db.run("UPDATE notification_outbox SET status='delivered',delivered_at=?,lease_expires_at=NULL,last_error=NULL WHERE outbox_id=?", [new Date().toISOString(),row.id]);
    }
  };
}

export function startWebsiteBookings() {
  const worker = websiteBookings(new Database(process.env.DATABASE_PATH || "../server/data/railconnect.db", { readwrite:true }));
  async function poll() {
    try { await worker.processOne(); } catch { console.error("Ticket queue unavailable"); }
    finally { setTimeout(poll, 2000); }
  }
  void poll();
  return worker.link;
}
