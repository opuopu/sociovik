'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useWorkspace } from '@/lib/workspace-context';
import { platformLabel } from '@/components/analytics/analytics-shared';
import { PlatformIcon } from '@/components/marketing/platforms';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { SectionHeading } from '@/components/ux/section-heading';
import { Segmented, segmentItem } from '@/components/ux/segmented';
import { Skeleton, SkeletonList } from '@/components/ux/skeleton';
import { StatCard } from '@/components/ux/stat-card';
import { StatGrid } from '@/components/ux/stat-grid';
import { ErrorState } from '@/components/ux/states';
import {
  DASHBOARD_PERIODS, FIGURE_PARTS, readFigures, viewerTimeZone,
  type DashboardFigures as Figures, type DashboardPeriod,
} from '@/lib/dashboard-stats';
import type { DashboardParts } from '@/components/dashboard/dashboard-parts';

const PostsPerDayChart = dynamic(() => import('@/components/dashboard/posts-per-day-chart'), {
  ssr: false,
  loading: () => <Skeleton className="h-[264px] w-full" />,
});

const count = (n: number) => n.toLocaleString('en-IN');

function useDashboardFigures(days: DashboardPeriod, enabled: boolean, refreshKey: number) {
  const { workspace } = useWorkspace();
  const workspaceId = workspace?.id;
  const key = `${workspaceId}|${days}`;
  const request = useRef(0);
  const [result, setResult] = useState<{ key: string; figures: Figures | null; error: string | null } | null>(null);

  const load = useCallback(async () => {
    const current = ++request.current; // an answer for an earlier workspace or period is dropped
    if (!workspaceId || !enabled) return;
    const { data, error } = await supabase.rpc('dashboard_figures', { p_workspace_id: workspaceId, p_days: days, p_timezone: viewerTimeZone() });
    if (current !== request.current) return;
    setResult({
      key,
      figures: error ? null : readFigures(data),
      error: error ? (error.message === 'Not allowed' ? 'You are not a member of this workspace.' : error.message) : null,
    });
  }, [workspaceId, days, key, enabled]);

  useEffect(() => { load(); }, [load, refreshKey]);

  return result?.key === key ? { ...result, load } : { figures: null, error: null, load };
}

function NoData({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-5 py-8 text-center">
      <p className="text-sm font-semibold text-foreground">No data yet</p>
      <p className="mt-1 text-sm text-muted-foreground">{children}</p>
    </div>
  );
}

interface RankRow { id: string; name: string; platform?: string; delivered: number; failed: number }

// One row per account or group. The bar compares the delivered posts.
function RankList({ rows, total, noun }: { rows: RankRow[]; total: number; noun: string }) {
  const max = Math.max(1, ...rows.map((r) => r.delivered));
  return (
    <ul className="space-y-4 p-5">
      {rows.map((row) => (
        <li key={row.id}>
          <div className="flex items-center gap-2 text-sm">
            {row.platform && <PlatformIcon platform={row.platform} className="h-4 w-4 shrink-0 text-muted-foreground" />}
            <span className="min-w-0 flex-1 truncate font-semibold text-foreground">{row.name}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              <span className="font-semibold text-foreground">{count(row.delivered)}</span> delivered
              {row.failed > 0 && <span className="text-destructive"> · {count(row.failed)} failed</span>}
            </span>
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-secondary" aria-hidden="true">
            <div className="h-full rounded-full" style={{ width: `${(row.delivered / max) * 100}%`, backgroundColor: 'hsl(var(--chart-1))' }} />
          </div>
        </li>
      ))}
      {total > rows.length && <li className="text-sm text-muted-foreground">Showing the top {rows.length} of {count(total)} {noun}</li>}
    </ul>
  );
}

