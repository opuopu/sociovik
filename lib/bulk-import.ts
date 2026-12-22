// Bulk import, version 2: schedule many posts in bulk, or save captions and media links to the library.
// Pure rules only (no React, no database), so they can be tested alone. Saving posts reuses runImport
// from post-import.ts, which saves in batches and is safe to repeat.

// @ts-ignore -- the .ts ending lets Deno run the tests; the Next.js build resolves it as well
import { parseCsv, detectDelimiter } from './csv-import.ts';
// @ts-ignore -- the .ts ending lets Deno run the tests; the Next.js build resolves it as well
import { PLATFORM_PUBLISH_CONFIG, MEDIA_REQUIRED_PLATFORMS, textUsage } from './publish.ts';
// @ts-ignore -- the .ts ending lets Deno run the tests; the Next.js build resolves it as well
import { isVideoUrl, mediaProblems } from './media-checks.ts';
// @ts-ignore -- the .ts ending lets Deno run the tests; the Next.js build resolves it as well
import { checkFirstComment, cleanFirstComment } from './post-options.ts';
// @ts-ignore -- the .ts ending lets Deno run the tests; the Next.js build resolves it as well
import { rowScheduledAt, rowStatus } from './compose-plan.ts';
// @ts-ignore -- the .ts ending lets Deno run the tests; the Next.js build resolves it as well
import { matchAccountToken, type ImportAccount, type ImportGroup, type ImportOutcome } from './post-import.ts';

export const BULK_MAX_ROWS = 500;
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_IMAGES = 10;
export const MAX_TAGS_PER_ROW = 10;
export const TAG_MAX = 40;
export const CAPTION_MAX = 5000;
const MIN_LEAD_MS = 60_000;

export type BulkMode = 'schedule' | 'library';

/** The row limit: 500, or the plan's batch size when that is lower. */
export function rowLimit(planBatch: number | null | undefined): number {
  return typeof planBatch === 'number' && planBatch > 0 ? Math.min(BULK_MAX_ROWS, planBatch) : BULK_MAX_ROWS;
}

// ── Reading the file ──────────────────────────────────────────────────────────

export interface BulkRow {
  line: number; // the header row is 1, the first post is 2
  text: string;
  media: string;
  when: string;
  comment: string;
  tags: string;
  accounts: string;
}

export const BULK_HEADERS = ['text', 'media urls', 'date time', 'first comment', 'tags', 'account ids'] as const;

const ALIASES: Record<string, 'text' | 'media' | 'when' | 'date' | 'time' | 'comment' | 'tags' | 'accounts'> = {
  text: 'text', caption: 'text', content: 'text', post: 'text', message: 'text',
  'media urls': 'media', 'media url': 'media', 'media link': 'media', 'media links': 'media', media: 'media', 'media_urls': 'media', 'image urls': 'media',
  'date time': 'when', 'date/time': 'when', datetime: 'when', 'date and time': 'when', 'date_time': 'when', 'scheduled at': 'when', 'publish time': 'when', when: 'when',
  date: 'date', time: 'time',
  'first comment': 'comment', 'first_comment': 'comment', comment: 'comment',
  tags: 'tags', tag: 'tags', labels: 'tags',
  'account ids': 'accounts', 'account id': 'accounts', accounts: 'accounts', account: 'accounts', 'account_ids': 'accounts',
};

const pad = (n: number) => String(n).padStart(2, '0');
const csvCell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** A sample file with dates in the future. `accountId` is optional: the last column may stay empty. */
export function sampleCsv(now: Date = new Date()): string {
  const day = (n: number) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + n);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const rows = [
    [...BULK_HEADERS],
    ['Our new menu is out. Come and taste it.', 'https://example.com/menu.jpg;https://example.com/menu-2.jpg', `${day(2)} 10:00`, 'Book a table at the link in our bio', 'menu;launch', ''],
    ['Behind the scenes at the bakery.', 'https://example.com/bakery.mp4', `${day(3)} 6:30 PM`, '', 'bakery', ''],
    ['A text-only post.\nTwo lines in one cell, in quotes.', '', `${day(4)} 09:15`, '', '', ''],
  ];
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export interface BulkParsed { rows: BulkRow[]; error: string | null }

