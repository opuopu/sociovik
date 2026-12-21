// Performance reports (ADR-005). Pure functions: rows in, plain data out.

// @ts-ignore -- the .ts ending lets Deno run the tests; the Next.js build resolves it as well
import { metricsSupported, parseDateInput, toCsv, toDateInput } from './real-analytics.ts';

// ---- Types ------------------------------------------------------------------------

export type ReportKind = 'post' | 'profile';
export type ReportFormat = 'tabular' | 'custom';
export type PeriodKind = 'relative' | 'monthly' | 'quarterly' | 'yearly' | 'custom';
export type RelativePeriod = 'last_7_days' | 'last_30_days' | 'last_week' | 'last_month' | 'last_quarter' | 'last_year' | 'this_month';
export const RELATIVE_PERIODS: { id: RelativePeriod; label: string }[] = [
  { id: 'last_7_days', label: 'Last 7 days' },
  { id: 'last_30_days', label: 'Last 30 days' },
  { id: 'last_week', label: 'Last week (Monday to Sunday)' },
  { id: 'last_month', label: 'Last month' },
  { id: 'last_quarter', label: 'Last quarter' },
  { id: 'last_year', label: 'Last year' },
  { id: 'this_month', label: 'This month so far' },
];
export type MetricName = 'likes' | 'comments' | 'shares' | 'views';
export const METRIC_NAMES: MetricName[] = ['likes', 'comments', 'shares', 'views'];

export const PAGE_SIZE = 1000;
export const MAX_SAVED_POSTS = 1000;
export const COUNTS_NOTE = 'Counts are the totals at the last sync, not only those gained in the period.';

// Rows of rpc('report_accounts').
export interface ReportAccountRow {
  id: string;
  platform: string;
  name: string | null;
  username: string | null;
  connection_status?: string | null;
  is_mine?: boolean;
  followers: number | null;
  followers_start: number | null;
  followers_start_day: string | null;
  followers_end: number | null;
  followers_end_day: string | null;
}

// Rows of rpc('report_posts').
export interface ReportPostSource {
  id: string;
  account_id: string;
  platform: string;
  published_at: string | null;
  title: string | null;
  content: string | null;
  content_type: string | null;
  permalink: string | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  views: number | null;
  synced_at?: string | null;
}

export interface GroupLike { id: string; name: string; accounts: { id: string }[] }

// ---- Periods ----------------------------------------------------------------------

export interface PeriodInput {
  kind: PeriodKind;
  relative?: RelativePeriod;
  month?: string; // 'YYYY-MM'
  quarter?: number; // 1-4
  year?: number;
  start?: string; // 'YYYY-MM-DD'
  end?: string;
}

