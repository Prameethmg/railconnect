import { Database } from "bun:sqlite";
import {
  DROPS, LANGS, STATIONS, VEHICLES, fareOf, findTrains, planRide,
  type Drop, type Lang, type Vehicle,
} from "./data.ts";
import { COMPLAINTS, HOUSEKEEPING, type FormName } from "./forms.ts";
import { LANGUAGE_NAMES, LANGUAGE_PROMPT, T } from "./i18n.ts";
import { has, int, oneOf, toBooking, totalOf, withTrain, type Booking, type Trip } from "./order.ts";

export type Input =
  | { kind: "text"; body: string }
  | { kind: "photo" }
  | { kind: "tap"; id: string }
  | { kind: "form"; form: string; data: Record<string, unknown> };

export type Out =
  | { kind: "text"; body: string }
  | { kind: "buttons"; body: string; buttons: { id: string; title: string }[] }
  | { kind: "list"; body: string; button: string; rows: { id: string; title: string; description?: string }[] }
  | { kind: "form"; body: string; button: string; form: FormName; lang: Lang; preset?: Record<string, string> }
  | { kind: "link"; body: string; button: string; url: string }
  | { kind: "image"; lang: Lang; ticket: Ticket; caption: string };

export type Ticket = Booking & { ref: string; at: string };
type Session = { lang: Lang; trip?: Trip; booking?: Booking; vehicle?: Vehicle };

const db = new Database(process.env.DB_FILE ?? "railconnect.sqlite");
db.run("CREATE TABLE IF NOT EXISTS records (id INTEGER PRIMARY KEY AUTOINCREMENT, phone TEXT, kind TEXT, data TEXT, at TEXT)");
type Row = { id: number; data: string; at: string };
const refOf = (id: number | bigint) => `RC-DEMO-${1000 + Number(id)}`;

// Complaint text and photos are deliberately not stored: only the kind, for a reference number.
function save(phone: string, kind: string, data: object = {}) {
  const at = new Date().toISOString();
  const { lastInsertRowid } = db
    .query("INSERT INTO records (phone, kind, data, at) VALUES (?, ?, ?, ?)")
    .run(phone, kind, JSON.stringify(data), at);
  return { ref: refOf(lastInsertRowid), at };
}

// ponytail: sessions live in memory, so a restart sends users back to language selection. Move to SQLite if that matters.
const sessions = new Map<string, Session>();
export const selectedLanguage = (phone: string) => sessions.get(phone)?.lang;

const filled = (v: unknown) => typeof v === "string" && v.trim() !== "";
const text = (body: string): Out => ({ kind: "text", body });

/** Makes the address of the booking page. Without it, booking is asked in chat. */
export type PortalLink = (phone: string, lang: Lang) => string;

export function handle(phone: string, input: Input, link?: PortalLink): Out[] {
  if (input.kind === "tap" && input.id.startsWith("lang:")) {
    const lang = input.id.slice(5);
    if (oneOf(LANGS, lang)) {
      sessions.set(phone, { lang });
      return [menu(lang, T[lang].welcome)];
    }
  }
  const s = sessions.get(phone);
  if (s && input.kind === "text" && /^(menu|back|cancel|मेनू|ಮೆನು)[.!]*$/i.test(input.body.trim())) {
    sessions.set(phone, { lang: s.lang });
    return [menu(s.lang, T[s.lang].welcome)];
  }
  if (!s || input.kind === "text" || input.kind === "photo")
    return [{ kind: "buttons", body: LANGUAGE_PROMPT, buttons: LANGS.map((l) => ({ id: `lang:${l}`, title: LANGUAGE_NAMES[l] })) }];
  return input.kind === "tap" ? onTap(phone, s, input.id, link) : onForm(phone, s, input.form, input.data);
}

function menu(lang: Lang, body: string): Out {
  const m = T[lang].menu;
  return {
    kind: "buttons", body,
    buttons: [
      { id: "book", title: `🎫 ${m.book}` },
      { id: "help", title: `🆘 ${m.help}` },
      { id: "my", title: `📄 ${m.my}` },
    ],
  };
}

const journeyForm = (lang: Lang, body: string): Out => ({ kind: "form", body, button: T[lang].openBooking, form: "journey", lang });
const rideForm = (lang: Lang, body: string): Out => ({ kind: "form", body, button: T[lang].openRide, form: "ride", lang });
const railmadadForm = (lang: Lang, body: string, category: string): Out =>
  ({ kind: "form", body, button: T[lang].openRailmadad, form: "railmadad", lang, preset: { category } });
const coachmitraForm = (lang: Lang, body: string): Out =>
  ({ kind: "form", body, button: T[lang].openCoachmitra, form: "coachmitra", lang });

