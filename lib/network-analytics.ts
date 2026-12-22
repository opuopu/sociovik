// Figures for the per-network analytics page. Pure functions over rows the database already filtered by rights.
// A figure the network did not give is null, never 0.

import {
  extractHashtags, parseDateInput, toDateInput, type DateWindow, type PostMetricsRow, type PostRow,
} from '@/lib/real-analytics';

export const NETWORKS = ['facebook', 'instagram', 'youtube'] as const;
export type NetworkId = (typeof NETWORKS)[number];
export const isNetwork = (v: string): v is NetworkId => (NETWORKS as readonly string[]).includes(v);

export type NetworkRange = 'last_7' | 'last_30' | 'last_90' | 'custom';
export const NETWORK_RANGES: { id: NetworkRange; label: string }[] = [
  { id: 'last_7', label: 'Last 7 days' },
  { id: 'last_30', label: 'Last 30 days' },
  { id: 'last_90', label: 'Last 90 days' },
  { id: 'custom', label: 'Custom' },
];

export const MAX_DAYS = 400;
const DAY_MS = 86_400_000;

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

export function resolveNetworkWindow(range: NetworkRange, customStart = '', customEnd = '', now: Date = new Date()): DateWindow {
  const today = startOfDay(now);
  const preset = { last_7: 7, last_30: 30, last_90: 90 }[range as 'last_7'];
  if (preset) return { start: addDays(today, -(preset - 1)), end: endOfDay(today) };
  const s = parseDateInput(customStart) ?? addDays(today, -29);
  const e = parseDateInput(customEnd) ?? today;
  const [a, b] = s.getTime() <= e.getTime() ? [s, e] : [e, s];
  const start = b.getTime() - a.getTime() > (MAX_DAYS - 1) * DAY_MS ? addDays(b, -(MAX_DAYS - 1)) : a;
  return { start: startOfDay(start), end: endOfDay(b) };
}

export function dayCount(w: DateWindow): number {
  return Math.round((startOfDay(w.end).getTime() - startOfDay(w.start).getTime()) / DAY_MS) + 1;
}

/** The period of the same length that ends the day before this one starts. */
export function previousWindow(w: DateWindow): DateWindow {
  const n = dayCount(w);
  return { start: addDays(startOfDay(w.start), -n), end: endOfDay(addDays(startOfDay(w.start), -1)) };
}