export function parseBulkCsv(input: string, maxRows: number = BULK_MAX_ROWS): BulkParsed {
  const rows = parseCsv(input, detectDelimiter(input));
  if (rows.length === 0) return { rows: [], error: 'The file is empty.' };
  const index: Partial<Record<'text' | 'media' | 'when' | 'date' | 'time' | 'comment' | 'tags' | 'accounts', number>> = {};
  rows[0].forEach((h, i) => {
    const key = ALIASES[h.replace(/^\ufeff/, '').trim().toLowerCase()];
    if (key && index[key] === undefined) index[key] = i;
  });
  if (index.text === undefined) return { rows: [], error: 'The first row must name a "text" column. Download the sample file to see the format.' };
  const data = rows.slice(1).filter((cols) => cols.some((c) => c.trim() !== ''));
  if (data.length === 0) return { rows: [], error: 'The file has a header but no rows.' };
  if (data.length > maxRows) return { rows: [], error: `The file has ${data.length} rows. The limit is ${maxRows}. Split it into smaller files.` };
  const get = (cols: string[], k: keyof typeof index) => (index[k] === undefined ? '' : (cols[index[k] as number] ?? '').trim());
  return {
    rows: data.map((cols, i) => ({
      line: i + 2,
      text: get(cols, 'text'),
      media: get(cols, 'media'),
      when: get(cols, 'when') || [get(cols, 'date'), get(cols, 'time')].filter(Boolean).join(' '),
      comment: get(cols, 'comment'),
      tags: get(cols, 'tags'),
      accounts: get(cols, 'accounts'),
    })),
    error: null,
  };
}

// ── Date and time in the workspace time zone ─────────────────────────────────

export function validTimeZone(tz: string | null | undefined): string {
  if (!tz) return 'UTC';
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return tz; } catch { return 'UTC'; }
}

function zoneParts(ms: number, tz: string) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p: Record<string, number> = {};
  for (const x of f.formatToParts(new Date(ms))) if (x.type !== 'literal') p[x.type] = +x.value;
  return p;
}