function tripLines(lang: Lang, b: Booking) {
  const t = T[lang];
  return [
    `${STATIONS[b.src][lang]} → ${STATIONS[b.dst][lang]}`,
    `${t.train}: ${b.train.number} ${b.train.name[lang]} (${t.category[b.train.category]})`,
    `${b.train.departs} → ${b.train.arrives}`,
    `${t.adults}: ${b.adults}  ·  ${t.children}: ${b.children}`,
  ].join("\n");
}

function paySummary(lang: Lang, b: Booking): Out {
  const t = T[lang];
  const lines = [`💳 *${t.finalSummary}*`, "", tripLines(lang, b), "", `${t.railFare}: ₹${b.railFare}`];
  if (b.ride) {
    const { vehicle, drop, pax, shared, matched, fare } = b.ride;
    lines.push(
      `${t.transportFare}: ₹${fare} (${t.vehicle[vehicle]}, ${shared ? t.shared : t.individual}, ${DROPS[drop][lang]})`,
    );
    if (shared) lines.push(matched ? t.matched(matched, pax + matched, VEHICLES[vehicle].seats) : t.noMatch);
  }
  lines.push(`*${t.total}: ₹${totalOf(b)}*`, "", `_${t.payNote}_`);
  return {
    kind: "buttons", body: lines.join("\n"),
    buttons: [{ id: "pay", title: t.pay }, { id: "cancel", title: t.cancel }],
  };
}

function ticketImage(lang: Lang, ticket: Ticket): Out {
  return { kind: "image", lang, ticket, caption: `🎫 ${ticket.ref}\n*${T[lang].demo}*` };
}

function issue(phone: string, lang: Lang, b: Booking) {
  const ticket: Ticket = { ...b, ...save(phone, "booking", b) };
  return { ticket, outs: [text(T[lang].paid), ticketImage(lang, ticket), menu(lang, T[lang].anythingElse)] };
}

/** Books a complete order from the booking page. Undefined if the order is not valid. */
export function bookOrder(phone: string, lang: Lang, order: Record<string, unknown>) {
  const b = toBooking(order);
  return b && issue(phone, lang, b);
}

export function recentTrips(phone: string) {
  const trips = db
    .query<Row, [string]>("SELECT id, data, at FROM records WHERE phone = ? AND kind = 'booking' ORDER BY id DESC LIMIT 20")
    .all(phone)
    .map((r) => JSON.parse(r.data) as Booking);
  return [...new Map(trips.map(({ src, dst }) => [src + dst, { src, dst }])).values()].slice(0, 3);
}

function onTap(phone: string, s: Session, tap: string, link?: PortalLink): Out[] {
  const { lang } = s, t = T[lang];
  const [id, arg = ""] = tap.split(":");
  switch (id) {
    case "book":
      s.trip = s.booking = s.vehicle = undefined;
      if (link) return [{ kind: "link", body: t.journeyIntro, button: t.openBooking, url: link(phone, lang) }];
      return [journeyForm(lang, t.journeyIntro)];

    case "train": {
      const train = s.trip && findTrains(s.trip.src, s.trip.dst).find((x) => x.number === arg);
      if (!s.trip || !train) return [menu(lang, t.expired)];
      const { adult, child } = fareOf(train);
      const b = withTrain(s.trip, train);
      s.booking = b;
      const fare = [`🧾 *${t.fareSummary}*`, "", tripLines(lang, b), "", `${t.adults}: ${b.adults} × ₹${adult}`];
      if (b.children) fare.push(`${t.children}: ${b.children} × ₹${child}`);
      fare.push(`*${t.railFare}: ₹${b.railFare}*`);
      return [
        text(fare.join("\n")),
        {
          kind: "buttons", body: t.transportAsk,
          buttons: [
            { id: "ride:auto", title: `🛺 ${t.vehicle.auto}` },
            { id: "ride:cab", title: `🚕 ${t.vehicle.cab}` },
            { id: "ride:none", title: t.noTransport },
          ],
        },
      ];
    }

    case "ride":
      if (!s.booking) return [menu(lang, t.expired)];
      s.booking.ride = undefined;
      if (!has(VEHICLES, arg)) return [paySummary(lang, s.booking)];
      s.vehicle = arg;
      return [rideForm(lang, t.rideIntro)];

    case "pay": {
      if (!s.booking) return [menu(lang, t.expired)];
      const { outs } = issue(phone, lang, s.booking);
      s.trip = s.booking = s.vehicle = undefined; // a second tap on Pay cannot book twice
      return outs;
    }

    case "cancel":
      s.trip = s.booking = s.vehicle = undefined;
      return [menu(lang, t.cancelled)];

    case "my": {
      const rows = db
        .query<Row, [string]>("SELECT id, data, at FROM records WHERE phone = ? AND kind = 'booking' ORDER BY id DESC LIMIT 10")
        .all(phone);
      if (!rows.length) return [menu(lang, t.noBookings)];
      return [
        {
          kind: "list", body: t.yourBookings, button: t.viewTickets,
          rows: rows.map((r) => {
            const b = JSON.parse(r.data) as Booking;
            return { id: `ticket:${r.id}`, title: refOf(r.id), description: `${b.src} → ${b.dst} · ₹${totalOf(b)} · ${r.at.slice(0, 10)}` };
          }),
        },
      ];
    }

    case "ticket": {
      const row = db
        .query<Row, [string, string]>("SELECT id, data, at FROM records WHERE id = ? AND phone = ? AND kind = 'booking'")
        .get(arg, phone);
      if (!row) return [menu(lang, t.noBookings)];
      return [
        ticketImage(lang, { ...(JSON.parse(row.data) as Booking), ref: refOf(row.id), at: row.at }),
        menu(lang, t.anythingElse),
      ];
    }

    case "help":
      return [
        {
          kind: "list", body: t.helpAsk, button: t.helpOpen,
          rows: Object.entries(t.issues).map(([key, title]) => ({ id: `issue:${key}`, title })),
        },
      ];

    case "issue":
      if (arg === "emergency") return [text(t.emergency), menu(lang, t.anythingElse)];
      if (arg === "housekeeping") return [coachmitraForm(lang, t.coachmitraIntro)];
      if (!oneOf(COMPLAINTS, arg)) return [text(t.otherSupport), menu(lang, t.anythingElse)];
      return [
        railmadadForm(
          lang,
          arg === "theft" || arg === "harassment" ? `${t.urgent}\n\n${t.railmadadIntro}` : t.railmadadIntro,
          arg,
        ),
      ];

    default:
      return [menu(lang, t.welcome)];
  }
}