/** Change in percent. Null when either side is unknown or there was nothing before to compare with. */
export function pctChange(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

/** What a KPI card shows as its change. One rule for every card. */
export type ChangeLabel = { kind: 'percent'; pct: number } | { kind: 'new' } | { kind: 'none' };
export function changeLabel(current: number | null, previous: number | null): ChangeLabel {
  const cur = current ?? 0;
  if (previous === null || previous === 0) return cur > 0 ? { kind: 'new' } : { kind: 'none' };
  if (current === null) return { kind: 'none' };
  return { kind: 'percent', pct: Math.round(((current - previous) / previous) * 1000) / 10 };
}

// ── Sections ─────────────────────────────────────────────────

export const SECTIONS = [
  { id: 'profile', label: 'Profile KPIs' },
  { id: 'growth', label: 'Audience growth' },
  { id: 'views', label: 'Views trend' },
  { id: 'geo', label: 'Top countries and cities' },
  { id: 'fans', label: 'Most active likers, commenters and sharers' },
  { id: 'post_kpis', label: 'Post KPIs' },
  { id: 'publishing', label: 'Publishing trend by post type' },
  { id: 'by_type', label: 'Median views and engagement by type' },
  { id: 'engagement', label: 'Engagement trend' },
  { id: 'table', label: 'Post performance' },
  { id: 'hashtags', label: 'Popular hashtags' },
] as const;
export type SectionId = (typeof SECTIONS)[number]['id'];

export const sectionIds = (): string[] => SECTIONS.map((s) => s.id);

/** Keeps only known section ids, so an old saved list cannot hide anything unknown. */
export function cleanHidden(hidden: unknown): string[] {
  const known = new Set(sectionIds());
  return Array.isArray(hidden) ? hidden.filter((h): h is string => typeof h === 'string' && known.has(h)) : [];
}

export function toggleHidden(hidden: string[], id: string): string[] {
  return hidden.includes(id) ? hidden.filter((h) => h !== id) : [...hidden, id];
}

// ── Followers ────────────────────────────────────────────────

export interface FollowerPoint { day: string; followers: number }

function inside<T extends { day: string }>(series: T[], w: DateWindow): T[] {
  const from = toDateInput(w.start);
  const to = toDateInput(w.end);
  return series.filter((p) => p.day >= from && p.day <= to).sort((a, b) => a.day.localeCompare(b.day));
}

export interface FollowerFigures {
  /** The newest count inside the period. */
  followers: number | null;
  /** Newest minus oldest count inside the period; needs two days of data. */
  gained: number | null;
}

export function followerFigures(series: FollowerPoint[], w: DateWindow): FollowerFigures {
  const pts = inside(series, w);
  if (!pts.length) return { followers: null, gained: null };
  return {
    followers: pts[pts.length - 1].followers,
    gained: pts.length > 1 ? pts[pts.length - 1].followers - pts[0].followers : null,
  };
}

export function growthChart(series: FollowerPoint[], w: DateWindow): { day: string; label: string; followers: number }[] {
  return inside(series, w).map((p) => ({ day: p.day, label: dayLabel(p.day), followers: p.followers }));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "24 Sep": the same month names as the shared date formatter (never "Sept"). */
export function dayLabel(day: string): string {
  const d = parseDateInput(day);
  return d ? `${d.getDate()} ${MONTHS[d.getMonth()]}` : day;
}

export const MAX_RANGE_DAYS = 366;
export interface RangeErrors { start?: string; end?: string }

/** Checks a custom range before it is applied: both dates, from <= to, not in the future, at most one year. */
export function validateCustomRange(start: string, end: string, now: Date = new Date()): RangeErrors {
  const errors: RangeErrors = {};
  const s = parseDateInput(start);
  const e = parseDateInput(end);
  if (!start || !s) errors.start = 'Choose a start date';
  if (!end || !e) errors.end = 'Choose an end date';
  if (errors.start || errors.end || !s || !e) return errors;
  const today = startOfDay(now);
  if (startOfDay(s).getTime() > today.getTime()) errors.start = 'The start date cannot be in the future';
  if (startOfDay(e).getTime() > today.getTime()) errors.end = 'The end date cannot be in the future';
  if (errors.start || errors.end) return errors;
  if (s.getTime() > e.getTime()) errors.end = 'The end date must be on or after the start date';
  else if (Math.round((startOfDay(e).getTime() - startOfDay(s).getTime()) / DAY_MS) + 1 > MAX_RANGE_DAYS) errors.end = 'The range can be at most 1 year';
  return errors;
}

// ── Posts ────────────────────────────────────────────────────

const TYPE_NONE = 'unspecified';
export const typeOf = (p: PostRow): string => (p.content_type ?? '').trim().toLowerCase() || TYPE_NONE;

export function publishedDay(p: PostRow): string | null {
  if (p.status !== 'published' || !p.published_at) return null;
  const d = new Date(p.published_at);
  return Number.isNaN(d.getTime()) ? null : toDateInput(d);
}

/** Published posts of one account whose publish day is inside the period. */
export function accountPosts(posts: PostRow[], accountId: string, w: DateWindow): PostRow[] {
  const from = toDateInput(w.start);
  const to = toDateInput(w.end);
  return posts.filter((p) => {
    const day = publishedDay(p);
    return p.social_account_id === accountId && day !== null && day >= from && day <= to;
  });
}

type Metrics = Map<string, PostMetricsRow>;

/** Likes, comments and shares that the network gave; null when it gave none of them. */
export function engagementOf(m: PostMetricsRow | undefined): number | null {
  if (!m) return null;
  const parts = [m.likes, m.comments, m.shares].filter((v): v is number => v !== null);
  return parts.length ? parts.reduce((s, v) => s + v, 0) : null;
}

const sumKnown = (values: (number | null)[]): number | null => {
  const known = values.filter((v): v is number => v !== null);
  return known.length ? known.reduce((s, v) => s + v, 0) : null;
};

export interface PostKpis {
  posts: number;
  views: number | null;
  engagement: number | null;
  reactions: number | null;
  comments: number | null;
  shares: number | null;
}

/** No posts in the period means nothing was read: every figure is null ("–"), never 0. */
export function postKpis(posts: PostRow[], metrics: Metrics): PostKpis {
  const m = (p: PostRow) => metrics.get(p.id);
  if (posts.length === 0) return { posts: 0, views: null, engagement: null, reactions: null, comments: null, shares: null };
  return {
    posts: posts.length,
    views: sumKnown(posts.map((p) => m(p)?.views ?? null)),
    engagement: sumKnown(posts.map((p) => engagementOf(m(p)))),
    reactions: sumKnown(posts.map((p) => m(p)?.likes ?? null)),
    comments: sumKnown(posts.map((p) => m(p)?.comments ?? null)),
    shares: sumKnown(posts.map((p) => m(p)?.shares ?? null)),
  };
}

export function daysOf(w: DateWindow): string[] {
  const out: string[] = [];
  const first = startOfDay(w.start);
  for (let i = 0; i < Math.min(dayCount(w), MAX_DAYS); i++) out.push(toDateInput(addDays(first, i)));
  return out;
}

/** One value per day (by publish day). Null when no post of the period has the figure. */
export function dailyTrend(
  posts: PostRow[], metrics: Metrics, w: DateWindow, pick: (m: PostMetricsRow | undefined) => number | null,
): { day: string; label: string; value: number }[] | null {
  const byDay = new Map<string, number>();
  let any = false;
  for (const p of posts) {
    const day = publishedDay(p);
    const v = pick(metrics.get(p.id));
    if (!day || v === null) continue;
    any = true;
    byDay.set(day, (byDay.get(day) ?? 0) + v);
  }
  return any ? daysOf(w).map((day) => ({ day, label: dayLabel(day), value: byDay.get(day) ?? 0 })) : null;
}

export function publishingByType(posts: PostRow[], w: DateWindow): { types: string[]; rows: Record<string, string | number>[] } {
  const counts = new Map<string, Map<string, number>>();
  const totals = new Map<string, number>();
  for (const p of posts) {
    const day = publishedDay(p);
    if (!day) continue;
    const t = typeOf(p);
    totals.set(t, (totals.get(t) ?? 0) + 1);
    const row = counts.get(day) ?? new Map<string, number>();
    row.set(t, (row.get(t) ?? 0) + 1);
    counts.set(day, row);
  }
  const types = Array.from(totals.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
  const rows = daysOf(w).map((day) => {
    const row: Record<string, string | number> = { day, label: dayLabel(day) };
    for (const t of types) row[t] = counts.get(day)?.get(t) ?? 0;
    return row;
  });
  return { types, rows };
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export interface TypeMedian { type: string; posts: number; medianViews: number | null; medianEngagement: number | null }

export function mediansByType(posts: PostRow[], metrics: Metrics): TypeMedian[] {
  const groups = new Map<string, PostRow[]>();
  for (const p of posts) groups.set(typeOf(p), [...(groups.get(typeOf(p)) ?? []), p]);
  const known = (list: (number | null)[]) => list.filter((v): v is number => v !== null);
  return Array.from(groups.entries()).map(([type, list]) => ({
    type,
    posts: list.length,
    medianViews: median(known(list.map((p) => metrics.get(p.id)?.views ?? null))),
    medianEngagement: median(known(list.map((p) => engagementOf(metrics.get(p.id))))),
  })).sort((a, b) => b.posts - a.posts || a.type.localeCompare(b.type));
}

// ── Post table ───────────────────────────────────────────────

export type SortKey = 'published' | 'views' | 'reach' | 'engagement' | 'likes' | 'comments' | 'shares';
export interface PostRowFigures {
  id: string; title: string; type: string; publishedAt: string; permalink: string | null;
  views: number | null; reach: number | null; engagement: number | null; likes: number | null; comments: number | null; shares: number | null;
}

export function postTitle(p: Pick<PostRow, 'title' | 'content'>): string {
  const t = (p.title ?? '').trim() || (p.content ?? '').trim();
  return t ? t.slice(0, 120) : 'Untitled post';
}

/** `reach` holds the reach per post id (ADR-033); a post without it shows no figure. */
export function postTable(posts: PostRow[], metrics: Metrics, reach: Map<string, number | null> = new Map()): PostRowFigures[] {
  return posts.map((p) => {
    const m = metrics.get(p.id);
    return {
      id: p.id, title: postTitle(p), type: typeOf(p), publishedAt: p.published_at ?? p.created_at,
      permalink: p.external_permalink, views: m?.views ?? null, reach: reach.get(p.id) ?? null, engagement: engagementOf(m),
      likes: m?.likes ?? null, comments: m?.comments ?? null, shares: m?.shares ?? null,
    };
  });
}

/** Rows without the figure go last in both directions. */
export function sortPostTable(rows: PostRowFigures[], key: SortKey, dir: 'asc' | 'desc'): PostRowFigures[] {
  const sign = dir === 'asc' ? 1 : -1;
  const value = (r: PostRowFigures): number | null => (key === 'published' ? Date.parse(r.publishedAt) || 0 : r[key]);
  return [...rows].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    if (x === null && y === null) return a.id.localeCompare(b.id);
    if (x === null) return 1;
    if (y === null) return -1;
    return (x - y) * sign || a.id.localeCompare(b.id);
  });
}

export interface TagFigures { tag: string; posts: number; engagement: number | null }

export function popularHashtags(posts: PostRow[], metrics: Metrics, limit = 10): TagFigures[] {
  const map = new Map<string, { posts: number; engagement: number[] }>();
  for (const p of posts) {
    const e = engagementOf(metrics.get(p.id));
    for (const tag of extractHashtags(p)) {
      const row = map.get(tag) ?? { posts: 0, engagement: [] };
      row.posts += 1;
      if (e !== null) row.engagement.push(e);
      map.set(tag, row);
    }
  }
  return Array.from(map.entries())
    .map(([tag, r]) => ({ tag, posts: r.posts, engagement: r.engagement.length ? r.engagement.reduce((s, v) => s + v, 0) : null }))
    .sort((a, b) => b.posts - a.posts || (b.engagement ?? -1) - (a.engagement ?? -1) || a.tag.localeCompare(b.tag))
    .slice(0, limit);
}

/** Link in the emailed report and the address bar: the same range gives the same page. */
export function reportQuery(range: NetworkRange, start: string, end: string, account: string): string {
  const q = new URLSearchParams({ account, range });
  if (range === 'custom') { q.set('start', start); q.set('end', end); }
  return q.toString();
}

// ── Extra figures from sync-metrics (ADR-033) ────────────────

export interface InsightDay {
  day: string; reach: number | null; impressions: number | null; page_views: number | null;
  video_plays: number | null; page_likes: number | null;
}
export interface AudienceItem { kind: 'country' | 'city'; name: string; value: number; unit: 'followers' | 'views' }
export interface FanItem { role: 'liker' | 'commenter' | 'sharer'; name: string; interactions: number }
export interface PostReach { post_id: string; reach: number | null; video_plays: number | null }
export type GapReason = 'permission' | 'scope' | 'not_offered' | 'unavailable' | 'too_small';
export interface NetworkInsights {
  daily: InsightDay[]; audience: AudienceItem[]; fans: FanItem[]; post_reach: PostReach[]; gaps: Record<string, GapReason>;
}
export const NO_INSIGHTS: NetworkInsights = { daily: [], audience: [], fans: [], post_reach: [], gaps: {} };

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : null);

/** Reads the answer of the network_insights function. Anything unexpected becomes "no data". */
export function parseInsights(raw: unknown): NetworkInsights {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const list = (k: string): Record<string, unknown>[] => (Array.isArray(o[k]) ? (o[k] as Record<string, unknown>[]) : []);
  const gaps: Record<string, GapReason> = {};
  const g = o.gaps && typeof o.gaps === 'object' ? (o.gaps as Record<string, unknown>) : {};
  for (const [k, v] of Object.entries(g)) {
    if (v === 'permission' || v === 'scope' || v === 'not_offered' || v === 'unavailable' || v === 'too_small') gaps[k] = v;
  }
  return {
    daily: list('daily').map((d) => ({
      day: String(d.day), reach: num(d.reach), impressions: num(d.impressions), page_views: num(d.page_views),
      video_plays: num(d.video_plays), page_likes: num(d.page_likes),
    })),
    audience: list('audience').flatMap((a) => {
      const value = num(a.value);
      return (a.kind === 'country' || a.kind === 'city') && value !== null
        ? [{ kind: a.kind, name: String(a.name), value, unit: a.unit === 'views' ? 'views' as const : 'followers' as const }] : [];
    }),
    fans: list('fans').flatMap((f) => {
      const n = num(f.interactions);
      return (f.role === 'liker' || f.role === 'commenter' || f.role === 'sharer') && n !== null
        ? [{ role: f.role, name: String(f.name), interactions: n }] : [];
    }),
    post_reach: list('post_reach').map((p) => ({ post_id: String(p.post_id), reach: num(p.reach), video_plays: num(p.video_plays) })),
    gaps,
  };
}

export type DailyKey = 'reach' | 'impressions' | 'page_views' | 'video_plays';

/** Total over the period. Null when no day of the period has the figure. */
export function insightTotal(daily: InsightDay[], key: DailyKey, w: DateWindow): number | null {
  return sumKnown(inside(daily, w).map((d) => d[key]));
}

/** Lifetime page likes: the newest known value inside the period. */
export function pageLikes(daily: InsightDay[], w: DateWindow): number | null {
  const known = inside(daily, w).filter((d) => d.page_likes !== null);
  return known.length ? known[known.length - 1].page_likes : null;
}

export function insightTrend(daily: InsightDay[], key: DailyKey, w: DateWindow): { day: string; label: string; value: number }[] | null {
  const byDay = new Map(daily.filter((d) => d[key] !== null).map((d) => [d.day, d[key] as number]));
  return byDay.size ? daysOf(w).map((day) => ({ day, label: dayLabel(day), value: byDay.get(day) ?? 0 })) : null;
}

export const topAudience = (items: AudienceItem[], kind: 'country' | 'city', limit = 10): AudienceItem[] =>
  items.filter((a) => a.kind === kind).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name)).slice(0, limit);

