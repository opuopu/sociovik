// WhatsApp Business through the Meta WhatsApp Cloud API (ADR-013): webhook events, the 24-hour rule,
// templates, sending, and the checks when a number is connected.
// Tokens travel in a header (graph), and no error text of the network is ever logged or stored.
import type { InboxAccount, InboxItem, Json, QueueEvent } from "./inbox_events.ts";
import { NOT_SHOWN, toIso } from "./inbox_events.ts";
import { classifyMetaError, graph, MetaError, metaErrorText, type ReplyClaim, type SendResult } from "./inbox_meta.ts";

const str = (v: unknown): string | undefined => typeof v === "string" && v ? v : typeof v === "number" ? String(v) : undefined;
const list = (v: unknown): Json[] => Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : [];
const enc = encodeURIComponent;

// ── The 24-hour rule ─────────────────────────────────────────

export const WINDOW_MS = 24 * 60 * 60 * 1000;

/** Free text is allowed until 24 hours after the customer's last message. The database checks the same. */
export function windowOpen(lastInboundAt: string | null | undefined, now = Date.now()): boolean {
  const at = Date.parse(lastInboundAt ?? "");
  return Number.isFinite(at) && now < at + WINDOW_MS;
}

// ── Webhook ──────────────────────────────────────────────────

/**
 * Queue rows of a `whatsapp_business_account` webhook call: one per customer message and one per
 * delivery update. The key holds the message id, so a repeated call stores nothing new.
 */
export function splitWhatsApp(body: unknown): QueueEvent[] {
  const { object, entry } = (body ?? {}) as Json;
  if (object !== "whatsapp_business_account") return [];
  const events: QueueEvent[] = [];
  for (const e of list(entry)) {
    for (const c of list(e.changes)) {
      const v = c.value;
      if (c.field !== "messages" || !v || typeof v !== "object") continue;
      const phone = str(v.metadata?.phone_number_id);
      if (!phone) continue;
      const contacts = list(v.contacts);
      for (const m of list(v.messages)) {
        const id = str(m.id);
        if (!id || !str(m.from)) continue;
        const contact = contacts.find((x) => str(x.wa_id) === str(m.from)) ?? (contacts.length === 1 ? contacts[0] : null);
        events.push({
          key: `wa:${phone}:m:${id}`, platform: "whatsapp", external_id: phone,
          payload: { field: "whatsapp_message", time: Number(m.timestamp) || null, value: { message: m, contact } },
        });
      }
      for (const s of list(v.statuses)) {
        const id = str(s.id);
        const status = str(s.status);
        if (!id || !status) continue;
        events.push({
          key: `wa:${phone}:s:${id}:${status}`, platform: "whatsapp", external_id: phone,
          payload: { field: "whatsapp_status", time: Number(s.timestamp) || null, value: { status: s } },
        });
      }
    }
  }
  return events;
}

const MEDIA: Record<string, string> = { image: "Photo", video: "Video", audio: "Voice message", document: "Document", sticker: "Sticker" };
const STATUSES = ["sent", "delivered", "read", "failed"] as const;

function messageText(m: Json): { text: string; attachments: { type: string }[] } | null {
  const type = str(m.type) ?? "";
  if (type === "text") return { text: str(m.text?.body) ?? "", attachments: [] };
  if (type === "button") return { text: str(m.button?.text) ?? "", attachments: [] };
  if (type === "interactive") {
    const i = m.interactive ?? {};
    return { text: str(i.button_reply?.title) ?? str(i.list_reply?.title) ?? NOT_SHOWN, attachments: [] };
  }
  if (MEDIA[type]) {
    const media = m[type] ?? {};
    const caption = str(media.caption) ?? (type === "document" ? str(media.filename) : undefined);
    return { text: caption ?? `${MEDIA[type]}. Open WhatsApp to see it.`, attachments: [{ type }] };
  }
  if (type === "location") {
    const l = m.location ?? {};
    const place = [str(l.name), str(l.address)].filter(Boolean).join(", ");
    return { text: `Location: ${place ? `${place} ` : ""}(${str(l.latitude) ?? "?"}, ${str(l.longitude) ?? "?"})`, attachments: [] };
  }
  if (type === "contacts") return { text: "Contact card. Open WhatsApp to see it.", attachments: [] };
  if (type === "order") return { text: "Order. Open WhatsApp to see it.", attachments: [] };
  // A reaction is not a message of its own; system notices are not from the customer.
  if (type === "reaction" || type === "system") return null;
  return { text: NOT_SHOWN, attachments: [] };
}