export interface Period {
  startDay: string; // first day, local, YYYY-MM-DD
  endDay: string; // last day, local, inclusive
  pStart: string; // ISO instant of local midnight of the first day
  pEnd: string; // ISO instant of local midnight of the day after the last day
  label: string;
  days: number;
  bucket: 'day' | 'month';
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function daysBetween(a: Date, b: Date): number {
  return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
}

function makePeriod(first: Date, lastIncl: Date, label: string): Period {
  const next = new Date(lastIncl.getFullYear(), lastIncl.getMonth(), lastIncl.getDate() + 1);
  const days = daysBetween(first, lastIncl) + 1;
  return {
    startDay: toDateInput(first),
    endDay: toDateInput(lastIncl),
    pStart: first.toISOString(),
    pEnd: next.toISOString(),
    label,
    days,
    bucket: days <= 31 ? 'day' : 'month',
  };
}

// Returns null when the input is incomplete or the dates are not in order.
export function resolvePeriod(i: PeriodInput, now = new Date()): Period | null {
  if (i.kind === 'relative') {
    const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
    if (i.relative === 'last_7_days') return makePeriod(new Date(y, m, d - 6), new Date(y, m, d), 'Last 7 days');
    if (i.relative === 'last_30_days') return makePeriod(new Date(y, m, d - 29), new Date(y, m, d), 'Last 30 days');
    if (i.relative === 'last_week') {
      const monday = d - ((now.getDay() + 6) % 7);
      const first = new Date(y, m, monday - 7), last = new Date(y, m, monday - 1);
      return makePeriod(first, last, `${toDateInput(first)} to ${toDateInput(last)}`);
    }
    if (i.relative === 'last_month') return resolvePeriod({ kind: 'monthly', month: toDateInput(new Date(y, m - 1, 1)).slice(0, 7) });
    if (i.relative === 'last_quarter') {
      const q = new Date(y, Math.floor(m / 3) * 3 - 3, 1);
      return resolvePeriod({ kind: 'quarterly', quarter: q.getMonth() / 3 + 1, year: q.getFullYear() });
    }
    if (i.relative === 'last_year') return resolvePeriod({ kind: 'yearly', year: y - 1 });
    if (i.relative === 'this_month') return makePeriod(new Date(y, m, 1), new Date(y, m, d), `${MONTHS[m]} ${y}, so far`);
    return null;
  }
  if (i.kind === 'monthly') {
    const m = /^(\d{4})-(\d{2})$/.exec(i.month ?? '');
    if (!m) return null;
    const y = Number(m[1]), mo = Number(m[2]) - 1;
    if (mo < 0 || mo > 11) return null;
    return makePeriod(new Date(y, mo, 1), new Date(y, mo + 1, 0), `${MONTHS[mo]} ${y}`);
  }
  if (i.kind === 'quarterly') {
    const q = i.quarter, y = i.year;
    if (!q || q < 1 || q > 4 || !y || !Number.isInteger(y)) return null;
    const p = makePeriod(new Date(y, (q - 1) * 3, 1), new Date(y, q * 3, 0), `Q${q} ${y}`);
    return { ...p, bucket: 'month' };
  }
  if (i.kind === 'yearly') {
    const y = i.year;
    if (!y || !Number.isInteger(y)) return null;
    return { ...makePeriod(new Date(y, 0, 1), new Date(y, 11, 31), String(y)), bucket: 'month' };
  }
  const s = parseDateInput(i.start ?? ''), e = parseDateInput(i.end ?? '');
  if (!s || !e || e < s) return null;
  return makePeriod(s, e, `${toDateInput(s)} to ${toDateInput(e)}`);
}

// ---- Paging -----------------------------------------------------------------------

export type PageResult<T> = { data: T[] | null; error: { message: string } | null };
export type PagedResult<T> = { ok: true; rows: T[] } | { ok: false; error: string };

// Reads pages of `size` until a short page. A failing page gives an error and no rows.
export async function fetchAllPages<T>(
  fetchPage: (offset: number, limit: number) => Promise<PageResult<T>>,
  onProgress?: (rowsSoFar: number) => void,
  size = PAGE_SIZE,
  maxPages = 1000,
): Promise<PagedResult<T>> {
  const all: T[] = [];
  for (let page = 0; page < maxPages; page++) {
    let res: PageResult<T>;
    try {
      res = await fetchPage(page * size, size);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'The request failed' };
    }
    if (res.error) return { ok: false, error: res.error.message };
    const rows = res.data ?? [];
    for (const r of rows) all.push(r);
    onProgress?.(all.length);
    if (rows.length < size) return { ok: true, rows: all };
  }
  return { ok: false, error: 'Too many rows to read' };
}

// ---- Account selection ------------------------------------------------------------

export interface AccountSelection {
  mode: 'all' | 'platform' | 'groups' | 'accounts';
  platforms: string[];
  groupIds: string[];
  accountIds: string[];
}

// An account that is in two groups is returned once.
export function selectAccounts<A extends { id: string; platform: string }>(accounts: A[], sel: AccountSelection, groups: GroupLike[]): A[] {
  let keep: (a: A) => boolean;
  if (sel.mode === 'platform') {
    const set = new Set(sel.platforms);
    keep = (a) => set.has(a.platform);
  } else if (sel.mode === 'groups') {
    const ids = new Set<string>();
    for (const g of groups) if (sel.groupIds.includes(g.id)) for (const a of g.accounts) ids.add(a.id);
    keep = (a) => ids.has(a.id);
  } else if (sel.mode === 'accounts') {
    const set = new Set(sel.accountIds);
    keep = (a) => set.has(a.id);
  } else {
    keep = () => true;
  }
  const seen = new Set<string>();
  const out: A[] = [];
  for (const a of accounts) {
    if (seen.has(a.id) || !keep(a)) continue;
    seen.add(a.id);
    out.push(a);
  }
  return out;
}

