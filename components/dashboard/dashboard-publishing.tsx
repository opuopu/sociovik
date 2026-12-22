'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { useWorkspace } from '@/lib/workspace-context';
import { platformLabel } from '@/components/analytics/analytics-shared';
import { PlatformIcon } from '@/components/marketing/platforms';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Segmented, segmentItem } from '@/components/ux/segmented';
import { Skeleton, SkeletonList } from '@/components/ux/skeleton';
import { StatCard } from '@/components/ux/stat-card';
import { StatGrid } from '@/components/ux/stat-grid';
import { ErrorState } from '@/components/ux/states';
import {
  DASHBOARD_PERIODS, PUBLISHING_PAGE, plannedUntilLabel, readPublishingRows, readSummary, readTrends, trendSeries, viewerTimeZone,
  type DashboardPeriod, type PublishingSummary, type TrendFigures,
} from '@/lib/dashboard-stats';

const TrendsChart = dynamic(() => import('@/components/dashboard/trends-chart'), {
  ssr: false,
  loading: () => <Skeleton className="h-[264px] w-full" />,
});

const count = (n: number) => n.toLocaleString('en-IN');

interface Loaded<T> { value: T | null; error: string | null; done: boolean; reload: () => void }

/** Calls a database function. An answer for an earlier workspace or filter is dropped. */
function useRpc<T>(name: string, args: Record<string, unknown> | null, read: (raw: any) => T | null, refreshKey: number): Loaded<T> {
  const call = useRef(0);
  const [state, setState] = useState<{ key: string; value: T | null; error: string | null } | null>(null);
  const key = JSON.stringify([name, args]);
  const run = useCallback(async () => {
    const mine = ++call.current;
    if (!args) return;
    const { data, error } = await supabase.rpc(name, args);
    if (mine !== call.current) return;
    setState({ key, value: error ? null : read(data), error: error ? (error.message === 'Not allowed' ? 'You are not a member of this workspace.' : error.message) : null });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void run(); }, [run, refreshKey]);
  const fresh = state?.key === key ? state : null;
  return { value: fresh?.value ?? null, error: fresh?.error ?? null, done: !!fresh, reload: () => void run() };
}

