// RSS feeds (ADR-019). POST { action }:
//   add { workspace_id, url, name?, mode, account_ids?, group_id? }
//        a signed-in user: checks the rights and the plan limit, reads the feed safely, then saves it
//   work the cron job (every 30 min) with x-cron-secret: reads the feeds that are due
// Deployed with verify_jwt = false; user calls check the session in code.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { constantTimeEqual } from "../_shared/publisher.ts";
import { checkFeedUrl, feedBackoffMinutes, FeedError, fetchFeed, parseFeed } from "../_shared/rss.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

// An edge function is stopped after 150 s. No feed starts after 100 s; one read takes at most 10 s.
const START_MS = 100_000;
const MAX_FEEDS_PER_RUN = 150;
const CONCURRENCY = 5;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);
const messageOf = (e: unknown) => (e instanceof Error ? e.message : "unknown error");

interface Claim {
  id: string;
  url: string;
  etag: string | null;
  last_modified: string | null;
  error_count: number;
}

async function add(db: SupabaseClient, userId: string, body: Record<string, unknown>): Promise<Response> {
  const workspaceId = body.workspace_id;
  const mode = body.mode === "auto_queue" ? "auto_queue" : body.mode === "review" ? "review" : null;
  const accountIds = Array.isArray(body.account_ids) ? body.account_ids : [];
  const groupId = body.group_id ?? null;
  if (!isUuid(workspaceId) || !mode || accountIds.length > 50 || !accountIds.every(isUuid)) return json({ error: "Check the form and try again." }, 400);
  if (groupId !== null && !isUuid(groupId)) return json({ error: "Check the form and try again." }, 400);
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";

  let url: URL;
  try {
    url = checkFeedUrl(String(body.url ?? ""));
  } catch (e) {
    return json({ error: e instanceof FeedError ? e.message : "Enter a valid address" }, 400);
  }
  const args = {
    p_user_id: userId, p_workspace_id: workspaceId, p_url: url.href, p_mode: mode,
    p_account_ids: accountIds, p_group_id: groupId,
  };
  // Rights and the plan limit first, so a refused request reads nothing.
  const { data: refusal, error: refusalErr } = await db.rpc("rss_feed_add_refusal", args);
  if (refusalErr) throw new Error(refusalErr.message);
  if (refusal) return json({ error: refusal }, 403);

  let feed;
  let fetched;
  try {
    fetched = await fetchFeed(url.href);
    feed = parseFeed(fetched.body, fetched.url);
  } catch (e) {
    if (e instanceof FeedError) return json({ error: e.message }, 422);
    throw e;
  }
  const { data: id, error } = await db.rpc("add_rss_feed", {
    ...args,
    p_name: name || feed.title || url.hostname,
    p_site_url: feed.site_url,
    p_items: feed.items,
    p_etag: fetched.etag,
    p_last_modified: fetched.lastModified,
  });
  // The rules are checked again in the database; its refusal text is meant for people.
  if (error) {
    if (error.code === "P0001") return json({ error: error.message }, 409);
    if (error.code === "23505") return json({ error: "This feed is already added" }, 409);
    throw new Error(error.message);
  }
  return json({ id, title: feed.title, items: feed.items.length });
}

async function readOne(db: SupabaseClient, claim: Claim): Promise<{ ok: boolean; items: number; queued: number }> {
  try {
    const fetched = await fetchFeed(claim.url, { etag: claim.etag, lastModified: claim.last_modified });
    const feed = fetched.status === 304 ? null : parseFeed(fetched.body, fetched.url);
    const { data, error } = await db.rpc("save_rss_fetch", {
      p_feed_id: claim.id,
      p_items: feed ? feed.items : null,
      p_etag: fetched.etag,
      p_last_modified: fetched.lastModified,
      p_site_url: feed?.site_url ?? null,
    });
    if (error) throw new Error(error.message);
    return { ok: true, items: Number(data?.new ?? 0), queued: Number(data?.queued ?? 0) };
  } catch (e) {
    const reason = e instanceof FeedError ? e.message : "The feed could not be read";
    if (!(e instanceof FeedError)) console.error("[rss-fetch] feed", claim.id, messageOf(e));
    const { error } = await db.rpc("rss_feed_failed", {
      p_feed_id: claim.id, p_error: reason, p_retry_minutes: feedBackoffMinutes(claim.error_count + 1),
    });
    if (error) console.error("[rss-fetch] saving the error failed", claim.id, error.message);
    return { ok: false, items: 0, queued: 0 };
  }
}

async function work(db: SupabaseClient): Promise<Response> {
  const startedAt = Date.now();
  const { data, error } = await db.rpc("claim_rss_feeds", { p_limit: MAX_FEEDS_PER_RUN });
  if (error) {
    console.error("[rss-fetch] claim failed:", error.message);
    return json({ success: false, error: "claim failed" }, 500);
  }
  const claims = (data ?? []) as Claim[];
  let next = 0;
  let failed = 0;
  let items = 0;
  let queued = 0;
  let skipped = 0;
  const worker = async () => {
    while (next < claims.length) {
      const claim = claims[next++];
      // Feeds not started stay claimed for 15 minutes and come first in a later run.
      if (Date.now() - startedAt >= START_MS) {
        skipped++;
        continue;
      }
      const r = await readOne(db, claim);
      if (!r.ok) failed++;
      items += r.items;
      queued += r.queued;
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  console.log(`[rss-fetch] feeds=${claims.length} failed=${failed} skipped=${skipped} items=${items} queued=${queued}`);
  return json({ success: true, feeds: claims.length, failed, skipped, items, queued });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return json({ error: "Bad request" }, 400);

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
      p_identifier: `user:${user.id}`, p_function_name: "rss-fetch", p_max_requests: 20, p_window_seconds: 60,
    });
    if (rate && !rate.allowed) return json({ error: "Too many requests. Wait a minute." }, 429);

    if (body.action === "add") return await add(db, user.id, body as Record<string, unknown>);
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error("[rss-fetch]", messageOf(e));
    return json({ error: "Something went wrong. Try again." }, 500);
  }
});
