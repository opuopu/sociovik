// Webhook events of Facebook Pages and Instagram accounts (ADR-008): the signature check, one queue
// row per event, and the translation into the item that save_inbox_item stores. No database, no network.

// deno-lint-ignore no-explicit-any
export type Json = Record<string, any>;

/** The networks with a Facebook login. */
export type MetaPlatform = "facebook" | "instagram";
export type InboxPlatform = MetaPlatform | "whatsapp";
export type InboxKind = "message" | "comment" | "mention";

/** One row of the queue, before the database adds one per connected account. */
export interface QueueEvent {
  key: string;
  platform: InboxPlatform;
  external_id: string;
  payload: { field: string; time: number | null; value: Json };
}

export interface InboxItem {
  /** `status`: a delivery update of a sent WhatsApp message (save_inbox_status). */
  op: "save" | "edit" | "hide" | "delete" | "status";
  kind: InboxKind;
  /** Messages: the other person. Comments: the first comment. Mentions: the comment or post itself. */
  thread_id: string;
  external_id: string;
  parent_id?: string;
  direction: "inbound" | "outbound";
  text?: string;
  attachments?: { type: string; url?: string }[];
  author_id?: string;
  author_name?: string;
  author_handle?: string;
  created_at?: string;
  changed_at?: string;
  is_hidden?: boolean;
  post_id?: string;
  post_permalink?: string;
  /** Our own message id that comes back in the copy of a sent message. */
  reply_ref?: string;
  status?: "sent" | "delivered" | "read" | "failed";
  /** Text for the team when a message could not be delivered. */
  error?: string;
}

export interface InboxAccount {
  platform: InboxPlatform;
  external_id: string;
  username?: string | null;
}

// ── Signature ────────────────────────────────────────────────