/** What happened with the posts of the open workspace. All figures come from one request. */
export function DashboardFigures({ shows, refreshKey = 0, className }: {
  shows: DashboardParts['shows'];
  refreshKey?: number;
  className?: string;
}) {
  const { canDo } = useWorkspace();
  const [days, setDays] = useState<DashboardPeriod>(30);
  const needed = FIGURE_PARTS.some(shows);
  const { figures, error, load } = useDashboardFigures(days, needed, refreshKey);

  if (!needed) return null;

  const mayAnalyse = canDo('view_analytics');
  const posts = figures?.posts ?? null;
  const loading = !figures;
  const past = `Last ${days} days`;
  const hasPosts = !!posts && posts.delivered + posts.failed > 0;
  const showRanks = shows('accounts') || shows('groups');

  return (
    <section aria-label="Posts of this workspace" className={className}>
      <SectionHeading
        title="Posts"
        action={mayAnalyse && (
          <Segmented label="Period">
            {DASHBOARD_PERIODS.map((period) => (
              <button key={period} type="button" onClick={() => setDays(period)} aria-pressed={days === period} className={segmentItem(days === period)}>
                {period} days
              </button>
            ))}
          </Segmented>
        )}
      />
      {error ? (
        <Card><ErrorState title="Could not load the figures" message={error} onRetry={load} /></Card>
      ) : (
        <div className="space-y-6">
          {shows('counts') && (
            <StatGrid columns={4}>
              {mayAnalyse && <StatCard label="Delivered" value={posts ? count(posts.delivered) : '—'} hint={past} loading={loading} />}
              {mayAnalyse && <StatCard label="Failed" value={posts ? count(posts.failed) : '—'} hint={past} loading={loading} tone={posts?.failed ? 'destructive' : 'default'} />}
              {mayAnalyse && <StatCard label="Scheduled" value={posts ? count(posts.scheduled) : '—'} hint={`Due in the next ${days} days`} loading={loading} />}
              <StatCard label="Waiting for approval" value={figures ? count(figures.waiting) : '—'} hint="Posts, right now" loading={loading} href="/dashboard/approvals" />
            </StatGrid>
          )}

          {shows('chart') && (
            <Card>
              <h3 className="px-5 pt-5 text-base font-semibold text-foreground">Delivered and failed per day</h3>
              {!posts ? (
                <div className="p-5"><Skeleton className="h-[264px] w-full" /></div>
              ) : !hasPosts ? (
                <NoData>No post was sent in the last {days} days.</NoData>
              ) : (
                <div className="px-3 pb-4 pt-3 sm:px-5">
                  <PostsPerDayChart days={posts.by_day} period={days}
                    summary={`Posts per day, last ${days} days: ${posts.delivered} delivered, ${posts.failed} failed`} />
                </div>
              )}
            </Card>
          )}

          {showRanks && (
            <div className={`grid grid-cols-1 gap-6 ${shows('accounts') && shows('groups') ? 'lg:grid-cols-2' : ''}`}>
              {shows('accounts') && (
                <Card className="min-w-0">
                  <h3 className="px-5 pt-5 text-base font-semibold text-foreground">Posts per account</h3>
                  {!posts ? <SkeletonList count={3} /> : posts.by_account.length === 0 ? (
                    <NoData>Accounts with posts in this period show here.</NoData>
                  ) : (
                    <RankList rows={posts.by_account.map((a) => ({ ...a, name: a.name || platformLabel(a.platform) }))} total={posts.account_total} noun="accounts" />
                  )}
                </Card>
              )}
              {shows('groups') && (
                <Card className="min-w-0">
                  <h3 className="px-5 pt-5 text-base font-semibold text-foreground">Posts per group</h3>
                  {!posts ? <SkeletonList count={3} /> : posts.by_group.length === 0 ? (
                    <NoData>Account groups with posts in this period show here.</NoData>
                  ) : (
                    <RankList rows={posts.by_group} total={posts.group_total} noun="groups" />
                  )}
                </Card>
              )}
            </div>
          )}

          {shows('reconnect') && (
            <Card>
              <div className="flex items-center justify-between gap-3 px-5 pt-4">
                <h3 className="text-base font-semibold text-foreground">Accounts that need reconnecting</h3>
                {!!figures?.reconnect_total && (
                  <Button variant="ghost" className="-mr-3 shrink-0 px-3 text-primary" asChild>
                    <Link href="/dashboard/accounts">
                      {canDo('connect_accounts') ? 'Reconnect' : 'View accounts'} <ArrowUpRight className="ml-1 h-4 w-4" aria-hidden="true" />
                    </Link>
                  </Button>
                )}
              </div>
              {!figures ? <SkeletonList count={2} /> : figures.reconnect_total === 0 ? (
                <p className="px-5 pb-5 pt-2 text-sm text-muted-foreground">No account needs reconnecting.</p>
              ) : (
                <ul className="divide-y divide-border/70 pt-2">
                  {figures.reconnect.map((a) => (
                    <li key={a.id} className="flex items-center gap-3 px-5 py-3.5">
                      <PlatformIcon platform={a.platform} className="h-5 w-5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{a.name || platformLabel(a.platform)}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{platformLabel(a.platform)}</span>
                    </li>
                  ))}
                  {figures.reconnect_total > figures.reconnect.length && (
                    <li className="px-5 py-3 text-sm text-muted-foreground">Showing {figures.reconnect.length} of {count(figures.reconnect_total)}</li>
                  )}
                </ul>
              )}
            </Card>
          )}
        </div>
      )}
    </section>
  );
}
