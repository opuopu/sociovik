// Bulk import of posts from a CSV file. Pure rules and a retry-safe saver, no React and no database
// code, so it can be tested alone. Posts are saved the way the composer saves them (compose-plan.ts).

// @ts-ignore -- the .ts ending lets Deno run the tests; the Next.js build resolves it as well
import { parseCsv, detectDelimiter } from './csv-import.ts';
// @ts-ignore -- the .ts ending lets Deno run the tests; the Next.js build resolves it as well
import { PLATFORM_PUBLISH_CONFIG, MEDIA_REQUIRED_PLATFORMS, buildPostText, textUsage } from './publish.ts';
// @ts-ignore -- the .ts ending lets Deno run the tests; the Next.js build resolves it as well
import { mediaProblems } from './media-checks.ts';
// @ts-ignore -- the .ts ending lets Deno run the tests; the Next.js build resolves it as well
import { rowScheduledAt, rowStatus, usesApproval } from './compose-plan.ts';

export const MAX_ROWS = 500;
export const MAX_POSTS = 2000; // rows times accounts, a group counts as all its accounts
export const BATCH_SIZE = 25;
const MIN_LEAD_MS = 60_000; // the composer asks for at least one minute ahead

export type ImportMode = 'schedule' | 'draft';

export interface ImportAccount {
  id: string;
  platform: string;
  name: string;
  handle?: string | null;
  connection_status?: string | null;
}

export interface ImportGroup {
  id: string;
  name: string;
  accountIds: string[];
}

export interface ImportRow {
  line: number; // row number as the user counts it: the header row is 1, the first post is 2
  date: string;
  time: string;
  text: string;
  accounts: string;
  media: string;
  link: string;
  hashtags: string;
}

export interface ResolvedRow extends ImportRow {
  scheduledAt: string | null; // UTC ISO, null when date or time is wrong
  accountIds: string[];
  mediaUrls: string[];
  fullHashtags: string;
  errors: string[];
}

export interface ParsedFile {
  rows: ImportRow[];
  error: string | null;
}

// ── Example file ──────────────────────────────────────────────────────────────

export const HEADERS = ['date', 'time', 'text', 'accounts', 'media link', 'link', 'hashtags'] as const;

const ALIASES: Record<string, keyof ImportRow> = {
  date: 'date', time: 'time', text: 'text', accounts: 'accounts', account: 'accounts',
  'media link': 'media', media: 'media', 'media url': 'media', 'media_link': 'media',
  link: 'link', url: 'link', hashtags: 'hashtags', hashtag: 'hashtags',
};

const pad = (n: number) => String(n).padStart(2, '0');

