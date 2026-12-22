// Pure helpers for the post options: repeat, first comment, alt text, video thumbnail, saved captions.
// No network, no React.

export type RepeatFreq = 'none' | 'daily' | 'weekly' | 'monthly';
export type RepeatEnd = 'never' | 'date' | 'count';

export interface Recurrence {
  freq: 'daily' | 'weekly' | 'monthly';
  interval: number;
  until?: string;
  count?: number;
  timezone?: string;
}

export interface RepeatInput {
  freq: RepeatFreq;
  interval: string | number;
  end: RepeatEnd;
  /** YYYY-MM-DD */
  until: string;
  count: string | number;
  timezone?: string;
  /** Local date (YYYY-MM-DD) of the first post, to check the end date against. */
  startDate?: string;
}

export type RepeatResult = { ok: true; value: Recurrence | null } | { ok: false; error: string };

export const FIRST_COMMENT_MAX = 2200;
export const LINKEDIN_COMMENT_MAX = 1250;
export const ALT_TEXT_MAX = 1000;
/** Alt text limit per network. Networks not listed use ALT_TEXT_MAX. */
export const ALT_TEXT_MAX_BY_NETWORK: Record<string, number> = { bluesky: 2000 };
/** The limit for a post: the strictest of the chosen networks, since one alt text goes to all of them. */
export function altTextMax(platforms: string[]): number {
  const limits = platforms.map((p) => ALT_TEXT_MAX_BY_NETWORK[p] ?? ALT_TEXT_MAX);
  return limits.length ? Math.min(...limits) : ALT_TEXT_MAX;
}
export const THUMBNAIL_MAX_BYTES = 2 * 1024 * 1024;
export const SAVED_NAME_MAX = 100;
export const SAVED_TEXT_MAX = 5000;
/** Networks that can post a first comment. */
export const FIRST_COMMENT_NETWORKS = ['facebook', 'instagram', 'youtube', 'linkedin'] as const;

function wholeNumber(v: string | number): number | null {
  const s = String(v).trim();
  if (!/^\d+$/.test(s)) return null;
  return Number(s);
}

