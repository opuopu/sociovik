// Everything the inbox asks from Meta's Graph API (ADR-008): permissions and webhook subscription of a
// Page, sending a reply, reading names and links, and reading recent messages and comments.
// WhatsApp has its own requests in inbox_whatsapp.ts (ADR-013); the error rules here cover it too.
// Tokens travel in a header, and no error text or URL of the network is ever logged or stored.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { type InboxAccount, type InboxItem, type InboxPlatform, isOwnInstagram, type Json, type MetaPlatform, NOT_SHOWN, toIso } from "./inbox_events.ts";
import { META_GRAPH_URL, META_SCOPES } from "./tokens.ts";
import { metaInsightScopes } from "./insight_scopes.ts";

// ── Requests ─────────────────────────────────────────────────

/**
 * `unclear`: no answer, or an answer that does not tell if the request was carried out.
 * All others mean that Meta refused it.
 */
export type MetaErrorKind = "unclear" | "limit" | "auth" | "permission" | "window" | "unavailable" | "control" | "invalid";

export class MetaError extends Error {
  constructor(readonly kind: MetaErrorKind) {
    super(kind);
    this.name = "MetaError";
  }
}

export function classifyMetaError(status: number, body: Json | null): MetaErrorKind {
  const code = Number(body?.error?.code);
  const sub = Number(body?.error?.error_subcode);
  // 130429, 131048 and 131056 are the limits of WhatsApp.
  if ([4, 17, 32, 368, 613, 80001, 80002, 80006, 80007, 130429, 131048, 131056].includes(code) || status === 429) return "limit";
  if (!body?.error || status >= 500 || code === 1 || code === 2) return "unclear";
  if (code === 190 || code === 102 || status === 401) return "auth";
  // 131047: WhatsApp, more than 24 hours since the customer's last message.
  if ([2018278, 2534022, 2018065].includes(sub) || code === 131047) return "window";
  // 131026: WhatsApp, the number cannot receive the message.
  if (code === 551 || code === 131026 || [1545041, 2018108].includes(sub)) return "unavailable";
  if ([2018300, 2018321, 2534037].includes(sub)) return "control";
  if (code === 10 || (code >= 200 && code <= 299)) return "permission";
  return "invalid";
}