function csvCell(v: string): string {
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** An example file with dates in the future. `accountName` is one of the user's own accounts. */
export function exampleCsv(accountName: string, now: Date = new Date()): string {
  const day = (n: number) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + n);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const rows = [
    [...HEADERS],
    [day(2), '10:00', 'Our new menu is out.', accountName, '', 'https://example.com/menu', '#menu #new'],
    [day(3), '18:30', 'Two lines of text\nin one cell, in quotes.', `${accountName}; @username`, 'https://example.com/photo.jpg', '', ''],
  ];
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

// ── Reading the file ──────────────────────────────────────────────────────────

export function parsePostCsv(input: string): ParsedFile {
  const rows = parseCsv(input, detectDelimiter(input));
  if (rows.length === 0) return { rows: [], error: 'The file is empty.' };
  const index: Partial<Record<keyof ImportRow, number>> = {};
  rows[0].forEach((h, i) => {
    const key = ALIASES[h.trim().toLowerCase()];
    if (key && index[key] === undefined) index[key] = i;
  });
  const missing = (['date', 'time', 'text', 'accounts'] as const).filter((k) => index[k] === undefined);
  if (missing.length > 0) return { rows: [], error: `The first row must name these columns: ${missing.join(', ')}.` };
  const data = rows.slice(1);
  if (data.length === 0) return { rows: [], error: 'The file has a header but no rows.' };
  if (data.length > MAX_ROWS) return { rows: [], error: `The file has ${data.length} rows. The limit is ${MAX_ROWS}. Split it into smaller files.` };
  const get = (cols: string[], k: keyof ImportRow) => (index[k] === undefined ? '' : (cols[index[k] as number] ?? '').trim());
  return {
    rows: data.map((cols, i) => ({
      line: i + 2,
      date: get(cols, 'date'), time: get(cols, 'time'), text: get(cols, 'text'), accounts: get(cols, 'accounts'),
      media: get(cols, 'media'), link: get(cols, 'link'), hashtags: get(cols, 'hashtags'),
    })),
    error: null,
  };
}

// ── Date and time ─────────────────────────────────────────────────────────────

/** The date and time of the user's own time zone as a UTC ISO string, or null when they are not valid. */
export function parseWhen(date: string, time: string): string | null {
  const d = date.trim();
  let y: number, m: number, day: number;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(d);
  if (match) { y = +match[1]; m = +match[2]; day = +match[3]; }
  else if ((match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(d))) { day = +match[1]; m = +match[2]; y = +match[3]; }
  else return null;

  const t = time.trim().toLowerCase().replace(/\./g, ':');
  const tm = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?$/.exec(t);
  if (!tm) return null;
  let hh = +tm[1];
  const mm = +tm[2];
  if (tm[3]) {
    if (hh < 1 || hh > 12) return null;
    hh = (hh % 12) + (tm[3] === 'pm' ? 12 : 0);
  }
  if (hh > 23 || mm > 59) return null;
  const out = new Date(y, m - 1, day, hh, mm, 0, 0);
  // A date like 31 February moves to March: reject it.
  if (out.getFullYear() !== y || out.getMonth() !== m - 1 || out.getDate() !== day || out.getHours() !== hh) return null;
  return out.toISOString();
}

// ── Accounts ──────────────────────────────────────────────────────────────────

const norm = (s: string) => s.trim().toLowerCase();
const bare = (s: string | null | undefined) => norm(s ?? '').replace(/^@+/, '');

export interface Matched { ids: string[]; error: string | null }

/**
 * One entry of the accounts column: an account name, @username or group name. A platform may come first
 * ("instagram:@shop") to tell two accounts with the same name apart. A name that fits two things is refused.
 */
export function matchAccountToken(tokenRaw: string, accounts: ImportAccount[], groups: ImportGroup[]): Matched {
  let token = tokenRaw.trim();
  let platform: string | null = null;
  const pm = /^([a-z_]+):\s*(.+)$/i.exec(token);
  if (pm && PLATFORM_PUBLISH_CONFIG[pm[1].toLowerCase()]) { platform = pm[1].toLowerCase(); token = pm[2].trim(); }
  const pool = platform ? accounts.filter((a) => a.platform === platform) : accounts;
  const label = (a: ImportAccount) => `${a.name || a.handle || a.id} (${PLATFORM_PUBLISH_CONFIG[a.platform]?.label ?? a.platform})`;

  if (token.startsWith('@')) {
    const h = bare(token);
    const hits = pool.filter((a) => bare(a.handle) === h);
    if (hits.length === 1) return { ids: [hits[0].id], error: null };
    if (hits.length === 0) return { ids: [], error: `No account has the username ${token}.` };
    return { ids: [], error: `${token} fits ${hits.length} accounts (${hits.map(label).join(', ')}). Write the network first, like ${hits[0].platform}:${token}.` };
  }
  const q = norm(token);
  const byName = pool.filter((a) => norm(a.name) === q);
  const byHandle = pool.filter((a) => bare(a.handle) === q && norm(a.name) !== q);
  const byGroup = platform ? [] : groups.filter((g) => norm(g.name) === q);
  const total = byName.length + byHandle.length + byGroup.length;
  if (total === 0) return { ids: [], error: `"${token}" is not an account or group you can post to.` };
  if (total > 1) {
    const what = [...byName, ...byHandle].map(label).concat(byGroup.map((g) => `group ${g.name}`));
    return { ids: [], error: `"${token}" fits more than one (${what.join(', ')}). Use @username, or write the network first, like ${(byName[0] ?? byHandle[0])?.platform ?? 'instagram'}:${token}.` };
  }
  if (byGroup.length === 1) {
    const usable = new Set(accounts.map((a) => a.id));
    const ids = byGroup[0].accountIds.filter((id) => usable.has(id));
    if (ids.length === 0) return { ids: [], error: `Group "${byGroup[0].name}" has no account you can post to.` };
    return { ids, error: null };
  }
  return { ids: [(byName[0] ?? byHandle[0]).id], error: null };
}

// ── Validation ────────────────────────────────────────────────────────────────

export function normalizeHashtags(v: string): string {
  return v.split(/[\s,;]+/).map((t) => t.trim()).filter(Boolean).map((t) => (t.startsWith('#') ? t : `#${t}`)).join(' ');
}

const isHttpUrl = (v: string): boolean => {
  try { const u = new URL(v); return u.protocol === 'http:' || u.protocol === 'https:'; } catch { return false; }
};

export function validateRows(
  rows: ImportRow[], accounts: ImportAccount[], groups: ImportGroup[], mode: ImportMode, now: number = Date.now(),
): ResolvedRow[] {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const resolved: ResolvedRow[] = rows.map((row) => {
    const errors: string[] = [];
    const scheduledAt = parseWhen(row.date, row.time);
    if (!row.date && !row.time) errors.push('Date and time are missing.');
    else if (!scheduledAt) errors.push('Date or time is not valid. Use 2026-12-31 or 31/12/2026, and a time like 18:30.');
    else if (mode === 'schedule' && Date.parse(scheduledAt) < now + MIN_LEAD_MS) errors.push('The time is in the past. Schedule at least one minute from now.');

    if (!row.text.trim()) errors.push('The text is missing.');

    const ids: string[] = [];
    const tokens = row.accounts.split(';').map((t) => t.trim()).filter(Boolean);
    if (tokens.length === 0) errors.push('No account is named.');
    for (const token of tokens) {
      const m = matchAccountToken(token, accounts, groups);
      if (m.error) errors.push(m.error);
      for (const id of m.ids) if (!ids.includes(id)) ids.push(id);
    }

    const mediaUrls = row.media.split(/[\s|]+/).filter(Boolean);
    for (const u of mediaUrls) if (!isHttpUrl(u)) errors.push(`Media link is not a web address: ${u}`);
    if (row.link && !isHttpUrl(row.link)) errors.push(`Link is not a web address: ${row.link}`);
    const fullHashtags = normalizeHashtags(row.hashtags);

    const targets = ids.map((id) => byId.get(id)).filter((a): a is ImportAccount => !!a);
    for (const a of targets) {
      if (a.connection_status && a.connection_status !== 'connected') errors.push(`${a.name || a.handle} is not connected. Reconnect it on the Accounts page.`);
    }
    if (mode === 'schedule' && row.text.trim()) {
      const text = buildPostText(row.text, fullHashtags);
      const seen = new Set<string>();
      for (const a of targets) {
        const label = PLATFORM_PUBLISH_CONFIG[a.platform]?.label ?? a.platform;
        const u = textUsage(a.platform, text, mediaUrls.length > 0);
        if (u.over && !seen.has(`t${a.platform}`)) { seen.add(`t${a.platform}`); errors.push(`Text is too long for ${label}: ${u.length} of ${u.limit} characters.`); }
        if (MEDIA_REQUIRED_PLATFORMS.includes(a.platform) && mediaUrls.length === 0 && !seen.has(`m${a.platform}`)) {
          seen.add(`m${a.platform}`); errors.push(`${label} needs an image or video. Add a media link.`);
        }
      }
      if (mediaUrls.length > 0 && mediaUrls.every(isHttpUrl)) {
        const problems = mediaProblems(Array.from(new Set(targets.map((a) => a.platform))), mediaUrls.map((url) => ({ url })));
        for (const [p, v] of Object.entries(problems)) {
          for (const m of v.blocking) errors.push(`${PLATFORM_PUBLISH_CONFIG[p]?.label ?? p}: ${m}`);
        }
      }
    }
    return { ...row, scheduledAt, accountIds: ids, mediaUrls, fullHashtags, errors };
  });
  // The same post twice in one file would be one post: the later row is refused and says which row it repeats.
  const first = new Map<string, number>();
  for (const r of resolved) {
    if (r.errors.length > 0 || !r.scheduledAt) continue;
    for (const id of r.accountIds) {
      const key = postKey(r, id);
      const earlier = first.get(key);
      if (earlier === undefined) { first.set(key, r.line); continue; }
      r.errors.push(`Same post as row ${earlier}: same text, time and account.`);
      break;
    }
  }
  return resolved;
}

export interface RowSummary { total: number; valid: number; invalid: number; posts: number }

export function summarize(rows: ResolvedRow[]): RowSummary {
  const ok = rows.filter((r) => r.errors.length === 0);
  return { total: rows.length, valid: ok.length, invalid: rows.length - ok.length, posts: ok.reduce((n, r) => n + r.accountIds.length, 0) };
}

/** An error for the whole file, or null. */
export function fileProblem(rows: ResolvedRow[]): string | null {
  const posts = rows.reduce((n, r) => n + r.accountIds.length, 0);
  return posts > MAX_POSTS ? `This file would make ${posts} posts. The limit is ${MAX_POSTS}. Split it into smaller files.` : null;
}

// ── Plan: one post per row and account ───────────────────────────────────────

export interface PlannedPost {
  key: string; // the same row and account always gives the same key
  line: number;
  accountId: string;
  platform: string;
  content: string;
  title: string;
  mediaUrls: string[];
  linkUrl: string;
  scheduledAt: string | null;
}

function hash(s: string, seed: number): string {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/** What makes a post the same post: time, text, media, link and hashtags. */
const signature = (r: ResolvedRow): string => [r.scheduledAt, r.text, r.mediaUrls.join(' '), r.link, r.fullHashtags].join('\u0001');

/**
 * The key of one post: the same content on the same account always gives the same key, wherever the
 * row sits in the file. So a corrected file matches the posts an earlier try saved. Rows that repeat
 * a post of an earlier row are refused in validateRows, so a key is never used twice in one file.
 */
export function postKey(r: ResolvedRow, accountId: string): string {
  const sig = signature(r);
  return `${hash(sig, 2166136261)}${hash(sig, 40503)}-${accountId}`;
}

/** Valid rows only, one post per row and account. */
export function planPosts(rows: ResolvedRow[], accounts: ImportAccount[]): PlannedPost[] {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const used = new Set<string>();
  const out: PlannedPost[] = [];
  for (const r of rows) {
    if (r.errors.length > 0 || !r.scheduledAt) continue;
    const content = buildPostText(r.text, r.fullHashtags);
    for (const id of r.accountIds) {
      const a = byId.get(id);
      if (!a) continue;
      const key = postKey(r, id);
      if (used.has(key)) continue;
      used.add(key);
      out.push({
        key, line: r.line, accountId: id, platform: a.platform,
        content, title: content.slice(0, 80), mediaUrls: r.mediaUrls, linkUrl: r.link, scheduledAt: r.scheduledAt,
      });
    }
  }
  return out;
}

/** The row to store. Same fields as the composer: a post that needs approval is a draft with its wanted time. */
export function toInsertRow(p: PlannedPost, mode: ImportMode, needs: boolean, userId: string, workspaceId: string) {
  const composeMode = mode === 'schedule' ? 'schedule' : 'draft';
  return {
    user_id: userId,
    workspace_id: workspaceId,
    social_account_id: p.accountId,
    platform: p.platform,
    content: p.content,
    title: p.title,
    status: rowStatus(composeMode, needs),
    // A draft keeps the wanted time from the file, like a post that waits for approval.
    scheduled_at: composeMode === 'draft' ? p.scheduledAt : rowScheduledAt(composeMode, p.scheduledAt, null),
    media_urls: p.mediaUrls,
    link_url: p.linkUrl,
    metadata: { import_key: p.key },
  };
}

// ── Saving in batches, safe to repeat ────────────────────────────────────────

export interface ExistingPost { key: string; id: string; approval_status: string | null; status: string | null }

export interface ImportDeps {
  /** Posts of this user and workspace that already carry one of these keys. Throws on error. */
  findExisting: (keys: string[]) => Promise<ExistingPost[]>;
  /** Saves rows and returns their ids by key. All rows or none. Throws on error. */
  insertBatch: (posts: PlannedPost[]) => Promise<{ key: string; id: string }[]>;
  /** Makes saved drafts scheduled posts, only those still drafts of this user. Throws on error. */
  promote: (items: { id: string; scheduledAt: string | null }[]) => Promise<void>;
  /** Sends posts for approval. Returns an error text or null. */
  submit: (ids: string[]) => Promise<string | null>;
}

export interface ImportProgress { done: number; total: number }

export interface ImportOutcome {
  created: number;
  alreadyThere: number; // saved by an earlier try, not saved again
  promoted: number; // drafts of an earlier try that are scheduled now
  blocked: { status: string; count: number }[]; // saved earlier and no longer drafts or scheduled: left alone
  expired: { keys: string[]; lines: number[] }; // the time passed before the post was saved: not saved
  failed: { keys: string[]; lines: number[]; error: string }[];
  submitError: string | null;
  unsentIds: string[]; // saved as drafts but not sent for approval yet
}

export async function runImport(
  plan: PlannedPost[],
  opts: { mode: ImportMode; needs: boolean; batchSize?: number; now?: () => number },
  deps: ImportDeps,
  onProgress?: (p: ImportProgress) => void,
): Promise<ImportOutcome> {
  const size = opts.batchSize ?? BATCH_SIZE;
  const approval = usesApproval(opts.mode === 'schedule' ? 'schedule' : 'draft', opts.needs);
  const out: ImportOutcome = { created: 0, alreadyThere: 0, promoted: 0, blocked: [], expired: { keys: [], lines: [] }, failed: [], submitError: null, unsentIds: [] };
  const clock = opts.now ?? Date.now;
  const blocked = new Map<string, number>();
  let done = 0;
  onProgress?.({ done, total: plan.length });

  for (let i = 0; i < plan.length; i += size) {
    const all = plan.slice(i, i + size);
    // The time is read again for every batch: a post whose time has passed meanwhile is not saved.
    const now = clock();
    const late = opts.mode === 'schedule' ? all.filter((p) => !p.scheduledAt || Date.parse(p.scheduledAt) < now + MIN_LEAD_MS) : [];
    const batch = late.length > 0 ? all.filter((p) => !late.includes(p)) : all;
    if (late.length > 0) {
      out.expired.keys.push(...late.map((p) => p.key));
      for (const l of late.map((p) => p.line)) if (!out.expired.lines.includes(l)) out.expired.lines.push(l);
    }
    if (batch.length === 0) { done += all.length; onProgress?.({ done, total: plan.length }); continue; }
    try {
      const existing = await deps.findExisting(batch.map((p) => p.key));
      const have = new Map(existing.map((e) => [e.key, e]));
      const fresh = batch.filter((p) => !have.has(p.key));
      const saved = fresh.length > 0 ? await deps.insertBatch(fresh) : [];
      out.created += saved.length;
      out.alreadyThere += batch.length - fresh.length;
      // Drafts of an earlier try are scheduled the way the composer does it. With approval they stay drafts and are sent below.
      const drafts = existing.filter((e) => e.status === 'draft');
      if (opts.mode === 'schedule' && !approval && drafts.length > 0) {
        await deps.promote(drafts.map((e) => ({ id: e.id, scheduledAt: batch.find((p) => p.key === e.key)?.scheduledAt ?? null })));
        out.promoted += drafts.length;
      }
      for (const e of existing) {
        const ok = e.status === 'draft' || e.status === 'scheduled' || e.status === 'pending_approval';
        if (!ok && e.status) blocked.set(e.status, (blocked.get(e.status) ?? 0) + 1);
      }
      if (approval) {
        // Posts of an earlier try that never reached approval are sent now.
        const waiting = existing.filter((e) => e.status === 'draft' && (!e.approval_status || e.approval_status === 'none')).map((e) => e.id);
        const ids = [...saved.map((s) => s.id), ...waiting];
        if (ids.length > 0) {
          let err: string | null;
          try { err = await deps.submit(ids); } catch (e: any) { err = e?.message ?? 'Request failed'; }
          if (err) { out.submitError = err; out.unsentIds.push(...ids); }
        }
      }
    } catch (e: any) {
      out.failed.push({ keys: batch.map((p) => p.key), lines: Array.from(new Set(batch.map((p) => p.line))), error: e?.message ?? 'Request failed' });
    }
    done += all.length;
    onProgress?.({ done, total: plan.length });
  }
  out.blocked = Array.from(blocked, ([status, count]) => ({ status, count }));
  return out;
}