export function isValidDateKey(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function isTimeZone(tz: string | undefined): tz is string {
  if (!tz || !/^[A-Za-z][A-Za-z0-9_+\-]*(\/[A-Za-z0-9_+\-]+)+$/.test(tz)) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
}

/** The repeat setting as the database wants it, or the reason it cannot be saved. */
export function buildRecurrence(input: RepeatInput): RepeatResult {
  if (input.freq === 'none') return { ok: true, value: null };
  const interval = wholeNumber(input.interval);
  if (interval === null || interval < 1 || interval > 99) return { ok: false, error: 'Repeat every: enter a whole number from 1 to 99.' };
  const value: Recurrence = { freq: input.freq, interval };
  if (input.end === 'date') {
    if (!isValidDateKey(input.until)) return { ok: false, error: 'Repeat end: pick the last date.' };
    if (input.startDate && input.until < input.startDate) return { ok: false, error: 'Repeat end: the last date is before the first post.' };
    value.until = input.until;
  } else if (input.end === 'count') {
    const count = wholeNumber(input.count);
    if (count === null || count < 2 || count > 1000) return { ok: false, error: 'Repeat end: the number of posts must be from 2 to 1000.' };
    value.count = count;
  }
  if (isTimeZone(input.timezone)) value.timezone = input.timezone;
  return { ok: true, value };
}

/** Short text for the repeat, e.g. "Every 2 weeks, 10 times". */
export function describeRecurrence(r: Recurrence | null): string {
  if (!r) return 'Does not repeat';
  const unit = { daily: 'day', weekly: 'week', monthly: 'month' }[r.freq];
  const every = r.interval === 1 ? `Every ${unit}` : `Every ${r.interval} ${unit}s`;
  if (r.count) return `${every}, ${r.count} times`;
  if (r.until) return `${every}, until ${r.until}`;
  return every;
}

/** Reads a stored recurrence back into form values. */
export function repeatInputFrom(r: unknown): { freq: RepeatFreq; interval: string; end: RepeatEnd; until: string; count: string } {
  const o = (r && typeof r === 'object' ? r : null) as Partial<Recurrence> | null;
  if (!o || !['daily', 'weekly', 'monthly'].includes(o.freq as string)) return { freq: 'none', interval: '1', end: 'never', until: '', count: '5' };
  return {
    freq: o.freq as Recurrence['freq'],
    interval: String(o.interval ?? 1),
    end: o.count ? 'count' : o.until ? 'date' : 'never',
    until: o.until ? String(o.until).slice(0, 10) : '',
    count: String(o.count ?? 5),
  };
}

/** Null when there is nothing to post; otherwise the trimmed text. */
export function cleanFirstComment(text: string): string | null {
  const t = text.trim();
  return t ? t : null;
}

export type CommentCheck = { error: string | null; warning: string | null };

export function checkFirstComment(text: string, platforms: string[]): CommentCheck {
  const t = text.trim();
  if (!t) return { error: null, warning: null };
  if (t.length > FIRST_COMMENT_MAX) return { error: `The first comment is over ${FIRST_COMMENT_MAX} characters.`, warning: null };
  if (platforms.includes('linkedin') && t.length > LINKEDIN_COMMENT_MAX) {
    return { error: null, warning: `LinkedIn takes ${LINKEDIN_COMMENT_MAX} characters in a comment. The comment on LinkedIn will fail.` };
  }
  const unsupported = platforms.filter((p) => !(FIRST_COMMENT_NETWORKS as readonly string[]).includes(p));
  if (unsupported.length > 0 && unsupported.length === platforms.length) {
    return { error: null, warning: 'None of the selected networks can post a first comment. It will be skipped.' };
  }
  return { error: null, warning: null };
}

/** Alt texts in the order of the media; '' where there is none or the item is a video. All empty gives []. */
export function buildAltTexts(urls: string[], byUrl: Record<string, string>, isVideo: (u: string) => boolean, max: number = ALT_TEXT_MAX): string[] {
  const out = urls.map((u) => (isVideo(u) ? '' : (byUrl[u] ?? '').trim().slice(0, max)));
  return out.some((t) => t) ? out : [];
}

/** Stored alt texts back to a map by url. */
export function altMapFrom(urls: string[] | null | undefined, texts: string[] | null | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  (urls ?? []).forEach((u, i) => { const t = texts?.[i]; if (t) map[u] = t; });
  return map;
}

/** Why a file cannot be a thumbnail, or null when it can. */
export function thumbnailProblem(file: { type: string; size: number }): string | null {
  if (file.type !== 'image/jpeg' && file.type !== 'image/png') return 'The thumbnail must be a JPEG or PNG image.';
  if (file.size > THUMBNAIL_MAX_BYTES) return 'The thumbnail must be 2 MB or smaller.';
  return null;
}

/** The thumbnail is only kept while a video is attached, and only as an https link. */
export function cleanThumbnail(url: string | null | undefined, hasVideo: boolean): string | null {
  if (!hasVideo || !url) return null;
  return url.startsWith('https://') && url.length <= 2048 ? url : null;
}

export type SavedKind = 'caption' | 'hashtag_group';

export function checkSavedCaption(name: string, text: string): string | null {
  const n = name.trim();
  const t = text.trim();
  if (!n) return 'Give it a name.';
  if (n.length > SAVED_NAME_MAX) return `The name can be up to ${SAVED_NAME_MAX} characters.`;
  if (!t) return 'There is no text to save.';
  if (t.length > SAVED_TEXT_MAX) return `The text can be up to ${SAVED_TEXT_MAX} characters.`;
  return null;
}

/** Adds saved text after the current text, on its own line (hashtag groups) or paragraph (captions). */
export function appendSaved(current: string, saved: string, kind: SavedKind): string {
  if (!current.trim()) return saved;
  return `${current.replace(/\s+$/, '')}${kind === 'hashtag_group' ? '\n' : '\n\n'}${saved}`;
}
