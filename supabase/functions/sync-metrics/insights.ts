// Reads reach, impressions, page views, page likes, video plays, audience countries and cities,
// most active fans and reach per post (ADR-033). Each figure is asked for alone: a refused
// permission, a retired metric or a too small account loses that one figure only, and the reason
// is kept in `gaps` so the page can say why it is empty. A figure not given is absent, never 0.
//
// Facebook   https://developers.facebook.com/docs/graph-api/reference/page/insights/
// Instagram  https://developers.facebook.com/docs/instagram-platform/reference/instagram-user/insights/
// YouTube    https://developers.google.com/youtube/analytics/reference/reports/query
import { META_GRAPH_URL } from "../_shared/tokens.ts";
import { count, get, type Platform, ReadError, type Reader, stopsAccount } from "./metrics.ts";

// deno-lint-ignore no-explicit-any
type Json = Record<string, any>;

export const GAP_REASONS = ["permission", "scope", "not_offered", "unavailable", "too_small"] as const;
export type GapReason = (typeof GAP_REASONS)[number];

export type DailyField = "reach" | "impressions" | "page_views" | "video_plays";
export interface DailyRow {
  reach?: number;
  impressions?: number;
  page_views?: number;
  video_plays?: number;
}
export interface AudienceRow { kind: "country" | "city"; name: string; value: number }
export type FanRole = "liker" | "commenter" | "sharer";
export interface FanRow { role: FanRole; key: string; name: string; count: number }
export interface PostInsight { reach?: number; video_plays?: number }

export interface Insights {
  daily: Map<string, DailyRow>;
  /** Lifetime page likes (Facebook only). */
  pageLikes: number | null;
  audience: AudienceRow[];
  /** What the audience numbers mean: people (followers) or views. */
  audienceUnit: "followers" | "views";
  fans: FanRow[];
  posts: Map<string, PostInsight>;
  /** Metric name -> why it is missing. */
  gaps: Map<string, GapReason>;
}

export const emptyInsights = (): Insights => ({
  daily: new Map(), pageLikes: null, audience: [], audienceUnit: "followers", fans: [], posts: new Map(), gaps: new Map(),
});

export const INSIGHT_DAYS = 30;
const POSTS_FOR_INSIGHTS = 15;
const TOP = 20;
const DAY_S = 86_400;

const day = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);

function reasonOf(e: ReadError): GapReason | null {
  if (e.kind === "permission") return "permission";
  if (e.kind === "field") return "unavailable";
  if (e.kind === "missing") return "unavailable";
  return null; // temporary: nothing is learned, so no gap is recorded
}

/** Runs one read. A refusal becomes a gap; a limit or login problem stops the account and is thrown. */
async function attempt<T>(out: Insights, metric: string, read: () => Promise<T>): Promise<T | undefined> {
  try {
    return await read();
  } catch (e) {
    if (!(e instanceof ReadError)) throw e;
    if (stopsAccount(e)) throw e;
    const reason = reasonOf(e);
    if (reason) out.gaps.set(metric, reason);
    return undefined;
  }
}

const put = (out: Insights, d: string, field: DailyField, v: number | null) => {
  if (v === null) return;
  out.daily.set(d, { ...out.daily.get(d), [field]: v });
};

/** First metric name that the network accepts. The next name is tried only when one was retired or refused. */
async function firstMetric(r: Reader, base: string, names: string[], query: string): Promise<{ name: string; data: Json }> {
  let last: ReadError = new ReadError("field");
  for (const name of names) {
    try {
      return { name, data: await get(r, `${base}?metric=${name}&${query}`, "meta") };
    } catch (e) {
      if (!(e instanceof ReadError) || (e.kind !== "field" && e.kind !== "permission")) throw e;
      last = e;
    }
  }
  throw last;
}

function series(data: Json): { d: string; v: number | null }[] {
  const values = data?.data?.[0]?.values;
  if (!Array.isArray(values)) return [];
  return values.map((x: Json) => {
    // Facebook stamps a day with its end; the day itself is the one before.
    const end = Date.parse(String(x?.end_time ?? ""));
    return { d: Number.isNaN(end) ? "" : day(end / 1000 - DAY_S), v: count(x?.value) };
  }).filter((p) => p.d);
}

function topMap(value: unknown): { name: string; value: number }[] {
  if (!value || typeof value !== "object") return [];
  return Object.entries(value as Json)
    .map(([name, v]) => ({ name: name.slice(0, 80), value: count(v) }))
    .filter((x): x is { name: string; value: number } => x.value !== null && x.value > 0)
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
    .slice(0, TOP);
}

function addFans(counts: Map<string, { name: string; n: number }>, key: unknown, name: unknown) {
  const k = String(key ?? "");
  if (!k) return;
  const row = counts.get(k) ?? { name: String(name ?? "").slice(0, 80) || "Unnamed", n: 0 };
  row.n += 1;
  counts.set(k, row);
}