// ---- Figures ----------------------------------------------------------------------

export interface MetricTotal { total: number | null; known: number } // known = rows that had the figure

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

// Likes + comments + shares of the figures that are known. Null when none is known.
export function engagementOf(m: Partial<Record<MetricName, number | null>>): number | null {
  let sum = 0, any = false;
  for (const k of ['likes', 'comments', 'shares'] as const) {
    const v = num(m[k]);
    if (v !== null) { sum += v; any = true; }
  }
  return any ? sum : null;
}

export function sumKnown(values: (number | null)[]): MetricTotal {
  let total = 0, known = 0;
  for (const v of values) if (v !== null) { total += v; known++; }
  return { total: known > 0 ? total : null, known };
}

export interface PostRow {
  id: string;
  accountId: string;
  date: string | null; // ISO
  day: string | null; // local YYYY-MM-DD
  platform: string;
  account: string;
  text: string;
  type: string;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  views: number | null;
  engagement: number | null;
  link: string;
}

export function accountLabel(a: { name: string | null; username: string | null; id: string }): string {
  return a.name || a.username || a.id;
}

export function localDay(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : toDateInput(d);
}

// Each post once, even if the row repeats (for example from overlapping pages).
export function buildPostRows(posts: ReportPostSource[], accounts: ReportAccountRow[]): PostRow[] {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const seen = new Set<string>();
  const out: PostRow[] = [];
  for (const p of posts) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    const acc = byId.get(p.account_id);
    const m = { likes: num(p.likes), comments: num(p.comments), shares: num(p.shares), views: num(p.views) };
    out.push({
      id: p.id,
      accountId: p.account_id,
      date: p.published_at,
      day: localDay(p.published_at),
      platform: p.platform,
      account: acc ? accountLabel(acc) : '',
      text: (p.title || p.content || '').trim(),
      type: p.content_type ?? '',
      ...m,
      engagement: engagementOf(m),
      link: safeHttpUrl(p.permalink) ?? '',
    });
  }
  return out;
}

export interface PostTotals {
  posts: number;
  likes: MetricTotal; comments: MetricTotal; shares: MetricTotal; views: MetricTotal; engagement: MetricTotal;
}

export function postTotals(rows: PostRow[]): PostTotals {
  return {
    posts: rows.length,
    likes: sumKnown(rows.map((r) => r.likes)),
    comments: sumKnown(rows.map((r) => r.comments)),
    shares: sumKnown(rows.map((r) => r.shares)),
    views: sumKnown(rows.map((r) => r.views)),
    engagement: sumKnown(rows.map((r) => r.engagement)),
  };
}

export interface ProfileRow {
  accountId: string;
  platform: string;
  account: string;
  followersStart: number | null;
  followersEnd: number | null;
  change: number | null;
  posts: number;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  views: number | null;
  engagement: number | null;
  engagementPerPost: number | null;
  // How many of this account's posts had each figure, so a total is not read as complete.
  known: Record<MetricName | 'engagement', number>;
}

// One row for every account, also when it has no posts.
export function buildProfileRows(accounts: ReportAccountRow[], posts: PostRow[]): ProfileRow[] {
  const byAccount = new Map<string, PostRow[]>();
  for (const p of posts) {
    const l = byAccount.get(p.accountId);
    if (l) l.push(p); else byAccount.set(p.accountId, [p]);
  }
  return accounts.map((a) => {
    const mine = byAccount.get(a.id) ?? [];
    const t = postTotals(mine);
    const s = num(a.followers_start), e = num(a.followers_end);
    return {
      accountId: a.id,
      platform: a.platform,
      account: accountLabel(a),
      followersStart: s,
      followersEnd: e,
      change: s !== null && e !== null ? e - s : null,
      posts: mine.length,
      likes: t.likes.total, comments: t.comments.total, shares: t.shares.total, views: t.views.total,
      engagement: t.engagement.total,
      engagementPerPost: t.engagement.total !== null && t.engagement.known > 0 ? Math.round((t.engagement.total / t.engagement.known) * 10) / 10 : null,
      known: { likes: t.likes.known, comments: t.comments.known, shares: t.shares.known, views: t.views.known, engagement: t.engagement.known },
    };
  });
}

