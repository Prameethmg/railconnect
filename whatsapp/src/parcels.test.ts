import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import type { Out } from "./bot.ts";
import { parcelIntegration, parcelMenu, serviceMenu } from "./parcels.ts";

test("parcel handoff, automatic receipt retries, and localized owner-scoped tracking", async () => {
  const db = new Database(":memory:");
  const recipient = "12025550103";
  const another = "12025550104";
  const key = randomBytes(32).toString("base64url");
  const sessionId = "PWS-0123456789ABCDEF01234567";
  const id = "PCL-0123456789ABCDEF01234567";
  const receiptId = "PR-0123456789ABCDEF01234567";
  const fragment = "A".repeat(43);
  const sent: { to: string; out: Out }[] = [];
  let time = 0;
  let paid = false;
  let failSend = true;
  const fetcher = (async (url: URL, init: RequestInit) => {
    expect(init.headers).toMatchObject({ Authorization: `Bearer ${key}` });
    expect(init.redirect).toBe("error");
    expect(url.origin).toBe("http://127.0.0.1:43861");
    const input = JSON.parse(String(init.body));
    if (url.pathname.endsWith("/sessions")) {
      expect(input).toEqual({ recipient, language: "kn" });
      return Response.json({ sessionId, bookingPath: "/parcel#wa=" + fragment }, { status: 201 });
    }
    if (url.pathname.endsWith("/confirm")) {
      expect(input).toEqual({ recipient, sessionId });
      return paid ? Response.json({ id, receiptId, totalPaise: 29800, simulated: true }) : new Response(null, { status: 404 });
    }
    expect(url.pathname.endsWith("/track")).toBe(true);
    expect(input.parcelId).toBe(id);
    return input.recipient === recipient ? Response.json({ id, receiptId, quote: { total: 29800 }, events: [{ stage: "delivered" }] }) : new Response(null, { status: 404 });
  }) as unknown as typeof fetch;
  const options = {
    db, apiOrigin: "http://127.0.0.1:43861", publicOrigin: "https://example.com", key, fetcher,
    now: () => time,
    send: async (to: string, out: Out) => {
      if (failSend) throw new Error("Simulated delivery failure");
      sent.push({ to, out });
    },
  };
  try {
    db.exec("CREATE TABLE parcel_bookings (messaging_session_id TEXT, messaging_recipient TEXT, receipt_id TEXT)");
    const parcel = parcelIntegration({ ...options, sharedDatabase: true });
    for (const lang of ["en", "hi", "kn"] as const) {
      const menu = serviceMenu({ kind: "buttons", body: "Choose", buttons:
        ["book", "help", "my"].map(id => ({ id, title: id })) }, lang);
      if (menu.kind !== "list") throw Error("Expected one service list");
      expect(menu.rows.map(row => row.id)).toEqual(["book", "parcel:send", "parcel:track", "help", "my"]);
      expect(menu.rows.every(row => row.title.length <= 24)).toBe(true);
    }
    const type = (body: string) => parcel.handle(recipient, { kind: "text", body }, "en");
    expect(await type("parcel")).toEqual([parcelMenu("en")]);
    expect(await type("track my parcel")).toMatchObject([{ body: expect.stringContaining("PCL-") }]);
    expect(await type("cancel")).toBeUndefined();
    expect(await type("invalid")).toBeUndefined();
    expect(parcelMenu("en")).toMatchObject({ buttons: [{ id: "parcel:send" }, { id: "parcel:track" }] });
    expect(await parcel.handle(recipient, { kind: "tap", id: "book" }, "kn")).toBeUndefined();
    expect(await parcel.handle(recipient, { kind: "tap", id: "parcel:send" }, "kn")).toMatchObject([
      { kind: "link", url: "https://example.com/parcel?from=whatsapp#wa=" + fragment },
    ]);
    time += 16_000;
    await parcel.pollOne();
    expect(sent).toHaveLength(0);
    paid = true;
    db.run("INSERT INTO parcel_bookings VALUES (?, ?, ?)", [sessionId, recipient, receiptId]);
    // Recreate the worker to verify it resumes persisted work.
    const restarted = parcelIntegration({ ...options, sharedDatabase: true });
    await expect(restarted.pollOne()).rejects.toThrow("Simulated delivery failure");
    failSend = false;
    time += 16_000;
    await restarted.pollOne();
    time += 16_000;
    await restarted.pollOne();
    expect(sent).toHaveLength(1);
    const confirmation = sent[0];
    expect(confirmation?.to).toBe(recipient);
    if (confirmation?.out.kind !== "text") throw new Error("Expected a text receipt");
    expect(confirmation.out.body).toContain(receiptId);
    expect(confirmation.out.body).toContain("₹298.00");
    expect(await type(id)).toMatchObject([{ body: expect.stringContaining(receiptId) }]);
    await restarted.handle(another, { kind: "tap", id: "parcel:track" }, "en");
    expect(await restarted.handle(another, { kind: "text", body: id }, "en")).toMatchObject([{ body: expect.stringContaining("No paid parcel") }]);
    await restarted.handle(recipient, { kind: "tap", id: "parcel:track" }, "kn");
    expect(await restarted.handle(recipient, { kind: "text", body: "invalid" }, "kn")).toMatchObject([{ body: expect.stringContaining("PCL-") }]);
    expect(await restarted.handle(recipient, { kind: "text", body: id.toLowerCase() }, "kn")).toMatchObject([{ body: expect.stringContaining("ವಿತರಿಸಲಾಗಿದೆ") }]);
    expect(await restarted.handle(recipient, { kind: "text", body: "hi" }, "kn")).toBeUndefined();
  } finally {
    db.close();
  }
});
