import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import type { Out } from "./bot.ts";
import { parcelIntegration, parcelMenu } from "./parcels.ts";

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
    return input.recipient === recipient ? Response.json({ id, events: [{ stage: "delivered" }] }) : new Response(null, { status: 404 });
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
    const parcel = parcelIntegration(options);
    expect(parcelMenu("en")).toMatchObject({ buttons: [{ id: "parcel:send" }, { id: "parcel:track" }] });
    expect(await parcel.handle(recipient, { kind: "tap", id: "book" }, "kn")).toBeUndefined();
    expect(await parcel.handle(recipient, { kind: "tap", id: "parcel:send" }, "kn")).toMatchObject([
      { kind: "link", url: "https://example.com/parcel#wa=" + fragment },
    ]);
    time += 16_000;
    await parcel.pollOne();
    expect(sent).toHaveLength(0);
    paid = true;
    time += 16_000;
    // Recreate the worker to verify it resumes persisted work.
    const restarted = parcelIntegration(options);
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
