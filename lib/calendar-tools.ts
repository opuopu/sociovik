// Pure rules for the content calendar (ADR-021). No network, no React: tested with Deno.

export type DateFormat = 'dmy' | 'mdy' | 'ymd';
export interface CalendarSettings {
  dateFormat: DateFormat;
  hour12: boolean;
  weekStart: 0 | 1 | 6; // 0 Sunday, 1 Monday, 6 Saturday
  timeZone: string; // IANA name; '' = the browser's zone
  holidayCountry: 'none' | 'IN';
  confirmDrag: boolean;
}
export const DEFAULT_SETTINGS: CalendarSettings = { dateFormat: 'dmy', hour12: true, weekStart: 0, timeZone: '', holidayCountry: 'IN', confirmDrag: true };

export const DATE_FORMATS: { value: DateFormat; label: string }[] = [
  { value: 'dmy', label: 'Day / Month / Year' }, { value: 'mdy', label: 'Month / Day / Year' }, { value: 'ymd', label: 'Year / Month / Day' },
];
export const WEEK_STARTS: { value: 0 | 1 | 6; label: string }[] = [
  { value: 0, label: 'Sunday' }, { value: 1, label: 'Monday' }, { value: 6, label: 'Saturday' },
];
export const HOLIDAY_COUNTRIES: { value: CalendarSettings['holidayCountry']; label: string }[] = [
  { value: 'IN', label: 'India' }, { value: 'none', label: 'None' },
];
export const COMMON_ZONES = [
  'UTC', 'Asia/Kolkata', 'Asia/Dhaka', 'Asia/Dubai', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney', 'Europe/London', 'Europe/Berlin',
  'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
];

export function browserZone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
}
export function validZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
}

/** Reads saved settings. Anything unknown falls back to the default, so old or bad data cannot break the page. */
export function parseSettings(raw: unknown): CalendarSettings {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  return {
    dateFormat: o.dateFormat === 'mdy' || o.dateFormat === 'ymd' || o.dateFormat === 'dmy' ? o.dateFormat : d.dateFormat,
    hour12: typeof o.hour12 === 'boolean' ? o.hour12 : d.hour12,
    weekStart: o.weekStart === 1 || o.weekStart === 6 || o.weekStart === 0 ? o.weekStart : d.weekStart,
    timeZone: o.timeZone === '' || validZone(o.timeZone) ? (o.timeZone as string) : d.timeZone,
    holidayCountry: o.holidayCountry === 'none' || o.holidayCountry === 'IN' ? o.holidayCountry : d.holidayCountry,
    confirmDrag: typeof o.confirmDrag === 'boolean' ? o.confirmDrag : d.confirmDrag,
  };
}
export const zoneOf = (s: CalendarSettings): string => s.timeZone || browserZone();

// ---------- Time zone arithmetic ----------

export interface Wall { y: number; m: number; d: number; h: number; mi: number } // m is 1-12

export function wallIn(date: Date, tz: string): Wall {
  const p = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
  }).formatToParts(date);
  const n = (t: string) => Number(p.find((x) => x.type === t)?.value ?? 0);
  return { y: n('year'), m: n('month'), d: n('day'), h: n('hour') % 24, mi: n('minute') };
}
const wallAsUtc = (w: Wall) => Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi);
const offsetAt = (ms: number, tz: string) => wallAsUtc(wallIn(new Date(ms), tz)) - Math.floor(ms / 60000) * 60000;

/** The instant at which the clock in `tz` shows this wall time. A time inside a spring gap moves forward. */
export function instantOf(w: Wall, tz: string): Date {
  const guess = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi);
  const first = guess - offsetAt(guess, tz);
  return new Date(guess - offsetAt(first, tz));
}

