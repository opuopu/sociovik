// Reads likes, comments, shares, views and follower counts from the networks.
// Called every hour by pg_cron + pg_net (public.invoke_sync_metrics) with the
// header x-cron-secret. Deployed with verify_jwt = false.
//
// Accounts are claimed one at a time (claim_metric_account), the longest waiting first,
// so accounts that do not fit in this run come first in the next one.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { constantTimeEqual } from "../_shared/publisher.ts";
import { getValidAccessToken, ReconnectRequiredError, type SocialAccountRow } from "../_shared/tokens.ts";
import { type Insights, readInsights } from "./insights.ts";
import { type Platform, PLATFORMS, type PostResult, ReadError, type Reader, readFollowers, readPosts, stopsAccount } from "./metrics.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";

// An edge function is stopped after 150 s. No account starts after 80 s and no request
// runs past 110 s, which leaves time to save.
const MAX_ACCOUNTS_PER_RUN = 60;
const POSTS_PER_ACCOUNT = 50; // also the most that YouTube takes in one request
const CONCURRENCY = 3;
const CLAIM_WINDOW_MS = 80_000;
const READ_DEADLINE_MS = 110_000;
const HOUR_MS = 3_600_000;
const INSIGHTS_EVERY_MS = 6 * HOUR_MS; // reach, audience and fans change slowly; they cost many requests
// "off" is a kill switch for the extra reads (ADR-033).
const insightsOn = () => Deno.env.get("SYNC_INSIGHTS") !== "off";