export interface ProfileTotals {
  accounts: number; posts: number;
  followersStart: MetricTotal; followersEnd: MetricTotal; change: MetricTotal;
  likes: MetricTotal; comments: MetricTotal; shares: MetricTotal; views: MetricTotal; engagement: MetricTotal;
}

// `known` counts accounts for the follower figures and posts for the post figures.
export function profileTotals(rows: ProfileRow[]): ProfileTotals {
  const post = (k: MetricName | 'engagement'): MetricTotal => {
    const s = sumKnown(rows.map((r) => r[k]));
    return { total: s.total, known: rows.reduce((n, r) => n + r.known[k], 0) };
  };
  return {
    accounts: rows.length,
    posts: rows.reduce((n, r) => n + r.posts, 0),
    followersStart: sumKnown(rows.map((r) => r.followersStart)),
    followersEnd: sumKnown(rows.map((r) => r.followersEnd)),
    change: sumKnown(rows.map((r) => r.change)),
    likes: post('likes'), comments: post('comments'), shares: post('shares'), views: post('views'), engagement: post('engagement'),
  };
}

// Says from which day the follower data starts, when that is after the period start.
export function followerStartNote(accounts: ReportAccountRow[], periodStartDay: string): string | null {
  let first: string | null = null;
  for (const a of accounts) {
    const d = a.followers_start_day;
    if (d && (first === null || d < first)) first = d;
  }
  if (first && first > periodStartDay) return `Follower data starts on ${first}. The period starts on ${periodStartDay}.`;
  return null;
}

// Whether a platform can give a figure at all, for the "not available" wording.
export function platformReportsMetrics(platform: string): boolean { return metricsSupported(platform); }

// ---- Columns, sorting -------------------------------------------------------------

export interface ColumnDef { id: string; label: string; numeric: boolean }

export const POST_COLUMNS: ColumnDef[] = [
  { id: 'date', label: 'Date', numeric: false },
  { id: 'platform', label: 'Platform', numeric: false },
  { id: 'account', label: 'Account', numeric: false },
  { id: 'text', label: 'Post text', numeric: false },
  { id: 'type', label: 'Type', numeric: false },
  { id: 'likes', label: 'Likes', numeric: true },
  { id: 'comments', label: 'Comments', numeric: true },
  { id: 'shares', label: 'Shares', numeric: true },
  { id: 'views', label: 'Views', numeric: true },
  { id: 'engagement', label: 'Engagement', numeric: true },
  { id: 'link', label: 'Link', numeric: false },
];

export const PROFILE_COLUMNS: ColumnDef[] = [
  { id: 'platform', label: 'Platform', numeric: false },
  { id: 'account', label: 'Account', numeric: false },
  { id: 'followersStart', label: 'Followers start', numeric: true },
  { id: 'followersEnd', label: 'Followers end', numeric: true },
  { id: 'change', label: 'Change', numeric: true },
  { id: 'posts', label: 'Posts published', numeric: true },
  { id: 'likes', label: 'Likes', numeric: true },
  { id: 'comments', label: 'Comments', numeric: true },
  { id: 'shares', label: 'Shares', numeric: true },
  { id: 'views', label: 'Views', numeric: true },
  { id: 'engagement', label: 'Engagement', numeric: true },
  { id: 'engagementPerPost', label: 'Engagement per post', numeric: true },
];

export function columnsFor(kind: ReportKind): ColumnDef[] {
  return kind === 'post' ? POST_COLUMNS : PROFILE_COLUMNS;
}