/** Null = nothing to store. A delivery update has op `status` and goes to save_inbox_status. */
export function whatsappItem({ field, value }: QueueEvent["payload"], _account?: InboxAccount): InboxItem | null {
  if (field === "whatsapp_status") {
    const s = value.status ?? {};
    const status = STATUSES.find((x) => x === s.status);
    const id = str(s.id);
    if (!status || !id) return null;
    const code = Number(list(s.errors)[0]?.code);
    return {
      op: "status", kind: "message", thread_id: str(s.recipient_id) ?? "", external_id: id, direction: "outbound", status,
      changed_at: toIso(s.timestamp),
      ...(status === "failed" ? { error: metaErrorText(classifyMetaError(400, { error: { code: Number.isFinite(code) ? code : 0 } }), "whatsapp") } : {}),
    };
  }
  if (field !== "whatsapp_message") return null;
  const m = value.message ?? {};
  const from = str(m.from);
  const id = str(m.id);
  const content = messageText(m);
  if (!from || !id || !content) return null;
  return {
    op: "save",
    kind: "message",
    thread_id: from,
    external_id: id,
    direction: "inbound",
    text: content.text,
    attachments: content.attachments,
    author_id: from,
    author_name: str(value.contact?.profile?.name),
    // Without a handle the inbox would ask the network for a name, which WhatsApp does not give.
    author_handle: /^\d{5,20}$/.test(from) ? `+${from}` : from,
    created_at: toIso(m.timestamp),
    parent_id: str(m.context?.id),
  };
}

// ── Templates ────────────────────────────────────────────────

export interface TemplateInfo {
  name: string;
  language: string;
  category: string;
  header: string | null;
  body: string;
  footer: string | null;
  /** Names of the values in the body, in order: "1", "2" or the names of a named template. */
  params: string[];
  named: boolean;
}

const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;
// Buttons that need a value of their own when sending. Templates with them are left out.
const BUTTONS_WITH_VALUES = new Set(["COPY_CODE", "OTP", "FLOW", "CATALOG", "MPM", "SPM", "ORDER_DETAILS"]);

