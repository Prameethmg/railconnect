// The in-chat "portals". One definition drives the real WhatsApp Flow and the simulator's form.
import { DROPS, STATIONS, type Lang } from "./data.ts";
import { T } from "./i18n.ts";

export const FORM_NAMES = ["journey", "ride", "railmadad", "coachmitra"] as const;
export type FormName = (typeof FORM_NAMES)[number];

export type Field = {
  name: string;
  type: "dropdown" | "text" | "textarea" | "photo";
  label: string;
  required: boolean;
  options?: { id: string; title: string }[];
  /** Dropdown preselected from the message that opens the form. */
  preset?: boolean;
};
export type Form = { title: string; submit: string; optional: string; fields: Field[] };

export const COMPLAINTS = ["cleanliness", "theft", "harassment", "staff", "facilities", "food"] as const;
export const HOUSEKEEPING = ["toilet", "coachCleaning", "water", "otherHousekeeping"] as const;

const named = (items: Record<string, Record<Lang, string>>, lang: Lang) =>
  Object.entries(items).map(([id, text]) => ({ id, title: text[lang] }));
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ id: `${from + i}`, title: `${from + i}` }));

export function getForm(name: FormName, lang: Lang): Form {
  const t = T[lang], f = t.form;
  const required = true;
  const make = (title: string, submit: string, fields: Field[]): Form => ({ title, submit, optional: f.optional, fields });
  switch (name) {
    case "journey":
      return make(f.journey, f.submitJourney, [
        { name: "src", type: "dropdown", label: f.src, required, options: named(STATIONS, lang) },
        { name: "dst", type: "dropdown", label: f.dst, required, options: named(STATIONS, lang) },
        { name: "adults", type: "dropdown", label: t.adults, required, options: range(1, 6) },
        { name: "children", type: "dropdown", label: t.children, required, options: range(0, 6) },
      ]);
    case "ride":
      return make(f.ride, f.submitRide, [
        { name: "drop", type: "dropdown", label: f.drop, required, options: named(DROPS, lang) },
        { name: "pax", type: "dropdown", label: f.pax, required, options: range(1, 4) },
        {
          name: "type", type: "dropdown", label: f.rideType, required,
          options: [{ id: "shared", title: t.shared }, { id: "individual", title: t.individual }],
        },
      ]);
    case "railmadad":
      return make(f.railmadad, f.submitComplaint, [
        {
          name: "category", type: "dropdown", label: f.complaintType, required, preset: true,
          options: COMPLAINTS.map((id) => ({ id, title: t.issues[id] })),
        },
        { name: "description", type: "textarea", label: f.description, required },
        { name: "train", type: "text", label: f.trainNo, required: false },
        { name: "coach", type: "text", label: f.coachNo, required: false },
        { name: "station", type: "text", label: f.stationInfo, required: false },
        { name: "photos", type: "photo", label: f.photos, required: false },
      ]);
    case "coachmitra":
      return make(f.coachmitra, f.submitRequest, [
        {
          name: "kind", type: "dropdown", label: f.assistance, required,
          options: HOUSEKEEPING.map((id) => ({ id, title: f[id] })),
        },
        { name: "train", type: "text", label: f.trainNo, required },
        { name: "coach", type: "text", label: f.coachNo, required },
        { name: "description", type: "textarea", label: f.description, required },
      ]);
  }
}

/** Flow JSON for WhatsApp: one terminal screen, no data endpoint needed. */
export function flowJson(name: FormName, lang: Lang) {
  const form = getForm(name, lang);
  const data: Record<string, object> = {};
  const children: object[] = form.fields.map((f) => {
    const base = { name: f.name, label: f.label };
    switch (f.type) {
      case "dropdown":
        if (f.preset) data[f.name] = { type: "string", __example__: f.options![0]!.id };
        return {
          type: "Dropdown", ...base, required: f.required, "data-source": f.options,
          ...(f.preset && { "init-value": `\${data.${f.name}}` }),
        };
      case "photo":
        return { type: "PhotoPicker", ...base, "min-uploaded-photos": 0, "max-uploaded-photos": 3 };
      default:
        return {
          type: f.type === "text" ? "TextInput" : "TextArea", ...base, required: f.required,
          ...(f.type === "text" && { "input-type": "text" }),
          ...(!f.required && { "helper-text": form.optional }),
        };
    }
  });
  children.push({
    type: "Footer",
    label: form.submit,
    "on-click-action": {
      name: "complete",
      payload: Object.fromEntries(form.fields.map((f) => [f.name, `\${form.${f.name}}`])),
    },
  });
  return {
    version: "7.3",
    screens: [
      {
        id: "FORM",
        title: form.title,
        terminal: true,
        success: true,
        ...(Object.keys(data).length > 0 && { data }),
        layout: { type: "SingleColumnLayout", children },
      },
    ],
  };
}
