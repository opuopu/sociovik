// Real analytics built only from publishing_posts and social_accounts rows.
// All functions are pure: they take rows in and return plain data.

import type { DateRange } from '@/lib/analytics';

export type PostStatus = 'draft' | 'scheduled' | 'publishing' | 'published' | 'failed';

export interface PostRow {
  id: string;
  user_id: string;
  workspace_id: string | null;
  social_account_id: string | null;
  platform: string;
  content: string | null;
  title: string | null;
  content_type: string | null;
  hashtags: string[] | null;
  media_urls: string[] | null;
  status: PostStatus | string;
  scheduled_at: string | null;
  published_at: string | null;
  created_at: string;
  external_permalink: string | null;
}

export interface AccountRow {
  id: string;
  user_id: string;
  platform: string;
  account_display_name: string | null;
  account_username: string | null;
  followers_count: number | null;
  posts_count: number | null;
  connection_status: string | null;
  is_active: boolean | null;
  last_synced_at: string | null;
}

export const POST_COLUMNS =
  'id,user_id,workspace_id,social_account_id,platform,content,title,content_type,hashtags,media_urls,status,scheduled_at,published_at,created_at,external_permalink';
export const ACCOUNT_COLUMNS =
  'id,user_id,platform,account_display_name,account_username,followers_count,posts_count,connection_status,is_active,last_synced_at';

// ---- figures read from the networks ---------------------------------------

export const METRIC_KEYS = ['likes', 'comments', 'shares', 'views'] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];

// null means the network did not give the figure. It is never shown as 0.
export type PostMetricsRow = Record<MetricKey, number | null> & { post_id: string; synced_at: string | null };
export interface AccountMetricsRow { account_id: string; followers: number | null; synced_at: string | null }

export const POST_METRICS_COLUMNS = 'post_id,likes,comments,shares,views,synced_at';
export const ACCOUNT_METRICS_COLUMNS = 'account_id,followers,synced_at';

// What can be read from each network with the permissions the app asks for.
const READABLE: Record<string, MetricKey[]> = {
  facebook: ['likes', 'comments', 'shares'],
  instagram: ['likes', 'comments', 'shares', 'views'],
  youtube: ['likes', 'comments', 'views'],
};

export function metricsSupported(platform: string): boolean { return platform in READABLE; }

// Why a figure is missing.
export function missingMetricText(platform: string, key: MetricKey, synced: boolean): string {
  if (!READABLE[platform]?.includes(key)) return 'Not available from this network';
  return synced ? 'Not available from this network for this post' : 'Not read yet';
}

export interface MetricTotal { total: number | null; known: number }

// Adds up the known figures of published posts. `known` is how many posts had the figure.
export function metricTotals(posts: PostRow[], metrics: Map<string, PostMetricsRow>): Record<MetricKey, MetricTotal> {
  const out = {} as Record<MetricKey, MetricTotal>;
  for (const key of METRIC_KEYS) {
    const values = posts
      .filter((p) => p.status === 'published')
      .map((p) => metrics.get(p.id)?.[key] ?? null)
      .filter((v): v is number => v !== null);
    out[key] = { total: values.length ? values.reduce((s, v) => s + v, 0) : null, known: values.length };
  }
  return out;
}

export function lastMetricsSync(posts: PostRow[], metrics: Map<string, PostMetricsRow>): string | null {
  return posts.reduce<string | null>((latest, p) => {
    const t = metrics.get(p.id)?.synced_at ?? null;
    return t && (!latest || Date.parse(t) > Date.parse(latest)) ? t : latest;
  }, null);
}

// Uses the follower count of the last sync. Without one, the count saved when the account was connected
// is kept, except 0: connecting saves 0 when the network gave no count.
export function withAccountMetrics(accounts: AccountRow[], rows: AccountMetricsRow[]): AccountRow[] {
  const byId = new Map(rows.map((r) => [r.account_id, r]));
  return accounts.map((a) => {
    const m = byId.get(a.id);
    return m?.synced_at
      ? { ...a, followers_count: m.followers, last_synced_at: m.synced_at }
      : { ...a, followers_count: a.followers_count || null };
  });
}