// Form answers come from the user's device, so every field is checked again here.
function onForm(phone: string, s: Session, form: string, d: Record<string, unknown>): Out[] {
  const { lang } = s, t = T[lang];
  const confirm = (kind: string, done: string, note: string): Out[] => [
    text(`${done}\n\n${t.reference}: *${save(phone, kind).ref}*\n${t.status}: *${t.statusValue}*\n\n${note}`),
    menu(lang, t.anythingElse),
  ];
  switch (form) {
    case "journey": {
      const adults = int(d.adults, 1, 6), children = int(d.children, 0, 6);
      if (!has(STATIONS, d.src) || !has(STATIONS, d.dst) || adults === undefined || children === undefined)
        return [journeyForm(lang, t.invalid)];
      if (d.src === d.dst) return [journeyForm(lang, t.sameStation)];
      s.trip = { src: d.src, dst: d.dst, adults, children };
      s.booking = s.vehicle = undefined;
      return [
        {
          kind: "list", button: t.pickTrain,
          body: `🚆 *${STATIONS[d.src][lang]} → ${STATIONS[d.dst][lang]}*\n\n${t.trainsFound}`,
          rows: findTrains(d.src, d.dst).map((x) => ({
            id: `train:${x.number}`,
            title: `${x.number} ${x.name[lang]}`,
            description: `${t.category[x.category]} · ${s.trip!.src} ${x.departs} → ${s.trip!.dst} ${x.arrives} · ₹${fareOf(x).adult}`,
          })),
        },
      ];
    }

    case "ride": {
      if (!s.booking || !s.vehicle) return [menu(lang, t.expired)];
      const pax = int(d.pax, 1, 4);
      if (!has(DROPS, d.drop) || pax === undefined || !oneOf(["shared", "individual"], d.type)) return [rideForm(lang, t.invalid)];
      const { seats } = VEHICLES[s.vehicle];
      if (pax > seats) return [rideForm(lang, t.tooMany(seats))];
      s.booking.ride = planRide(s.vehicle, d.drop as Drop, pax, d.type === "shared");
      return [paySummary(lang, s.booking)];
    }

    case "railmadad":
      if (!oneOf(COMPLAINTS, d.category) || !filled(d.description)) return [railmadadForm(lang, t.invalid, COMPLAINTS[0])];
      return confirm("complaint", t.complaintDone, t.complaintNote);

    case "coachmitra":
      if (!oneOf(HOUSEKEEPING, d.kind) || !filled(d.train) || !filled(d.coach) || !filled(d.description))
        return [coachmitraForm(lang, t.invalid)];
      return confirm("housekeeping", t.requestDone, t.requestNote);

    default:
      return [menu(lang, t.welcome)];
  }
}
