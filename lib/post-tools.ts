// Pure helpers for duplicating and bulk-changing scheduled posts. No network, no React.
import type { PublishingPost } from './publish';

const DAY_MS = 86_400_000;
const MIN_LEAD_MS = 60_000;

/** The same moment moved by a number of minutes (negative = earlier). Null when the input is no date. */
export function shiftIso(iso: string | null, minutes: number): string | null {
  if (!iso || !Number.isFinite(minutes)) return null;
  const t = new Date(iso).getTime();
  return isNaN(t) ? null : new Date(t + minutes * 60_000).toISOString();
}

/** A time is acceptable when it is at least a minute ahead. */
export function isFutureTime(iso: string | null, now: number = Date.now()): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return !isNaN(t) && t >= now + MIN_LEAD_MS;
}

/** One day after the post's time. If that is already past, the next day that is not. */
export function nextDayAfter(iso: string | null, now: number = Date.now()): string | null {
  if (!iso) return null;
  let t = new Date(iso).getTime();
  if (isNaN(t)) return null;
  t += DAY_MS;
  while (t < now + MIN_LEAD_MS) t += DAY_MS;
  return new Date(t).toISOString();
}

/** Published and other finished posts cannot be edited; only the author may edit a scheduled one. */
export function canBulkEdit(p: Pick<PublishingPost, 'status' | 'user_id'>, userId: string | null | undefined): boolean {
  return !!userId && p.user_id === userId && p.status === 'scheduled';
}

/** Row for a copy of a post: same text, media and account, no approval or result fields. */
export function duplicateRow(p: PublishingPost, mode: 'draft' | 'scheduled', now: number = Date.now()) {
  const when = mode === 'scheduled' ? nextDayAfter(p.scheduled_at, now) : null;
  if (mode === 'scheduled' && !when) return null;
  return {
    title: p.title,
    content: p.content,
    platform: p.platform,
    content_type: p.content_type,
    media_urls: p.media_urls ?? null,
    link_url: p.link_url ?? null,
    hashtags: p.hashtags ?? null,
    // A copy does not repeat on its own; the server-only series columns are never copied.
    recurrence: null,
    first_comment: p.first_comment ?? null,
    media_alt_texts: p.media_alt_texts ?? [],
    video_thumbnail_url: p.video_thumbnail_url ?? null,
    social_account_id: p.social_account_id,
    workspace_id: p.workspace_id ?? null,
    user_id: p.user_id,
    status: mode,
    scheduled_at: when,
  };
}
