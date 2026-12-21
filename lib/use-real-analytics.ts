'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useWorkspace } from '@/lib/workspace-context';
import type { DateRange } from '@/lib/analytics';
import {
  filterPosts, followersInWindow, platformsInUse, readAnalyticsPosts, resolveWindow, toDateInput,
  type AccountRow, type AnalyticsPostRow, type DateWindow, type FollowerDayRow, type FollowerRow, type PostMetricsRow, type PostRow,
} from '@/lib/real-analytics';

const POST_LIMIT = 5000;
const PAGE = 1000; // the most rows the API returns at once

// The database decides which accounts and posts the member may see, and refuses without the analytics option.
async function loadPages<T>(
  read: (offset: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>, limit = Infinity,
): Promise<{ rows: T[]; error: string | null }> {
  const rows: T[] = [];
  while (rows.length < limit) {
    const { data, error } = await read(rows.length);
    if (error) return { rows: [], error: error.message === 'Not allowed' ? 'You do not have access to the analytics of this workspace.' : error.message };
    const page = (data ?? []) as T[];
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return { rows, error: null };
}

interface ReportFollowers { id: string; followers_end: number | null; followers_end_day: string | null }

async function loadFollowerDays(workspaceId: string, from: string, to: string): Promise<{ rows: FollowerDayRow[]; failed: boolean }> {
  const { rows, error } = await loadPages<ReportFollowers>((offset) =>
    supabase.rpc('report_accounts', { p_workspace_id: workspaceId, p_start: from, p_end: to }).range(offset, offset + PAGE - 1));
  return {
    rows: rows.flatMap((r) => (r.followers_end === null || !r.followers_end_day
      ? [] : [{ account_id: r.id, day: r.followers_end_day, followers: r.followers_end }])),
    failed: !!error,
  };
}

// The follower count of each account as last recorded inside the window.
export function useFollowersInWindow(accounts: FollowerRow[], window: DateWindow) {
  const { workspace } = useWorkspace();
  const workspaceId = accounts.length ? workspace?.id : undefined;
  const from = toDateInput(window.start);
  const to = toDateInput(window.end);
  const key = `${workspaceId}|${from}|${to}`;
  const [result, setResult] = useState<{ key: string; rows: FollowerDayRow[]; failed: boolean } | null>(null);

  useEffect(() => {
    if (!workspaceId) return;
    let current = true;
    loadFollowerDays(workspaceId, from, to).then((r) => { if (current) setResult({ key, ...r }); });
    return () => { current = false; };
  }, [key, workspaceId, from, to]);

  const ready = result?.key === key;
  return {
    loading: !!workspaceId && !ready,
    failed: ready && result.failed,
    followers: useMemo(
      () => (ready && result ? followersInWindow(accounts, result.rows, window) : []),
      [ready, result, accounts, window],
    ),
  };
}

// Loads the posts and accounts of the open workspace that the member may use, plus the filter state of the analytics pages.
export function useRealAnalytics() {
  const { workspace } = useWorkspace();
  const [posts, setPosts] = useState<PostRow[]>([]);
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [metrics, setMetrics] = useState<Map<string, PostMetricsRow>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);

  const [platform, setPlatform] = useState('all');
  const [range, setRange] = useState<DateRange>('last_30');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');

  const workspaceId = workspace?.id;
  const request = useRef(0);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    const current = ++request.current;
    setLoading(true);
    setError(null);
    const [postsRes, accountsRes] = await Promise.all([
      loadPages<AnalyticsPostRow>((offset) => supabase.rpc('analytics_posts', { p_workspace_id: workspaceId, p_limit: PAGE, p_offset: offset }), POST_LIMIT),
      loadPages<AccountRow>((offset) => supabase.rpc('analytics_accounts', { p_workspace_id: workspaceId, p_limit: PAGE, p_offset: offset })),
    ]);
    if (current !== request.current) return; // another workspace was opened meanwhile
    const failure = postsRes.error ?? accountsRes.error;
    const read = readAnalyticsPosts(failure ? [] : postsRes.rows);
    setPosts(read.posts);
    setMetrics(read.metrics);
    setTruncated(!failure && postsRes.rows.length >= POST_LIMIT);
    setAccounts(failure ? [] : accountsRes.rows);
    setError(failure);
    setLoading(false);
  }, [workspaceId]);

  useEffect(() => { setPlatform('all'); load(); }, [load]);

  const window = useMemo(() => resolveWindow(range, customStart, customEnd), [range, customStart, customEnd]);
  const filtered = useMemo(() => filterPosts(posts, { platform, window }), [posts, platform, window]);
  const platforms = useMemo(() => platformsInUse(posts, accounts), [posts, accounts]);

  return {
    posts, accounts, filtered, platforms, window, truncated, metrics,
    loading, error, reload: load,
    platform, setPlatform, range, setRange,
    customStart, setCustomStart, customEnd, setCustomEnd,
  };
}