function zoneOffset(ms: number, tz: string): number {
  const p = zoneParts(ms, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/** The moment (UTC ISO) of a wall-clock time in a time zone. Null for a time that does not exist (clock change). */
export function zonedToUtc(y: number, mo: number, d: number, h: number, mi: number, timeZone: string): string | null {
  const tz = validTimeZone(timeZone);
  const guess = Date.UTC(y, mo - 1, d, h, mi, 0);
  if (new Date(guess).getUTCMonth() !== mo - 1 || new Date(guess).getUTCDate() !== d || h > 23 || mi > 59) return null;
  const first = guess - zoneOffset(guess, tz);
  const t = guess - zoneOffset(first, tz);
  const p = zoneParts(t, tz);
  if (p.year !== y || p.month !== mo || p.day !== d || p.hour !== h || p.minute !== mi) return null;
  return new Date(t).toISOString();
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const DATE_PATTERNS = [
  /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/,
  /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/,
  /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?,?\s+(\d{4})$/i,
  /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i,
];
const readableDate = (s: string) => DATE_PATTERNS.some((p) => p.test(s.trim()));
const unreadableDate = (s: string) => `Could not read the date "${s.slice(0, 40)}". Use a format like 2027-01-10 10:00.`;


/**
 * Date and time of one cell, read in the workspace time zone. Accepted: 2026-12-31 18:30, 2026-12-31T18:30,
 * 31/12/2026 6:30 PM (day first), 31-12-2026 18:30, 31 Dec 2026 6pm, Dec 31, 2026 18:30.
 * A cell with Z or an offset (2026-12-31T18:30:00+05:30) is taken as that exact moment.
 */
export function parseDateTime(raw: string, timeZone: string): { iso: string | null; error: string | null } {
  const s = raw.trim().replace(/\s+/g, ' ');
  if (!s) return { iso: null, error: 'Date and time are missing.' };
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?\s?(Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const ms = Date.parse(s.replace(' ', 'T').replace(/\s/g, ''));
    return Number.isNaN(ms) ? { iso: null, error: 'Date or time is not valid.' } : { iso: new Date(ms).toISOString(), error: null };
  }
  const tm = /(?:^|[\sT,]|\bat\s)(?:(\d{1,2})[:.](\d{2})(?::\d{2})?\s*(am|pm)?|(\d{1,2})\s*(am|pm))$/i.exec(s);
  if (!tm) {
    // A readable date without a time: the time is missing. Anything else: the date could not be read.
    return { iso: null, error: readableDate(s) ? 'The time is missing. Use a date and a time, like 2026-12-31 18:30.' : unreadableDate(s) };
  }
  let hh = +(tm[1] ?? tm[4]);
  const mm = tm[2] ? +tm[2] : 0;
  const ap = (tm[3] ?? tm[5] ?? '').toLowerCase();
  if (ap) {
    if (hh < 1 || hh > 12) return { iso: null, error: 'The hour is not valid for AM or PM.' };
    hh = (hh % 12) + (ap === 'pm' ? 12 : 0);
  }
  const datePart = s.slice(0, tm.index).replace(/[\sT,]+$/i, '').replace(/\s*at$/i, '').trim();
  let y = 0, m = 0, d = 0;
  let r: RegExpExecArray | null;
  if ((r = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(datePart))) { y = +r[1]; m = +r[2]; d = +r[3]; }
  else if ((r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(datePart))) { d = +r[1]; m = +r[2]; y = +r[3]; }
  else if ((r = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?,?\s+(\d{4})$/i.exec(datePart))) { d = +r[1]; m = MONTHS.indexOf(r[2].slice(0, 3).toLowerCase()) + 1; y = +r[3]; }
  else if ((r = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i.exec(datePart))) { m = MONTHS.indexOf(r[1].slice(0, 3).toLowerCase()) + 1; d = +r[2]; y = +r[3]; }
  else return { iso: null, error: unreadableDate(raw.trim()) };
  if (m < 1 || m > 12 || d < 1) return { iso: null, error: unreadableDate(raw.trim()) };
  const iso = zonedToUtc(y, m, d, hh, mm, timeZone);
  return iso ? { iso, error: null } : { iso: null, error: 'This date and time does not exist (for example 31 February, or a time skipped by a clock change).' };
}

// ── Media and tags ────────────────────────────────────────────────────────────

/** True for a public web address: http or https, no password in it, not this machine or a private network. */
export function isPublicHttpUrl(value: string): boolean {
  let u: URL;
  try { u = new URL(value); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  if (u.username || u.password) return false;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return false;
  if (h.includes(':')) return !(h === '::1' || h === '::' || /^(fc|fd|fe80)/.test(h) || h.startsWith('::ffff:'));
  const ip = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ip) {
    const [a, b] = [+ip[1], +ip[2]];
    if (a === 10 || a === 127 || a === 0 || a >= 224) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    return true;
  }
  return h.includes('.');
}

export function splitList(v: string): string[] {
  return v.split(';').map((t) => t.trim()).filter(Boolean);
}

export function normalizeTag(t: string): string {
  return t.trim().replace(/^#+/, '').trim();
}

export function mediaKind(url: string): 'image' | 'video' {
  return isVideoUrl(url) ? 'video' : 'image';
}

/** Problems with the media of one row: one video, or several images, public web addresses only. */
export function mediaListProblems(urls: string[]): string[] {
  const out: string[] = [];
  for (const u of urls) if (!isPublicHttpUrl(u)) out.push(`Media link is not a public web address (http or https): ${u.slice(0, 80)}`);
  if (out.length > 0) return out;
  const videos = urls.filter((u) => isVideoUrl(u)).length;
  if (videos > 1) out.push('Use one video, or several images. This row has more than one video.');
  else if (videos === 1 && urls.length > 1) out.push('Use one video, or several images. Do not mix a video with other files.');
  if (urls.length - videos > MAX_IMAGES) out.push(`A post can have ${MAX_IMAGES} images at most.`);
  if (new Set(urls).size !== urls.length) out.push('The same media link is listed twice.');
  return out;
}

// ── Validation ────────────────────────────────────────────────────────────────

export interface BulkContext {
  mode: BulkMode;
  timeZone: string;
  now: number;
  accounts: ImportAccount[];
  groups: ImportGroup[];
  /** Accounts chosen in step 3. Used for rows with no account of their own. */
  defaultAccountIds: string[];
  /** Step 3 and saving need an account on every row; step 2 does not. */
  requireAccounts: boolean;
  existingTags: string[];
  canCreateTags: boolean;
}

export interface BulkResolved extends BulkRow {
  scheduledAt: string | null;
  mediaUrls: string[];
  tagNames: string[]; // as typed, or as the existing tag is written
  newTags: string[];
  ownAccountIds: string[];
  accountIds: string[];
  errors: string[];
  notes: string[]; // not blocking
}

const label = (p: string) => PLATFORM_PUBLISH_CONFIG[p]?.label ?? p;

export function validateBulkRows(rows: BulkRow[], ctx: BulkContext): BulkResolved[] {
  const byId = new Map(ctx.accounts.map((a) => [a.id, a]));
  const known = new Map(ctx.existingTags.map((t) => [t.toLowerCase(), t]));
  const sched = ctx.mode === 'schedule';
  const out: BulkResolved[] = rows.map((row) => {
    const errors: string[] = [];
    const notes: string[] = [];
    const text = row.text.trim();
    const mediaUrls = splitList(row.media);
    if (!text && mediaUrls.length === 0) errors.push('The row has no text and no media.');
    if (text.length > (sched ? 63206 : CAPTION_MAX)) errors.push(`The text is too long (${text.length} characters).`);
    errors.push(...mediaListProblems(mediaUrls));

    // Tags: ";" separated. A tag that does not exist is created only when the person may.
    const tagNames: string[] = [];
    const newTags: string[] = [];
    for (const raw of splitList(row.tags)) {
      const t = normalizeTag(raw);
      if (!t) continue;
      if (t.length > TAG_MAX) { errors.push(`The tag "${t.slice(0, 20)}..." is longer than ${TAG_MAX} characters.`); continue; }
      const existing = known.get(t.toLowerCase());
      const name = existing ?? t;
      if (tagNames.some((x) => x.toLowerCase() === name.toLowerCase())) continue;
      tagNames.push(name);
      if (!existing) {
        if (ctx.canCreateTags) newTags.push(name);
        else errors.push(`The tag "${t}" does not exist, and your role cannot create tags. Ask an owner, admin or manager.`);
      }
    }
    if (tagNames.length > MAX_TAGS_PER_ROW) errors.push(`A post can have ${MAX_TAGS_PER_ROW} tags at most.`);

    let scheduledAt: string | null = null;
    let ownAccountIds: string[] = [];
    let accountIds: string[] = [];
    if (sched) {
      const w = parseDateTime(row.when, ctx.timeZone);
      scheduledAt = w.iso;
      if (w.error) errors.push(w.error);
      else if (w.iso && Date.parse(w.iso) < ctx.now + MIN_LEAD_MS) errors.push('The time is in the past. Schedule at least one minute from now.');

      for (const token of splitList(row.accounts)) {
        const m = byId.has(token) ? { ids: [token], error: null } : matchAccountToken(token, ctx.accounts, ctx.groups);
        if (m.error) errors.push(m.error.startsWith('"') ? m.error : `${m.error}`);
        for (const id of m.ids) if (!ownAccountIds.includes(id)) ownAccountIds.push(id);
      }
      accountIds = ownAccountIds.length > 0 ? ownAccountIds : ctx.defaultAccountIds.filter((id) => byId.has(id));
      if (ctx.requireAccounts && accountIds.length === 0) errors.push('No account. Choose accounts in step 3, or put account ids in this row.');
      const targets = accountIds.map((id) => byId.get(id)).filter((a): a is ImportAccount => !!a);
      for (const a of targets) {
        if (a.connection_status && a.connection_status !== 'connected') errors.push(`${a.name || a.handle} is not connected. Reconnect it on the Accounts page.`);
      }
      const platforms = Array.from(new Set(targets.map((a) => a.platform)));
      // Network limits: with accounts they block; before accounts are chosen they are a note.
      const checkList = platforms.length > 0 ? platforms : Array.from(new Set(ctx.accounts.map((a) => a.platform)));
      const over: string[] = [];
      for (const p of checkList) {
        const u = textUsage(p, text, mediaUrls.length > 0);
        if (u.over) over.push(`${label(p)} (${u.length} of ${u.limit})`);
      }
      if (over.length > 0) (platforms.length > 0 ? errors : notes).push(`Text is too long for ${over.join(', ')}.`);
      for (const p of platforms) {
        if (MEDIA_REQUIRED_PLATFORMS.includes(p) && mediaUrls.length === 0) errors.push(`${label(p)} needs an image or video. Add a media URL.`);
      }
      if (platforms.length > 0 && mediaUrls.length > 0 && errors.every((e) => !e.startsWith('Media link') && !e.startsWith('Use one video'))) {
        const problems = mediaProblems(platforms, mediaUrls.map((url) => ({ url })));
        for (const [p, v] of Object.entries(problems)) for (const m of v.blocking) errors.push(`${label(p)}: ${m}`);
      }
      const c = checkFirstComment(row.comment, platforms);
      if (c.error) errors.push(c.error);
      else if (c.warning) notes.push(c.warning);
    }
    return { ...row, scheduledAt, mediaUrls, tagNames, newTags, ownAccountIds, accountIds, errors: Array.from(new Set(errors)), notes };
  });

  // The same content twice in one file is refused for the later row.
  const first = new Map<string, number>();
  for (const r of out) {
    if (r.errors.length > 0) continue;
    const sig = [r.scheduledAt ?? '', r.text, r.mediaUrls.join(' '), r.comment, r.accountIds.slice().sort().join(',')].join('\u0001');
    const earlier = first.get(sig);
    if (earlier === undefined) first.set(sig, r.line);
    else r.errors.push(`Same as row ${earlier}.`);
  }
  return out;
}

/**
 * One count of problem rows for steps 2 and 3. A row whose only error is "No account" is not a problem
 * of the row: the person has not chosen accounts yet. It is counted apart in `noAccount`.
 */
export const NO_ACCOUNT_ERROR_PREFIX = 'No account.';
export function countProblems(rows: BulkResolved[]): { problems: number; noAccount: number } {
  let problems = 0, noAccount = 0;
  for (const r of rows) {
    if (r.errors.length === 0) continue;
    if (r.errors.every((e) => e.startsWith(NO_ACCOUNT_ERROR_PREFIX))) noAccount += 1; else problems += 1;
  }
  return { problems, noAccount };
}

export interface BulkSummary { total: number; valid: number; invalid: number; posts: number }

export function summarizeBulk(rows: BulkResolved[]): BulkSummary {
  const ok = rows.filter((r) => r.errors.length === 0);
  return { total: rows.length, valid: ok.length, invalid: rows.length - ok.length, posts: ok.reduce((n, r) => n + Math.max(1, r.accountIds.length), 0) };
}

/** An error for the whole file: too many rows, or too many posts (rows times accounts). */
export function bulkFileProblem(rows: BulkResolved[], mode: BulkMode, maxRows: number, maxPosts = 2000): string | null {
  if (rows.length > maxRows) return `You have ${rows.length} rows. The limit is ${maxRows}.`;
  if (mode === 'schedule') {
    const posts = rows.filter((r) => r.errors.length === 0).reduce((n, r) => n + r.accountIds.length, 0);
    if (posts > maxPosts) return `This would make ${posts} posts. The limit is ${maxPosts}. Choose fewer accounts or split the file.`;
  }
  return null;
}

/** Tag names to create: valid rows only, each name once. */
export function tagsToCreate(rows: BulkResolved[]): string[] {
  const seen = new Map<string, string>();
  for (const r of rows) if (r.errors.length === 0) for (const t of r.newTags) if (!seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
  return Array.from(seen.values());
}

// ── Plan: posts ───────────────────────────────────────────────────────────────

export interface BulkPost {
  key: string;
  line: number;
  accountId: string;
  platform: string;
  content: string;
  title: string;
  mediaUrls: string[];
  linkUrl: string;
  scheduledAt: string | null;
  firstComment: string | null;
  tagNames: string[];
}

function hash(s: string, seed: number): string {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/** The same content on the same account always gives the same key, so a repeated import does not save twice. */
export function bulkPostKey(r: BulkResolved, accountId: string): string {
  return `${bulkRowKey(r)}-${accountId}`;
}

/** The key of one row. The server adds the account id, which gives bulkPostKey. */
export function bulkRowKey(r: BulkResolved): string {
  const sig = [r.scheduledAt, r.text, r.mediaUrls.join(' '), r.comment, r.tagNames.join(',')].join('\u0001');
  return `bulk-${hash(sig, 2166136261)}${hash(sig, 40503)}`;
}

export function planBulkPosts(rows: BulkResolved[], accounts: ImportAccount[]): BulkPost[] {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const used = new Set<string>();
  const out: BulkPost[] = [];
  for (const r of rows) {
    if (r.errors.length > 0 || !r.scheduledAt) continue;
    for (const id of r.accountIds) {
      const a = byId.get(id);
      if (!a) continue;
      const key = bulkPostKey(r, id);
      if (used.has(key)) continue;
      used.add(key);
      out.push({
        key, line: r.line, accountId: id, platform: a.platform, content: r.text, title: r.text.slice(0, 80) || 'Imported post',
        mediaUrls: r.mediaUrls, linkUrl: '', scheduledAt: r.scheduledAt, firstComment: cleanFirstComment(r.comment), tagNames: r.tagNames,
      });
    }
  }
  return out;
}

/** The row to store. Same fields as the composer, plus the first comment. Never "publishing": a post is scheduled or waits as a draft. */
export function toBulkInsertRow(p: BulkPost, needs: boolean, userId: string, workspaceId: string) {
  return {
    user_id: userId,
    workspace_id: workspaceId,
    social_account_id: p.accountId,
    platform: p.platform,
    content: p.content,
    title: p.title,
    status: rowStatus('schedule', needs),
    scheduled_at: rowScheduledAt('schedule', p.scheduledAt, null),
    media_urls: p.mediaUrls,
    link_url: p.linkUrl,
    first_comment: p.firstComment,
    metadata: { import_key: p.key, bulk_import: true },
  };
}

// ── Plan: library ─────────────────────────────────────────────────────────────

export interface LibraryCaption { line: number; title: string; content: string; tags: string[] }
export interface LibraryMedia { line: number; name: string; url: string; type: 'image' | 'video'; tags: string[] }
export interface LibraryPlan { captions: LibraryCaption[]; media: LibraryMedia[] }

export function mediaNameFromUrl(url: string): string {
  try {
    const last = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() ?? '');
    return (last || new URL(url).hostname).slice(0, 120);
  } catch { return url.slice(0, 120); }
}

export function planLibrary(rows: BulkResolved[]): LibraryPlan {
  const plan: LibraryPlan = { captions: [], media: [] };
  const seenMedia = new Set<string>();
  for (const r of rows) {
    if (r.errors.length > 0) continue;
    const text = r.text.trim();
    if (text) plan.captions.push({ line: r.line, title: text.replace(/\s+/g, ' ').slice(0, 80), content: text, tags: r.tagNames });
    for (const url of r.mediaUrls) {
      if (seenMedia.has(url)) continue;
      seenMedia.add(url);
      plan.media.push({ line: r.line, name: mediaNameFromUrl(url), url, type: mediaKind(url), tags: r.tagNames });
    }
  }
  return plan;
}

export function toCaptionInsert(c: LibraryCaption, userId: string, workspaceId: string, folderId: string | null) {
  return { user_id: userId, workspace_id: workspaceId, title: c.title, content: c.content, platform: 'general', content_type: 'post', tags: c.tags, folder_id: folderId };
}

export function toMediaInsert(m: LibraryMedia, userId: string, workspaceId: string, folderId: string | null) {
  return { workspace_id: workspaceId, name: m.name, file_url: m.url, file_type: m.type, tags: m.tags, folder_id: folderId, uploaded_by: userId, metadata: { source: 'bulk_import', external: true } };
}

export interface LibraryDeps {
  insertCaptions: (rows: ReturnType<typeof toCaptionInsert>[]) => Promise<void>;
  insertMedia: (rows: ReturnType<typeof toMediaInsert>[]) => Promise<void>;
}

export interface LibraryOutcome { captions: number; media: number; existing?: number; failed: { lines: number[]; error: string }[] }

export async function runLibraryImport(
  plan: LibraryPlan, ctx: { userId: string; workspaceId: string; folderId: string | null; batchSize?: number }, deps: LibraryDeps,
  onProgress?: (done: number, total: number) => void,
): Promise<LibraryOutcome> {
  const size = ctx.batchSize ?? 50;
  const out: LibraryOutcome = { captions: 0, media: 0, failed: [] };
  const total = plan.captions.length + plan.media.length;
  let done = 0;
  onProgress?.(0, total);
  for (let i = 0; i < plan.captions.length; i += size) {
    const part = plan.captions.slice(i, i + size);
    try { await deps.insertCaptions(part.map((c) => toCaptionInsert(c, ctx.userId, ctx.workspaceId, ctx.folderId))); out.captions += part.length; }
    catch (e: any) { out.failed.push({ lines: part.map((c) => c.line), error: e?.message ?? 'Request failed' }); }
    done += part.length; onProgress?.(done, total);
  }
  for (let i = 0; i < plan.media.length; i += size) {
    const part = plan.media.slice(i, i + size);
    try { await deps.insertMedia(part.map((m) => toMediaInsert(m, ctx.userId, ctx.workspaceId, ctx.folderId))); out.media += part.length; }
    catch (e: any) { out.failed.push({ lines: part.map((m) => m.line), error: e?.message ?? 'Request failed' }); }
    done += part.length; onProgress?.(done, total);
  }
  return out;
}

/** Counts of each network limit, for the help panel in step 2. */
export function networkLimits(platforms: string[]): { platform: string; label: string; maxChars: number }[] {
  return Array.from(new Set(platforms)).filter((p) => PLATFORM_PUBLISH_CONFIG[p]).map((p) => ({ platform: p, label: label(p), maxChars: PLATFORM_PUBLISH_CONFIG[p].maxChars }));
}

// ── Saving through the server (bulk_import_posts, ADR-034) ───────────────────
// The server checks every row again and saves posts and tag links together. These helpers only
// shape the rows, cut them into calls and read the answer.

export interface BulkRpcRow {
  key: string;
  text: string;
  media_urls: string[];
  tags: string[];
  scheduled_at?: string | null;
  first_comment?: string | null;
  account_ids?: string[];
  status?: 'scheduled' | 'draft';
  folder_id?: string | null;
}

export interface BulkRpcItem { line: number; posts: number; row: BulkRpcRow }

export interface BulkRpcResult {
  key: string | null;
  error: string | null;
  items: { result?: string; status?: string | null; approval_status?: string | null; changed?: boolean; kind?: string }[];
}

/** Valid rows only, in the shape bulk_import_posts reads. A key is never sent twice. */
export function toRpcRows(rows: BulkResolved[], mode: BulkMode, folderId: string | null = null): BulkRpcItem[] {
  const out: BulkRpcItem[] = [];
  const used = new Set<string>();
  for (const r of rows) {
    if (r.errors.length > 0) continue;
    const text = r.text.trim();
    let item: BulkRpcItem;
    if (mode === 'schedule') {
      if (!r.scheduledAt || r.accountIds.length === 0) continue;
      item = {
        line: r.line, posts: r.accountIds.length,
        row: { key: bulkRowKey(r), text, media_urls: r.mediaUrls, tags: r.tagNames, scheduled_at: r.scheduledAt, first_comment: cleanFirstComment(r.comment), account_ids: r.accountIds, status: 'scheduled' },
      };
    } else {
      const sig = [text, r.mediaUrls.join(' ')].join('\u0001');
      item = {
        line: r.line, posts: (text ? 1 : 0) + r.mediaUrls.length,
        row: { key: `lib-${hash(sig, 2166136261)}${hash(sig, 40503)}`, text, media_urls: r.mediaUrls, tags: r.tagNames, folder_id: folderId },
      };
    }
    if (used.has(item.row.key)) continue;
    used.add(item.row.key);
    out.push(item);
  }
  return out;
}

/** Calls of at most 50 rows and about 100 posts, so one call stays short. */
export function chunkRpcRows(items: BulkRpcItem[], maxRows = 50, maxPosts = 100): BulkRpcItem[][] {
  const out: BulkRpcItem[][] = [];
  let part: BulkRpcItem[] = [];
  let posts = 0;
  for (const it of items) {
    if (part.length > 0 && (part.length >= maxRows || posts + it.posts > maxPosts)) { out.push(part); part = []; posts = 0; }
    part.push(it);
    posts += it.posts;
  }
  if (part.length > 0) out.push(part);
  return out;
}

export function emptyOutcome(): ImportOutcome {
  return { created: 0, alreadyThere: 0, promoted: 0, blocked: [], expired: { keys: [], lines: [] }, failed: [], submitError: null, unsentIds: [] };
}

function addFailure(failed: { lines: number[]; error: string; keys?: string[] }[], line: number, key: string, error: string) {
  const same = failed.find((f) => f.error === error);
  if (same) { same.lines.push(line); same.keys?.push(key); }
  else failed.push({ keys: [key], lines: [line], error });
}

/** Adds the answer of one call to the outcome. `error` is set when the whole call failed. */
export function addScheduleResults(out: ImportOutcome, sent: BulkRpcItem[], results: BulkRpcResult[] | null, error: string | null): ImportOutcome {
  const byKey = new Map((results ?? []).map((r) => [r.key, r]));
  for (const it of sent) {
    const r = byKey.get(it.row.key);
    const problem = error ?? (r ? r.error : 'No answer for this row. Try again.');
    if (problem) { addFailure(out.failed, it.line, it.row.key, problem); continue; }
    for (const p of r?.items ?? []) {
      if (p.result === 'created') { out.created += 1; continue; }
      out.alreadyThere += 1;
      if (p.changed && p.status === 'scheduled') out.promoted += 1;
      const status = p.status ?? '';
      if (status && status !== 'draft' && status !== 'scheduled') {
        const b = out.blocked.find((x) => x.status === status);
        if (b) b.count += 1; else out.blocked.push({ status, count: 1 });
      }
    }
  }
  return out;
}

export function addLibraryResults(out: LibraryOutcome, sent: BulkRpcItem[], results: BulkRpcResult[] | null, error: string | null): LibraryOutcome {
  const byKey = new Map((results ?? []).map((r) => [r.key, r]));
  for (const it of sent) {
    const r = byKey.get(it.row.key);
    const problem = error ?? (r ? r.error : 'No answer for this row. Try again.');
    if (problem) { addFailure(out.failed, it.line, it.row.key, problem); continue; }
    for (const p of r?.items ?? []) {
      if (p.result !== 'created') { out.existing = (out.existing ?? 0) + 1; continue; }
      if (p.kind === 'media') out.media += 1; else out.captions += 1;
    }
  }
  return out;
}