export async function graph(token: string, path: string, params: Record<string, string> = {}, body?: Json, timeoutMs = 20_000): Promise<Json> {
  const qs = new URLSearchParams(params).toString();
  let status: number;
  let answer: Json | null;
  try {
    const res = await fetch(`${META_GRAPH_URL}/${path}${qs ? `?${qs}` : ""}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(Math.max(1, timeoutMs)),
    });
    status = res.status;
    answer = await res.json();
  } catch {
    throw new MetaError("unclear");
  }
  if (status < 200 || status > 299 || !answer || typeof answer !== "object" || answer.error) {
    throw new MetaError(classifyMetaError(status, answer));
  }
  return answer;
}

const NETWORK = { facebook: "Facebook", instagram: "Instagram", whatsapp: "WhatsApp" } as const;

/** A short text for the person who uses the inbox. */
export function metaErrorText(kind: MetaErrorKind, platform: InboxPlatform): string {
  const network = NETWORK[platform];
  switch (kind) {
    case "limit": return `${network} takes no more requests now. Try again later.`;
    case "auth": return "The connection has expired. Connect this account again.";
    case "permission": return `${network} did not allow this. Connect this account again and accept all permissions.`;
    case "window": return platform === "whatsapp"
      ? "The 24-hour window is closed. Send an approved template instead."
      : `The time to reply here is over. Reply on ${network} instead.`;
    case "unavailable": return "This person cannot receive messages right now.";
    case "control": return `Another app is answering this conversation. Reply on ${network} instead.`;
    case "invalid": return `${network} did not accept this reply.`;
    default: return `No clear answer from ${network}. Check there if it was sent.`;
  }
}

// ── Setup of an account ──────────────────────────────────────

const EXTRA_SCOPES: Record<MetaPlatform, string[]> = {
  facebook: ["pages_messaging", "pages_manage_metadata", "pages_manage_engagement"],
  instagram: ["instagram_manage_messages", "instagram_manage_comments", "pages_manage_metadata"],
};

export const inboxIsOn = () => Deno.env.get("META_INBOX_ENABLED") === "true";
/** 7 days only when Meta has approved the Human Agent feature for the app. */
export const replyWindowHours = () => Deno.env.get("META_HUMAN_AGENT_ENABLED") === "true" ? 168 : 24;

/** The Facebook login also asks for WhatsApp, so its token can connect a WhatsApp number (ADR-013). Needs app approval first. */
export const WHATSAPP_SCOPES = ["whatsapp_business_management", "whatsapp_business_messaging"];
const whatsappLoginIsOn = () => Deno.env.get("META_WHATSAPP_LOGIN_ENABLED") === "true";

/** Login permissions. Asking for one that the app does not have breaks connecting for everybody, so the inbox ones wait for the switch. */
export function metaScopes(platform: MetaPlatform): string {
  const extra = [
    ...(inboxIsOn() ? EXTRA_SCOPES[platform] : []),
    ...(platform === "facebook" && whatsappLoginIsOn() ? WHATSAPP_SCOPES : []),
    ...metaInsightScopes(platform),
  ];
  return [META_SCOPES[platform], ...extra].join(",");
}

interface NewConnection {
  accountId: string;
  platform: MetaPlatform;
  /** The Page itself, or the Page that the Instagram account is linked to. */
  pageId: string;
  userToken: string;
  pageToken: string;
}

/**
 * After connecting: checks which permissions were given and subscribes the Page to the webhook.
 * Never throws, because the account itself is connected already.
 */
export async function setUpInbox(admin: SupabaseClient, a: NewConnection): Promise<void> {
  if (!inboxIsOn()) return;
  let missing: string[] = [];
  let problem: string | null = null;
  try {
    const given = await graph(a.userToken, "me/permissions", {}, undefined, 8_000);
    const granted = new Set((given.data ?? []).filter((p: Json) => p?.status === "granted").map((p: Json) => p.permission));
    missing = EXTRA_SCOPES[a.platform].filter((p) => !granted.has(p));
    if (missing.includes("pages_manage_metadata") || missing.length > 1) {
      problem = "Some permissions are missing. Connect this account again.";
    } else {
      await subscribePage(a, granted.has("pages_messaging"));
    }
  } catch {
    problem = "The inbox could not be turned on. Connect this account again.";
  }
  try {
    const { error } = await admin.rpc("save_inbox_setup", {
      p_account_id: a.accountId, p_enabled: !problem, p_missing: missing, p_window_hours: replyWindowHours(), p_error: problem,
    });
    if (error) console.error("[inbox] setup was not saved for account", a.accountId);
  } catch {
    console.error("[inbox] setup was not saved for account", a.accountId);
  }
}

/**
 * Instagram fields are chosen in the app dashboard; its events arrive when the linked Page has the app
 * installed, which needs one field. Fields the Page has already are kept: a Facebook and an Instagram
 * account can share one Page.
 */
async function subscribePage(a: NewConnection, messaging: boolean): Promise<void> {
  const wanted = a.platform === "instagram"
    ? ["feed"]
    : ["feed", "mention", ...(messaging ? ["messages", "message_echoes", "message_edits", "messaging_postbacks"] : [])];
  const path = `${encodeURIComponent(a.pageId)}/subscribed_apps`;
  const now = await graph(a.pageToken, path, {}, undefined, 8_000);
  const ours = (now.data ?? []).find((app: Json) => String(app?.id) === Deno.env.get("FACEBOOK_APP_ID"));
  const present = (ours?.subscribed_fields ?? []).map((f: unknown) => typeof f === "string" ? f : (f as Json)?.name).filter(Boolean);
  const done = await graph(a.pageToken, path, {}, { subscribed_fields: [...new Set([...present, ...wanted])].join(",") }, 8_000);
  if (String(done.success) !== "true") throw new MetaError("invalid");
}

// ── Sending ──────────────────────────────────────────────────

/** What claim_inbox_reply returns for a reply that must be sent now. */
export interface ReplyClaim {
  message_id: string;
  attempt: number;
  account_id: string;
  platform: InboxPlatform;
  kind: "message" | "comment" | "mention";
  content: string;
  target_id: string | null;
  thread_id: string;
  post_id: string | null;
  human_agent: boolean;
  /** WhatsApp only: an approved template in place of the text. */
  template?: { name: string; language: string; named: boolean; params: { name: string; text: string }[] } | null;
  /** WhatsApp only: the last message of the customer, for the 24 hours. */
  last_inbound_at?: string | null;
}

export type SendResult = { status: "sent"; externalId: string } | { status: "failed" | "unknown"; error: string };

function replyRequest(claim: ReplyClaim, account: { external_id: string; pageId: string }): [path: string, body: Json] {
  if (claim.kind === "message") {
    return [`${encodeURIComponent(account.pageId)}/messages`, {
      recipient: { id: claim.thread_id },
      ...(claim.human_agent ? { messaging_type: "MESSAGE_TAG", tag: "HUMAN_AGENT" } : { messaging_type: "RESPONSE" }),
      // Facebook sends the metadata back in the copy, which is how that copy finds this reply.
      message: { text: claim.content, ...(claim.platform === "facebook" ? { metadata: claim.message_id } : {}) },
      ...(claim.target_id ? { reply_to: { mid: claim.target_id } } : {}),
    }];
  }
  const target = encodeURIComponent(claim.target_id ?? claim.thread_id);
  if (claim.platform === "facebook") return [`${target}/comments`, { message: claim.content }];
  if (claim.kind === "comment") return [`${target}/replies`, { message: claim.content }];
  const mediaId = claim.post_id ?? claim.thread_id;
  return [`${encodeURIComponent(account.external_id)}/mentions`, {
    media_id: mediaId, ...(claim.thread_id !== mediaId ? { comment_id: claim.thread_id } : {}), message: claim.content,
  }];
}

/** Sends once. `unknown` = Meta may have it, so it must not be sent again without a person's decision. */
export async function sendReply(claim: ReplyClaim, account: { external_id: string; pageId: string }, token: string): Promise<SendResult> {
  const [path, body] = replyRequest(claim, account);
  try {
    const answer = await graph(token, path, {}, body);
    const externalId = answer.message_id ?? answer.id;
    if (externalId) return { status: "sent", externalId: String(externalId) };
    throw new MetaError("unclear");
  } catch (e) {
    const kind = e instanceof MetaError ? e.kind : "unclear";
    return { status: kind === "unclear" ? "unknown" : "failed", error: metaErrorText(kind, claim.platform) };
  }
}

// ── Names, links and mentions ────────────────────────────────

export async function readContact(platform: InboxPlatform, contactId: string, token: string): Promise<Json> {
  const fields = platform === "instagram" ? "name,username,profile_pic" : "name,profile_pic";
  const d = await graph(token, encodeURIComponent(contactId), { fields }, undefined, 8_000);
  return { name: d.name, handle: d.username, avatar: d.profile_pic };
}

export async function readPostLink(platform: InboxPlatform, postId: string, token: string): Promise<Json> {
  const field = platform === "instagram" ? "permalink" : "permalink_url";
  return { post_permalink: (await graph(token, encodeURIComponent(postId), { fields: field }, undefined, 8_000))[field] };
}

/** Adds the text of an Instagram mention. When Meta refuses it, the mention itself is still saved. */
export async function readMention(item: InboxItem, igId: string, token: string): Promise<InboxItem> {
  const inComment = item.external_id !== item.post_id;
  const field = inComment ? "mentioned_comment" : "mentioned_media";
  const fields = inComment
    ? `mentioned_comment.comment_id(${item.external_id}){id,text,timestamp}`
    : `mentioned_media.media_id(${item.external_id}){id,caption,username,timestamp}`;
  let d: Json = {};
  try {
    d = (await graph(token, encodeURIComponent(igId), { fields }))[field] ?? {};
  } catch (e) {
    if (!(e instanceof MetaError) || ["unclear", "limit", "auth"].includes(e.kind)) throw e;
  }
  return { ...item, text: d.text || d.caption || "Mentioned you", author_handle: d.username, created_at: toIso(d.timestamp) ?? item.created_at };
}

// ── Sync ─────────────────────────────────────────────────────

const DAY_MS = 86_400_000;
const MAX_CONVERSATION_PAGES = 4;

export interface SyncJob {
  account: InboxAccount & { pageId: string };
  token: string;
  lastSyncedAt: string | null;
  missing: string[];
  deadline: number;
  /** Saves the items of one conversation or post. */
  save: (items: InboxItem[]) => Promise<void>;
}

/**
 * Items since the last sync, or of the last 30 days the first time.
 * Mentions cannot be read back: they come only from the webhook.
 */
export async function readRecent(job: SyncJob): Promise<void> {
  const month = Date.now() - 30 * DAY_MS;
  // Some overlap: an item can become readable later than its own time.
  const since = Math.max(month, job.lastSyncedAt ? Date.parse(job.lastSyncedAt) - 15 * 60_000 : month);
  if (!job.missing.includes("pages_messaging") && !job.missing.includes("instagram_manage_messages")) await readConversations(job, since);
  if (!job.missing.includes("instagram_manage_comments")) await readComments(job, since);
}

function ask(job: SyncJob, path: string, params: Record<string, string>): Promise<Json> {
  const left = job.deadline - Date.now();
  if (left <= 0) throw new MetaError("unclear");
  return graph(job.token, path, params, undefined, Math.min(30_000, left));
}

const recent = (at: string | undefined, since: number) => !!at && Date.parse(at) >= since;
const oldestFirst = (a: InboxItem, b: InboxItem) => Date.parse(a.created_at!) - Date.parse(b.created_at!);

async function readConversations(job: SyncJob, since: number): Promise<void> {
  const { account } = job;
  let files = ",attachments";
  let after = "";
  for (let page = 0; page < MAX_CONVERSATION_PAGES; page++) {
    const read = () => ask(job, `${encodeURIComponent(account.pageId)}/conversations`, {
      platform: account.platform === "instagram" ? "instagram" : "messenger",
      fields: `id,updated_time,messages.limit(20){id,created_time,from,to,message${files}}`,
      limit: "25",
      ...(after ? { after } : {}),
    });
    const answer = await read().catch((e) => {
      // Meta's guide does not name the attachments, so reading goes on without them when they are refused.
      if (!(e instanceof MetaError) || e.kind !== "invalid" || !files) throw e;
      files = "";
      return read();
    });
    for (const conversation of answer.data ?? []) {
      if (!recent(toIso(conversation.updated_time), since)) return; // newest first
      const items = (conversation.messages?.data ?? []).map((m: Json) => messageItem(m, account))
        .filter((i: InboxItem | null) => i && recent(i.created_at, since)) as InboxItem[];
      if (items.length) await job.save(items.sort(oldestFirst));
    }
    after = answer.paging?.next ? answer.paging.cursors?.after ?? "" : "";
    if (!after) return;
  }
}

function messageItem(m: Json, account: InboxAccount): InboxItem | null {
  const own = account.platform === "instagram" ? isOwnInstagram(m.from, undefined, account) : String(m.from?.id) === account.external_id;
  const contact = own ? m.to?.data?.[0]?.id : m.from?.id;
  if (!m.id || !contact) return null;
  const attachments = (m.attachments?.data ?? []).map((f: Json) => ({
    type: f.image_data ? "image" : f.video_data ? "video" : "file",
    url: f.image_data?.url ?? f.video_data?.url ?? f.file_url,
  }));
  return {
    op: "save",
    kind: "message",
    thread_id: String(contact),
    external_id: m.id,
    direction: own ? "outbound" : "inbound",
    text: m.message || (attachments.length ? "" : NOT_SHOWN),
    attachments,
    created_at: toIso(m.created_time),
    ...(own ? {} : { author_id: String(contact), author_name: m.from?.name, author_handle: m.from?.username }),
  };
}

async function readComments(job: SyncJob, since: number): Promise<void> {
  const { account } = job;
  const instagram = account.platform === "instagram";
  const comment = "id,text,timestamp,username,from,hidden";
  const answer = await ask(job, `${encodeURIComponent(account.external_id)}/${instagram ? "media" : "posts"}`, {
    fields: instagram
      ? `id,permalink,comments.limit(50){${comment},replies.limit(50){${comment}}}`
      : "id,permalink_url,comments.filter(stream).order(reverse_chronological).limit(50){id,message,from,created_time,parent{id},is_hidden}",
    limit: "15",
  });
  for (const post of answer.data ?? []) {
    const items: InboxItem[] = [];
    const add = (c: Json, parent?: string) => {
      const at = toIso(c.timestamp ?? c.created_time);
      if (!c.id || !recent(at, since)) return;
      const own = instagram ? isOwnInstagram(c.from, c.username, account) : String(c.from?.id) === account.external_id;
      items.push({
        op: "save",
        kind: "comment",
        thread_id: parent ?? c.id,
        external_id: c.id,
        parent_id: parent,
        direction: own ? "outbound" : "inbound",
        text: c.text ?? c.message ?? "",
        created_at: at,
        is_hidden: (c.hidden ?? c.is_hidden) === true,
        post_id: post.id,
        post_permalink: post.permalink ?? post.permalink_url,
        ...(own ? {} : { author_id: c.from?.id, author_name: c.from?.name, author_handle: c.from?.username ?? c.username }),
      });
    };
    for (const c of post.comments?.data ?? []) {
      add(c, c.parent?.id);
      for (const r of c.replies?.data ?? []) add(r, c.id);
    }
    if (items.length) await job.save(items.sort(oldestFirst));
  }
}