interface Claim {
  account_id: string;
  rate_limit_hits: number;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

/** 1 h, 2 h, 4 h ... up to 24 h, or longer when the network asks for it. */
function backoffMs(hits: number, waitMinutes: number): number {
  return Math.max(Math.min(24, 2 ** Math.min(hits, 5)) * HOUR_MS, waitMinutes * 60_000);
}

function must(what: string, error: { message: string } | null): void {
  if (error) throw new Error(`${what}: ${error.message}`);
}

async function savePosts(
  admin: SupabaseClient,
  account: SocialAccountRow,
  posts: { post_id: string; external_id: string }[],
  results: Map<string, PostResult>,
  now: string,
): Promise<number> {
  const good: Record<string, unknown>[] = [];
  const daily: Record<string, unknown>[] = [];
  const bad: Record<string, unknown>[] = [];
  for (const { post_id, external_id } of posts) {
    const result = results.get(external_id);
    if (!result) continue;
    const key = { post_id, user_id: account.user_id, platform: account.platform, attempted_at: now };
    if ("metrics" in result) {
      good.push({ ...key, ...result.metrics, synced_at: now, sync_error: null });
      daily.push({ post_id, day: now.slice(0, 10), ...result.metrics });
    } else {
      bad.push({ ...key, sync_error: result.error }); // the last known counts stay
    }
  }
  if (good.length) {
    must("post counts", (await admin.from("post_metrics").upsert(good, { onConflict: "post_id" })).error);
    must("post snapshot", (await admin.from("post_metrics_daily").upsert(daily, { onConflict: "post_id,day" })).error);
  }
  if (bad.length) must("post errors", (await admin.from("post_metrics").upsert(bad, { onConflict: "post_id" })).error);
  return good.length;
}

async function saveFollowers(admin: SupabaseClient, accountId: string, followers: number, now: string): Promise<void> {
  must(
    "follower snapshot",
    (await admin.from("account_metrics_daily")
      .upsert({ account_id: accountId, day: now.slice(0, 10), followers }, { onConflict: "account_id,day" })).error,
  );
  // The accounts screen shows the count kept on the account itself.
  must(
    "follower count",
    (await admin.from("social_accounts").update({ followers_count: followers, last_synced_at: now }).eq("id", accountId)).error,
  );
}

/** Exported for its test only. */
export async function saveInsights(
  admin: SupabaseClient,
  account: SocialAccountRow,
  ins: Insights,
  posts: { post_id: string; external_id: string }[],
  now: string,
): Promise<void> {
  const today = now.slice(0, 10);
  const days = new Map(ins.daily);
  if (ins.pageLikes !== null) days.set(today, { ...days.get(today) });
  const daily = [...days.entries()].map(([day, v]) => ({
    account_id: account.id, day, ...v, ...(day === today && ins.pageLikes !== null ? { page_likes: ins.pageLikes } : {}),
  }));
  if (daily.length) must("insight days", (await admin.from("account_insights_daily").upsert(daily, { onConflict: "account_id,day" })).error);

  const audience = ins.audience.map((a) => ({ account_id: account.id, kind: a.kind, name: a.name, value: a.value, unit: ins.audienceUnit, synced_at: now }));
  if (audience.length) {
    must("audience", (await admin.from("account_audience").upsert(audience, { onConflict: "account_id,kind,name" })).error);
    for (const kind of new Set(audience.map((a) => a.kind))) {
      must("old audience", (await admin.from("account_audience").delete().eq("account_id", account.id).eq("kind", kind).lt("synced_at", now)).error);
    }
  }
  const fans = ins.fans.map((f) => ({ account_id: account.id, role: f.role, fan_key: f.key, fan_name: f.name, interactions: f.count, synced_at: now }));
  if (fans.length) {
    must("fans", (await admin.from("account_fans").upsert(fans, { onConflict: "account_id,role,fan_key" })).error);
    for (const role of new Set(fans.map((f) => f.role))) {
      must("old fans", (await admin.from("account_fans").delete().eq("account_id", account.id).eq("role", role).lt("synced_at", now)).error);
    }
  }
  const byExternal = new Map(posts.map((p) => [p.external_id, p.post_id]));
  const postRows = [...ins.posts.entries()].flatMap(([external, v]) => {
    const post_id = byExternal.get(external);
    return post_id ? [{ post_id, user_id: account.user_id, platform: account.platform, reach: v.reach ?? null, video_plays: v.video_plays ?? null, synced_at: now }] : [];
  });
  if (postRows.length) must("post insights", (await admin.from("post_insights").upsert(postRows, { onConflict: "post_id" })).error);

  const gaps = [...ins.gaps.entries()].map(([metric, reason]) => ({ account_id: account.id, metric, reason, updated_at: now }));
  if (gaps.length) must("insight gaps", (await admin.from("account_insight_gaps").upsert(gaps, { onConflict: "account_id,metric" })).error);
  must("old gaps", (await admin.from("account_insight_gaps").delete().eq("account_id", account.id).lt("updated_at", now)).error);
}

async function insightsDue(admin: SupabaseClient, accountId: string): Promise<boolean> {
  const { data } = await admin.from("account_metrics").select("insights_synced_at").eq("account_id", accountId).maybeSingle();
  const last = Date.parse(String((data as { insights_synced_at?: string } | null)?.insights_synced_at ?? ""));
  return Number.isNaN(last) || Date.now() - last >= INSIGHTS_EVERY_MS;
}

async function syncAccount(
  admin: SupabaseClient,
  claim: Claim,
  deadline: number,
  paused: Set<Platform>,
): Promise<{ posts: number; ok: boolean }> {
  const { data, error: accountErr } = await admin.from("social_accounts").select("*").eq("id", claim.account_id).maybeSingle();
  must("account", accountErr);
  if (!data) return { posts: 0, ok: false };
  const account = data as SocialAccountRow;
  const platform = account.platform as Platform;

  const now = new Date().toISOString();
  const update: Record<string, unknown> = { sync_error: null, next_sync_at: null, rate_limit_hits: 0 };
  let stopped: ReadError | undefined;
  let saved = 0;

  try {
    const { token } = await getValidAccessToken(admin, account, { keepStatus: true });
    const reader: Reader = {
      token,
      ownerId: String((platform === "facebook" && account.page_id) || account.external_id || ""),
      deadline,
      refused: new Set(),
    };

    try {
      const followers = await readFollowers(platform, reader);
      Object.assign(update, { followers, synced_at: now });
      if (followers !== null) await saveFollowers(admin, account.id, followers, now);
    } catch (e) {
      if (!(e instanceof ReadError)) throw e;
      update.sync_error = e.kind;
      if (stopsAccount(e)) stopped = e;
    }

    if (!stopped) {
      const { data: rows, error } = await admin.rpc("metric_posts_for_account", { p_account_id: account.id, p_limit: POSTS_PER_ACCOUNT });
      must("posts", error);
      const posts = (rows ?? []) as { post_id: string; external_id: string }[];
      const ids = [...new Set(posts.map((p) => p.external_id))];
      const read = await readPosts(platform, reader, ids, () => paused.has(platform));
      stopped = read.stopped;
      saved = await savePosts(admin, account, posts, read.results, now);

      // Extra figures. Their own problems never fail the sync; only a limit or login problem stops the account.
      if (!stopped && insightsOn() && await insightsDue(admin, account.id)) {
        try {
          const ins = await readInsights(platform, reader, ids, String(account.scope ?? ""));
          await saveInsights(admin, account, ins, posts, now);
          update.insights_synced_at = now;
        } catch (e) {
          if (e instanceof ReadError && stopsAccount(e)) stopped = e;
          else console.error("[sync-metrics] insights", account.id, e instanceof Error ? e.message : "unknown error");
        }
      }
    }
  } catch (e) {
    if (e instanceof ReconnectRequiredError) stopped = new ReadError("auth");
    else {
      update.sync_error = "failed";
      console.error("[sync-metrics] account", account.id, e instanceof Error ? e.message : "unknown error");
    }
  }

  if (stopped) {
    update.sync_error = stopped.kind;
    if (stopped.kind === "app_limit" || stopped.kind === "account_limit") {
      update.rate_limit_hits = claim.rate_limit_hits + 1;
      update.next_sync_at = new Date(Date.now() + backoffMs(claim.rate_limit_hits, stopped.waitMinutes)).toISOString();
    } else if (stopped.kind === "auth") {
      update.next_sync_at = new Date(Date.now() + 6 * HOUR_MS).toISOString();
    }
    if (stopped.kind === "app_limit") {
      // Facebook and Instagram are called by one Meta app and share its limit.
      const shared: Platform[] = platform === "youtube" ? ["youtube"] : ["facebook", "instagram"];
      shared.forEach((p) => paused.add(p));
    }
    console.warn(`[sync-metrics] account ${account.id} (${platform}) stopped: ${stopped.kind}`);
  }
  must("account result", (await admin.from("account_metrics").update(update).eq("account_id", account.id)).error);
  return { posts: saved, ok: update.sync_error === null };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!CRON_SECRET) {
    console.error("[sync-metrics] CRON_SECRET is not configured");
    return json({ error: "Metrics sync not configured" }, 500);
  }
  if (!(await constantTimeEqual(req.headers.get("x-cron-secret") ?? "", CRON_SECRET))) {
    return json({ error: "Unauthorized" }, 401);
  }

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
  const startedAt = Date.now();
  const paused = new Set<Platform>();
  let claims = 0;
  let claimFailed = false;
  let accounts = 0;
  let accountsWithProblems = 0;
  let posts = 0;