/** Approved templates that can be sent with text values in the body only. */
export function parseTemplates(data: unknown): TemplateInfo[] {
  const out: TemplateInfo[] = [];
  for (const t of list(data)) {
    const name = str(t.name);
    const language = str(t.language);
    if (!name || !language || t.status !== "APPROVED" || t.category === "AUTHENTICATION") continue;
    const parts = list(t.components);
    const part = (type: string) => parts.find((c) => String(c.type).toUpperCase() === type);
    const header = part("HEADER");
    const body = part("BODY");
    const buttons = list(part("BUTTONS")?.buttons);
    if (!body || typeof body.text !== "string") continue;
    if (header && (String(header.format ?? "TEXT").toUpperCase() !== "TEXT" || /\{\{/.test(String(header.text ?? "")))) continue;
    if (buttons.some((b) => BUTTONS_WITH_VALUES.has(String(b.type).toUpperCase()) || /\{\{/.test(String(b.url ?? "")))) continue;
    const named = String(t.parameter_format ?? "").toUpperCase() === "NAMED";
    const found = [...new Set([...body.text.matchAll(PLACEHOLDER)].map((x) => x[1]))];
    const params = named ? found : found.filter((p) => /^\d+$/.test(p)).sort((a, b) => Number(a) - Number(b));
    if (params.length > 30) continue;
    out.push({
      name, language, category: str(t.category) ?? "", header: header ? str(header.text) ?? null : null,
      body: body.text, footer: str(part("FOOTER")?.text) ?? null, params, named,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.language.localeCompare(b.language));
}

/** The approved templates of a WhatsApp Business account, at most 300. */
export async function listTemplates(token: string, wabaId: string): Promise<TemplateInfo[]> {
  const all: Json[] = [];
  let after = "";
  for (let page = 0; page < 3; page++) {
    const answer = await graph(token, `${enc(wabaId)}/message_templates`, {
      fields: "name,language,status,category,parameter_format,components", status: "APPROVED", limit: "100", ...(after ? { after } : {}),
    }, undefined, 10_000);
    all.push(...list(answer.data));
    after = answer.paging?.next ? str(answer.paging?.cursors?.after) ?? "" : "";
    if (!after) break;
  }
  return parseTemplates(all);
}

// ── Sending ──────────────────────────────────────────────────

export function whatsappRequest(claim: ReplyClaim, phoneNumberId: string): [path: string, body: Json] {
  const base = { messaging_product: "whatsapp", recipient_type: "individual", to: claim.thread_id };
  const t = claim.template;
  if (t) {
    const parameters = t.params.map((p) => ({ type: "text", text: p.text, ...(t.named ? { parameter_name: p.name } : {}) }));
    return [`${enc(phoneNumberId)}/messages`, {
      ...base, type: "template",
      template: { name: t.name, language: { code: t.language }, ...(parameters.length ? { components: [{ type: "body", parameters }] } : {}) },
    }];
  }
  return [`${enc(phoneNumberId)}/messages`, {
    ...base, type: "text", text: { body: claim.content, preview_url: false },
    ...(claim.target_id ? { context: { message_id: claim.target_id } } : {}),
  }];
}

/** Sends once. Free text after 24 hours is refused here too, without asking the network. */
export async function sendWhatsApp(claim: ReplyClaim, phoneNumberId: string, token: string, now = Date.now()): Promise<SendResult> {
  if (!claim.template && !windowOpen(claim.last_inbound_at, now)) return { status: "failed", error: metaErrorText("window", "whatsapp") };
  const [path, body] = whatsappRequest(claim, phoneNumberId);
  try {
    const answer = await graph(token, path, {}, body);
    const id = str(list(answer.messages)[0]?.id);
    if (id) return { status: "sent", externalId: id };
    throw new MetaError("unclear");
  } catch (e) {
    const kind = e instanceof MetaError ? e.kind : "unclear";
    return { status: kind === "unclear" ? "unknown" : "failed", error: metaErrorText(kind, "whatsapp") };
  }
}

// ── Connecting a number ──────────────────────────────────────

export const isMetaId = (v: unknown): v is string => typeof v === "string" && /^\d{5,30}$/.test(v);

/** The number must belong to the business account and the token must see it. Throws MetaError otherwise. */
export async function checkWhatsAppNumber(token: string, wabaId: string, phoneId: string): Promise<{ phone: string; name: string }> {
  const answer = await graph(token, `${enc(wabaId)}/phone_numbers`, { fields: "id,display_phone_number,verified_name", limit: "100" }, undefined, 10_000);
  const n = list(answer.data).find((p) => str(p.id) === phoneId);
  if (!n) throw new MetaError("invalid");
  return { phone: str(n.display_phone_number) ?? phoneId, name: str(n.verified_name) ?? "WhatsApp Business" };
}

/** Sends the business account's messages to our webhook. */
export async function subscribeWhatsApp(token: string, wabaId: string): Promise<void> {
  const done = await graph(token, `${enc(wabaId)}/subscribed_apps`, {}, {}, 10_000);
  if (String(done.success) !== "true") throw new MetaError("invalid");
}
