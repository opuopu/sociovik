// The social inbox (ADR-008). POST { action }:
//   send { message_id }   a signed-in user: sends one reply that queue_inbox_reply has stored
//   sync { account_id }   a signed-in user: reads recent messages and comments of one account
//   templates { account_id }  a signed-in user: the approved templates of a WhatsApp number (ADR-013)
//   work                  the cron job with x-cron-secret: replies that wait, stored events, missed events
// Deployed with verify_jwt = false. Old messages are deleted in the database (cleanup_inbox).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { type InboxItem, type InboxPlatform, type QueueEvent, toItem } from "../_shared/inbox_events.ts";
import { MFA_REQUIRED, mfaBlocked, tokenAal } from "../_shared/workspace_security.ts";
import {
  MetaError, metaErrorText, readContact, readMention, readPostLink, readRecent, type ReplyClaim, replyWindowHours, sendReply,
} from "../_shared/inbox_meta.ts";
import { notifyInbox } from "../_shared/inbox_notify.ts";
import { listTemplates, sendWhatsApp, whatsappItem } from "../_shared/inbox_whatsapp.ts";
import { constantTimeEqual } from "../_shared/publisher.ts";
import { getValidAccessToken, type SocialAccountRow } from "../_shared/tokens.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

// An edge function is stopped after 150 s. No reply, batch of events or account starts after START_MS.
const START_MS = 70_000;
const SYNC_END_MS = 115_000;
const CONCURRENCY = 4;
const MAX_REPLIES_PER_RUN = 200;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);
const messageOf = (e: unknown) => e instanceof Error ? e.message : "unknown error";

// deno-lint-ignore no-explicit-any
async function rpc(db: SupabaseClient, fn: string, args: Record<string, unknown> = {}): Promise<any> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data;
}

async function parallel(work: () => Promise<void>): Promise<void> {
  const results = await Promise.allSettled(Array.from({ length: CONCURRENCY }, work));
  for (const r of results) if (r.status === "rejected") console.error("[social-inbox]", messageOf(r.reason));
}

interface Access {
  token: string;
  platform: InboxPlatform;
  external_id: string;
  username: string;
  pageId: string;
}

/** The account with its Page token. Throws when it must be connected again; its status is left alone. */
async function openAccount(db: SupabaseClient, accountId: string): Promise<Access> {
  const { data, error } = await db.from("social_accounts").select("*").eq("id", accountId).maybeSingle();
  if (error || !data) throw new Error("account not found");
  const { token } = await getValidAccessToken(db, data as SocialAccountRow, { keepStatus: true });
  return {
    token,
    platform: data.platform,
    external_id: data.external_id,
    username: data.account_username ?? "",
    pageId: (data.platform === "facebook" ? data.external_id : data.page_id) ?? "",
  };
}

// ── Replies ──────────────────────────────────────────────────

/** Sends a claimed reply once. When this function stops half-way, the claim runs out and becomes `unknown`. */
async function deliver(db: SupabaseClient, claim: ReplyClaim): Promise<{ status: string; error: string | null }> {
  const finish = async (status: string, externalId: string | null, error: string | null) => ({
    status: await rpc(db, "finish_inbox_reply", {
      p_message_id: claim.message_id, p_attempt: claim.attempt, p_status: status, p_external_id: externalId, p_error: error,
    }) ?? status,
    error,
  });
  let account: Access;
  try {
    account = await openAccount(db, claim.account_id);
  } catch {
    return await finish("failed", null, metaErrorText("auth", claim.platform)); // nothing was sent
  }
  const result = claim.platform === "whatsapp"
    ? await sendWhatsApp(claim, account.external_id, account.token)
    : await sendReply(claim, account, account.token);
  return result.status === "sent" ? await finish("sent", result.externalId, null) : await finish(result.status, null, result.error);
}

async function sendWaiting(db: SupabaseClient, stopAt: number): Promise<number> {
  let left = MAX_REPLIES_PER_RUN;
  let sent = 0;
  await parallel(async () => {
    while (left-- > 0 && Date.now() < stopAt) {
      const claim = await rpc(db, "claim_inbox_reply", { p_message_id: null, p_user_id: null });
      if (!claim) return;
      if (claim.status === "claimed" && (await deliver(db, claim)).status === "sent") sent++;
    }
  });
  return sent;
}

// ── Events ───────────────────────────────────────────────────

interface EventRow {
  id: number;
  account_id: string;
  platform: InboxPlatform;
  external_id: string;
  username: string;
  payload: QueueEvent["payload"];
}

