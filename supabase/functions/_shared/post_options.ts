// Post options of ADR-011: recurrence, first comment, alt text and video thumbnail.
// Pure functions only, so they can be tested without the network.

// ── Which platform takes what ────────────────────────────────

/** Platforms where a first comment is posted right after the post. */
export const FIRST_COMMENT_PLATFORMS = ["facebook", "instagram", "youtube", "linkedin"] as const;
/** Platforms whose API takes alt text for images. */
export const ALT_TEXT_PLATFORMS = ["facebook", "instagram", "twitter", "x", "linkedin", "pinterest", "bluesky", "tumblr"] as const;
/** Platforms whose API takes a custom video cover from a URL (Instagram reels, YouTube). */
export const THUMBNAIL_PLATFORMS = ["instagram", "youtube"] as const;

/** Longest comment each platform accepts. */
export const FIRST_COMMENT_LIMITS: Record<string, number> = {
  facebook: 8000,
  instagram: 2200,
  youtube: 10000,
  linkedin: 1250,
};

/** Longest alt text each platform accepts. Longer text is cut. */
const ALT_TEXT_LIMITS: Record<string, number> = {
  facebook: 1000,
  instagram: 1000,
  twitter: 1000,
  x: 1000,
  linkedin: 1000,
  pinterest: 500,
  bluesky: 2000,
  tumblr: 4096,
};

export function supportsFirstComment(platform: string): boolean {
  return (FIRST_COMMENT_PLATFORMS as readonly string[]).includes(platform);
}
export function supportsAltText(platform: string): boolean {
  return (ALT_TEXT_PLATFORMS as readonly string[]).includes(platform);
}
export function supportsVideoThumbnail(platform: string): boolean {
  return (THUMBNAIL_PLATFORMS as readonly string[]).includes(platform);
}

/** The first comment to post, or a reason why none is posted. */
export function firstCommentPlan(platform: string, text: unknown): { text: string } | { skip: string } | null {
  const t = typeof text === "string" ? text.trim() : "";
  if (!t) return null;
  if (!supportsFirstComment(platform)) return { skip: "This network does not take a first comment" };
  const limit = FIRST_COMMENT_LIMITS[platform];
  if (t.length > limit) return { skip: `The comment is longer than ${limit} characters` };
  return { text: t };
}

/** Alt text of the media file at `url`, matched by its place in media_urls. "" when there is none or the network ignores it. */
// deno-lint-ignore no-explicit-any
export function altTextFor(platform: string, post: Record<string, any>, url: string): string {
  if (!supportsAltText(platform)) return "";
  const urls: unknown[] = Array.isArray(post.media_urls) ? post.media_urls : [];
  const texts: unknown[] = Array.isArray(post.media_alt_texts) ? post.media_alt_texts : [];
  const i = urls.indexOf(url);
  const t = i >= 0 && typeof texts[i] === "string" ? (texts[i] as string).trim() : "";
  return t.slice(0, ALT_TEXT_LIMITS[platform]);
}

/** The custom video cover, or "" when there is none or the network ignores it. */
// deno-lint-ignore no-explicit-any
export function videoThumbnailFor(platform: string, post: Record<string, any>): string {
  if (!supportsVideoThumbnail(platform)) return "";
  const u = typeof post.video_thumbnail_url === "string" ? post.video_thumbnail_url.trim() : "";
  return u.startsWith("https://") ? u : "";
}

// ── Recurrence ───────────────────────────────────────────────

export interface RecurrenceRule {
  freq: "daily" | "weekly" | "monthly";
  interval: number;
  /** "YYYY-MM-DD" (that whole day in the time zone counts) or an ISO time. */
  until?: string;
  /** Number of posts in the series, the first one included. */
  count?: number;
  timezone?: string;
}

