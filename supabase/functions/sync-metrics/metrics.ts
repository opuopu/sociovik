// Reads public counts from Facebook, Instagram and YouTube with the permissions the app
// already asks for. A count the network did not return is null, never 0.
//
// Facebook   https://developers.facebook.com/docs/graph-api/reference/page-post/
// Instagram  https://developers.facebook.com/docs/instagram-platform/reference/instagram-media/
// YouTube    https://developers.google.com/youtube/v3/docs/videos
import { META_GRAPH_URL } from "../_shared/tokens.ts";

export const PLATFORMS = ["facebook", "instagram", "youtube"] as const;
export type Platform = (typeof PLATFORMS)[number];

export interface Metrics {
  likes: number | null;
  comments: number | null;
  shares: number | null;
  views: number | null;
}
type Metric = keyof Metrics;
const noMetrics = (): Metrics => ({ likes: null, comments: null, shares: null, views: null });

/**
 * app_limit: the whole app must stop calling this network. account_limit: only this account.
 * missing: the post is gone or not visible. field: the network does not know or allow a field.
 */
export type ErrorKind = "app_limit" | "account_limit" | "auth" | "permission" | "missing" | "field" | "temporary";

export class ReadError extends Error {
  constructor(readonly kind: ErrorKind, readonly waitMinutes = 0) {
    super(kind); // Never the network's text or the URL: they can hold private data.
    this.name = "ReadError";
  }
}

// deno-lint-ignore no-explicit-any
type Json = Record<string, any>;

export interface Reader {
  token: string;
  /** Facebook Page id or Instagram account id. Not used for YouTube. */
  ownerId: string;
  /** Time after which no request may start. */
  deadline: number;
  /** Set when the network says that the limit is nearly used up. */
  nearLimit?: ReadError;
  /** Fields refused for this account because of permissions, so they are not asked for again. */
  refused: Set<string>;
}

/** A whole number >= 0 from a number or a digit string; anything else is null. */
export function count(v: unknown): number | null {
  const n = typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v;
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null;
}

// ── Errors and limits ────────────────────────────────────────

export function metaErrorKind(status: number, body: Json): ErrorKind {
  const code = Number(body?.error?.code);
  if (code === 4) return "app_limit";
  if ([17, 32, 613, 80001, 80002].includes(code) || status === 429) return "account_limit";
  if (code === 190 || code === 102 || status === 401) return "auth";
  if (code === 10 || (code >= 200 && code <= 299)) return "permission";
  if (code === 803 || (code === 100 && Number(body?.error?.error_subcode) === 33)) return "missing";
  if (code === 100) return "field";
  if (status === 404) return "missing";
  return "temporary";
}

export function googleErrorKind(status: number, body: Json): ErrorKind {
  const reason = String(body?.error?.errors?.[0]?.reason ?? "");
  if (["quotaExceeded", "dailyLimitExceeded"].includes(reason)) return "app_limit";
  if (status === 429 || ["rateLimitExceeded", "userRateLimitExceeded"].includes(reason)) return "account_limit";
  if (status === 401) return "auth";
  if (status === 403) return "permission";
  if (status === 404) return "missing";
  return "temporary";
}

const NEAR_LIMIT_PERCENT = 90;

/** Meta reports usage in percent. Null while there is room. */
export function metaUsage(headers: Headers): ReadError | null {
  const parse = (name: string): Json => {
    try {
      return JSON.parse(headers.get(name) ?? "{}") ?? {};
    } catch {
      return {};
    }
  };
  const full = (u: Json) => [u?.call_count, u?.total_time, u?.total_cputime].some((n) => Number(n) >= NEAR_LIMIT_PERCENT);
  if (full(parse("x-app-usage"))) return new ReadError("app_limit");
  const entries = Object.values(parse("x-business-use-case-usage")).flat() as Json[];
  const wait = Math.max(0, ...entries.map((u) => Number(u?.estimated_time_to_regain_access) || 0));
  return wait > 0 || entries.some(full) ? new ReadError("account_limit", wait) : null;
}

