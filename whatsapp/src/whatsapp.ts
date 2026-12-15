// Everything that talks to Meta's WhatsApp Cloud API.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Input, Out } from "./bot.ts";
import { ticketPng } from "./ticket.ts";

const GRAPH = `https://graph.facebook.com/${process.env.GRAPH_VERSION ?? "v26.0"}`;

export async function graph(path: string, body: object | FormData): Promise<any> {
  const form = body instanceof FormData;
  const res = await fetch(`${GRAPH}/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.WA_TOKEN}`,
      ...(!form && { "Content-Type": "application/json" }),
    },
    body: form ? body : JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`WhatsApp API ${res.status}: ${JSON.stringify(json)}`);
  return json;
}

/** Translates a bot message into a Cloud API payload. */
export function toPayload(out: Out, flowIds: Record<string, string>, mediaId?: string): object {
  switch (out.kind) {
    case "text":
      return { type: "text", text: { body: out.body } };
    case "image":
      return { type: "image", image: { id: mediaId, caption: out.caption } };
    case "buttons":
      return {
        type: "interactive",
        interactive: {
          type: "button",
          body: { text: out.body },
          action: { buttons: out.buttons.map((reply) => ({ type: "reply", reply })) },
        },
      };
    case "list":
      return {
        type: "interactive",
        interactive: { type: "list", body: { text: out.body }, action: { button: out.button, sections: [{ rows: out.rows }] } },
      };
    case "link":
      return {
        type: "interactive",
        interactive: {
          type: "cta_url",
          body: { text: out.body },
          action: { name: "cta_url", parameters: { display_text: out.button, url: out.url } },
        },
      };
    case "form":
      return {
        type: "interactive",
        interactive: {
          type: "flow",
          body: { text: out.body },
          action: {
            name: "flow",
            parameters: {
              flow_message_version: "3",
              flow_id: flowIds[`${out.form}:${out.lang}`],
              flow_token: out.form, // comes back with the answers, so we know which form it was
              flow_cta: out.button,
              mode: "draft",
              flow_action: "navigate",
              flow_action_payload: { screen: "FORM", ...(out.preset && { data: out.preset }) },
            },
          },
        },
      };
  }
}

export async function send(to: string, out: Out, flowIds: Record<string, string>) {
  const phoneId = process.env.WA_PHONE_ID;
  let mediaId: string | undefined;
  if (out.kind === "image") {
    const form = new FormData();
    form.set("messaging_product", "whatsapp");
    form.set("file", new Blob([await ticketPng(out.lang, out.ticket) as BlobPart], { type: "image/png" }), "ticket.png");
    mediaId = (await graph(`${phoneId}/media`, form)).id;
  }
  return await graph(`${phoneId}/messages`, { messaging_product: "whatsapp", to, ...toPayload(out, flowIds, mediaId) });
}

export function validSignature(raw: string, header: string | null, secret: string) {
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`);
  const got = Buffer.from(header ?? "");
  return got.length === expected.length && timingSafeEqual(got, expected);
}

/** Turns an incoming WhatsApp message into bot input. Unknown types count as plain text. */
export function toInput(msg: any): Input {
  const it = msg?.interactive;
  const tap = it?.button_reply?.id ?? it?.list_reply?.id;
  if (typeof tap === "string") return { kind: "tap", id: tap };
  if (typeof it?.nfm_reply?.response_json === "string") {
    try {
      const data = JSON.parse(it.nfm_reply.response_json);
      return { kind: "form", form: String(data.flow_token), data };
    } catch {}
  }
  if (msg?.type === "image") return { kind: "photo" };
  return { kind: "text", body: String(msg?.text?.body ?? "") };
}