export const pad = (n: number) => String(n).padStart(2, '0');
export const keyOf = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
/** Calendar day (YYYY-MM-DD) of an instant in the zone. */
export function dayKey(iso: string | Date, tz: string): string {
  const w = wallIn(typeof iso === 'string' ? new Date(iso) : iso, tz);
  return keyOf(w.y, w.m, w.d);
}
export function keyToDate(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
export function addDaysKey(key: string, n: number): string {
  const t = keyToDate(key); t.setUTCDate(t.getUTCDate() + n);
  return keyOf(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}
export const weekdayOf = (key: string): number => keyToDate(key).getUTCDay();

/** First day shown for the week that holds `key`. */
export function weekStartKey(key: string, weekStart: number): string {
  return addDaysKey(key, -((weekdayOf(key) - weekStart + 7) % 7));
}
export function monthGrid(year: number, month0: number, weekStart: number): { lead: number; days: number } {
  const first = keyOf(year, month0 + 1, 1);
  return { lead: (weekdayOf(first) - weekStart + 7) % 7, days: new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate() };
}
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const dayNames = (weekStart: number): string[] => Array.from({ length: 7 }, (_, i) => DAY_SHORT[(weekStart + i) % 7]);

export type CalendarView = 'list' | 'day' | 'week' | 'month';
/** The days (keys) covered by the view, `to` not included. */
export function viewRange(view: CalendarView, anchor: string, weekStart: number): { from: string; to: string } {
  if (view === 'day') return { from: anchor, to: addDaysKey(anchor, 1) };
  if (view === 'week') { const f = weekStartKey(anchor, weekStart); return { from: f, to: addDaysKey(f, 7) }; }
  const f = `${anchor.slice(0, 7)}-01`;
  const t = keyToDate(f); t.setUTCMonth(t.getUTCMonth() + 1);
  return { from: f, to: keyOf(t.getUTCFullYear(), t.getUTCMonth() + 1, 1) };
}
/** Moves the anchor by one step of the view. */
export function stepAnchor(view: CalendarView, anchor: string, by: -1 | 1): string {
  if (view === 'day') return addDaysKey(anchor, by);
  if (view === 'week') return addDaysKey(anchor, 7 * by);
  const t = keyToDate(`${anchor.slice(0, 7)}-01`); t.setUTCMonth(t.getUTCMonth() + by);
  return keyOf(t.getUTCFullYear(), t.getUTCMonth() + 1, 1);
}
/** Instants to read from the database: the range in the zone, one day wider on each side for safety. */
export function fetchWindow(range: { from: string; to: string }, tz: string): { from: string; to: string } {
  const a = keyToDate(addDaysKey(range.from, -1)); const b = keyToDate(addDaysKey(range.to, 1));
  const at = (t: Date) => instantOf({ y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), h: 0, mi: 0 }, tz).toISOString();
  return { from: at(a), to: at(b) };
}

// ---------- Text ----------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function formatDay(key: string, s: CalendarSettings): string {
  const [y, m, d] = key.split('-');
  return s.dateFormat === 'mdy' ? `${m}/${d}/${y}` : s.dateFormat === 'ymd' ? `${y}/${m}/${d}` : `${d}/${m}/${y}`;
}
export function formatDayLong(key: string, s: CalendarSettings): string {
  const [y, m, d] = key.split('-').map(Number);
  const name = DAY_SHORT[weekdayOf(key)];
  return s.dateFormat === 'mdy' ? `${name}, ${MONTHS[m - 1]} ${d}, ${y}` : s.dateFormat === 'ymd' ? `${y} ${MONTHS[m - 1]} ${d}, ${name}` : `${name}, ${d} ${MONTHS[m - 1]} ${y}`;
}
export function formatClock(h: number, mi: number, hour12: boolean): string {
  if (!hour12) return `${pad(h)}:${pad(mi)}`;
  return `${h % 12 || 12}:${pad(mi)} ${h < 12 ? 'AM' : 'PM'}`;
}
export function formatTime(iso: string | null | undefined, s: CalendarSettings): string {
  if (!iso) return '';
  const w = wallIn(new Date(iso), zoneOf(s));
  return formatClock(w.h, w.mi, s.hour12);
}
export function formatDateTime(iso: string | null | undefined, s: CalendarSettings): string {
  if (!iso) return '';
  const w = wallIn(new Date(iso), zoneOf(s));
  return `${formatDayLong(keyOf(w.y, w.m, w.d), s)}, ${formatClock(w.h, w.mi, s.hour12)}`;
}

// ---------- Posts and filters ----------

export type PostType = 'image' | 'carousel' | 'video' | 'text' | 'document' | 'story';
export const POST_TYPES: { value: PostType; label: string }[] = [
  { value: 'image', label: 'Image' }, { value: 'carousel', label: 'Carousel' }, { value: 'video', label: 'Video' },
  { value: 'text', label: 'Text' }, { value: 'document', label: 'Document' }, { value: 'story', label: 'Story' },
];
export type StatusGroup = 'queued' | 'pending' | 'delivered' | 'draft';
export const STATUS_GROUPS: { value: StatusGroup; label: string }[] = [
  { value: 'queued', label: 'Queued' }, { value: 'pending', label: 'Pending review' }, { value: 'delivered', label: 'Delivered' }, { value: 'draft', label: 'Drafts' },
];

export interface CalendarPostLike {
  id: string; status: string; platform: string; content?: string | null; title?: string | null; content_type?: string | null;
  media_urls?: string[] | null; social_account_id: string | null; user_id: string; scheduled_at: string | null;
  approval_status?: string | null;
}

