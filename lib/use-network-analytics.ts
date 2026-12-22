'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useWorkspace } from '@/lib/workspace-context';
import { useRealAnalytics } from '@/lib/use-real-analytics';
import { toDateInput, type AccountRow } from '@/lib/real-analytics';
import {
  cleanHidden, NO_INSIGHTS, parseInsights, previousWindow, resolveNetworkWindow, toggleHidden,
  type FollowerPoint, type NetworkId, type NetworkInsights, type NetworkRange,
} from '@/lib/network-analytics';

export interface AppliedQuery { accountId: string; range: NetworkRange; start: string; end: string }

const isRange = (v: string | null): v is NetworkRange => v === 'last_7' || v === 'last_30' || v === 'last_90' || v === 'custom';

// Posts, accounts and figures of the open workspace, narrowed to one network. Nothing is loaded for an account the member may not use:
// the database only returns rows of accounts they can see.
export function useNetworkAnalytics(network: NetworkId, initial: URLSearchParams) {
  const { workspace } = useWorkspace();
  const base = useRealAnalytics();
  const workspaceId = workspace?.id;

  const accounts: AccountRow[] = useMemo(
    () => base.accounts.filter((a) => a.platform === network && a.is_active !== false),
    [base.accounts, network],
  );

  // What is chosen in the pickers, and what the page shows. The page changes only when Analyze is pressed.
  const [draft, setDraft] = useState<AppliedQuery>(() => ({
    accountId: initial.get('account') ?? '',
    range: isRange(initial.get('range')) ? (initial.get('range') as NetworkRange) : 'last_30',
    start: initial.get('start') ?? '',
    end: initial.get('end') ?? '',
  }));
  const [applied, setApplied] = useState<AppliedQuery | null>(null);

  // Once the accounts are known: keep a valid chosen account, else take the first one.
  useEffect(() => {
    if (base.loading || applied || !accounts.length) return;
    const chosen = accounts.find((a) => a.id === draft.accountId) ?? accounts[0];
    const next = { ...draft, accountId: chosen.id };
    setDraft(next);
    setApplied(next);
  }, [base.loading, accounts, applied, draft]);

  const windows = useMemo(() => {
    if (!applied) return null;
    const current = resolveNetworkWindow(applied.range, applied.start, applied.end);
    return { current, previous: previousWindow(current) };
  }, [applied]);

  // ── followers ──
  const [series, setSeries] = useState<{ key: string; rows: FollowerPoint[]; failed: boolean } | null>(null);
  const seriesKey = applied && windows
    ? `${workspaceId}|${applied.accountId}|${toDateInput(windows.previous.start)}|${toDateInput(windows.current.end)}`
    : '';
  useEffect(() => {
    if (!seriesKey || !workspaceId || !applied || !windows) return;
    let current = true;
    supabase.rpc('network_follower_series', {
      p_workspace_id: workspaceId, p_account_id: applied.accountId,
      p_start: toDateInput(windows.previous.start), p_end: toDateInput(windows.current.end),
    }).then(({ data, error }) => {
      if (!current) return;
      setSeries({
        key: seriesKey, failed: !!error,
        rows: error ? [] : ((data ?? []) as { day: string; followers: number | string }[]).map((r) => ({ day: r.day, followers: Number(r.followers) })),
      });
    });
    return () => { current = false; };
  }, [seriesKey, workspaceId, applied, windows]);
  const seriesReady = !!seriesKey && series?.key === seriesKey;

  // ── reach, audience, fans (ADR-033). Same period and rights as the follower counts. ──
  const [extra, setExtra] = useState<{ key: string; data: NetworkInsights; failed: boolean } | null>(null);
  useEffect(() => {
    if (!seriesKey || !workspaceId || !applied || !windows) return;
    let current = true;
    supabase.rpc('network_insights', {
      p_workspace_id: workspaceId, p_account_id: applied.accountId,
      p_start: toDateInput(windows.previous.start), p_end: toDateInput(windows.current.end),
    }).then(({ data, error }) => {
      if (current) setExtra({ key: seriesKey, failed: !!error, data: error ? NO_INSIGHTS : parseInsights(data) });
    });
    return () => { current = false; };
  }, [seriesKey, workspaceId, applied, windows]);
  const extraReady = !!seriesKey && extra?.key === seriesKey;

  // ── hidden sections, saved per user and network ──
  const [hidden, setHiddenState] = useState<string[]>([]);
  const [prefsError, setPrefsError] = useState<string | null>(null);
  const userId = useRef<string | null>(null);
  useEffect(() => {
    let current = true;
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user || !current) return;
      userId.current = user.id;
      const { data } = await supabase.from('network_analytics_prefs').select('hidden_sections').eq('network', network).maybeSingle();
      if (current) setHiddenState(cleanHidden(data?.hidden_sections));
    })();
    return () => { current = false; };
  }, [network]);

  const saveHidden = useCallback(async (next: string[]) => {
    setHiddenState(next);
    setPrefsError(null);
    if (!userId.current) return;
    const { error } = await supabase.from('network_analytics_prefs').upsert(
      { user_id: userId.current, network, hidden_sections: next, updated_at: new Date().toISOString() },
      { onConflict: 'user_id,network' },
    );
    if (error) setPrefsError('Your choice could not be saved. It stays only until you leave this page.');
  }, [network]);
  const toggleSection = useCallback((id: string) => saveHidden(toggleHidden(hidden, id)), [hidden, saveHidden]);

  const account = accounts.find((a) => a.id === applied?.accountId) ?? null;

  return {
    ...base, accounts, draft, setDraft, applied, windows, account,
    analyze: () => setApplied({ ...draft }),
    series: seriesReady ? series!.rows : [], seriesLoading: !!seriesKey && !seriesReady, seriesFailed: seriesReady && series!.failed,
    insights: extraReady ? extra!.data : NO_INSIGHTS, insightsLoading: !!seriesKey && !extraReady, insightsFailed: extraReady && extra!.failed,
    hidden, toggleSection, showAll: () => saveHidden([]), prefsError,
  };
}
