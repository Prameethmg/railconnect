// Asks a form's questions one at a time in chat, for accounts Meta has not cleared to send Flows (error 139000).
import { handle, type Input, type Out, type PortalLink } from "./bot.ts";
import type { Lang } from "./data.ts";
import { getForm, type Field, type FormName } from "./forms.ts";
import { T } from "./i18n.ts";

type Open = { form: FormName; lang: Lang; left: Field[]; data: Record<string, string> };
const open = new Map<string, Open>();

export const closeForm = (phone: string) => open.delete(phone);

const RESTART = /^(hi|hello|hey|menu|back|cancel|start|language|मेनू|ಮೆನು|नमस्ते|ನಮಸ್ಕಾರ)[.!]*$/i;

export function converse(phone: string, input: Input, link?: PortalLink): Out[] {
  const o = open.get(phone);
  if (o) {
    const field = o.left[0]!;
    const value = read(field, input);
    if (value !== undefined) {
      o.data[field.name] = value;
      o.left.shift();
      if (o.left.length) return [ask(o)];
      open.delete(phone);
      return begin(phone, handle(phone, { kind: "form", form: o.form, data: o.data }));
    }
    // A menu button or a greeting leaves the form; anything else gets the question again.
    const leaving = input.kind === "tap" ? !input.id.startsWith("ans:") : input.kind === "text" && RESTART.test(input.body.trim());
    if (!leaving) return [ask(o)];
    open.delete(phone);
  }
  return begin(phone, handle(phone, input, link));
}

export function begin(phone: string, outs: Out[]): Out[] {
  return outs.map((out) => {
    if (out.kind !== "form") return out;
    const data = { ...out.preset };
    const o: Open = { form: out.form, lang: out.lang, data, left: getForm(out.form, out.lang).fields.filter((f) => !(f.name in data)) };
    open.set(phone, o);
    return ask(o, out.body);
  });
}

/** The answer to a question, or undefined if the message does not answer it. */
function read(f: Field, input: Input): string | undefined {
  if (input.kind === "tap") {
    const [ans, name, value = ""] = input.id.split(":");
    if (ans !== "ans" || name !== f.name) return;
    if (value === "") return f.required ? undefined : "";
    return f.options?.some((o) => o.id === value) ? value : undefined;
  }
  if (input.kind === "photo") return f.type === "photo" ? "photo" : undefined;
  if (input.kind !== "text") return;
  const typed = input.body.trim();
  if (!typed || RESTART.test(typed) || f.type === "photo") return;
  if (f.type !== "dropdown") return typed.slice(0, 600);
  // Typing part of a name works as a search, e.g. "mysuru".
  const q = typed.toLowerCase();
  return f.options!.find((o) => o.id.toLowerCase() === q || (q.length > 2 && o.title.toLowerCase().includes(q)))?.id;
}

function ask(o: Open, intro?: string): Out {
  const f = o.left[0]!, t = T[o.lang];
  const hint = f.type === "text" || f.type === "textarea" ? `\n${t.typeReply}` : "";
  const body = `${intro ? `${intro}\n\n` : ""}*${f.label}*${hint}`;
  if (f.type === "dropdown") {
    const rows = f.options!.map(({ id, title }) => ({ id: `ans:${f.name}:${id}`, title }));
    return rows.length <= 3 ? { kind: "buttons", body, buttons: rows } : { kind: "list", body, button: t.choose, rows };
  }
  if (f.required) return { kind: "text", body };
  return { kind: "buttons", body, buttons: [{ id: `ans:${f.name}:`, title: t.skip }] };
}