export async function get(r: Reader, url: string, network: "meta" | "google"): Promise<Json> {
  const left = r.deadline - Date.now();
  if (left <= 0) throw new ReadError("temporary");
  let res: Response;
  let body: Json;
  try {
    res = await fetch(url, {
      headers: { Authorization: `Bearer ${r.token}` },
      signal: AbortSignal.timeout(Math.min(10_000, left)),
    });
    body = (await res.json().catch(() => null)) ?? {};
  } catch {
    throw new ReadError("temporary");
  }
  const usage = network === "meta" ? metaUsage(res.headers) : null;
  if (!res.ok || body.error) {
    const kind = network === "meta" ? metaErrorKind(res.status, body) : googleErrorKind(res.status, body);
    throw new ReadError(kind, usage?.waitMinutes ?? 0);
  }
  if (usage) r.nearLimit = usage;
  return body;
}

// ── Facebook and Instagram ───────────────────────────────────

type Part = { field: string; pick: (d: Json) => unknown };
type Parts = Partial<Record<Metric, Part>>;

// limit(0): only totals are read, never who liked or what was written.
const COMMENTS: Part = {
  field: "comments.filter(stream).limit(0).summary(total_count)",
  pick: (d) => d.comments?.summary?.total_count,
};
const FACEBOOK_POST: Parts = {
  likes: { field: "reactions.limit(0).summary(total_count)", pick: (d) => d.reactions?.summary?.total_count },
  comments: COMMENTS,
  // When Facebook leaves this out the number is not known, so it stays null.
  shares: { field: "shares", pick: (d) => d.shares?.count },
};
// Video posts are stored with the video id. That object has no share count, and views need read_insights.
const FACEBOOK_VIDEO: Parts = {
  likes: { field: "likes.limit(0).summary(total_count)", pick: (d) => d.likes?.summary?.total_count },
  comments: COMMENTS,
};
const INSTAGRAM: Parts = {
  likes: { field: "like_count", pick: (d) => d.like_count },
  comments: { field: "comments_count", pick: (d) => d.comments_count },
  shares: { field: "shares_count", pick: (d) => d.shares_count },
};

const isRefusal = (e: unknown): e is ReadError =>
  e instanceof ReadError && (e.kind === "permission" || e.kind === "field");

/** Reads all parts in one request. If that is refused, each is tried alone so the others still count. */
async function readParts(r: Reader, id: string, parts: Parts, always: string): Promise<{ metrics: Metrics; data: Json }> {
  const wanted = (Object.entries(parts) as [Metric, Part][]).filter(([, p]) => !r.refused.has(p.field));
  const metrics = noMetrics();
  const read = async (list: [Metric, Part][]): Promise<Json> => {
    const fields = [always, ...list.map(([, p]) => p.field)].join(",");
    const data = await get(r, `${META_GRAPH_URL}/${id}?fields=${encodeURIComponent(fields)}`, "meta");
    for (const [name, p] of list) metrics[name] = count(p.pick(data));
    return data;
  };

  try {
    return { metrics, data: await read(wanted) };
  } catch (e) {
    if (!isRefusal(e) || wanted.length < 2) throw e;
    let answered = false;
    let data: Json = {};
    const refused: string[] = [];
    for (const part of wanted) {
      try {
        data = { ...data, ...(await read([part])) };
        answered = true;
      } catch (one) {
        if (!isRefusal(one)) throw one;
        if (one.kind === "permission") refused.push(part[1].field);
      }
    }
    // When everything is refused the post itself is the problem, so nothing is learned from it.
    if (!answered) throw e;
    refused.forEach((f) => r.refused.add(f));
    return { metrics, data };
  }
}

async function readFacebookPost(r: Reader, id: string): Promise<Metrics> {
  if (!/^\d+(_\d+)?$/.test(id)) throw new ReadError("missing");
  return (await readParts(r, id, id.includes("_") ? FACEBOOK_POST : FACEBOOK_VIDEO, "id")).metrics;
}

const INSTAGRAM_VIEWS = "total_views_count";

