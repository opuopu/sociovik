'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import type { DateRange } from '@/lib/analytics';
import {
  ACCOUNT_COLUMNS, ACCOUNT_METRICS_COLUMNS, POST_COLUMNS, POST_METRICS_COLUMNS,
  filterPosts, followersInWindow, platformsInUse, resolveWindow, toDateInput, withAccountMetrics,
  type AccountMetricsRow, type AccountRow, type DateWindow, type FollowerDayRow, type FollowerRow, type PostMetricsRow, type PostRow,
} from '@/lib/real-analytics';

const POST_LIMIT = 5000;
const PAGE = 1000; // the most rows the API returns at once

async function loadPostMetrics(userId: string): Promise<{ rows: PostMetricsRow[]; failed: boolean }> {
  const rows: PostMetricsRow[] = [];
  while (rows.length < POST_LIMIT) {
    const { data, error } = await supabase.from('post_metrics').select(POST_METRICS_COLUMNS).eq('user_id', userId)
      .order('post_id').range(rows.length, rows.length + PAGE - 1);
    if (error) return { rows, failed: true };
    const page = (data ?? []) as unknown as PostMetricsRow[];
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return { rows, failed: false };
}

// Newest first, and stops once every account has a count: only the newest one per account is used.
async function loadFollowerDays(accountIds: string[], from: string, to: string): Promise<{ rows: FollowerDayRow[]; failed: boolean }> {
  const rows: FollowerDayRow[] = [];
  const missing = new Set(accountIds);
  for (let read = PAGE; missing.size > 0 && read === PAGE;) {
    const { data, error } = await supabase.from('account_metrics_daily').select('account_id,day,followers')
      .in('account_id', accountIds).gte('day', from).lte('day', to)
      .order('day', { ascending: false }).order('account_id').range(rows.length, rows.length + PAGE - 1);
    if (error) return { rows: [], failed: true };
    const page = (data ?? []) as unknown as FollowerDayRow[];
    rows.push(...page);
    page.forEach((r) => missing.delete(r.account_id));
    read = page.length;
  }
  return { rows, failed: false };
}

// The follower count of each account as last recorded inside the window.
export function useFollowersInWindow(accounts: FollowerRow[], window: DateWindow) {
  const ids = accounts.map((a) => a.id).sort().join(',');
  const from = toDateInput(window.start);
  const to = toDateInput(window.end);
  const key = `${ids}|${from}|${to}`;
  const [result, setResult] = useState<{ key: string; rows: FollowerDayRow[]; failed: boolean } | null>(null);

  useEffect(() => {
    if (!ids) return;
    let current = true;
    loadFollowerDays(ids.split(','), from, to).then((r) => { if (current) setResult({ key, ...r }); });
    return () => { current = false; };
  }, [key, ids, from, to]);

  const ready = result?.key === key;
  return {
    loading: !!ids && !ready,
    failed: ready && result.failed,
    followers: useMemo(
      () => (ready && result ? followersInWindow(accounts, result.rows, window) : []),
      [ready, result, accounts, window],
    ),
  };
}

// Loads the signed-in user's posts and accounts, plus the filter state shared by the analytics pages.
export function useRealAnalytics() {
  const { user } = useAuth();
  const [posts, setPosts] = useState<PostRow[]>([]);
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [metrics, setMetrics] = useState<Map<string, PostMetricsRow>>(new Map());
  const [metricsFailed, setMetricsFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);

  const [platform, setPlatform] = useState('all');
  const [range, setRange] = useState<DateRange>('last_30');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');

  const userId = user?.id;

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    const [postsRes, accountsRes, metricsRes, accountMetricsRes] = await Promise.all([
      supabase.from('publishing_posts').select(POST_COLUMNS).eq('user_id', userId)
        .order('created_at', { ascending: false }).limit(POST_LIMIT),
      supabase.from('social_accounts').select(ACCOUNT_COLUMNS).eq('user_id', userId),
      loadPostMetrics(userId),
      supabase.from('account_metrics').select(ACCOUNT_METRICS_COLUMNS).eq('user_id', userId),
    ]);
    if (postsRes.error || accountsRes.error) {
      setError(postsRes.error?.message ?? accountsRes.error?.message ?? 'Could not load analytics data.');
      setLoading(false);
      return;
    }
    const rows = (postsRes.data ?? []) as unknown as PostRow[];
    setPosts(rows);
    setTruncated(rows.length >= POST_LIMIT);
    // Without the network figures the page still shows the posts.
    setMetrics(new Map(metricsRes.rows.map((m) => [m.post_id, m])));
    setMetricsFailed(metricsRes.failed || !!accountMetricsRes.error);
    setAccounts(withAccountMetrics(
      (accountsRes.data ?? []) as unknown as AccountRow[],
      (accountMetricsRes.data ?? []) as unknown as AccountMetricsRow[],
    ));
    setLoading(false);
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  const window = useMemo(() => resolveWindow(range, customStart, customEnd), [range, customStart, customEnd]);
  const filtered = useMemo(() => filterPosts(posts, { platform, window }), [posts, platform, window]);
  const platforms = useMemo(() => platformsInUse(posts, accounts), [posts, accounts]);

  return {
    posts, accounts, filtered, platforms, window, truncated, metrics, metricsFailed,
    loading, error, reload: load,
    platform, setPlatform, range, setRange,
    customStart, setCustomStart, customEnd, setCustomEnd,
  };
}
