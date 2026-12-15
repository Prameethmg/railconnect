import { expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { LANGS, STATIONS, findTrains, planRide, type Station } from "./data.ts";
import { FORM_NAMES, flowJson, getForm } from "./forms.ts";
import type { Out } from "./bot.ts";
import { T } from "./i18n.ts";
import { toInput, toPayload, validSignature } from "./whatsapp.ts";

process.env.DB_FILE = ":memory:";
const { handle } = await import("./bot.ts");
const { portalApi, portalLink } = await import("./portal.ts");
const { converse } = await import("./chatform.ts");

const tap = (phone: string, id: string) => handle(phone, { kind: "tap", id });
const fill = (phone: string, form: string, data: Record<string, unknown>) => handle(phone, { kind: "form", form, data });
const trip = { src: "SBC", dst: "MYS", adults: "2", children: "1" };
const body = (o: Out | undefined) => (o && "body" in o ? o.body : "");

/** WhatsApp rejects a message outright if any of these is exceeded. */
function checkLimits(outs: Out[]) {
  for (const o of outs) {
    if (o.kind === "buttons") {
      expect(o.body.length).toBeLessThanOrEqual(1024);
      expect(o.buttons.length).toBeLessThanOrEqual(3);
      for (const b of o.buttons) expect(b.title.length, b.title).toBeLessThanOrEqual(20);
    } else if (o.kind === "list") {
      expect(o.button.length, o.button).toBeLessThanOrEqual(20);
      expect(o.rows.length).toBeWithin(1, 11);
      for (const r of o.rows) {
        expect(r.title.length, r.title).toBeLessThanOrEqual(24);
        expect(r.description?.length ?? 0, r.description).toBeLessThanOrEqual(72);
      }
    } else if (o.kind === "form") {
      expect(o.body.length).toBeLessThanOrEqual(1024);
      expect(o.button.length, o.button).toBeLessThanOrEqual(30);
    }
  }
  return outs;
}

for (const lang of LANGS)
  test(`every step works in ${lang} and fits WhatsApp's limits`, () => {
    const p = `walk-${lang}`;
    checkLimits(handle(p, { kind: "text", body: "Hi" }));
    checkLimits(tap(p, `lang:${lang}`));
    checkLimits(tap(p, "book"));
    const trains = checkLimits(fill(p, "journey", trip))[0];
    if (trains?.kind !== "list") throw new Error("expected trains");
    checkLimits(tap(p, trains.rows[0]!.id));
    checkLimits(tap(p, "ride:auto"));
    checkLimits(fill(p, "ride", { drop: "bus", pax: "1", type: "shared" }));
    const paid = checkLimits(tap(p, "pay"));
    expect(paid.map((o) => o.kind)).toEqual(["text", "image", "buttons"]);
    checkLimits(tap(p, "my"));
    const issues = checkLimits(tap(p, "help"))[0];
    if (issues?.kind !== "list") throw new Error("expected issues");
    expect(issues.rows).toHaveLength(9);
    for (const r of issues.rows) checkLimits(tap(p, r.id));
    for (const form of FORM_NAMES)
      for (const f of getForm(form, lang).fields) {
        expect(f.label.length, f.label).toBeLessThanOrEqual(f.type === "photo" ? 80 : 20);
        for (const o of f.options ?? []) expect(o.title.length, o.title).toBeLessThanOrEqual(30);
      }
  });

for (const lang of LANGS)
  test(`forms work as plain chat in ${lang}`, () => {
    const p = `chat-${lang}`;
    const t = (id: string) => checkLimits(converse(p, { kind: "tap", id }));
    const type = (body: string) => checkLimits(converse(p, { kind: "text", body }));
    type("Hi");
    t(`lang:${lang}`);
    expect(t("book")[0]?.kind).toBe("list");
    expect(type("xyz")).toEqual(converse(p, { kind: "photo" })); // not an answer, so asked again
    t("ans:src:SBC");
    expect(t("ans:src:MAS")[0]?.kind).toBe("list"); // stale tap on an earlier question is ignored
    t("ans:dst:MYS");
    t("ans:adults:2");
    const trains = t("ans:children:0")[0];
    if (trains?.kind !== "list") throw new Error("expected trains");
    t(trains.rows[0]!.id);
    t("ride:cab");
    t("ans:drop:hospital");
    t("ans:pax:1");
    expect(body(t("ans:type:shared")[0])).toContain("₹38");
    expect(t("pay").map((o) => o.kind)).toEqual(["text", "image", "buttons"]);

    t("issue:theft");
    type("bag stolen");
    t("ans:train:");
    t("ans:coach:");
    t("ans:station:");
    expect(body(converse(p, { kind: "photo" })[0])).toContain("RC-DEMO-");

    t("issue:housekeeping");
    t("ans:kind:water");
    expect(t("ans:train:")[0]?.kind).toBe("text"); // required here, so it cannot be skipped
    type("91203");
    type("S1");
    expect(body(type("no water")[0])).toContain("RC-DEMO-");

    t("book");
    expect(body(type("Hi")[0])).toContain("choose your language"); // a greeting always restarts
  });

test("fare, transport and total add up", () => {
  tap("a", "lang:en");
  fill("a", "journey", trip); // 138 km ordinary: adult 48, child 24
  expect(body(tap("a", "train:91201")[0])).toContain("Railway fare: ₹120");
  tap("a", "ride:auto");
  expect(body(fill("a", "ride", { drop: "bus", pax: "1", type: "shared" })[0])).toContain("*Total: ₹147*"); // 80/3 seats
  expect(body(tap("a", "ride:none")[0])).toContain("*Total: ₹120*");
});

test("the booking page books once, tells the chat, and refuses bad orders", async () => {
  const link = (phone: string, lang: "en" | "kn" | "hi") => portalLink("https://x", phone, lang);
  converse("w", { kind: "tap", id: "lang:en" }, link);
  const out = converse("w", { kind: "tap", id: "book" }, link)[0];
  if (out?.kind !== "link") throw new Error("expected a link");
  for (const lang of LANGS) expect(T[lang].openBooking.length).toBeLessThanOrEqual(20);
  expect(toPayload(out, {})).toMatchObject({ interactive: { type: "cta_url", action: { parameters: { url: out.url } } } });

  const sent: Out[] = [];
  const api = portalApi(async (phone, outs) => void (phone === "w" && sent.push(...outs)));
  const req = (token: string, body?: unknown) =>
    Object.assign(new Request("https://x", { method: "POST", body: JSON.stringify(body) }), { params: { token } }) as any;
  const token = out.url.split("/").pop()!;
  const order = { ...trip, train: "91201", vehicle: "auto", drop: "bus", pax: 1, type: "shared", key: "k1" };

  expect((await api.POST(req("nope", order))).status).toBe(404);
  for (const bad of [null, "x", { ...order, train: "00000" }, { ...order, dst: "SBC" }, { ...order, adults: -1 }, { ...order, pax: 4 }, { ...order, vehicle: undefined }])
    expect((await api.POST(req(token, bad))).status).toBe(400);
  expect(sent).toHaveLength(0);
  for (let i = 0; i < 2; i++) expect((await api.POST(req(token, order))).status).toBe(200);
  expect(sent.map((o) => o.kind)).toEqual(["text", "image", "buttons"]);
  expect(sent[1]).toMatchObject({ ticket: { railFare: 120, ride: { fare: 27 } } });
  expect(await api.GET(req(token)).json()).toEqual({ lang: "en", recent: [{ src: "SBC", dst: "MYS" }] });
});

test("shared rides never overfill a vehicle", () => {
  expect(planRide("auto", "bus", 1, true)).toMatchObject({ matched: 2, fare: 27 });
  expect(planRide("auto", "bus", 3, true)).toMatchObject({ matched: 0, fare: 80 });
  expect(planRide("cab", "hospital", 1, true)).toMatchObject({ matched: 3, fare: 38 });
  expect(planRide("cab", "hospital", 1, false)).toMatchObject({ matched: 0, fare: 150 });
});

test("bad or stale input is refused", () => {
  tap("b", "lang:en");
  expect(body(fill("b", "journey", { ...trip, dst: "SBC" })[0])).toContain("different");
  expect(body(fill("b", "journey", { ...trip, src: "toString" })[0])).toContain("not valid");
  expect(body(fill("b", "journey", { ...trip, adults: "-5" })[0])).toContain("not valid");
  expect(body(tap("b", "pay")[0])).toContain("no longer active");
  fill("b", "journey", trip);
  tap("b", "train:91201");
  tap("b", "ride:auto");
  expect(body(fill("b", "ride", { drop: "bus", pax: "4", type: "shared" })[0])).toContain("only 3 seats");
  expect(tap("b", "pay")).toHaveLength(3);
  expect(tap("b", "pay")).toHaveLength(1); // double tap must not issue a second ticket
});

test("a passenger cannot open someone else's ticket", () => {
  tap("owner", "lang:en");
  fill("owner", "journey", trip);
  tap("owner", "train:91201");
  tap("owner", "ride:none");
  tap("owner", "pay");
  const list = tap("owner", "my")[0];
  if (list?.kind !== "list") throw new Error("expected tickets");
  expect(tap("owner", list.rows[0]!.id)[0]?.kind).toBe("image");
  tap("stranger", "lang:en");
  expect(tap("stranger", list.rows[0]!.id)[0]?.kind).toBe("buttons");
});

test("help routes each issue to the right service", () => {
  tap("c", "lang:en");
  for (const [issue, form] of [["theft", "railmadad"], ["food", "railmadad"], ["housekeeping", "coachmitra"]] as const)
    expect(tap("c", `issue:${issue}`)[0]).toMatchObject({ kind: "form", form });
  expect(body(tap("c", "issue:emergency")[0])).toContain("139");
  expect(body(fill("c", "railmadad", { category: "theft", description: "bag" })[0])).toMatch(/RC-DEMO-\d+[\s\S]*Demo[\s\S]*simulation/);
  expect(fill("c", "railmadad", { category: "theft", description: " " })[0]?.kind).toBe("form");
  expect(fill("c", "coachmitra", { kind: "water", train: "", coach: "S1", description: "x" })[0]?.kind).toBe("form");
});

test("every pair of stations has trains", () => {
  const all = Object.keys(STATIONS) as Station[];
  for (const a of all) for (const b of all) if (a !== b) expect(findTrains(a, b).length, `${a}-${b}`).toBeGreaterThan(0);
});

test("webhook signatures and replies are read correctly", () => {
  const sig = `sha256=${createHmac("sha256", "s").update("hi").digest("hex")}`;
  expect(validSignature("hi", sig, "s")).toBe(true);
  expect(validSignature("hi!", sig, "s")).toBe(false);
  expect(validSignature("hi", null, "s")).toBe(false);
  expect(toInput({ interactive: { button_reply: { id: "book" } } })).toEqual({ kind: "tap", id: "book" });
  expect(toInput({ interactive: { nfm_reply: { response_json: '{"flow_token":"ride","pax":"1"}' } } })).toMatchObject({ kind: "form", form: "ride" });
  expect(toInput({ interactive: { nfm_reply: { response_json: "{" } } })).toEqual({ kind: "text", body: "" });
  const flow = toPayload({ kind: "form", body: "b", button: "c", form: "ride", lang: "en" }, { "ride:en": "42" });
  expect(flow).toMatchObject({ interactive: { action: { parameters: { flow_id: "42", flow_token: "ride" } } } });
  expect(JSON.stringify(flowJson("railmadad", "en"))).toContain("${data.category}");
});