async function readInstagramPost(r: Reader, id: string): Promise<Metrics> {
  if (!/^\d+$/.test(id)) throw new ReadError("missing");
  const { metrics, data } = await readParts(r, id, INSTAGRAM, "media_type");
  // Views exist for single videos only. A problem here must not lose the other counts.
  if (data.media_type === "VIDEO" && !r.nearLimit && !r.refused.has(INSTAGRAM_VIEWS)) {
    try {
      metrics.views = count((await get(r, `${META_GRAPH_URL}/${id}?fields=${INSTAGRAM_VIEWS}`, "meta"))[INSTAGRAM_VIEWS]);
    } catch (e) {
      if (!isRefusal(e)) throw e;
      r.refused.add(INSTAGRAM_VIEWS);
    }
  }
  return metrics;
}

// ── YouTube ──────────────────────────────────────────────────

const YOUTUBE_URL = "https://www.googleapis.com/youtube/v3";

/** One request for up to 50 videos. Videos that are gone are not in the result. */
async function readYouTubeVideos(r: Reader, ids: string[]): Promise<Map<string, Metrics>> {
  const out = new Map<string, Metrics>();
  const valid = ids.filter((id) => /^[\w-]{6,20}$/.test(id));
  if (valid.length === 0) return out;
  const data = await get(r, `${YOUTUBE_URL}/videos?part=statistics&id=${valid.join(",")}`, "google");
  for (const item of Array.isArray(data.items) ? data.items : []) {
    const s = item?.statistics ?? {};
    // YouTube has no share count here.
    out.set(String(item?.id), { likes: count(s.likeCount), comments: count(s.commentCount), shares: null, views: count(s.viewCount) });
  }
  return out;
}

// ── Used by the function ─────────────────────────────────────

export async function readFollowers(platform: Platform, r: Reader): Promise<number | null> {
  if (platform === "youtube") {
    const data = await get(r, `${YOUTUBE_URL}/channels?part=statistics&mine=true`, "google");
    return count(data.items?.[0]?.statistics?.subscriberCount);
  }
  if (!/^\d+$/.test(r.ownerId)) throw new ReadError("missing");
  return count((await get(r, `${META_GRAPH_URL}/${r.ownerId}?fields=followers_count`, "meta")).followers_count);
}

export type PostResult = { metrics: Metrics } | { error: ErrorKind };

/** Problems that make every further request for the account useless. */
export const stopsAccount = (e: ReadError): boolean => ["app_limit", "account_limit", "auth"].includes(e.kind);

const MAX_FAILURES_IN_A_ROW = 3;

/**
 * Reads the posts of one account (at most 50). Posts that were not reached are left out of
 * `results`. `stopped` says why the account was cut short, if it was.
 */
export async function readPosts(
  platform: Platform,
  r: Reader,
  externalIds: string[],
  isPaused: () => boolean = () => false,
): Promise<{ results: Map<string, PostResult>; stopped?: ReadError }> {
  const results = new Map<string, PostResult>();
  if (r.nearLimit) return { results, stopped: r.nearLimit };
  const asReadError = (e: unknown) => e instanceof ReadError ? e : new ReadError("temporary");

  if (platform === "youtube") {
    try {
      const found = await readYouTubeVideos(r, externalIds);
      for (const id of externalIds) {
        const metrics = found.get(id);
        results.set(id, metrics ? { metrics } : { error: "missing" });
      }
      return { results };
    } catch (e) {
      return { results, stopped: asReadError(e) };
    }
  }

  let failures = 0;
  for (const id of externalIds) {
    if (r.nearLimit || isPaused() || Date.now() >= r.deadline) break;
    try {
      results.set(id, { metrics: await (platform === "facebook" ? readFacebookPost(r, id) : readInstagramPost(r, id)) });
      failures = 0;
    } catch (e) {
      const err = asReadError(e);
      if (stopsAccount(err)) return { results, stopped: err };
      if (Date.now() >= r.deadline) break; // cut off by the clock, not by the network
      results.set(id, { error: err.kind });
      if (err.kind !== "missing" && ++failures >= MAX_FAILURES_IN_A_ROW) return { results, stopped: err };
    }
  }
  return { results, stopped: r.nearLimit };
}
