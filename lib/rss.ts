import { supabase } from '@/lib/supabase';

// RSS feeds (ADR-019). Feeds and items are read and changed only through database functions;
// adding a feed goes through the rss-fetch function, which reads the feed safely first.

import { ITEMS_PAGE, type FeedInput, type FeedQuota, type ItemStatus, type RssFeed, type RssItem } from '@/lib/rss-view';

export * from '@/lib/rss-view';

export async function getFeedQuota(workspaceId: string): Promise<{ quota: FeedQuota | null; error: string | null }> {
  const { data, error } = await supabase.rpc('rss_feed_quota', { p_workspace_id: workspaceId });
  if (error) return { quota: null, error: error.message };
  const d = (data ?? {}) as Record<string, unknown>;
  return {
    quota: {
      used: Number(d.used ?? 0),
      limit: d.limit === null || d.limit === undefined ? null : Number(d.limit),
      locked: d.locked === true,
      can_manage: d.can_manage === true,
    },
    error: null,
  };
}

export async function listFeeds(workspaceId: string): Promise<{ feeds: RssFeed[]; error: string | null }> {
  const { data, error } = await supabase.rpc('list_rss_feeds', { p_workspace_id: workspaceId });
  if (error) return { feeds: [], error: error.message };
  return { feeds: ((data ?? []) as RssFeed[]).map((f) => ({ ...f, account_ids: f.account_ids ?? [], new_items: Number(f.new_items ?? 0) })), error: null };
}

export async function listItems(
  workspaceId: string, opts: { feedId: string | null; status: ItemStatus | 'all'; search: string; offset: number },
): Promise<{ items: RssItem[]; total: number; error: string | null }> {
  const { data, error } = await supabase.rpc('list_rss_items', {
    p_workspace_id: workspaceId,
    p_feed_id: opts.feedId,
    p_status: opts.status,
    p_search: opts.search.trim() || null,
    p_limit: ITEMS_PAGE,
    p_offset: opts.offset,
  });
  if (error) return { items: [], total: 0, error: error.message };
  const items = (data ?? []) as RssItem[];
  return { items, total: Number(items[0]?.total_count ?? 0), error: null };
}

export async function addFeed(workspaceId: string, input: FeedInput): Promise<{ id: string | null; error: string | null }> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { id: null, error: 'Sign in again to add a feed.' };
  let res: Response;
  try {
    res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/rss-fetch`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
        Apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
      },
      body: JSON.stringify({
        action: 'add',
        workspace_id: workspaceId,
        url: input.url.trim(),
        name: input.name.trim(),
        mode: input.mode,
        account_ids: input.accountIds,
        group_id: input.groupId,
      }),
    });
  } catch {
    return { id: null, error: 'Could not reach the server. Check your connection and try again.' };
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) return { id: null, error: typeof body?.error === 'string' ? body.error : 'The feed could not be added.' };
  return { id: typeof body?.id === 'string' ? body.id : null, error: null };
}

async function call(fn: string, args: Record<string, unknown>): Promise<string | null> {
  const { error } = await supabase.rpc(fn, args);
  return error?.message ?? null;
}

export const updateFeed = (feedId: string, input: Omit<FeedInput, 'url'>) =>
  call('update_rss_feed', {
    p_feed_id: feedId, p_name: input.name.trim(), p_mode: input.mode, p_account_ids: input.accountIds,
    p_group_id: input.groupId,
  });
export const setFeedPaused = (feedId: string, paused: boolean) => call('set_rss_feed_paused', { p_feed_id: feedId, p_paused: paused });
export const deleteFeed = (feedId: string) => call('delete_rss_feed', { p_feed_id: feedId });
export const setItemsStatus = (itemIds: string[], status: 'new' | 'used' | 'dismissed') =>
  call('set_rss_items_status', { p_item_ids: itemIds, p_status: status });