/** The rule, or null when it is missing or not valid (same rules as post_recurrence_valid in SQL). */
export function parseRecurrence(raw: unknown): RecurrenceRule | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  // deno-lint-ignore no-explicit-any
  const r = raw as Record<string, any>;
  if (!["daily", "weekly", "monthly"].includes(r.freq)) return null;
  if (!Number.isInteger(r.interval) || r.interval < 1 || r.interval > 99) return null;
  if (r.count !== undefined && (!Number.isInteger(r.count) || r.count < 2 || r.count > 1000)) return null;
  if (r.until !== undefined && (typeof r.until !== "string" || Number.isNaN(Date.parse(r.until)))) return null;
  return {
    freq: r.freq,
    interval: r.interval,
    ...(r.until !== undefined ? { until: r.until } : {}),
    ...(r.count !== undefined ? { count: r.count } : {}),
    ...(typeof r.timezone === "string" ? { timezone: r.timezone } : {}),
  };
}

interface WallTime {
  y: number;
  m: number; // 1-12
  d: number;
  h: number;
  mi: number;
  s: number;
}

function validZone(tz: string | undefined | null): string {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

function wallTime(ms: number, tz: string): WallTime {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour") % 24, mi: get("minute"), s: get("second") };
}

function offsetMs(ms: number, tz: string): number {
  const w = wallTime(ms, tz);
  return Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s) - Math.floor(ms / 1000) * 1000;
}

/** The instant of a wall-clock time in a zone. A time that a clock change skips moves forward. */
function fromWallTime(w: WallTime, tz: string): number {
  const naive = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s);
  const first = naive - offsetMs(naive, tz);
  return naive - offsetMs(first, tz);
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Occurrence number k (0 = the first post) of a series that starts at `anchor`, in wall-clock time of `tz`. */
export function occurrenceAt(rule: RecurrenceRule, anchor: Date, k: number, tz: string): Date {
  const zone = validZone(tz);
  const w = wallTime(anchor.getTime(), zone);
  let target: WallTime;
  if (rule.freq === "monthly") {
    const months = w.m - 1 + k * rule.interval;
    const y = w.y + Math.floor(months / 12);
    const m = (months % 12) + 1;
    // The 31st becomes the last day of a shorter month; the next month goes back to the 31st.
    target = { ...w, y, m, d: Math.min(w.d, daysInMonth(y, m)) };
  } else {
    const days = k * rule.interval * (rule.freq === "weekly" ? 7 : 1);
    const day = new Date(Date.UTC(w.y, w.m - 1, w.d + days));
    target = { ...w, y: day.getUTCFullYear(), m: day.getUTCMonth() + 1, d: day.getUTCDate() };
  }
  return new Date(fromWallTime(target, zone));
}

function afterUntil(rule: RecurrenceRule, at: Date, tz: string): boolean {
  if (!rule.until) return false;
  if (/^\d{4}-\d{2}-\d{2}$/.test(rule.until)) {
    const w = wallTime(at.getTime(), validZone(tz));
    const day = `${w.y}-${String(w.m).padStart(2, "0")}-${String(w.d).padStart(2, "0")}`;
    return day > rule.until;
  }
  return at.getTime() > Date.parse(rule.until);
}

/**
 * The next occurrence after occurrence `index` that is still ahead of `now`, or null when the series ends.
 * Occurrences that are already past (a late post) are skipped and count towards `count`.
 */
export function nextOccurrence(input: {
  rule: RecurrenceRule;
  anchor: Date;
  index: number;
  now?: Date;
  timezone?: string | null;
}): { index: number; at: Date } | null {
  const { rule, anchor, index } = input;
  const now = (input.now ?? new Date()).getTime();
  const tz = validZone(rule.timezone ?? input.timezone);
  for (let k = index + 1, tries = 0; tries < 5000; k++, tries++) {
    if (rule.count !== undefined && k >= rule.count) return null;
    const at = occurrenceAt(rule, anchor, k, tz);
    if (afterUntil(rule, at, tz)) return null;
    if (at.getTime() > now) return { index: k, at };
  }
  return null;
}

// ── Network options kept in publishing_posts.metadata (T-455) ──
// metadata.instagram = { userTags: [{ url, tags: [{ username, x, y }] }], location: { id, name } }
// metadata.facebook  = { place: { id, name } }
// metadata.linkedin  = { document: { url, title, name?, sizeBytes? } }