/** `X-Hub-Signature-256: sha256=<hex>`, an HMAC with the app secret over the body exactly as it was received. */
export async function verifyMetaSignature(body: Uint8Array, header: string | null, appSecret: string): Promise<boolean> {
  const hex = /^sha256=([0-9a-f]{64})$/i.exec(header ?? "")?.[1];
  if (!hex || !appSecret) return false;
  const signature = Uint8Array.from(hex.match(/../g)!, (b) => parseInt(b, 16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return await crypto.subtle.verify("HMAC", key, signature, body as BufferSource); // compares in constant time
}

// ── Queue rows ───────────────────────────────────────────────

const str = (v: unknown): string | undefined => typeof v === "string" && v ? v : typeof v === "number" ? String(v) : undefined;
const list = (v: unknown): Json[] => Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : [];

async function sha256(text: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

function isWanted(platform: InboxPlatform, field: unknown, v: Json): boolean {
  switch (`${platform} ${field}`) {
    case "facebook feed": return v.item === "comment" && !!str(v.comment_id);
    case "facebook mention": return !!str(v.comment_id ?? v.post_id);
    case "instagram comments": return !!str(v.comment_id ?? v.id);
    case "instagram mentions": return !!str(v.comment_id ?? v.media_id);
    default: return false;
  }
}

/** The events of a webhook call that the inbox uses. Likes, posts, read receipts and so on are left out. */
export async function splitWebhook(body: unknown): Promise<QueueEvent[]> {
  const { object, entry } = (body ?? {}) as Json;
  const platform = object === "page" ? "facebook" : object === "instagram" ? "instagram" : null;
  if (!platform) return [];
  const events: QueueEvent[] = [];
  const add = async (id: string, field: string, time: unknown, value: Json) => {
    const payload = { field, time: Number(time) || null, value };
    // Meta repeats a call with the same body, so the same event has the same key.
    events.push({ key: await sha256(JSON.stringify([object, id, payload])), platform, external_id: id, payload });
  };
  for (const e of list(entry)) {
    const id = str(e.id);
    if (!id) continue;
    for (const m of list(e.messaging)) {
      if (str(m.message?.mid) || str(m.message_edit?.mid) || str(m.postback?.mid)) await add(id, "messaging", m.timestamp, m);
    }
    for (const c of list(e.changes)) {
      if (c.value && typeof c.value === "object" && isWanted(platform, c.field, c.value)) await add(id, c.field, e.time, c.value);
    }
  }
  return events;
}

// ── Translation ──────────────────────────────────────────────

/** Meta sends seconds, milliseconds or an ISO text. */
export function toIso(v: unknown): string | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : NaN;
  const ms = Number.isFinite(n) ? (n < 1e11 ? n * 1000 : n) : typeof v === "string" ? Date.parse(v) : NaN;
  return ms > 0 && ms < 8e15 ? new Date(ms).toISOString() : undefined;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const NOT_SHOWN = "This message cannot be shown here";

function fromMessaging(v: Json, time: unknown, account: InboxAccount): InboxItem | null {
  const own = str(v.sender?.id) === account.external_id || v.message?.is_echo === true;
  const contact = str(own ? v.recipient?.id : v.sender?.id);
  if (!contact || contact === account.external_id) return null;
  const at = toIso(v.timestamp ?? time);
  const base = {
    kind: "message" as const,
    thread_id: contact,
    direction: own ? "outbound" as const : "inbound" as const,
    ...(own ? {} : { author_id: contact }),
    created_at: at,
    changed_at: at,
  };
  if (v.message_edit) return { ...base, op: "edit", external_id: v.message_edit.mid, text: str(v.message_edit.text) ?? "" };
  if (v.postback) return { ...base, op: "save", external_id: v.postback.mid, text: str(v.postback.title) ?? "" };

  const m = v.message;
  if (m.is_deleted) return { ...base, op: "delete", external_id: m.mid };
  const attachments: { type: string; url?: string }[] = list(m.attachments)
    .map((a) => ({ type: str(a.type) ?? "file", url: str(a.payload?.url ?? a.url) }));
  if (m.reply_to?.story) attachments.push({ type: "story", url: str(m.reply_to.story.url) });
  const text = str(m.text) ?? "";
  const ref = str(m.metadata);
  return {
    ...base,
    op: "save",
    external_id: m.mid,
    attachments,
    text: text || attachments.some((a) => a.url) ? text : NOT_SHOWN,
    parent_id: str(m.reply_to?.mid),
    reply_ref: ref && UUID_RE.test(ref) ? ref : undefined,
  };
}

const FACEBOOK_VERBS: Record<string, InboxItem["op"]> = {
  add: "save", edit: "edit", edited: "edit", hide: "hide", unhide: "hide", remove: "delete", delete: "delete",
};

function fromFacebook(field: string, v: Json, time: unknown, account: InboxAccount): InboxItem | null {
  const op = FACEBOOK_VERBS[String(v.verb)];
  const author = str(v.from?.id ?? v.sender_id);
  const own = author === account.external_id;
  const mention = field === "mention";
  if (!op || (mention && own)) return null;
  const external_id = str(mention ? v.comment_id ?? v.post_id : v.comment_id)!;
  // The parent of a first comment is the post, whose id starts with the id of the Page.
  const parent = str(v.parent_id);
  const answered = !mention && parent && parent !== v.post_id && !parent.startsWith(`${account.external_id}_`) ? parent : undefined;
  const file = str(v.photo) ? { type: "image", url: str(v.photo) } : str(v.video) ? { type: "video", url: str(v.video) } : null;
  return {
    op,
    kind: mention ? "mention" : "comment",
    thread_id: answered ?? external_id,
    external_id,
    parent_id: answered,
    direction: own ? "outbound" : "inbound",
    text: str(v.message) ?? "",
    attachments: file ? [file] : [],
    ...(own ? {} : { author_id: author }),
    author_name: str(v.from?.name ?? v.sender_name),
    created_at: toIso(v.created_time ?? time),
    changed_at: toIso(time ?? v.created_time),
    is_hidden: v.verb === "hide" || (v.verb !== "unhide" && v.is_hidden === true),
    post_id: str(v.post_id),
    post_permalink: str(v.post?.permalink_url),
  };
}

/** True when the comment was written by the connected Instagram account itself. */
export function isOwnInstagram(from: Json | undefined, username: unknown, account: InboxAccount): boolean {
  const id = str(from?.id);
  const name = str(from?.username) ?? str(username);
  return id === account.external_id || (!!id && id === str(from?.self_ig_scoped_id)) ||
    (!!name && !!account.username && name.toLowerCase() === account.username.replace(/^@/, "").toLowerCase());
}

function fromInstagram(field: string, v: Json, time: unknown, account: InboxAccount): InboxItem {
  const at = toIso(time);
  if (field === "mentions") {
    const id = str(v.comment_id ?? v.media_id)!;
    return { op: "save", kind: "mention", thread_id: id, external_id: id, direction: "inbound", created_at: at, post_id: str(v.media_id) };
  }
  const id = str(v.comment_id ?? v.id)!;
  const own = isOwnInstagram(v.from, undefined, account);
  const parent = str(v.parent_id);
  return {
    op: "save",
    kind: "comment",
    thread_id: parent ?? id,
    external_id: id,
    parent_id: parent,
    direction: own ? "outbound" : "inbound",
    text: str(v.text) ?? "",
    ...(own ? {} : { author_id: str(v.from?.id) }),
    author_handle: str(v.from?.username),
    created_at: at,
    post_id: str(v.media?.id),
  };
}

/** Null = nothing to store. An Instagram mention holds only ids: its text must still be read (readMention). */
export function toItem({ field, time, value }: QueueEvent["payload"], account: InboxAccount): InboxItem | null {
  if (field === "messaging") return fromMessaging(value, time, account);
  return account.platform === "facebook" ? fromFacebook(field, value, time, account) : fromInstagram(field, value, time, account);
}