export const STATUSES: PostStatus[] = ['draft', 'scheduled', 'publishing', 'published', 'failed'];

export interface DateWindow { start: Date; end: Date }

export interface AnalyticsFilter {
  platform: string; // 'all' or a platform key
  window: DateWindow;
}

// ---- dates ----------------------------------------------------------------

function startOfDay(d: Date): Date { return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0); }
function endOfDay(d: Date): Date { return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999); }
function addDays(d: Date, n: number): Date { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }

export function parseDateInput(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function toDateInput(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

export function resolveWindow(range: DateRange, customStart?: string, customEnd?: string, now: Date = new Date()): DateWindow {
  const today = startOfDay(now);
  switch (range) {
    case 'today': return { start: today, end: endOfDay(today) };
    case 'yesterday': { const y = addDays(today, -1); return { start: y, end: endOfDay(y) }; }
    case 'last_7': return { start: addDays(today, -6), end: endOfDay(today) };
    case 'last_30': return { start: addDays(today, -29), end: endOfDay(today) };
    case 'monthly': return { start: new Date(today.getFullYear(), today.getMonth(), 1), end: endOfDay(today) };
    case 'quarterly': return { start: new Date(today.getFullYear(), Math.floor(today.getMonth() / 3) * 3, 1), end: endOfDay(today) };
    case 'half_yearly': return { start: addDays(today, -179), end: endOfDay(today) };
    case 'yearly': return { start: new Date(today.getFullYear(), 0, 1), end: endOfDay(today) };
    case 'custom': {
      const s = customStart ? parseDateInput(customStart) : null;
      const e = customEnd ? parseDateInput(customEnd) : null;
      const start = s ?? addDays(today, -29);
      const end = e ? endOfDay(e) : endOfDay(today);
      return start.getTime() <= end.getTime() ? { start, end } : { start: startOfDay(end), end: endOfDay(start) };
    }
    default: return { start: addDays(today, -29), end: endOfDay(today) };
  }
}

// The date a post counts toward: when it went out, when it is due, or when it was created.
export function postEventDate(p: PostRow): Date | null {
  const raw = p.status === 'published'
    ? (p.published_at ?? p.created_at)
    : p.status === 'scheduled'
      ? (p.scheduled_at ?? p.created_at)
      : p.created_at;
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function filterPosts(posts: PostRow[], f: AnalyticsFilter): PostRow[] {
  const s = f.window.start.getTime();
  const e = f.window.end.getTime();
  return posts.filter((p) => {
    if (f.platform !== 'all' && p.platform !== f.platform) return false;
    const d = postEventDate(p);
    if (!d) return false;
    const t = d.getTime();
    return t >= s && t <= e;
  });
}

// ---- counts ---------------------------------------------------------------

export function countByStatus(posts: PostRow[]): Record<PostStatus, number> {
  const out: Record<PostStatus, number> = { draft: 0, scheduled: 0, publishing: 0, published: 0, failed: 0 };
  for (const p of posts) {
    if (p.status in out) out[p.status as PostStatus] += 1;
  }
  return out;
}

export function countByPlatform(posts: PostRow[]): { platform: string; total: number; published: number; scheduled: number; failed: number }[] {
  const map = new Map<string, { platform: string; total: number; published: number; scheduled: number; failed: number }>();
  for (const p of posts) {
    const row = map.get(p.platform) ?? { platform: p.platform, total: 0, published: 0, scheduled: 0, failed: 0 };
    row.total += 1;
    if (p.status === 'published') row.published += 1;
    else if (p.status === 'scheduled') row.scheduled += 1;
    else if (p.status === 'failed') row.failed += 1;
    map.set(p.platform, row);
  }
  return Array.from(map.values()).sort((a, b) => b.total - a.total);
}

export interface DayCount { date: string; label: string; published: number; scheduled: number; failed: number; total: number }

// One point per day, or per week when the window is longer than 92 days.
export function countByDay(posts: PostRow[], window: DateWindow): DayCount[] {
  const startDay = startOfDay(window.start);
  const endDay = startOfDay(window.end);
  const days = Math.round((endDay.getTime() - startDay.getTime()) / 86400000) + 1;
  const weekly = days > 92;
  const buckets = new Map<string, DayCount>();

  const keyFor = (d: Date): Date => {
    if (!weekly) return startOfDay(d);
    const k = startOfDay(d);
    return addDays(k, -k.getDay());
  };
  const labelFor = (d: Date): string =>
    weekly || days > 14
      ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
      : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' });

  for (let i = 0; i < days; i++) {
    const k = keyFor(addDays(startDay, i));
    const key = toDateInput(k);
    if (!buckets.has(key)) buckets.set(key, { date: key, label: labelFor(k), published: 0, scheduled: 0, failed: 0, total: 0 });
  }
  for (const p of posts) {
    const d = postEventDate(p);
    if (!d) continue;
    const b = buckets.get(toDateInput(keyFor(d)));
    if (!b) continue;
    b.total += 1;
    if (p.status === 'published') b.published += 1;
    else if (p.status === 'scheduled') b.scheduled += 1;
    else if (p.status === 'failed') b.failed += 1;
  }
  return Array.from(buckets.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function contentTypeMix(posts: PostRow[]): { type: string; count: number; pct: number }[] {
  const map = new Map<string, number>();
  for (const p of posts) {
    const t = (p.content_type ?? '').trim().toLowerCase() || 'unspecified';
    map.set(t, (map.get(t) ?? 0) + 1);
  }
  const total = posts.length;
  return Array.from(map.entries())
    .map(([type, count]) => ({ type, count, pct: total ? Math.round((count / total) * 100) : 0 }))
    .sort((a, b) => b.count - a.count);
}

// ---- hashtags -------------------------------------------------------------

export function extractHashtags(post: Pick<PostRow, 'hashtags' | 'content'>): string[] {
  const found = new Set<string>();
  const add = (raw: string) => {
    const t = raw.trim().replace(/^#+/, '').toLowerCase();
    if (t) found.add(`#${t}`);
  };
  for (const h of post.hashtags ?? []) add(String(h));
  const matches = (post.content ?? '').match(/#[\p{L}\p{N}_]+/gu);
  if (matches) matches.forEach(add);
  return Array.from(found);
}

export function hashtagFrequency(posts: PostRow[], limit = 10): { tag: string; count: number }[] {
  const map = new Map<string, number>();
  for (const p of posts) {
    for (const tag of extractHashtags(p)) map.set(tag, (map.get(tag) ?? 0) + 1);
  }
  return Array.from(map.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
    .slice(0, limit);
}

// ---- posting time heatmap -------------------------------------------------

export interface Heatmap { grid: number[][]; max: number; total: number } // grid[day 0=Sun][hour]

// Counts published posts by local weekday and hour. This is posting volume, not audience activity.
export function postingHeatmap(posts: PostRow[]): Heatmap {
  const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  let max = 0;
  let total = 0;
  for (const p of posts) {
    if (p.status !== 'published') continue;
    const d = p.published_at ? new Date(p.published_at) : null;
    if (!d || Number.isNaN(d.getTime())) continue;
    const v = ++grid[d.getDay()][d.getHours()];
    total += 1;
    if (v > max) max = v;
  }
  return { grid, max, total };
}

export function busiestSlot(h: Heatmap): { day: number; hour: number; count: number } | null {
  if (!h.total) return null;
  let best = { day: 0, hour: 0, count: 0 };
  h.grid.forEach((row, day) => row.forEach((count, hour) => { if (count > best.count) best = { day, hour, count }; }));
  return best;
}

// ---- followers ------------------------------------------------------------

export interface FollowerRow {
  id: string;
  platform: string;
  name: string;
  followers: number | null;
  lastSyncedAt: string | null;
  connected: boolean;
}

// Followers per account as of its last sync; null when the network never reported a count.
export function followersByAccount(accounts: AccountRow[], platform = 'all'): FollowerRow[] {
  return accounts
    .filter((a) => platform === 'all' || a.platform === platform)
    .map((a) => ({
      id: a.id,
      platform: a.platform,
      name: a.account_display_name || a.account_username || a.platform,
      followers: a.followers_count ?? null,
      lastSyncedAt: a.last_synced_at,
      connected: a.is_active !== false && (a.connection_status ?? 'connected') === 'connected',
    }))
    .sort((a, b) => (b.followers ?? -1) - (a.followers ?? -1));
}

export interface FollowerDayRow { account_id: string; day: string; followers: number }

// The newest count recorded inside the window, per account. Accounts without one are left out.
// `daily` has one count per UTC day; the last sync is newer than all of them.
export function followersInWindow(
  rows: FollowerRow[], daily: FollowerDayRow[], window: DateWindow,
): (FollowerRow & { followers: number })[] {
  const from = toDateInput(window.start);
  const to = toDateInput(window.end);
  const newest = new Map<string, FollowerDayRow>();
  for (const d of daily) {
    if (d.day < from || d.day > to) continue;
    const seen = newest.get(d.account_id);
    if (!seen || d.day > seen.day) newest.set(d.account_id, d);
  }
  return rows.flatMap((r) => {
    const synced = r.lastSyncedAt ? Date.parse(r.lastSyncedAt) : NaN;
    const syncedInside = synced >= window.start.getTime() && synced <= window.end.getTime();
    const followers = (syncedInside ? r.followers : null) ?? newest.get(r.id)?.followers ?? null;
    return followers === null ? [] : [{ ...r, followers }];
  }).sort((a, b) => b.followers - a.followers);
}

export function totalFollowers(rows: FollowerRow[]): number | null {
  const known = rows.filter((r) => r.followers !== null);
  if (!known.length) return null;
  return known.reduce((s, r) => s + (r.followers ?? 0), 0);
}

export function platformsInUse(posts: PostRow[], accounts: AccountRow[]): string[] {
  const set = new Set<string>();
  posts.forEach((p) => set.add(p.platform));
  accounts.forEach((a) => set.add(a.platform));
  return Array.from(set).sort();
}

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function formatHour(h: number): string {
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh} ${suffix}`;
}

// ---- scheduled report maths -------------------------------------------------

export type ReportFrequency = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'half_yearly' | 'yearly';

const MONTHS_PER_FREQUENCY: Partial<Record<ReportFrequency, number>> = {
  monthly: 1, quarterly: 3, half_yearly: 6, yearly: 12,
};

// Adds whole months and keeps the day of month, clamped to the last day (31 Jan + 1 month = 28/29 Feb).
export function addMonthsClamped(d: Date, months: number): Date {
  const out = new Date(d.getFullYear(), d.getMonth() + months, 1, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
  const lastDay = new Date(out.getFullYear(), out.getMonth() + 1, 0).getDate();
  out.setDate(Math.min(d.getDate(), lastDay));
  return out;
}

// The first run after `from` for a schedule frequency; null when the frequency is unknown.
export function nextRunAt(frequency: string, from: Date = new Date()): Date | null {
  if (frequency === 'daily') return addDays(from, 1);
  if (frequency === 'weekly') return addDays(from, 7);
  const months = MONTHS_PER_FREQUENCY[frequency as ReportFrequency];
  return months ? addMonthsClamped(from, months) : null;
}

// ---- CSV ----------------------------------------------------------------------

export type CsvValue = string | number | null | undefined;

// Quotes a cell. Text that starts with = + - @ (or a tab / carriage return) is prefixed with ' so a
// spreadsheet reads it as text and not as a formula. Numbers are written as they are.
export function csvCell(v: CsvValue): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  let s = v;
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: CsvValue[][]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}