function NoData({ title = 'No data yet', children }: { title?: string; children: React.ReactNode }) {
  return (
    <div className="px-5 py-8 text-center">
      <p className="text-sm font-semibold text-foreground">{title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{children}</p>
    </div>
  );
}

// ---- summary ---------------------------------------------------------------------

export function SummaryPart({ refreshKey }: { refreshKey: number }) {
  const { workspace } = useWorkspace();
  const { value, error, done, reload } = useRpc<PublishingSummary>(
    'dashboard_summary', workspace ? { p_workspace_id: workspace.id } : null, readSummary, refreshKey);
  if (error) return <Card><ErrorState title="Could not load the publishing summary" message={error} onRetry={reload} /></Card>;
  const n = (v: number | undefined) => (value ? count(v ?? 0) : '—');
  return (
    <section aria-label="Publishing summary">
      <h2 className="mb-3 text-lg font-semibold text-foreground">Publishing summary</h2>
      <StatGrid columns={4}>
        <StatCard label="Queued" value={n(value?.queued)} hint="Waiting to be sent" loading={!done} href="/dashboard/publish/queue" />
        <StatCard label="Delivered" value={n(value?.delivered)} hint="Last 30 days" loading={!done} href="/dashboard/publish/published" />
        <StatCard label="Unscheduled" value={n(value?.drafts)} hint="Your drafts without a date" loading={!done} href="/dashboard/drafts" />
        <StatCard label="Errors" value={n(value?.errors)} hint="Last 30 days" loading={!done} href="/dashboard/publish/failed"
          tone={value && value.errors > 0 ? 'destructive' : 'default'} />
      </StatGrid>
    </section>
  );
}

// ---- trends ----------------------------------------------------------------------

export function TrendsPart({ refreshKey }: { refreshKey: number }) {
  const { workspace } = useWorkspace();
  const [days, setDays] = useState<DashboardPeriod>(30);
  const [network, setNetwork] = useState('all');
  const [compare, setCompare] = useState(true);
  const args = workspace
    ? { p_workspace_id: workspace.id, p_days: days, p_timezone: viewerTimeZone(), p_network: network === 'all' ? null : network }
    : null;
  const { value, error, done, reload } = useRpc<TrendFigures>('dashboard_trends', args, readTrends, refreshKey);
  // The list of networks must not shrink when one network is picked.
  const [known, setKnown] = useState<string[]>([]);
  useEffect(() => { setKnown([]); setNetwork('all'); }, [workspace?.id]);
  useEffect(() => {
    if (value && network === 'all') setKnown(value.networks);
  }, [value, network]);
  const networks = known.includes(network) || network === 'all' ? known : [...known, network];

  const change = value && value.previous_total > 0
    ? Math.round(((value.current_total - value.previous_total) / value.previous_total) * 100)
    : null;
  const points = value ? trendSeries(value, compare) : [];
  const sentDelivered = value ? value.current.reduce((sum, d) => sum + d.delivered, 0) : 0;
  const sentFailed = value ? value.current.reduce((sum, d) => sum + d.failed, 0) : 0;

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
        <div>
          <h3 className="text-base font-semibold text-foreground">Publishing trends</h3>
          {value && (
            <p className="mt-0.5 text-sm text-muted-foreground">
              {count(sentDelivered)} delivered, {count(sentFailed)} failed in {days} days
              {compare && change !== null && <> · {change >= 0 ? '+' : ''}{change}% against the period before</>}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Select value={network} onValueChange={setNetwork}>
            <SelectTrigger className="h-10 w-44" aria-label="Network"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All networks</SelectItem>
              {networks.map((n) => <SelectItem key={n} value={n}>{platformLabel(n)}</SelectItem>)}
            </SelectContent>
          </Select>
          <Segmented label="Period">
            {DASHBOARD_PERIODS.map((period) => (
              <button key={period} type="button" onClick={() => setDays(period)} aria-pressed={days === period} className={segmentItem(days === period)}>
                {period} days
              </button>
            ))}
          </Segmented>
        </div>
      </div>
      <label className="mt-3 flex w-fit items-center gap-2 px-5 text-sm text-foreground">
        <Checkbox checked={compare} onCheckedChange={(v) => setCompare(v === true)} />
        Compare with the previous {days} days
      </label>
      {error ? (
        <ErrorState title="Could not load the trends" message={error} onRetry={reload} />
      ) : !done ? (
        <div className="p-5"><Skeleton className="h-[264px] w-full" /></div>
      ) : !value || (value.current_total === 0 && value.previous_total === 0) ? (
        <NoData>{network === 'all' ? 'No post was sent in this time.' : `No ${platformLabel(network)} post was sent in this time.`}</NoData>
      ) : (
        <div className="px-3 pb-4 pt-3 sm:px-5">
          <TrendsChart points={points} period={days} compare={compare}
            summary={`Posts sent per day, last ${days} days: ${value.current_total}${compare ? `, before: ${value.previous_total}` : ''}`} />
        </div>
      )}
    </Card>
  );
}

// ---- publishing by accounts or clients ----------------------------------------------

export function PublishingTablePart({ kind, refreshKey }: { kind: 'account' | 'client'; refreshKey: number }) {
  const { workspace } = useWorkspace();
  const [page, setPage] = useState(0);
  const wsId = workspace?.id;
  useEffect(() => { setPage(0); }, [wsId, kind]);
  const args = wsId ? { p_workspace_id: wsId, p_kind: kind, p_limit: PUBLISHING_PAGE, p_offset: page * PUBLISHING_PAGE } : null;
  const { value, error, done, reload } = useRpc('dashboard_publishing_table', args, readPublishingRows, refreshKey);
  const title = kind === 'account' ? 'Publishing by accounts' : 'Publishing by clients';
  const tz = viewerTimeZone();
  const total = value?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PUBLISHING_PAGE));
  const first = total === 0 ? 0 : page * PUBLISHING_PAGE + 1;
  const last = Math.min(total, (page + 1) * PUBLISHING_PAGE);

  return (
    <Card className="min-w-0">
      <h3 className="px-5 pt-5 text-base font-semibold text-foreground">{title}</h3>
      {error ? (
        <ErrorState title={`Could not load ${title.toLowerCase()}`} message={error} onRetry={reload} />
      ) : !done ? (
        <SkeletonList count={4} />
      ) : !value || total === 0 ? (
        kind === 'account'
          ? <NoData title="No accounts yet">Connect an account to plan posts for it.</NoData>
          : <NoData title="No clients yet">Invite a client and assign accounts to them to see them here.</NoData>
      ) : (
        <>
          <div className="mt-3 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{kind === 'account' ? 'Account' : 'Client'}</TableHead>
                  <TableHead className="text-right">Planned</TableHead>
                  <TableHead className="text-right">{kind === 'client' ? 'Idle accounts' : 'Errors'}</TableHead>
                  <TableHead className="whitespace-nowrap">Planned until</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {value.rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="max-w-[16rem] font-medium text-foreground">
                      <span className="flex items-center gap-2">
                        {row.platform && <PlatformIcon platform={row.platform} className="h-4 w-4 shrink-0 text-muted-foreground" />}
                        <span className="truncate">{row.name}</span>
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{count(row.planned)}</TableCell>
                    <TableCell className={`text-right tabular-nums ${kind === 'account' && row.errors > 0 ? 'font-semibold text-destructive' : ''}`}>
                      {kind === 'client' ? count(row.idle ?? 0) : row.errors > 0 ? <Link href="/dashboard/publish/failed" className="underline-offset-2 hover:underline">{count(row.errors)}</Link> : 0}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{plannedUntilLabel(row.planned_until, tz)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-border/70 px-5 py-3">
            <p className="text-sm text-muted-foreground" aria-live="polite">{first}–{last} of {count(total)}</p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
              <Button variant="outline" size="sm" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          </div>
        </>
      )}
    </Card>
  );
}