// Sorts a copy. Empty figures go last in either direction.
export function sortRows<T extends object>(rows: T[], key: string, dir: 'asc' | 'desc'): T[] {
  const get = (r: T) => (r as Record<string, unknown>)[key];
  const sign = dir === 'asc' ? 1 : -1;
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const x = get(a.r), y = get(b.r);
      const xe = x === null || x === undefined || x === '', ye = y === null || y === undefined || y === '';
      if (xe && ye) return a.i - b.i;
      if (xe) return 1;
      if (ye) return -1;
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
      return c !== 0 ? c * sign : a.i - b.i;
    })
    .map((x) => x.r);
}

// ---- CSV --------------------------------------------------------------------------

// Cells that start with = + - @ tab or CR get a leading quote so they stay text. Numbers are not touched,
// so negative numbers stay numbers. Unknown figures are empty.
export function safeCsv(rows: (string | number | null | undefined)[][]): string {
  const clean = rows.map((r) => r.map((v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v)));
  // toCsv also guards text; a value already prefixed with ' is not changed again.
  return toCsv(clean);
}

function cellValue(row: object, id: string): string | number | null {
  const v = (row as Record<string, unknown>)[id];
  // The local day, so a post never shows a date outside the period.
  if (id === 'date') return (row as { day?: string | null }).day ?? null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  return typeof v === 'string' ? v : null;
}

export function csvFor(kind: ReportKind, rows: (PostRow | ProfileRow)[], columnIds: string[]): string {
  const cols = columnsFor(kind).filter((c) => columnIds.includes(c.id));
  const out: (string | number | null)[][] = [cols.map((c) => c.label)];
  for (const r of rows) out.push(cols.map((c) => cellValue(r, c.id)));
  return safeCsv(out);
}

// ---- Links ------------------------------------------------------------------------