/** WhatsApp gives the name with the message, so nothing has to be read afterwards. */
async function handleWhatsApp(db: SupabaseClient, event: EventRow): Promise<void> {
  const item = whatsappItem(event.payload, event);
  if (!item) return;
  if (item.op === "status") await rpc(db, "save_inbox_status", { p_account_id: event.account_id, p_item: item });
  else {
    const saved = await rpc(db, "save_inbox_item", { p_account_id: event.account_id, p_item: item, p_source: "webhook" });
    await notifyInbox(db, event.account_id, item, saved);
  }
}

async function handleEvent(db: SupabaseClient, event: EventRow, open: () => Promise<Access>): Promise<void> {
  if (event.platform === "whatsapp") return await handleWhatsApp(db, event);
  let item: InboxItem | null = toItem(event.payload, event);
  if (!item) return;
  if (event.payload.field === "mentions") {
    const account = await open();
    item = await readMention(item, account.external_id, account.token);
  }
  const saved = await rpc(db, "save_inbox_item", { p_account_id: event.account_id, p_item: item, p_source: "webhook" });
  await notifyInbox(db, event.account_id, item, saved);
  if (!saved?.needs_contact && !saved?.needs_post) return;
  // The message is safe. A name or link that cannot be read now is asked for again with the next message.
  try {
    const account = await open();
    const details = saved.needs_contact
      ? await readContact(event.platform, saved.contact_external_id, account.token)
      : await readPostLink(event.platform, saved.post_external_id, account.token);
    await rpc(db, "set_inbox_details", { p_conversation_id: saved.conversation_id, p_details: details });
  } catch { /* see above */ }
}

async function handleEvents(db: SupabaseClient, stopAt: number): Promise<{ done: number; failed: number }> {
  const count = { done: 0, failed: 0 };
  const accounts = new Map<string, Promise<Access>>();
  const open = (id: string) => {
    if (!accounts.has(id)) accounts.set(id, openAccount(db, id));
    return accounts.get(id)!;
  };
  await parallel(async () => {
    while (Date.now() < stopAt) {
      const events: EventRow[] = await rpc(db, "claim_inbox_events", { p_limit: 10 }) ?? [];
      if (!events.length) return;
      for (const event of events) {
        let error: string | null = null;
        try {
          await handleEvent(db, event, () => open(event.account_id));
          count.done++;
        } catch (e) {
          count.failed++;
          error = messageOf(e);
          console.error(`[social-inbox] event ${event.id}: ${error}`);
        }
        await rpc(db, "finish_inbox_event", { p_event_id: event.id, p_error: error });
      }
    }
  });
  return count;
}

// ── Sync ─────────────────────────────────────────────────────

class SkipSync extends Error {}

/** Null when there is no account to read now. With an id only that account. */
async function syncNext(db: SupabaseClient, accountId: string | null, deadline: number): Promise<{ error: string | null } | null> {
  const [claim] = await rpc(db, "claim_inbox_sync", { p_account_id: accountId }) ?? [];
  if (!claim) return null;
  let error: string | null = null;
  let waitMinutes = 0;
  let platform: InboxPlatform = "facebook";
  try {
    const account = await openAccount(db, claim.account_id).catch(() => {
      throw new MetaError("auth");
    });
    platform = account.platform;
    // WhatsApp has no history to read: everything comes by webhook.
    if (platform === "whatsapp") throw new SkipSync();
    const save = (items: InboxItem[]) => rpc(db, "save_inbox_items", { p_account_id: claim.account_id, p_items: items, p_source: "sync" });
    await readRecent({
      account,
      token: account.token,
      lastSyncedAt: claim.last_synced_at,
      missing: claim.missing_permissions ?? [],
      deadline,
      // An event of the same conversation can be saved at the same moment: once more is enough.
      save: async (items) => void await save(items).catch(() => save(items)),
    });
  } catch (e) {
    if (e instanceof SkipSync) {
      await rpc(db, "finish_inbox_sync", { p_account_id: claim.account_id, p_error: null, p_wait_minutes: 0 });
      return { error: null };
    }
    const kind = e instanceof MetaError ? e.kind : null;
    error = kind === "auth" || kind === "limit" || kind === "permission"
      ? metaErrorText(kind, platform)
      : "Recent messages could not be read. We will try again.";
    waitMinutes = kind === "limit" ? 60 : 0;
    console.error(`[social-inbox] sync of ${claim.account_id}: ${messageOf(e)}`);
  }
  await rpc(db, "finish_inbox_sync", { p_account_id: claim.account_id, p_error: error, p_wait_minutes: waitMinutes });
  return { error };
}

// ── Requests ─────────────────────────────────────────────────

