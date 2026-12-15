import QRCode from "qrcode";
import sharp from "sharp";
import type { Ticket } from "./bot.ts";
import { DROPS, STATIONS, type Lang } from "./data.ts";
import { T } from "./i18n.ts";

const INK = "#141614", MUTED = "#656b66", RED = "#c22f2f";

// Only our own station, train and label text reaches this SVG; nothing typed by a user does.
export function ticketPng(lang: Lang, b: Ticket): Promise<Uint8Array> {
  const t = T[lang];
  const text = (x: number, y: number, size: number, value: string, opt = "") =>
    `<text x="${x}" y="${y}" font-size="${size}" fill="${INK}" ${opt}>${value.replace(/&/g, "&amp;")}</text>`;
  const bold = `font-weight="700"`;
  const label = `style="fill:${MUTED}"`;
  const field = (x: number, y: number, name: string, value: string) => text(x, y, 20, name, label) + text(x, y + 34, 27, value, bold);
  const right = `text-anchor="end"`;

  const { modules } = QRCode.create(`${b.ref} | DEMO - NOT VALID FOR TRAVEL`);
  const cell = 190 / modules.size;
  const qr = Array.from(modules.data, (on, i) =>
    on ? `<rect x="${650 + (i % modules.size) * cell}" y="${560 + Math.floor(i / modules.size) * cell}" width="${cell + 0.2}" height="${cell + 0.2}"/>` : "",
  ).join("");

  const fares: [string, number][] = [[t.railFare, b.railFare]];
  if (b.ride) fares.push([`${t.transportFare} (${t.vehicle[b.ride.vehicle]}, ${DROPS[b.ride.drop][lang]})`, b.ride.fare]);
  const total = fares.reduce((sum, [, n]) => sum + n, 0);
  const at = new Date(b.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short", hour12: false });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="980" viewBox="0 0 900 980" font-family="Nirmala UI">
    <rect width="900" height="980" fill="#f3f5f2"/>
    <rect x="24" y="24" width="852" height="932" rx="18" fill="#fff"/>
    <path d="M24 130V42a18 18 0 0 1 18-18H858a18 18 0 0 1 18 18V130Z" fill="#0b6b4a"/>
    ${text(60, 92, 42, "RailConnect", `${bold} style="fill:#fff"`)}
    ${text(840, 90, 30, t.ticketTitle, `${right} style="fill:#d9efe4"`)}
    <rect x="24" y="130" width="852" height="60" fill="${INK}"/>
    ${text(450, 170, 28, t.demo, `${bold} text-anchor="middle" style="fill:#fff"`)}

    ${field(60, 240, t.from, STATIONS[b.src][lang])}
    ${text(840, 240, 20, t.to, `${right} ${label}`)}${text(840, 274, 27, STATIONS[b.dst][lang], `${right} ${bold}`)}
    ${field(60, 330, t.departs, b.train.departs)}
    <path d="M190 352H710m-14-9 14 9-14 9" fill="none" stroke="${MUTED}" stroke-width="3"/>
    ${text(840, 330, 20, t.arrives, `${right} ${label}`)}${text(840, 364, 27, b.train.arrives, `${right} ${bold}`)}
    <path d="M60 400H840M60 520H840" stroke="#d5dad4" stroke-width="2" stroke-dasharray="8 8"/>
    ${field(60, 445, t.train, `${b.train.number} ${b.train.name[lang]} · ${t.category[b.train.category]}`)}
    ${field(600, 445, t.adults, `${b.adults}`)}
    ${field(740, 445, t.children, `${b.children}`)}

    ${field(60, 570, t.bookingRef, b.ref)}
    ${field(60, 650, t.bookedOn, at)}
    <g fill="${INK}">${qr}</g>
    <path d="M60 780H840" stroke="#d5dad4" stroke-width="2"/>
    ${fares.map(([name, n], i) => text(60, 820 + i * 36, 23, name) + text(840, 820 + i * 36, 23, `₹${n}`, right)).join("")}
    ${text(60, 915, 32, t.total, bold)}${text(840, 915, 32, `₹${total}`, `${right} ${bold}`)}

    ${lang === "en" ? "" : text(450, 944, 16, T.en.demo, `${bold} text-anchor="middle" style="fill:${RED}"`)}
    <g transform="rotate(-28 450 600)">${text(450, 620, 150, "DEMO", `${bold} text-anchor="middle" style="fill:${RED};fill-opacity:.13"`)}</g>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