export interface IgUserTag {
  username: string;
  /** 0 = left edge, 1 = right edge. */
  x: number;
  /** 0 = top, 1 = bottom. */
  y: number;
}

/** Instagram takes up to 20 people tagged in one image. */
export const IG_MAX_USER_TAGS = 20;
export const LINKEDIN_DOCUMENT_MAX_BYTES = 100 * 1024 * 1024;
const IG_USERNAME = /^[A-Za-z0-9._]{1,30}$/;
const META_ID = /^\d{1,30}$/;

// deno-lint-ignore no-explicit-any
function metaOf(post: Record<string, any>, network: string): Record<string, any> {
  const m = post.metadata;
  const n = m && typeof m === "object" && !Array.isArray(m) ? m[network] : null;
  return n && typeof n === "object" && !Array.isArray(n) ? n : {};
}

const unit = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1 ? Math.round(v * 1000) / 1000 : null;

/** People tagged in the image at `url`. Entries that are not valid are left out. */
// deno-lint-ignore no-explicit-any
export function instagramUserTags(post: Record<string, any>, url: string): IgUserTag[] {
  const list = metaOf(post, "instagram").userTags;
  if (!Array.isArray(list)) return [];
  // deno-lint-ignore no-explicit-any
  const entry = list.find((e: any) => e && e.url === url);
  if (!entry || !Array.isArray(entry.tags)) return [];
  const out: IgUserTag[] = [];
  for (const t of entry.tags) {
    const username = typeof t?.username === "string" ? t.username.trim().replace(/^@+/, "") : "";
    const x = unit(t?.x);
    const y = unit(t?.y);
    if (!IG_USERNAME.test(username) || x === null || y === null) continue;
    if (out.some((o) => o.username.toLowerCase() === username.toLowerCase())) continue;
    out.push({ username, x, y });
    if (out.length >= IG_MAX_USER_TAGS) break;
  }
  return out;
}

// deno-lint-ignore no-explicit-any
function placeId(value: any): string {
  const id = typeof value?.id === "string" ? value.id.trim() : typeof value?.id === "number" ? String(value.id) : "";
  return META_ID.test(id) ? id : "";
}

/** Facebook Page id of the place to tag on Instagram, or "". */
// deno-lint-ignore no-explicit-any
export function instagramLocationId(post: Record<string, any>): string {
  return placeId(metaOf(post, "instagram").location);
}

/** Facebook Page id of the place to tag on a Facebook Page post, or "". */
// deno-lint-ignore no-explicit-any
export function facebookPlaceId(post: Record<string, any>): string {
  return placeId(metaOf(post, "facebook").place);
}

/** The PDF to post as a LinkedIn document, or null. */
// deno-lint-ignore no-explicit-any
export function linkedInDocument(post: Record<string, any>): { url: string; title: string } | null {
  const d = metaOf(post, "linkedin").document;
  const url = typeof d?.url === "string" ? d.url.trim() : "";
  if (!url.startsWith("https://")) return null;
  const title = (typeof d?.title === "string" ? d.title.trim() : "") || "Document";
  return { url, title: title.slice(0, 400) };
}

export interface PlaceResult {
  id: string;
  name: string;
  /** City and country, for telling places with the same name apart. */
  where: string;
}

/** Pages search results that are real places (they have a location). At most 10. */
// deno-lint-ignore no-explicit-any
export function placesFromSearch(body: any): PlaceResult[] {
  const rows: unknown[] = Array.isArray(body?.data) ? body.data : [];
  const out: PlaceResult[] = [];
  for (const r of rows) {
    // deno-lint-ignore no-explicit-any
    const row = r as Record<string, any>;
    const id = placeId(row);
    const name = typeof row?.name === "string" ? row.name.trim().slice(0, 200) : "";
    const loc = row?.location;
    if (!id || !name || !loc || typeof loc !== "object") continue;
    const where = [loc.street, loc.city, loc.country].filter((v) => typeof v === "string" && v.trim()).join(", ").slice(0, 200);
    out.push({ id, name, where });
    if (out.length >= 10) break;
  }
  return out;
}