async function work(db: SupabaseClient): Promise<Response> {
  const startedAt = Date.now();
  const stopAt = startedAt + START_MS;
  try {
    await rpc(db, "set_inbox_reply_window", { p_hours: replyWindowHours() });
    const [replies, events] = await Promise.all([sendWaiting(db, stopAt), handleEvents(db, stopAt)]);
    let synced = 0;
    await parallel(async () => {
      while (Date.now() < stopAt && await syncNext(db, null, startedAt + SYNC_END_MS)) synced++;
    });
    console.log(`[social-inbox] replies=${replies} events=${events.done} failed=${events.failed} synced=${synced}`);
    return json({ success: true, replies, events: events.done, failed: events.failed, synced });
  } catch (e) {
    console.error("[social-inbox] work:", messageOf(e));
    return json({ error: "The inbox work failed" }, 500);
  }
}

async function send(db: SupabaseClient, userId: string, messageId: unknown): Promise<Response> {
  if (!isUuid(messageId)) return json({ error: "Not allowed" }, 403);
  const { data: claim, error } = await db.rpc("claim_inbox_reply", { p_message_id: messageId, p_user_id: userId });
  if (error?.message === "Not allowed") return json({ error: "Not allowed" }, 403);
  if (error) throw new Error(`claim_inbox_reply: ${error.message}`);
  // Sent already, refused just now, or waiting behind an earlier reply: the cron job sends it then.
  if (claim?.status !== "claimed") return json({ status: claim?.status ?? "queued", error: claim?.error ?? null });
  return json(await deliver(db, claim));
}

async function sync(db: SupabaseClient, userId: string, accountId: unknown): Promise<Response> {
  if (!isUuid(accountId) || await rpc(db, "can_use_inbox", { p_user_id: userId, p_account_id: accountId }) !== true) {
    return json({ error: "Not allowed" }, 403);
  }
  const result = await syncNext(db, accountId, Date.now() + 60_000);
  return json({ status: !result ? "wait" : result.error ? "failed" : "done", error: result?.error ?? null });
}

async function templates(db: SupabaseClient, userId: string, accountId: unknown): Promise<Response> {
  if (!isUuid(accountId) || await rpc(db, "can_use_inbox", { p_user_id: userId, p_account_id: accountId }) !== true) {
    return json({ error: "Not allowed" }, 403);
  }
  let account: Access;
  try {
    account = await openAccount(db, accountId);
  } catch {
    return json({ error: metaErrorText("auth", "whatsapp") }, 400);
  }
  if (account.platform !== "whatsapp" || !account.pageId) return json({ error: "Templates are only for WhatsApp" }, 400);
  try {
    return json({ templates: await listTemplates(account.token, account.pageId) });
  } catch (e) {
    return json({ error: metaErrorText(e instanceof MetaError ? e.kind : "unclear", "whatsapp") }, 502);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
  const body = await req.json().catch(() => null) ?? {};

  if (body.action === "work") {
    const secret = Deno.env.get("CRON_SECRET") ?? "";
    if (!secret || !(await constantTimeEqual(req.headers.get("x-cron-secret") ?? "", secret))) return json({ error: "Unauthorized" }, 401);
    return await work(db);
  }

  try {
    const authorization = req.headers.get("Authorization");
    if (!authorization) return json({ error: "Unauthorized" }, 401);
    const { data: { user } } = await createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authorization } } }).auth.getUser();
    if (!user) return json({ error: "Unauthorized" }, 401);
    const { data: rate } = await db.rpc("check_rate_limit", {
      p_identifier: `user:${user.id}`, p_function_name: "social-inbox", p_max_requests: 60, p_window_seconds: 60,
    });
    if (rate && !rate.allowed) return json({ error: "Too many requests. Wait a minute." }, 429);

    // A workspace that asks for two-factor answers only a session that passed the code step (ADR-029).
    const scope = body.action === "send"
      ? await db.from("inbox_messages").select("workspace_id").eq("id", String(body.message_id ?? "")).maybeSingle()
      : await db.from("social_accounts").select("workspace_id").eq("id", String(body.account_id ?? "")).maybeSingle();
    if (await mfaBlocked(db, scope.data?.workspace_id, tokenAal(authorization))) return json({ error: MFA_REQUIRED, code: "mfa_required" }, 403);

    if (body.action === "send") return await send(db, user.id, body.message_id);
    if (body.action === "sync") return await sync(db, user.id, body.account_id);
    if (body.action === "templates") return await templates(db, user.id, body.account_id);
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error("[social-inbox]", messageOf(e));
    return json({ error: "Something went wrong. Try again." }, 500);
  }
});
