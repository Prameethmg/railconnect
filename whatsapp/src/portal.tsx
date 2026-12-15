// The booking page that opens from WhatsApp.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { DROPS, STATIONS, VEHICLES, fareOf, findTrains, planRide, type Drop, type Lang, type Station, type Vehicle } from "./data.ts";
import { T } from "./i18n.ts";
import { toBooking, totalOf } from "./order.ts";

const api = `/api/book/${location.pathname.split("/").pop()}`;
const stations = Object.keys(STATIONS) as Station[];
const drops = Object.keys(DROPS) as Drop[];
const vehicles = Object.keys(VEHICLES) as Vehicle[];

type Draft = {
  src: Station | ""; dst: Station | ""; adults: number; children: number; train: string;
  vehicle: Vehicle | ""; drop: Drop; pax: number; type: "shared" | "individual";
};
const EMPTY: Draft = { src: "", dst: "", adults: 1, children: 0, train: "", vehicle: "", drop: "bus", pax: 1, type: "shared" };
type Info = { lang: Lang; chat?: string; recent: { src: Station; dst: Station }[] };

const nameOf = (s: Station, lang: Lang) => STATIONS[s][lang].replace(/ \(.*/, "");
const trainsFor = (src: Station | "", dst: Station | "") =>
  src && dst ? findTrains(src, dst).sort((a, b) => a.departs.localeCompare(b.departs)) : [];

const page = "mx-auto max-w-md px-5";
const primary = "grid h-13 place-items-center rounded-xl bg-accent px-4 text-center text-[17px] leading-tight font-semibold text-white disabled:opacity-40";
const heading = "mt-9 mb-1 text-[15px] text-muted";

function App() {
  const [info, setInfo] = useState<Info | "expired">();
  const [d, setD] = useState<Draft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [png, setPng] = useState("");
  const key = useRef(crypto.randomUUID());

  const load = () =>
    fetch(api)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((i: Info) => {
        document.documentElement.lang = i.lang;
        setInfo(i);
      })
      .catch(() => setInfo("expired"));
  useEffect(() => void load(), []);

  const chat = info && info !== "expired" ? info.chat : undefined;
  useEffect(() => {
    void scrollTo(0, 0);
    if (!png || !chat) return;
    // Back to the chat by itself; the button below is there in case the phone stops this.
    const timer = setTimeout(() => (location.href = `whatsapp://send?phone=${chat}`), 2000);
    return () => clearTimeout(timer);
  }, [png]);

  if (!info) return <main className={page} aria-busy="true"><Top /></main>;
  if (info === "expired")
    return (
      <main className={page}>
        <Top />
        {Object.entries(T).map(([l, t]) => <p key={l} lang={l} className="pt-6 text-lg">{t.portal.expired}</p>)}
      </main>
    );

  const { lang } = info, t = T[lang], p = t.portal;

  if (png)
    return (
      <main className={`${page} pt-10 pb-10 text-center`}>
        <svg viewBox="0 0 24 24" className="mx-auto size-12 text-accent" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="12" cy="12" r="10" />
          <path d="m7.5 12.5 3 3 6-6.5" />
        </svg>
        <h1 role="status" className="mt-4 text-[22px] font-semibold text-balance">{t.paid.replace(/[*✅]/g, "").trim()}</h1>
        <p className="mt-1 text-balance text-muted">{p.sent}</p>
        <img src={png} alt={t.ticketTitle} className="mt-6 w-full rounded-2xl" />
        {chat && <a href={`https://wa.me/${chat}`} className={`${primary} mt-6`}>{p.back}</a>}
        <button
          className="mt-2 h-12 w-full font-medium text-accent"
          onClick={() => {
            key.current = crypto.randomUUID();
            setPng("");
            setD(EMPTY);
            load();
          }}
        >
          {p.again}
        </button>
      </main>
    );

  const set = (change: Partial<Draft>) => setD({ ...d, ...change });
  const route = (src: Station | "", dst: Station | "") => set({ src, dst, train: trainsFor(src, dst)[0]?.number ?? "" });
  const trains = trainsFor(d.src, d.dst);
  const booking = toBooking(d);
  const seats = d.vehicle ? VEHICLES[d.vehicle].seats : 0;
  const ride = booking?.ride;

  async function pay() {
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch(api, { method: "POST", body: JSON.stringify({ ...d, key: key.current }) });
      if (res.status === 404) return setInfo("expired");
      if (!res.ok) throw new Error(`Server error ${res.status}`);
      setPng((await res.json()).png);
    } catch (e) {
      console.error(e);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const station = (which: "src" | "dst") => {
    const other = d[which === "src" ? "dst" : "src"];
    return (
      <label className="block py-3.5">
        <span className="block text-[15px] text-muted">{t.form[which]}</span>
        <select
          value={d[which]}
          onChange={(e) => {
            const s = e.target.value as Station;
            which === "src" ? route(s, d.dst) : route(d.src, s);
          }}
          className={`w-full appearance-none rounded bg-transparent pr-14 text-[22px] leading-snug font-semibold ${d[which] ? "" : "text-[#a3a8a3]"}`}
        >
          <option value="" disabled>{t.choose}</option>
          {stations.map((s) => <option key={s} value={s} disabled={s === other}>{nameOf(s, lang)}</option>)}
        </select>
      </label>
    );
  };

  return (
    <main className={`${page} pb-40`}>
      <Top />
      <h1 className="mt-7 text-[28px] leading-tight font-semibold tracking-tight">{t.form.journey}</h1>

      <div className="relative mt-3 divide-y divide-line border-b border-line">
        {station("src")}
        {station("dst")}
        <button aria-label={p.swap} onClick={() => route(d.dst, d.src)} className="absolute top-1/2 right-0 grid size-11 -translate-y-1/2 place-items-center rounded-full border border-line bg-white text-accent">
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M8 4v15m0 0-4-4m4 4 4-4M16 20V5m0 0-4 4m4-4 4 4" />
          </svg>
        </button>
      </div>
      <div className="divide-y divide-line border-b border-line">
        <Stepper lang={lang} label={t.adults} value={d.adults} min={1} max={6} pick={(adults) => set({ adults })} />
        <Stepper lang={lang} label={t.children} value={d.children} min={0} max={6} pick={(children) => set({ children })} />
      </div>

      {trains.length === 0 && info.recent.length > 0 && (
        <section>
          <h2 className={heading}>{p.recent}</h2>
          <div className="divide-y divide-line">
            {info.recent.map((r) => (
              <button key={r.src + r.dst} onClick={() => route(r.src, r.dst)} className="block w-full py-3.5 text-left text-[17px] font-medium">
                {nameOf(r.src, lang)} → {nameOf(r.dst, lang)}
              </button>
            ))}
          </div>
        </section>
      )}

      {trains.length > 0 && (
        <>
          <h2 id="trains" className={heading}>{t.pickTrain}</h2>
          <div role="radiogroup" aria-labelledby="trains" className="divide-y divide-line">
            {trains.map((x) => (
              <label key={x.number} className="flex cursor-pointer items-center gap-4 py-3">
                <input type="radio" name="train" checked={d.train === x.number} onChange={() => set({ train: x.number })} className="size-5 accent-accent" />
                <span className="flex-1">
                  <span className="block text-[17px] font-semibold tabular-nums">{x.departs} – {x.arrives}</span>
                  <span className="block text-[15px] text-muted">{x.name[lang]} {x.number} · {t.category[x.category]}</span>
                </span>
                <span className="text-[17px] font-semibold tabular-nums">₹{fareOf(x).adult}</span>
              </label>
            ))}
          </div>

          <h2 className={`${heading} mb-3 text-balance`}>{t.transportAsk}</h2>
          <Segments>
            {(["", ...vehicles] as const).map((v) => (
              <Segment key={v} name="vehicle" on={d.vehicle === v} pick={() => set({ vehicle: v, pax: v ? Math.min(d.adults + d.children, VEHICLES[v].seats) : 1 })}>
                {v ? t.vehicle[v] : t.noTransport}
              </Segment>
            ))}
          </Segments>
          {d.vehicle && (
            <>
              <div className="divide-y divide-line border-b border-line">
                <label className="block py-3.5">
                  <span className="block text-[15px] text-muted">{t.form.drop}</span>
                  <select value={d.drop} onChange={(e) => set({ drop: e.target.value as Drop })} className="-ml-1 w-full rounded bg-transparent text-[17px] font-semibold">
                    {drops.map((x) => <option key={x} value={x}>{DROPS[x][lang]}</option>)}
                  </select>
                </label>
                <Stepper lang={lang} label={t.form.pax} value={d.pax} min={1} max={seats} pick={(pax) => set({ pax })} />
              </div>
              <div className="mt-4">
                <Segments>
                  {(["shared", "individual"] as const).map((x) => (
                    <Segment key={x} name="type" on={d.type === x} pick={() => set({ type: x })}>
                      {t[x]} · ₹{planRide(d.vehicle as Vehicle, d.drop, d.pax, x === "shared").fare}
                    </Segment>
                  ))}
                </Segments>
              </div>
              {ride?.shared && (
                <p className="mt-3 text-[15px] text-muted">{(ride.matched ? t.matched(ride.matched, ride.pax + ride.matched, seats) : t.noMatch).replace("👥 ", "")}</p>
              )}
            </>
          )}
        </>
      )}

      {booking && (
        <section className="mt-9 space-y-1.5 border-t border-line pt-4">
          <Row name={t.railFare} value={booking.railFare} />
          {ride && <Row name={t.transportFare} value={ride.fare} />}
          <p className="pt-1 text-[15px] text-muted">{t.payNote}</p>
        </section>
      )}
      <p className="mt-9 text-center text-xs font-medium text-muted">{t.demo}</p>

      {booking && (
        <div className="fixed inset-x-0 bottom-0 border-t border-line bg-white">
          <div className={`${page} pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]`}>
            {failed && <p role="alert" className="pb-3 text-[15px] font-medium text-[#a5281b]">{p.failed}</p>}
            <div className="flex items-center gap-5">
              <p aria-live="polite" className="leading-tight">
                <span className="block text-[13px] text-muted">{t.total}</span>
                <b className="text-[22px] font-semibold tabular-nums">₹{totalOf(booking)}</b>
              </p>
              <button disabled={busy} onClick={pay} className={`${primary} flex-1`}>{busy ? "…" : t.pay}</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

const Top = () => (
  <p className="flex justify-between pt-5 text-[15px]">
    <b className="font-semibold">RailConnect</b>
    <span className="text-muted">Demo</span>
  </p>
);

const Row = ({ name, value }: { name: string; value: number }) => (
  <p className="flex justify-between text-[17px]"><span>{name}</span><span className="tabular-nums">₹{value}</span></p>
);

const Segments = ({ children }: { children: ReactNode }) => (
  <div role="radiogroup" className="grid auto-cols-fr grid-flow-col rounded-xl bg-soft p-1">{children}</div>
);

const Segment = ({ name, on, pick, children }: { name: string; on: boolean; pick: () => void; children: ReactNode }) => (
  <label className="grid min-h-11 cursor-pointer place-items-center rounded-lg px-1 text-center text-[15px] leading-tight font-medium text-muted has-checked:bg-white has-checked:text-ink has-checked:shadow-sm">
    <input type="radio" name={name} checked={on} onChange={pick} className="sr-only" />
    <span>{children}</span>
  </label>
);

function Stepper({ label, value, min, max, pick, lang }: { label: string; value: number; min: number; max: number; pick: (n: number) => void; lang: Lang }) {
  const p = T[lang].portal;
  const knob = "grid size-11 place-items-center rounded-full bg-soft text-xl text-accent disabled:opacity-35";
  return (
    <div role="group" aria-label={label} className="flex items-center justify-between py-2.5">
      <span className="text-[17px]">{label}</span>
      <div className="flex items-center gap-2">
        <button aria-label={p.less} disabled={value <= min} onClick={() => pick(value - 1)} className={knob}>−</button>
        <output className="w-8 text-center text-[17px] font-semibold tabular-nums">{value}</output>
        <button aria-label={p.more} disabled={value >= max} onClick={() => pick(value + 1)} className={knob}>+</button>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