  const claimNext = async (): Promise<Claim | null> => {
    const platforms = PLATFORMS.filter((p) => !paused.has(p));
    if (claimFailed || !platforms.length || claims >= MAX_ACCOUNTS_PER_RUN || Date.now() - startedAt >= CLAIM_WINDOW_MS) return null;
    claims++;
    const { data, error } = await admin.rpc("claim_metric_account", { p_platforms: platforms });
    if (error) {
      claimFailed = true;
      console.error("[sync-metrics] claim failed:", error.message);
      return null;
    }
    return ((data ?? []) as Claim[])[0] ?? null;
  };

  const work = async () => {
    for (let claim = await claimNext(); claim; claim = await claimNext()) {
      accounts++;
      try {
        const r = await syncAccount(admin, claim, startedAt + READ_DEADLINE_MS, paused);
        posts += r.posts;
        if (!r.ok) accountsWithProblems++;
      } catch (e) {
        accountsWithProblems++;
        console.error("[sync-metrics] account", claim.account_id, e instanceof Error ? e.message : "unknown error");
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, work));

  if (claimFailed && accounts === 0) return json({ success: false, error: "claim failed" }, 500);
  console.log(`[sync-metrics] accounts=${accounts} problems=${accountsWithProblems} posts=${posts}`);
  return json({ success: true, accounts, accountsWithProblems, posts });
});
