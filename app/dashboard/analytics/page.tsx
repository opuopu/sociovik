'use client';

import { useMemo } from 'react';
import { useWorkspace } from '@/lib/workspace-context';
import { formatMetric, getDateRangeLabel } from '@/lib/analytics';
import {
  countByDay, countByPlatform, countByStatus, contentTypeMix, hashtagFrequency,
  postingHeatmap, busiestSlot, followersByAccount, totalFollowers, DAY_NAMES, formatHour,
} from '@/lib/real-analytics';
import { useRealAnalytics } from '@/lib/use-real-analytics';
import {
  AnalyticsFilters, AXIS_TICK, CHART_COLORS, ChartLegend, ChartTip, CURSOR_STYLE, EmptyState, GRID_STROKE, EngagementCard, ErrorState, AnalyticsSkeleton, NotAvailableCard, useChartMotion,
  platformColor, platformLabel,
} from '@/components/analytics/analytics-shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { StatCard } from '@/components/ux/stat-card';
import { StatGrid } from '@/components/ux/stat-grid';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, PieChart, Pie, Cell,
} from 'recharts';
import { Users, Calendar, CheckCircle2, Clock, AlertTriangle, Link2, FileText } from 'lucide-react';

const TYPE_COLORS = [...CHART_COLORS, 'hsl(var(--muted-foreground))', 'hsl(var(--primary))'];
const STATUS_SERIES = [
  { key: 'published', label: 'Published', color: 'hsl(var(--chart-1))' },
  { key: 'scheduled', label: 'Scheduled', color: 'hsl(var(--chart-3))' },
  { key: 'failed', label: 'Failed', color: 'hsl(var(--chart-5))' },
];
const LEGEND = STATUS_SERIES.map((x) => ({ label: x.label, color: x.color }));

