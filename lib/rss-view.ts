// Pure helpers for the RSS feed pages (ADR-019). No database calls here.

export type FeedMode = 'review' | 'auto_queue';
export type ItemStatus = 'new' | 'used' | 'dismissed' | 'queued';

export interface RssFeed {
  id: string;
  name: string;
  url: string;
  site_url: string | null;
  mode: FeedMode;
  account_ids: string[];
  group_id: string | null;
  is_paused: boolean;
  last_fetched_at: string | null;
  next_fetch_at: string;
  last_error: string | null;
  error_count: number;
  new_items: number;
  created_at: string;
  can_manage: boolean;
}

export interface RssItem {
  id: string;
  feed_id: string;
  feed_name: string;
  title: string;
  link: string | null;
  summary: string | null;
  image_url: string | null;
  published_at: string | null;
  fetched_at: string;
  status: ItemStatus;
  note: string | null;
  total_count: number;
}

export interface FeedQuota {
  used: number;
  limit: number | null; // null = unlimited
  locked: boolean;
  can_manage: boolean;
}

export interface FeedInput {
  url: string;
  name: string;
  mode: FeedMode;
  accountIds: string[];
  groupId: string | null;
}

export const ITEMS_PAGE = 30;

export const MODE_LABELS: Record<FeedMode, string> = {
  review: 'Review first',
  auto_queue: 'Add to account queues automatically',
};

/** Compose link with the item's title and link filled in. */
export function composeHref(item: Pick<RssItem, 'title' | 'link'>): string {
  const p = new URLSearchParams();
  if (item.title) p.set('text', item.title.slice(0, 1000));
  if (item.link) p.set('link', item.link);
  return `/dashboard/publish/compose?${p.toString()}`;
}

/** "3 of 10 feeds used", or "3 feeds" when the plan has no limit. */
export function quotaText(q: FeedQuota | null): string {
  if (!q) return '';
  if (q.locked) return 'Your free trial has ended. Choose a plan to add feeds.';
  return q.limit === null ? `${q.used} ${q.used === 1 ? 'feed' : 'feeds'}` : `${q.used} of ${q.limit} feeds used`;
}

export const quotaFull = (q: FeedQuota | null): boolean => !!q && (q.locked || (q.limit !== null && q.used >= q.limit));

/** Short status of a feed for its row. */
export function feedStatus(f: Pick<RssFeed, 'is_paused' | 'last_error' | 'error_count' | 'last_fetched_at'>): { label: string; tone: 'ok' | 'paused' | 'error' | 'waiting' } {
  if (f.is_paused) return { label: 'Paused', tone: 'paused' };
  if (f.error_count > 0) return { label: f.last_error || 'Could not be read', tone: 'error' };
  if (!f.last_fetched_at) return { label: 'Waiting for the first check', tone: 'waiting' };
  return { label: 'Active', tone: 'ok' };
}

/** Checks the form before it is sent. Returns the first problem or null. */
export function feedInputProblem(input: FeedInput): string | null {
  const url = input.url.trim();
  if (!url) return 'Enter the feed address';
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'The address must start with https:// or http://';
  } catch {
    return 'Enter a full web address that starts with https:// or http://';
  }
  if (input.name.trim().length > 120) return 'The name can have at most 120 characters';
  if (input.accountIds.length > 50) return 'Choose at most 50 accounts';
  if (input.mode === 'auto_queue' && !input.accountIds.length && !input.groupId) {
    return 'Choose at least one account or group for automatic posting';
  }
  return null;
}
