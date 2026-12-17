'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import type { DateRange } from '@/lib/analytics';
import {
  ACCOUNT_COLUMNS, ACCOUNT_METRICS_COLUMNS, POST_COLUMNS, POST_METRICS_COLUMNS,
  filterPosts, platformsInUse, resolveWindow, withAccountMetrics,
  type AccountMetricsRow, type AccountRow, type PostMetricsRow, type PostRow,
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