export default function AnalyticsPage() {
  const { workspace } = useWorkspace();
  const a = useRealAnalytics();
  const motion = useChartMotion(!a.loading && !a.error);

  const status = useMemo(() => countByStatus(a.filtered), [a.filtered]);
  const byDay = useMemo(() => countByDay(a.filtered, a.window), [a.filtered, a.window]);
  const byPlatform = useMemo(() => countByPlatform(a.filtered).map((r) => ({ ...r, name: platformLabel(r.platform) })), [a.filtered]);
  const types = useMemo(() => contentTypeMix(a.filtered), [a.filtered]);
  const tags = useMemo(() => hashtagFrequency(a.filtered, 8), [a.filtered]);
  const slot = useMemo(() => busiestSlot(postingHeatmap(a.filtered)), [a.filtered]);
  const followers = useMemo(() => followersByAccount(a.accounts, a.platform), [a.accounts, a.platform]);
  const followerTotal = totalFollowers(followers);
  const connected = followers.filter((f) => f.connected).length;

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Analytics Overview"
        description={`${workspace?.name} · ${getDateRangeLabel(a.range)} · based on your posts and connected accounts`}
        actions={
          <AnalyticsFilters
            platforms={a.platforms} platform={a.platform} onPlatform={a.setPlatform}
            range={a.range} onRange={a.setRange}
            customStart={a.customStart} customEnd={a.customEnd}
            onCustomStart={a.setCustomStart} onCustomEnd={a.setCustomEnd}
          />
        }
      />
      <LoadingSwap loading={a.loading} skeleton={<AnalyticsSkeleton stats={4} />}>
      {() => a.error ? <ErrorState message={a.error} onRetry={a.reload} /> : (
        <div className="space-y-6">
          {a.truncated && (
            <p className="rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning">
              Only your 5,000 most recent posts are included.
            </p>
          )}

          <StatGrid columns={6}>
            <StatCard icon={FileText} label="Posts in range" value={String(a.filtered.length)} tone="primary" />
            <StatCard icon={CheckCircle2} label="Published" value={String(status.published)} tone="success" />
            <StatCard icon={Clock} label="Scheduled" value={String(status.scheduled)} tone="warning" />
            <StatCard icon={AlertTriangle} label="Failed" value={String(status.failed)} tone={status.failed > 0 ? 'destructive' : 'default'} />
            <StatCard icon={Users} label="Followers" value={followerTotal === null ? 'n/a' : formatMetric(followerTotal)}
              hint={followerTotal === null ? 'No synced count yet' : 'As of last sync'} tone="info" />
            <StatCard icon={Link2} label="Connected accounts" value={String(connected)} />
          </StatGrid>

          {a.filtered.length === 0 ? (
            <EmptyState title="No posts in this range" text="Change the date range or platform, or publish a post to see it here." />
          ) : (
            <>
              <EngagementCard posts={a.filtered} metrics={a.metrics} failed={a.metricsFailed} platform={a.platform} />

              <Card>
                <CardHeader className="pb-2"><CardTitle>Posts over time</CardTitle></CardHeader>
                <CardContent>
                  <ChartLegend items={LEGEND} />
                  <ResponsiveContainer width="100%" height={260}>
                    <BarChart data={byDay} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                      <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                      <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} />
                      <Tooltip content={<ChartTip />} cursor={CURSOR_STYLE} />
                      <Bar dataKey="published" stackId="s" fill={STATUS_SERIES[0].color} name="Published" {...motion} />
                      <Bar dataKey="scheduled" stackId="s" fill={STATUS_SERIES[1].color} name="Scheduled" {...motion} />
                      <Bar dataKey="failed" stackId="s" fill={STATUS_SERIES[2].color} name="Failed" {...motion} radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <Card>
                  <CardHeader className="pb-2"><CardTitle>Content type mix</CardTitle></CardHeader>
                  <CardContent>
                    <ResponsiveContainer width="100%" height={180}>
                      <PieChart>
                        <Pie data={types} dataKey="count" nameKey="type" cx="50%" cy="50%" innerRadius={45} outerRadius={70} paddingAngle={3} stroke="hsl(var(--card))" strokeWidth={2} {...motion}>
                          {types.map((_, i) => <Cell key={i} fill={TYPE_COLORS[i % TYPE_COLORS.length]} />)}
                        </Pie>
                        <Tooltip content={<ChartTip />} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="grid grid-cols-2 gap-2 mt-1">
                      {types.map((t, i) => (
                        <div key={t.type} className="flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: TYPE_COLORS[i % TYPE_COLORS.length] }} />
                          <span className="text-sm text-muted-foreground capitalize truncate">{t.type}</span>
                          <span className="text-sm font-semibold text-foreground ml-auto">{t.count}</span>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>

                <Card className="lg:col-span-2">
                  <CardHeader className="pb-2"><CardTitle>Posts by platform</CardTitle></CardHeader>
                  <CardContent>
                    <ChartLegend items={LEGEND} />
                    <ResponsiveContainer width="100%" height={240}>
                      <BarChart data={byPlatform} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                        <XAxis dataKey="name" tick={AXIS_TICK} axisLine={false} tickLine={false} />
                        <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} />
                        <Tooltip content={<ChartTip />} cursor={CURSOR_STYLE} />
                        <Bar dataKey="published" fill={STATUS_SERIES[0].color} radius={[4, 4, 0, 0]} barSize={14} name="Published" {...motion} />
                        <Bar dataKey="scheduled" fill={STATUS_SERIES[1].color} radius={[4, 4, 0, 0]} barSize={14} name="Scheduled" {...motion} />
                        <Bar dataKey="failed" fill={STATUS_SERIES[2].color} radius={[4, 4, 0, 0]} barSize={14} name="Failed" {...motion} />
                      </BarChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <Card>
                  <CardHeader className="pb-2"><CardTitle>Top hashtags</CardTitle></CardHeader>
                  <CardContent>
                    {tags.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No hashtags used in this range.</p>
                    ) : (
                      <div className="space-y-3">
                        {tags.map((h, i) => (
                          <div key={h.tag} className="flex items-center gap-3">
                            <span className="text-sm font-bold text-muted-foreground w-4">{i + 1}</span>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between mb-1">
                                <span className="text-sm font-semibold text-foreground truncate">{h.tag}</span>
                                <span className="text-sm text-muted-foreground ml-2">{h.count} {h.count === 1 ? 'post' : 'posts'}</span>
                              </div>
                              <div className="w-full h-1.5 bg-secondary rounded-full">
                                <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round((h.count / tags[0].count) * 100)}%` }} />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {slot && (
                      <p className="text-sm text-muted-foreground mt-4 flex items-start gap-2">
                        <Calendar className="w-4 h-4 mt-0.5 text-muted-foreground flex-shrink-0" />
                        You publish most on {DAY_NAMES[slot.day]}s around {formatHour(slot.hour)} ({slot.count} {slot.count === 1 ? 'post' : 'posts'}). This is posting volume, not audience response.
                      </p>
                    )}
                  </CardContent>
                </Card>

                <Card className="lg:col-span-2">
                  <CardHeader className="pb-2"><CardTitle>Followers by account</CardTitle></CardHeader>
                  <CardContent>
                    {followers.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No connected accounts for this platform.</p>
                    ) : (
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
                    )}
                  </CardContent>
                </Card>
              </div>
            </>
          )}

          <NotAvailableCard title="Reach and impressions: not available yet" />
        </div>
      )}
      </LoadingSwap>
    </PageContainer>
  );
}