const VIDEO_EXT = /\.(mp4|mov|m4v|webm|avi)(\?|#|$)/i;
const DOC_EXT = /\.(pdf|docx?|pptx?)(\?|#|$)/i;
export function postType(p: Pick<CalendarPostLike, 'content_type' | 'media_urls'>): PostType {
  const t = p.content_type ?? '';
  const media = p.media_urls ?? [];
  if (t === 'story') return 'story';
  if (t === 'pdf') return 'document';
  if (t === 'carousel' || media.length > 1) return 'carousel';
  if (t === 'video' || t === 'reel' || t === 'short') return 'video';
  if (media.length === 1) return VIDEO_EXT.test(media[0]) ? 'video' : DOC_EXT.test(media[0]) ? 'document' : 'image';
  if (t === 'image') return 'image';
  return 'text';
}
export function statusGroup(p: Pick<CalendarPostLike, 'status' | 'approval_status'>): StatusGroup {
  if (p.status === 'published') return 'delivered';
  if (p.status === 'pending_approval' || p.approval_status === 'pending') return 'pending';
  if (p.status === 'draft') return 'draft';
  return 'queued'; // scheduled, queued, publishing, failed (still on the calendar)
}

export interface CalendarFilter {
  accounts: string[]; teams: string[]; clients: string[]; tags: string[]; platforms: string[];
  statuses: (StatusGroup | 'note')[]; types: PostType[]; search: string;
}
export const NO_CALENDAR_FILTER: CalendarFilter = { accounts: [], teams: [], clients: [], tags: [], platforms: [], statuses: [], types: [], search: '' };

export interface FilterContext {
  teamAccounts: Record<string, string[]>; // team id -> account ids
  tagPosts: Record<string, string[]>; // post id -> tag ids
}
/** An empty list means "no limit" for that section. */
export function matchesFilter(p: CalendarPostLike, f: CalendarFilter, ctx: FilterContext): boolean {
  if (f.accounts.length && !(p.social_account_id && f.accounts.includes(p.social_account_id))) return false;
  if (f.teams.length) {
    const ids = new Set(f.teams.flatMap((t) => ctx.teamAccounts[t] ?? []));
    if (!(p.social_account_id && ids.has(p.social_account_id))) return false;
  }
  if (f.clients.length && !f.clients.includes(p.user_id)) return false;
  if (f.tags.length) {
    const have = ctx.tagPosts[p.id] ?? [];
    if (!f.tags.some((t) => have.includes(t))) return false;
  }
  if (f.platforms.length && !f.platforms.includes(p.platform)) return false;
  if (f.statuses.length && !f.statuses.includes(statusGroup(p))) return false; // only 'note' chosen: no posts
  if (f.types.length && !f.types.includes(postType(p))) return false;
  const q = f.search.trim().toLowerCase();
  if (q && !`${p.title ?? ''} ${p.content ?? ''}`.toLowerCase().includes(q)) return false;
  return true;
}
/** Notes show when no status is chosen, or when Notes is chosen. */
export const notesVisible = (f: CalendarFilter): boolean => f.statuses.length === 0 || f.statuses.includes('note');

/** Number of sections that limit the result, for the badge on the filter button. */
export function filterCount(f: CalendarFilter): number {
  return [f.accounts, f.teams, f.clients, f.tags, f.platforms, f.statuses, f.types].filter((l) => l.length > 0).length;
}
export const toggleIn = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

// ---------- Drag and drop ----------

/** New instant when a post moves to another day: same clock time in the zone. Null when the day is the same. */
export function movedTo(iso: string, targetKey: string, tz: string): Date | null {
  const w = wallIn(new Date(iso), tz);
  if (keyOf(w.y, w.m, w.d) === targetKey) return null;
  const [y, m, d] = targetKey.split('-').map(Number);
  return instantOf({ y, m, d, h: w.h, mi: w.mi }, tz);
}
/** Only a post that is waiting for its time may be moved, and never into the past. */
export function canDrag(p: Pick<CalendarPostLike, 'status'>): boolean {
  return p.status === 'scheduled' || p.status === 'queued' || p.status === 'draft';
}
export function dropProblem(target: Date, now: Date = new Date()): string | null {
  return target.getTime() < now.getTime() + 60_000 ? 'That time has already passed. Pick a later day.' : null;
}

// ---------- Notes ----------

export interface CalendarNote { id: string; note_date: string; body: string; user_id: string }
export function noteProblem(body: string, date: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Pick a date.';
  if (!body.trim()) return 'Write the note first.';
  if (body.trim().length > 500) return 'A note can have 500 characters at most.';
  return null;
}
/** "+N more" count when only `shown` posts fit in a day. */
export const moreCount = (total: number, shown: number): number => Math.max(0, total - shown);