export function safeHttpUrl(v: string | null | undefined): string | null {
  if (!v) return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

// ---- Charts -----------------------------------------------------------------------

export interface Point { label: string; value: number | null; known?: number }

// Engagement by day (bucket 'day') or by month. Only posts with a known figure add to a bucket.
export function engagementSeries(rows: PostRow[], period: Pick<Period, 'startDay' | 'endDay' | 'bucket'>): Point[] {
  // Null: there were posts, but the network gave no figure for any of them.
  const sums = new Map<string, number | null>();
  for (const r of rows) {
    if (!r.day) continue;
    const key = period.bucket === 'day' ? r.day : r.day.slice(0, 7);
    const before = sums.get(key) ?? null;
    sums.set(key, r.engagement === null ? before : (before ?? 0) + r.engagement);
  }
  const keys: string[] = [];
  const s = parseDateInput(period.startDay), e = parseDateInput(period.endDay);
  if (!s || !e) return [];
  if (period.bucket === 'day') {
    for (let d = s; d <= e; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) keys.push(toDateInput(d));
  } else {
    for (let d = new Date(s.getFullYear(), s.getMonth(), 1); d <= e; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) keys.push(toDateInput(d).slice(0, 7));
  }
  return keys.map((k) => ({
    label: period.bucket === 'day' ? k.slice(8) + '/' + k.slice(5, 7) : MONTHS[Number(k.slice(5, 7)) - 1].slice(0, 3) + ' ' + k.slice(2, 4),
    value: sums.has(k) ? sums.get(k)! : 0,
  }));
}

export function platformSeries(rows: PostRow[]): Point[] {
  const by = new Map<string, PostRow[]>();
  for (const r of rows) {
    const l = by.get(r.platform);
    if (l) l.push(r); else by.set(r.platform, [r]);
  }
  return Array.from(by.entries())
    .map(([platform, list]) => {
      const t = sumKnown(list.map((r) => r.engagement));
      return { label: platform, value: t.total, known: t.known };
    })
    .sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
}

export function topPosts(rows: PostRow[], n = 10): PostRow[] {
  return rows.filter((r) => r.engagement !== null).sort((a, b) => (b.engagement as number) - (a.engagement as number)).slice(0, n);
}

export function accountSeries(rows: ProfileRow[]): Point[] {
  return rows
    .map((r) => ({ label: r.account, value: r.engagement, known: r.known.engagement }))
    .sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
}

// ---- Branding and saved data ------------------------------------------------------

export function safeColor(v: string, fallback = '#2563eb'): string {
  return /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback;
}

export interface PerformanceBranding { logo: string; color: string; name: string; notes: string }
export const CUSTOM_SECTIONS = ['summary', 'engagement_over_time', 'platforms', 'top_posts', 'accounts', 'table'] as const;
export type CustomSection = (typeof CUSTOM_SECTIONS)[number];

// The settings of the report builder, as saved in a template and with a report.
export interface ReportSettings {
  kind: ReportKind;
  format: ReportFormat;
  columns: string[];
  sections: CustomSection[];
  accounts: AccountSelection;
  period: RelativePeriod;
  branding: PerformanceBranding;
}

// Chart figures, worked out from all rows before the saved rows are cut to 1000.
export interface ReportCharts {
  over_time: Point[];
  by_platform: Point[];
  top_posts: PostRow[];
  by_account: Point[];
}

export interface PerformanceReportData {
  data_source: 'real';
  version: 2;
  generated_at: string;
  kind: ReportKind;
  format: ReportFormat;
  name: string;
  period: { start: string; end: string; label: string; bucket: 'day' | 'month' };
  scope: string;
  accounts: number;
  columns: string[];
  branding: PerformanceBranding;
  sections: CustomSection[];
  notes: string[];
  post_totals: PostTotals;
  profile_totals: ProfileTotals | null;
  charts: ReportCharts;
  rows: (PostRow | ProfileRow)[];
  rows_total: number;
  rows_truncated: boolean;
  // Lets a clone open the builder in the same way. Older reports do not have them.
  settings?: ReportSettings;
  period_input?: PeriodInput;
}

export interface BuildDataInput {
  kind: ReportKind;
  format: ReportFormat;
  name: string;
  period: Period;
  scope: string;
  accounts: ReportAccountRow[];
  posts: PostRow[];
  columns: string[];
  branding: PerformanceBranding;
  sections: CustomSection[];
  now?: Date;
}

export function reportNotes(accounts: ReportAccountRow[], period: Pick<Period, 'startDay'>): string[] {
  const notes = [COUNTS_NOTE];
  const f = followerStartNote(accounts, period.startDay);
  if (f) notes.push(f);
  return notes;
}

// The saved shape. Over 1000 rows: the first 1000 are kept and the totals still cover all rows.
export function buildReportData(i: BuildDataInput): PerformanceReportData {
  const profile = i.kind === 'profile' ? buildProfileRows(i.accounts, i.posts) : null;
  const rows: (PostRow | ProfileRow)[] = profile ?? i.posts;
  return {
    data_source: 'real',
    version: 2,
    generated_at: (i.now ?? new Date()).toISOString(),
    kind: i.kind,
    format: i.format,
    name: i.name,
    period: { start: i.period.startDay, end: i.period.endDay, label: i.period.label, bucket: i.period.bucket },
    scope: i.scope,
    accounts: i.accounts.length,
    columns: i.columns,
    branding: { ...i.branding, logo: safeHttpUrl(i.branding.logo) ?? '', color: safeColor(i.branding.color) },
    sections: i.sections,
    notes: reportNotes(i.accounts, i.period),
    post_totals: postTotals(i.posts),
    profile_totals: profile ? profileTotals(profile) : null,
    charts: {
      over_time: engagementSeries(i.posts, i.period),
      by_platform: platformSeries(i.posts),
      top_posts: topPosts(i.posts, 10),
      by_account: accountSeries(profile ?? buildProfileRows(i.accounts, i.posts)),
    },
    rows: rows.slice(0, MAX_SAVED_POSTS),
    rows_total: rows.length,
    rows_truncated: rows.length > MAX_SAVED_POSTS,
  };
}

// True for reports saved by this feature. Older reports have another shape of `data`.
export function isPerformanceData(data: unknown): data is PerformanceReportData {
  const d = data as { data_source?: unknown; version?: unknown; kind?: unknown; rows?: unknown } | null;
  return !!d && d.data_source === 'real' && d.version === 2 && (d.kind === 'post' || d.kind === 'profile') && Array.isArray(d.rows);
}

export function formatFigure(v: number | null | undefined): string {
  return v === null || v === undefined ? '\u2013' : v.toLocaleString('en-IN');
}

export { toDateInput };
