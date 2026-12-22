import { assert, assertEquals } from "jsr:@std/assert@1";
import { type Json, verifyMetaSignature } from "./inbox_events.ts";
import type { ReplyClaim } from "./inbox_meta.ts";
import {
  checkWhatsAppNumber, isMetaId, parseTemplates, sendWhatsApp, splitWhatsApp, WINDOW_MS, whatsappItem, whatsappRequest, windowOpen,
} from "./inbox_whatsapp.ts";

const TOKEN = "tok-very-secret";
const enc = new TextEncoder();

async function sign(body: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(body)));
  return `sha256=${Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Runs `work` with a stand-in for Meta and returns the requests that were made. */
async function withMeta(answer: (path: string, body: Json | null) => Response, work: () => Promise<unknown>) {
  const original = globalThis.fetch;
  const calls: { path: string; body: Json | null; auth: string | null }[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    assert(!url.href.includes(TOKEN), "the token must not be in the URL");
    const call = { path: url.pathname.replace(/^\/v[\d.]+\//, ""), body: init?.body ? JSON.parse(String(init.body)) : null, auth: new Headers(init?.headers).get("authorization") };
    calls.push(call);
    return answer(call.path, call.body);
  }) as typeof fetch;
  try {
    await work();
  } finally {
    globalThis.fetch = original;
  }
  return calls;
}

const hook = (value: Json) => ({
  object: "whatsapp_business_account",
  entry: [{ id: "wb100", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: "wp100" }, ...value } }] }],
});
const claim = (over: Partial<ReplyClaim> = {}): ReplyClaim => ({
  message_id: "00000000-0000-4000-8000-0000000000a1", attempt: 1, account_id: "acc", platform: "whatsapp", kind: "message", content: "Hello",
  target_id: null, thread_id: "919800000001", post_id: null, human_agent: false, template: null, last_inbound_at: new Date().toISOString(), ...over,
});

Deno.test("signature: a WhatsApp body passes only exactly as sent and with the app secret", async () => {
  const body = JSON.stringify(hook({ messages: [{ id: "wamid.1", from: "919800000001", type: "text", text: { body: "Hi" } }] }));
  const header = await sign(body, "app-secret");
  assertEquals(await verifyMetaSignature(enc.encode(body), header, "app-secret"), true);
  assertEquals(await verifyMetaSignature(enc.encode(body + " "), header, "app-secret"), false);
  assertEquals(await verifyMetaSignature(enc.encode(body), header, "other-secret"), false);
  assertEquals(await verifyMetaSignature(enc.encode(body), null, "app-secret"), false);
  assertEquals(await verifyMetaSignature(enc.encode(body), header.replace("sha256=", "sha1="), "app-secret"), false);
});

Deno.test("window: free text until 24 hours after the customer's last message", () => {
  const now = Date.parse("2026-12-22T12:00:00Z");
  assertEquals(windowOpen(new Date(now - WINDOW_MS + 60_000).toISOString(), now), true);
  assertEquals(windowOpen(new Date(now - WINDOW_MS).toISOString(), now), false);
  assertEquals(windowOpen(new Date(now - 25 * 3600_000).toISOString(), now), false);
  assertEquals(windowOpen(null, now), false);
  assertEquals(windowOpen("not a date", now), false);
});

Deno.test("split: one row per message and per status, keyed by the message id, other objects ignored", () => {
  const body = hook({
    contacts: [{ wa_id: "919800000001", profile: { name: "Ann" } }],
    messages: [{ id: "wamid.1", from: "919800000001", timestamp: "1766400000", type: "text", text: { body: "Hi" } }, { id: "wamid.x" }],
    statuses: [{ id: "wamid.out1", status: "delivered", timestamp: "1766400100", recipient_id: "919800000001" }],
  });
  const events = splitWhatsApp(body);
  assertEquals(events.map((e) => [e.key, e.platform, e.external_id, e.payload.field]), [
    ["wa:wp100:m:wamid.1", "whatsapp", "wp100", "whatsapp_message"],
    ["wa:wp100:s:wamid.out1:delivered", "whatsapp", "wp100", "whatsapp_status"],
  ]);
  assertEquals(events[0].payload.value.contact.profile.name, "Ann");
  assertEquals(splitWhatsApp(body).map((e) => e.key), events.map((e) => e.key), "a repeat has the same keys");
  assertEquals(splitWhatsApp({ object: "page", entry: [] }), []);
  assertEquals(splitWhatsApp(hook({ metadata: {} , messages: [{ id: "wamid.2", from: "1" }] })), []);
  assertEquals(splitWhatsApp(null), []);
});

Deno.test("messages: text, buttons, media, location, replies; reactions are left out", () => {
  const item = (m: Json, contact: Json | null = { profile: { name: "Ann" } }) =>
    whatsappItem({ field: "whatsapp_message", time: null, value: { message: { id: "wamid.1", from: "919800000001", timestamp: "1766400000", ...m }, contact } });
  const text = item({ type: "text", text: { body: "Hi" }, context: { id: "wamid.0" } })!;
  assertEquals([text.op, text.kind, text.thread_id, text.external_id, text.direction, text.text, text.author_name, text.author_handle, text.parent_id, text.created_at],
    ["save", "message", "919800000001", "wamid.1", "inbound", "Hi", "Ann", "+919800000001", "wamid.0", "2025-12-22T10:40:00.000Z"]);
  assertEquals(item({ type: "button", button: { text: "Yes" } })!.text, "Yes");
  assertEquals(item({ type: "interactive", interactive: { list_reply: { title: "Size M" } } })!.text, "Size M");
  assertEquals([item({ type: "image", image: { caption: "My order" } })!.text, item({ type: "image", image: {} })!.text], ["My order", "Photo. Open WhatsApp to see it."]);
  assertEquals(item({ type: "image", image: {} })!.attachments, [{ type: "image" }]);
  assertEquals(item({ type: "document", document: { filename: "bill.pdf" } })!.text, "bill.pdf");
  assertEquals(item({ type: "location", location: { latitude: 22.5, longitude: 88.3, name: "Shop" } })!.text, "Location: Shop (22.5, 88.3)");
  assertEquals(item({ type: "unsupported" })!.text, "This message cannot be shown here");
  assertEquals(item({ type: "text", text: { body: "x" } }, null)!.author_name, undefined);
  assertEquals(item({ type: "reaction", reaction: { emoji: "👍" } }), null);
  assertEquals(whatsappItem({ field: "whatsapp_message", time: null, value: { message: { type: "text" }, contact: null } }), null);
});

Deno.test("statuses: delivered, read and failed with a text for the team", () => {
  const status = (s: Json) => whatsappItem({ field: "whatsapp_status", time: null, value: { status: { id: "wamid.out1", recipient_id: "919800000001", timestamp: "1766400000", ...s } } });
  const read = status({ status: "read" })!;
  assertEquals([read.op, read.external_id, read.status, read.error], ["status", "wamid.out1", "read", undefined]);
  assertEquals(status({ status: "failed", errors: [{ code: 131047, message: "private detail" }] })!.error, "The 24-hour window is closed. Send an approved template instead.");
  assertEquals(status({ status: "failed", errors: [{ code: 131026 }] })!.error, "This person cannot receive messages right now.");
  assertEquals(status({ status: "deleted" }), null);
  assertEquals(whatsappItem({ field: "whatsapp_other", time: null, value: {} }), null);
});

Deno.test("templates: approved ones with text values only, values in order", () => {
  const t = (over: Json) => ({ name: "order_update", language: "en_US", status: "APPROVED", category: "UTILITY", components: [{ type: "BODY", text: "Hi {{2}} and {{1}}, again {{1}}" }], ...over });
  const list = parseTemplates([
    t({}),
    t({ name: "named_one", parameter_format: "NAMED", components: [{ type: "HEADER", format: "TEXT", text: "Hello" }, { type: "BODY", text: "Dear {{ customer }}, order {{order_id}}" }, { type: "FOOTER", text: "Shop" }] }),
    t({ name: "pending", status: "PENDING" }),
    t({ name: "otp", category: "AUTHENTICATION" }),
    t({ name: "image_header", components: [{ type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "x" }] }),
    t({ name: "header_value", components: [{ type: "HEADER", format: "TEXT", text: "Hi {{1}}" }, { type: "BODY", text: "x" }] }),
    t({ name: "url_value", components: [{ type: "BODY", text: "x" }, { type: "BUTTONS", buttons: [{ type: "URL", url: "https://x.example/{{1}}" }] }] }),
    t({ name: "quick_reply", components: [{ type: "BODY", text: "Ok?" }, { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Yes" }] }] }),
    { name: "broken" },
  ]);
  assertEquals(list.map((x) => [x.name, x.params.join(","), x.named]), [["named_one", "customer,order_id", true], ["order_update", "1,2", false], ["quick_reply", "", false]]);
  assertEquals([list[0].header, list[0].footer], ["Hello", "Shop"]);
  assertEquals(parseTemplates("nonsense"), []);
});

Deno.test("send: text in the window, template outside, with the token in a header only", async () => {
  const calls = await withMeta((_p) => Response.json({ messages: [{ id: "wamid.out9" }] }), async () => {
    assertEquals(await sendWhatsApp(claim({ target_id: "wamid.1" }), "wp100", TOKEN), { status: "sent", externalId: "wamid.out9" });
    const old = new Date(Date.now() - 25 * 3600_000).toISOString();
    const template = { name: "order_update", language: "en_US", named: true, params: [{ name: "customer", text: "Ann" }] };
    assertEquals(await sendWhatsApp(claim({ last_inbound_at: old, template }), "wp100", TOKEN), { status: "sent", externalId: "wamid.out9" });
  });
  assertEquals(calls.map((c) => [c.path, c.auth]), [["wp100/messages", `Bearer ${TOKEN}`], ["wp100/messages", `Bearer ${TOKEN}`]]);
  assertEquals(calls[0].body, {
    messaging_product: "whatsapp", recipient_type: "individual", to: "919800000001", type: "text",
    text: { body: "Hello", preview_url: false }, context: { message_id: "wamid.1" },
  });
  assertEquals(calls[1].body?.template, {
    name: "order_update", language: { code: "en_US" }, components: [{ type: "body", parameters: [{ type: "text", text: "Ann", parameter_name: "customer" }] }],
  });
  const plain = whatsappRequest(claim({ template: { name: "hello", language: "en", named: false, params: [] } }), "wp100")[1];
  assertEquals(plain.template, { name: "hello", language: { code: "en" } });
});

Deno.test("send: free text after 24 hours is refused without asking Meta; Meta's answers are mapped", async () => {
  const old = new Date(Date.now() - 25 * 3600_000).toISOString();
  const none = await withMeta(() => Response.json({}), async () => {
    assertEquals(await sendWhatsApp(claim({ last_inbound_at: old }), "wp100", TOKEN),
      { status: "failed", error: "The 24-hour window is closed. Send an approved template instead." });
  });
  assertEquals(none.length, 0);
  const refuse = (code: number, status = 400) => () => Response.json({ error: { code, message: "private detail" } }, { status });
  await withMeta(refuse(131047), async () => {
    assertEquals((await sendWhatsApp(claim(), "wp100", TOKEN)).status, "failed");
  });
  await withMeta(refuse(130429), async () => {
    assertEquals(await sendWhatsApp(claim(), "wp100", TOKEN), { status: "failed", error: "WhatsApp takes no more requests now. Try again later." });
  });
  await withMeta(refuse(1, 500), async () => {
    assertEquals(await sendWhatsApp(claim(), "wp100", TOKEN), { status: "unknown", error: "No clear answer from WhatsApp. Check there if it was sent." });
  });
  await withMeta(() => Response.json({ messages: [] }), async () => {
    assertEquals((await sendWhatsApp(claim(), "wp100", TOKEN)).status, "unknown");
  });
});

Deno.test("connect: the number must be in the business account; ids are digits", async () => {
  await withMeta(() => Response.json({ data: [{ id: "wp100", display_phone_number: "+91 98000 00000", verified_name: "Shop" }] }), async () => {
    assertEquals(await checkWhatsAppNumber(TOKEN, "123456", "wp100"), { phone: "+91 98000 00000", name: "Shop" });
    let refused = "";
    await checkWhatsAppNumber(TOKEN, "123456", "999999").catch((e) => refused = e.kind);
    assertEquals(refused, "invalid");
  });
  assertEquals([isMetaId("106540352242922"), isMetaId("12a45"), isMetaId("1234"), isMetaId("../me")], [true, false, false, false]);
});