function fanRows(role: FanRole, counts: Map<string, { name: string; n: number }>): FanRow[] {
  return [...counts.entries()]
    .map(([key, v]) => ({ role, key, name: v.name, count: v.n }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
    .slice(0, TOP);
}

// ── Facebook ─────────────────────────────────────────────────

// Meta retires insight names often, so each figure lists the current name first and older ones after it.
const FB_DAILY: Record<DailyField, string[]> = {
  reach: ["page_total_media_view_unique", "page_impressions_unique"],
  impressions: ["page_media_view", "page_impressions"],
  page_views: ["page_views_total"],
  video_plays: ["page_video_views"],
};
const FB_POST_REACH = ["post_total_media_view_unique", "post_impressions_unique"];
const FB_POST_PLAYS = ["post_video_views", "post_media_view"];

export async function readFacebookInsights(r: Reader, externalIds: string[], now = Math.floor(Date.now() / 1000)): Promise<Insights> {
  const out = emptyInsights();
  const page = `${META_GRAPH_URL}/${r.ownerId}`;
  const since = now - INSIGHT_DAYS * DAY_S;

  for (const field of Object.keys(FB_DAILY) as DailyField[]) {
    await attempt(out, field, async () => {
      const { data } = await firstMetric(r, `${page}/insights`, FB_DAILY[field], `period=day&since=${since}&until=${now}`);
      for (const p of series(data)) put(out, p.d, field, p.v);
    });
  }

  await attempt(out, "page_likes", async () => {
    out.pageLikes = count((await get(r, `${page}?fields=fan_count`, "meta")).fan_count);
  });

  const audience = async (metric: "page_fans_country" | "page_fans_city", kind: "country" | "city") => {
    await attempt(out, `audience_${kind}`, async () => {
      const data = await get(r, `${page}/insights?metric=${metric}&period=lifetime`, "meta");
      const values = data?.data?.[0]?.values;
      const rows = topMap(Array.isArray(values) ? values[values.length - 1]?.value : null);
      if (!rows.length) throw new ReadError("field");
      for (const x of rows) out.audience.push({ kind, name: x.name, value: x.value });
    });
  };
  await audience("page_fans_country", "country");
  await audience("page_fans_city", "city");

  const ids = externalIds.filter((id) => /^\d+_\d+$/.test(id)).slice(0, POSTS_FOR_INSIGHTS);
  const commenters = new Map<string, { name: string; n: number }>();
  const likers = new Map<string, { name: string; n: number }>();
  let commentsOk = false;
  let likesOk = false;
  for (const id of ids) {
    if (r.nearLimit || Date.now() >= r.deadline) break;
    const one: PostInsight = {};
    await attempt(out, "post_reach", async () => {
      one.reach = count((await firstMetric(r, `${META_GRAPH_URL}/${id}/insights`, FB_POST_REACH, "")).data?.data?.[0]?.values?.[0]?.value) ?? undefined;
    });
    await attempt(out, "post_video_plays", async () => {
      one.video_plays = count((await firstMetric(r, `${META_GRAPH_URL}/${id}/insights`, FB_POST_PLAYS, "")).data?.data?.[0]?.values?.[0]?.value) ?? undefined;
    });
    if (one.reach !== undefined || one.video_plays !== undefined) out.posts.set(id, one);

    await attempt(out, "commenters", async () => {
      const data = await get(r, `${META_GRAPH_URL}/${id}/comments?fields=from{id,name}&limit=100&filter=stream`, "meta");
      for (const c of Array.isArray(data.data) ? data.data : []) addFans(commenters, c?.from?.id, c?.from?.name);
      commentsOk = true;
    });
    await attempt(out, "likers", async () => {
      const data = await get(r, `${META_GRAPH_URL}/${id}/reactions?fields=id,name&limit=100`, "meta");
      for (const c of Array.isArray(data.data) ? data.data : []) addFans(likers, c?.id, c?.name);
      likesOk = true;
    });
  }
  if (commentsOk) out.gaps.delete("commenters");
  if (likesOk) out.gaps.delete("likers");
  out.fans.push(...fanRows("commenter", commenters), ...fanRows("liker", likers));
  out.gaps.set("sharers", "not_offered"); // Facebook no longer lists who shared a post.
  return out;
}

// ── Instagram ────────────────────────────────────────────────

export async function readInstagramInsights(r: Reader, externalIds: string[], now = Math.floor(Date.now() / 1000)): Promise<Insights> {
  const out = emptyInsights();
  const user = `${META_GRAPH_URL}/${r.ownerId}/insights`;
  const since = now - INSIGHT_DAYS * DAY_S;
  const yesterday = Math.floor(now / DAY_S) * DAY_S - DAY_S;

  await attempt(out, "reach", async () => {
    const data = await get(r, `${user}?metric=reach&period=day&metric_type=time_series&since=${since}&until=${now}`, "meta");
    // Instagram stamps a day with its start.
    for (const x of Array.isArray(data?.data?.[0]?.values) ? data.data[0].values : []) {
      const t = Date.parse(String(x?.end_time ?? ""));
      if (!Number.isNaN(t)) put(out, day(t / 1000 - DAY_S), "reach", count(x?.value));
    }
  });

  // These two come as one total for a period; yesterday is stored on its own day.
  for (const [metric, field] of [["views", "impressions"], ["profile_views", "page_views"]] as const) {
    await attempt(out, field, async () => {
      const data = await get(r, `${user}?metric=${metric}&period=day&metric_type=total_value&since=${yesterday}&until=${yesterday + DAY_S}`, "meta");
      put(out, day(yesterday), field, count(data?.data?.[0]?.total_value?.value));
    });
  }

  for (const kind of ["country", "city"] as const) {
    await attempt(out, `audience_${kind}`, async () => {
      const data = await get(r, `${user}?metric=follower_demographics&period=lifetime&metric_type=total_value&breakdown=${kind}`, "meta");
      const results = data?.data?.[0]?.total_value?.breakdowns?.[0]?.results;
      const rows = (Array.isArray(results) ? results : [])
        .map((x: Json) => ({ name: String(x?.dimension_values?.[0] ?? "").slice(0, 80), value: count(x?.value) }))
        .filter((x: { name: string; value: number | null }) => x.name && x.value !== null && x.value > 0)
        .sort((a: { value: number | null }, b: { value: number | null }) => (b.value ?? 0) - (a.value ?? 0))
        .slice(0, TOP);
      // Instagram only gives demographics to accounts with at least 100 followers.
      if (!rows.length) {
        out.gaps.set(`audience_${kind}`, "too_small");
        return;
      }
      for (const x of rows) out.audience.push({ kind, name: x.name, value: x.value as number });
    });
  }

  const commenters = new Map<string, { name: string; n: number }>();
  let commentsOk = false;
  for (const id of externalIds.filter((x) => /^\d+$/.test(x)).slice(0, POSTS_FOR_INSIGHTS)) {
    if (r.nearLimit || Date.now() >= r.deadline) break;
    await attempt(out, "post_reach", async () => {
      const data = await get(r, `${META_GRAPH_URL}/${id}/insights?metric=reach`, "meta");
      const v = count(data?.data?.[0]?.values?.[0]?.value);
      if (v !== null) out.posts.set(id, { reach: v });
    });
    await attempt(out, "commenters", async () => {
      const data = await get(r, `${META_GRAPH_URL}/${id}/comments?fields=username&limit=100`, "meta");
      for (const c of Array.isArray(data.data) ? data.data : []) addFans(commenters, c?.username, c?.username);
      commentsOk = true;
    });
  }
  if (commentsOk) out.gaps.delete("commenters");
  out.fans.push(...fanRows("commenter", commenters));
  out.gaps.set("likers", "not_offered"); // Instagram does not list who liked a post.
  out.gaps.set("sharers", "not_offered");
  return out;
}

// ── YouTube ──────────────────────────────────────────────────

const YT_ANALYTICS = "https://youtubeanalytics.googleapis.com/v2/reports";
const YT_SCOPE = "yt-analytics.readonly";

/** Views per day and per country and city. Skipped, with a reason, when the token lacks the Analytics scope. */
export async function readYouTubeInsights(r: Reader, grantedScope: string, today = new Date()): Promise<Insights> {
  const out = emptyInsights();
  out.audienceUnit = "views";
  for (const m of ["likers", "commenters", "sharers"]) out.gaps.set(m, "not_offered");
  if (!grantedScope.split(/[\s,]+/).some((s) => s.endsWith(YT_SCOPE))) {
    for (const m of ["video_plays", "audience_country", "audience_city"]) out.gaps.set(m, "scope");
    return out;
  }
  const end = today.toISOString().slice(0, 10);
  const start = new Date(today.getTime() - INSIGHT_DAYS * DAY_S * 1000).toISOString().slice(0, 10);
  const base = `${YT_ANALYTICS}?ids=channel==MINE&startDate=${start}&endDate=${end}&metrics=views`;

  await attempt(out, "video_plays", async () => {
    const data = await get(r, `${base}&dimensions=day&sort=day`, "google");
    for (const row of Array.isArray(data.rows) ? data.rows : []) put(out, String(row[0]), "video_plays", count(row[1]));
  });
  for (const kind of ["country", "city"] as const) {
    await attempt(out, `audience_${kind}`, async () => {
      const data = await get(r, `${base}&dimensions=${kind}&sort=-views&maxResults=${TOP}`, "google");
      for (const row of Array.isArray(data.rows) ? data.rows : []) {
        const v = count(row[1]);
        if (v !== null && v > 0) out.audience.push({ kind, name: String(row[0]).slice(0, 80), value: v });
      }
    });
  }
  return out;
}

export async function readInsights(
  platform: Platform, r: Reader, externalIds: string[], grantedScope: string,
): Promise<Insights> {
  if (platform === "facebook") return await readFacebookInsights(r, externalIds);
  if (platform === "instagram") return await readInstagramInsights(r, externalIds);
  return await readYouTubeInsights(r, grantedScope);
}
