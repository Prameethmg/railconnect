// Local stand-in for the WhatsApp app, needing no Meta account. Shows the pop-up form version (Flows).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import type { Input, Out } from "./bot.ts";
import type { Form } from "./forms.ts";

type Incoming = Exclude<Out, { kind: "image" | "form" }> | { kind: "image"; png: string; caption: string } | (Extract<Out, { kind: "form" }> & { schema: Form });
type Msg = { id: number; time: string; mine?: string; bot?: Incoming };
type Sheet = Extract<Incoming, { kind: "list" | "form" }>;

// WhatsApp formatting: *bold* and _italic_
const rich = (s: string): ReactNode[] =>
  s.split(/(\*[^*\n]+\*|_[^_\n]+_)/).map((p, i) =>
    /^\*.+\*$/.test(p) ? <strong key={i}>{p.slice(1, -1)}</strong> : /^_.+_$/.test(p) ? <em key={i}>{p.slice(1, -1)}</em> : p,
  );

const action = "w-full border-t border-black/10 px-3 py-2.5 text-center text-sm font-medium text-[#027eb5] hover:bg-black/5 focus-visible:outline-2";

let nextId = 0;
const stamp = () => new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });

function App() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => void end.current?.scrollIntoView({ block: "end" }), [msgs, busy]);
  useEffect(() => {
    if (sheet) dialog.current?.showModal();
  }, [sheet]);

  const add = (m: Omit<Msg, "id" | "time">) => setMsgs((all) => [...all, { ...m, id: nextId++, time: stamp() }]);

  async function say(mine: string, input: Input) {
    if (busy) return;
    dialog.current?.close();
    add({ mine });
    setBusy(true);
    try {
      const res = await fetch("/sim", { method: "POST", body: JSON.stringify(input) });
      if (!res.ok) throw new Error(`Server error ${res.status}`);
      for (const bot of (await res.json()) as Incoming[]) {
        await new Promise((r) => setTimeout(r, 350));
        add({ bot });
      }
    } catch (e) {
      add({ bot: { kind: "text", body: `⚠️ The simulator could not reach the bot. Is it still running?\n${e}` } });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex h-dvh max-w-md flex-col bg-[#efe7de] shadow-xl sm:my-4 sm:h-[calc(100dvh-2rem)] sm:overflow-hidden sm:rounded-3xl">
      <header className="flex items-center gap-3 bg-[#075e54] px-4 py-3 text-white">
        <div aria-hidden className="grid size-10 place-items-center rounded-full bg-white text-xl">🚆</div>
        <div className="min-w-0">
          <h1 className="font-semibold">RailConnect</h1>
          <p className="truncate text-xs text-white/80">Demo business account · WhatsApp simulator</p>
        </div>
      </header>

      <div className="flex-1 space-y-2 overflow-y-auto p-3" role="log" aria-live="polite">
        {msgs.length === 0 && (
          <p className="mx-auto mt-6 max-w-xs rounded-lg bg-[#fff3c5] px-3 py-2 text-center text-sm text-stone-700">Send “Hi” to start.</p>
        )}
        {msgs.map((m) =>
          m.bot ? (
            <Bubble key={m.id} out={m.bot} time={m.time} busy={busy} say={say} open={setSheet} />
          ) : (
            <div key={m.id} className="ml-auto w-fit max-w-[80%] rounded-lg rounded-tr-none bg-[#d9fdd3] px-3 py-1.5 text-[15px] wrap-anywhere shadow-sm">
              {m.mine} <time className="ml-2 text-[11px] text-stone-500">{m.time}</time>
            </div>
          ),
        )}
        {busy && <p className="w-fit rounded-lg bg-white px-3 py-1.5 text-sm text-stone-500 shadow-sm">typing…</p>}
        <div ref={end} />
      </div>

      <form
        className="flex gap-2 p-2"
        onSubmit={(e) => {
          e.preventDefault();
          const box = e.currentTarget.elements.namedItem("msg") as HTMLInputElement;
          const value = box.value.trim();
          if (!value || busy) return;
          box.value = "";
          say(value, { kind: "text", body: value });
        }}
      >
        <input name="msg" autoFocus autoComplete="off" aria-label="Message" placeholder="Message" className="min-w-0 flex-1 rounded-full bg-white px-4 py-2.5 outline-[#00a884]" />
        <button aria-label="Send" className="grid size-11 place-items-center rounded-full bg-[#00a884] text-white">➤</button>
      </form>

      <dialog ref={dialog} aria-labelledby="sheet-title" onClose={() => setSheet(null)} className="mx-auto mt-auto mb-0 max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white sm:mb-4">
        {sheet && (
          <>
            <div className="sticky top-0 flex items-center justify-between border-b border-black/10 bg-white px-4 py-3">
              <h2 id="sheet-title" className="font-semibold">{sheet.kind === "form" ? sheet.schema.title : sheet.button}</h2>
              <button type="button" aria-label="Close" onClick={() => dialog.current?.close()} className="grid size-9 place-items-center rounded-full hover:bg-black/5">✕</button>
            </div>
            {sheet.kind === "list" ? (
              <ul>
                {sheet.rows.map((r) => (
                  <li key={r.id}>
                    <button onClick={() => say(r.title, { kind: "tap", id: r.id })} className="w-full border-b border-black/5 px-4 py-3 text-left hover:bg-black/5">
                      <span className="block">{r.title}</span>
                      {r.description && <span className="block text-sm text-stone-500">{r.description}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <FlowForm sheet={sheet} done={(data) => say(`📋 ${sheet.schema.title}`, { kind: "form", form: sheet.form, data })} />
            )}
          </>
        )}
      </dialog>
    </main>
  );
}

function Bubble({ out, time, busy, say, open }: { out: Incoming; time: string; busy: boolean; say: (mine: string, i: Input) => void; open: (s: Sheet) => void }) {
  return (
    <div className="w-fit max-w-[88%] overflow-hidden rounded-lg rounded-tl-none bg-white shadow-sm">
      {out.kind === "image" && <img src={out.png} alt={out.caption.replaceAll("*", "")} className="w-full" />}
      <p className="px-3 pt-2 pb-1 text-[15px] whitespace-pre-wrap wrap-anywhere">{rich(out.kind === "image" ? out.caption : out.body)}</p>
      <time className="block px-3 pb-1 text-right text-[11px] text-stone-500">{time}</time>
      {out.kind === "buttons" &&
        out.buttons.map((b) => (
          <button key={b.id} disabled={busy} onClick={() => say(b.title, { kind: "tap", id: b.id })} className={action}>{b.title}</button>
        ))}
      {out.kind === "link" && <a href={out.url} target="_blank" rel="noreferrer" className={`block ${action}`}>↗ {out.button}</a>}
      {(out.kind === "list" || out.kind === "form") && (
        <button disabled={busy} onClick={() => open(out)} className={action}>{out.kind === "list" && "☰ "}{out.button}</button>
      )}
    </div>
  );
}

function FlowForm({ sheet, done }: { sheet: Extract<Sheet, { kind: "form" }>; done: (data: Record<string, unknown>) => void }) {
  const { schema, preset } = sheet;
  const box = "mt-1 w-full rounded-lg border border-stone-400 bg-white px-3 py-2.5 outline-[#00a884]";
  return (
    <form
      className="space-y-4 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const data: Record<string, unknown> = {};
        // Photos never leave the browser; only their names are passed on.
        for (const [k, v] of new FormData(e.currentTarget)) data[k] = v instanceof File ? v.name : v;
        done(data);
      }}
    >
      {schema.fields.map((f) => (
        <label key={f.name} className="block text-sm font-medium">
          {f.label}
          {!f.required && f.type !== "photo" && <span className="font-normal text-stone-500"> ({schema.optional})</span>}
          {f.type === "dropdown" ? (
            <select name={f.name} required={f.required} defaultValue={preset?.[f.name] ?? ""} className={box}>
              <option value="" disabled />
              {f.options!.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
            </select>
          ) : f.type === "textarea" ? (
            <textarea name={f.name} required={f.required} rows={3} maxLength={600} className={box} />
          ) : f.type === "photo" ? (
            <input type="file" name={f.name} accept="image/*" multiple className={`${box} text-sm`} />
          ) : (
            <input name={f.name} required={f.required} maxLength={80} className={box} />
          )}
        </label>
      ))}
      <button className="w-full rounded-full bg-[#00a884] py-3 font-semibold text-white">{schema.submit}</button>
    </form>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
