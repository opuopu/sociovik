'use client';

import { useMemo } from 'react';
import { formatMetric } from '@/lib/analytics';
import { followersByAccount, postingHeatmap, totalFollowers, DAY_NAMES } from '@/lib/real-analytics';
import { useFollowersInWindow, useRealAnalytics } from '@/lib/use-real-analytics';
import {
  AnalyticsFilters, AXIS_TICK, ChartTip, CURSOR_STYLE, EmptyState, GRID_STROKE, ErrorState, AnalyticsSkeleton, NotAvailableCard, useChartMotion,
  platformColor, platformLabel,
} from '@/components/analytics/analytics-shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell } from 'recharts';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { StatCard } from '@/components/ux/stat-card';
import { StatGrid } from '@/components/ux/stat-grid';
import { Skeleton } from '@/components/ux/skeleton';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { Users, Link2 } from 'lucide-react';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HOURS = Array.from({ length: 24 }, (_, i) => `${i}h`);

export default function AudienceAnalyticsPage() {
  const a = useRealAnalytics();
  const motion = useChartMotion(!a.loading && !a.error);

  const followers = useMemo(() => followersByAccount(a.accounts, a.platform), [a.accounts, a.platform]);
  const total = totalFollowers(followers);
  const inRange = useFollowersInWindow(followers, a.window);
  const chartData = inRange.followers.map((f) => ({ name: f.name.slice(0, 14), platform: f.platform, followers: f.followers }));
  const heat = useMemo(() => postingHeatmap(a.filtered), [a.filtered]);

  const cellColor = (count: number) => {
    if (!count || !heat.max) return 'hsl(var(--secondary))';
    return `hsl(var(--primary) / ${(0.2 + 0.8 * (count / heat.max)).toFixed(2)})`;
  };

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Audience Analytics"
        description="Followers on your connected accounts and when you publish"
        actions={
          <AnalyticsFilters
            platforms={a.platforms} platform={a.platform} onPlatform={a.setPlatform}
            range={a.range} onRange={a.setRange}
            customStart={a.customStart} customEnd={a.customEnd}
            onCustomStart={a.setCustomStart} onCustomEnd={a.setCustomEnd}
          />
        }
      />
      <LoadingSwap loading={a.loading} skeleton={<AnalyticsSkeleton stats={2} />}>
      {() => a.error ? <ErrorState message={a.error} onRetry={a.reload} /> : (
        <div className="space-y-6">
          <StatGrid columns={2}>
            <StatCard icon={Users} tone="primary" label="Total followers" value={total === null ? 'n/a' : formatMetric(total)}
              hint="As of each account's last sync" />
            <StatCard icon={Link2} tone="info" label="Accounts" value={followers.length} />
          </StatGrid>

          {followers.length === 0 ? (
            <EmptyState title="No connected accounts" text="Connect a social account to see its follower count here." />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle>Followers per account</CardTitle>
                  <p className="text-sm text-muted-foreground">The last count recorded in the selected range.</p>
                </CardHeader>
                <CardContent>
                  {inRange.loading ? (
                    <Skeleton className="h-[220px] w-full" />
                  ) : inRange.failed ? (
                    <p role="alert" className="text-sm text-destructive py-8 text-center">Could not load the follower counts for this range.</p>
                  ) : chartData.length === 0 ? (
                    <p className="text-sm text-muted-foreground py-8 text-center">No follower counts were recorded in this range.</p>
                  ) : (
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart data={chartData} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                        <XAxis dataKey="name" tick={AXIS_TICK} axisLine={false} tickLine={false} />
                        <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} tickFormatter={formatMetric} />
                        <Tooltip content={<ChartTip />} cursor={CURSOR_STYLE} />
                        <Bar dataKey="followers" name="Followers" radius={[4, 4, 0, 0]} barSize={28} {...motion}>
                          {chartData.map((d, i) => <Cell key={i} fill={platformColor(d.platform)} />)}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2"><CardTitle>Accounts</CardTitle></CardHeader>
                <CardContent>
                  <div className="divide-y divide-border">
                    {followers.map((f) => (
                      <div key={f.id} className="flex items-center gap-3 py-3">
                        <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: platformColor(f.platform) }} />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-foreground truncate">{f.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {platformLabel(f.platform)}{f.connected ? '' : ' · not connected'}
                            {f.lastSyncedAt ? ` · synced ${new Date(f.lastSyncedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : ' · never synced'}
                          </p>
                        </div>
                        {f.followers === null
                              ? <span className="text-sm text-muted-foreground">No count from this network yet</span>
                              : <span className="text-sm font-bold text-foreground tabular-nums">{formatMetric(f.followers)}</span>}
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle>When you publish</CardTitle>
              <p className="text-sm text-muted-foreground">Published posts by weekday and hour in the selected range. This shows your posting habits, not when your audience is active.</p>
            </CardHeader>
            <CardContent>
              {heat.total === 0 ? (
                <p className="text-sm text-muted-foreground py-6 text-center">No published posts in this range.</p>
              ) : (
                <div className="overflow-x-auto">
                  <div className="min-w-[640px]">
                    <div className="flex ml-10 mb-1.5">
                      {HOURS.map((h, i) => (
                        <span key={h} className="flex-1 text-xs text-muted-foreground text-center">{i % 3 === 0 ? h : ''}</span>
                      ))}
                    </div>
                    {DAYS.map((d, di) => (
                      <div key={d} className="flex items-center mb-1">
                        <span className="w-10 text-xs text-muted-foreground">{d}</span>
                        {heat.grid[di].map((count, hi) => (
                          <div key={hi} className="flex-1 h-6 mx-px rounded-sm"
                            style={{ backgroundColor: cellColor(count) }}
                            title={`${DAY_NAMES[di]} ${hi}:00: ${count} ${count === 1 ? 'post' : 'posts'}`} />
                        ))}
                      </div>
                    ))}
                    <div className="ml-10 mt-3 flex items-center gap-2 text-xs text-muted-foreground" aria-hidden="true">
                      <span>Fewer posts</span>
                      {[0, 0.25, 0.5, 0.75, 1].map((f) => (
                        <span key={f} className="h-3 w-6 rounded-sm"
                          style={{ backgroundColor: f === 0 ? 'hsl(var(--secondary))' : `hsl(var(--primary) / ${(0.2 + 0.8 * f).toFixed(2)})` }} />
                      ))}
                      <span>More posts</span>
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <NotAvailableCard title="Age, gender, location, language, device and follower growth: not available yet" />
        </div>
      )}
      </LoadingSwap>
    </PageContainer>
  );
}