export const topFans = (items: FanItem[], role: FanItem['role'], limit = 10): FanItem[] =>
  items.filter((f) => f.role === role).sort((a, b) => b.interactions - a.interactions || a.name.localeCompare(b.name)).slice(0, limit);

export function reachByPost(rows: PostReach[]): Map<string, number | null> {
  return new Map(rows.map((r) => [r.post_id, r.reach]));
}

const GAP_TEXT: Record<GapReason, string> = {
  permission: 'The network did not allow this for this account. Reconnect it and accept all permissions.',
  scope: 'This needs the YouTube Analytics permission. Reconnect the channel to allow it.',
  not_offered: 'This network does not share this figure.',
  unavailable: 'The network has no figure for this account right now.',
  too_small: 'The network gives this only to accounts with at least 100 followers.',
};

/** Short reason for an empty figure, or null when it is simply not read yet. */
export function gapText(gaps: Record<string, GapReason>, metric: string): string | null {
  const reason = gaps[metric];
  return reason ? GAP_TEXT[reason] : null;
}

// ── Why a figure is empty, in words for the page ─────────────

/** Figures a network never gives, so no sync can fill them. */
const NEVER_OFFERED: Record<NetworkId, string[]> = {
  facebook: [],
  instagram: ['page_likes', 'video_plays'],
  youtube: ['reach', 'impressions', 'page_views', 'page_likes', 'post_reach'],
};
const NETWORK_NAME: Record<NetworkId, string> = { facebook: 'Facebook', instagram: 'Instagram', youtube: 'YouTube' };

export const NOT_READ_YET = 'Not read yet. These figures are read every 6 hours.';

/** The reason shown under an empty figure. Always a sentence; a figure is never filled with a made-up number. */
export function emptyReason(network: NetworkId, gaps: Record<string, GapReason>, metric: string): string {
  const name = NETWORK_NAME[network];
  const reason: GapReason | undefined = gaps[metric] ?? (NEVER_OFFERED[network].includes(metric) ? 'not_offered' : undefined);
  switch (reason) {
    case 'permission': return network === 'youtube'
      ? 'YouTube did not allow this: reconnect this channel'
      : 'Needs the Insights permission: reconnect this account';
    case 'scope': return 'Needs the YouTube Analytics permission: reconnect this channel';
    case 'not_offered': return `${name} does not offer this`;
    case 'too_small': return `${name} gives this only to accounts with 100 or more followers`;
    case 'unavailable': return `${name} has no figure for this account right now`;
    default: return NOT_READ_YET;
  }
}
