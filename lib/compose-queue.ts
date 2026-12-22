// Pure helpers for the composer: prefill links, queue slots, account grouping. No database or React code.

export interface Prefill { draftId: string | null; postId: string | null; media: string | null; text: string; link: string }

export const PREFILL_TEXT_MAX = 5000;

/** What the page link asks for. Only our own media bucket and http(s) links are accepted. */
export function parsePrefill(search: string, mediaBase: string): Prefill {
  const p = new URLSearchParams(search);
  const media = p.get('media');
  const rawLink = (p.get('link') ?? '').trim();
  let link = '';
  try {
    const u = new URL(rawLink);
    if (u.protocol === 'http:' || u.protocol === 'https:') link = u.toString();
  } catch { /* not a link */ }
  return {
    draftId: p.get('draft'),
    postId: p.get('post'),
    media: media && mediaBase && media.startsWith(mediaBase) ? media : null,
    text: (p.get('text') ?? '').slice(0, PREFILL_TEXT_MAX),
    link,
  };
}

/** True when the link carries something to put in the editor, so an older unsent text is not offered. */
export const hasPrefill = (f: Prefill): boolean => !!(f.draftId || f.postId || f.media || f.text || f.link);

export type SlotResult = { iso: string | null; error: string | null };

/** "Mon, 28 Dec, 9:00 AM" in the given time zone (the browser's when it is unknown). */
export function slotLabel(iso: string, timeZone?: string | null): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' };
  try {
    return d.toLocaleString('en-GB', timeZone ? { ...opts, timeZone } : opts);
  } catch {
    return d.toLocaleString('en-GB', opts);
  }
}

/** One slot per account. Accounts with no slot are listed so the person can fix the template first. */
export function missingSlots(accountIds: string[], slots: Record<string, SlotResult | undefined>): string[] {
  return accountIds.filter((id) => !slots[id]?.iso);
}

export const NO_SLOT_TEXT = 'No queue times for this account. Add a queue template in Setup.';

export interface GroupableAccount { id: string; connected_by_name?: string | null; group_ids?: string[] }

/** Accounts under the person who connected them, so a client's accounts sit together. */
export function groupByOwner<T extends GroupableAccount>(accounts: T[]): { name: string; accounts: T[] }[] {
  const map = new Map<string, T[]>();
  for (const a of accounts) {
    const key = a.connected_by_name?.trim() || 'Unknown';
    map.set(key, [...(map.get(key) ?? []), a]);
  }
  return Array.from(map, ([name, list]) => ({ name, accounts: list })).sort((a, b) => a.name.localeCompare(b.name));
}

/** The text of one network tab: its own caption, or the original when none was written. */
export function tabText(platform: string, original: string, custom: Record<string, string>): string {
  return custom[platform] ?? original;
}

/** A tab is edited when it holds a caption of its own that differs from the original. */
export const tabIsCustom = (platform: string, original: string, custom: Record<string, string>): boolean =>
  custom[platform] !== undefined && custom[platform] !== original;

export type SubmitKind = 'now' | 'schedule' | 'queue' | 'draft' | 'review';

/** The button choices of the two split buttons. "review" is a draft that is sent to the approvers. */
export function modeOfKind(kind: SubmitKind): 'now' | 'schedule' | 'queue' | 'draft' {
  return kind === 'review' ? 'draft' : kind;
}
