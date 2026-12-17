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
  AnalyticsFilters, ChartTip, EmptyState, EngagementCard, ErrorState, LoadingState, NotAvailableCard,
  platformColor, platformLabel,
} from '@/components/analytics/analytics-shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, PieChart, Pie, Cell,
} from 'recharts';
import { Users, Calendar, CheckCircle2, Clock, AlertTriangle, Link2, FileText } from 'lucide-react';

const TYPE_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4', '#94a3b8'];

function KPICard({ icon: Icon, label, value, sub, bg, iconColor }: {
  icon: any; label: string; value: string; sub?: string; bg: string; iconColor: string;
}) {
  return (
    <Card className="border-gray-100 shadow-none hover:shadow-sm transition-all">
      <CardContent className="p-4">
        <div className={`w-9 h-9 ${bg} rounded-lg flex items-center justify-center mb-3`}>
          <Icon className={`w-4 h-4 ${iconColor}`} />
        </div>
        <p className="text-xl font-bold text-gray-900">{value}</p>
        <p className="text-xs text-gray-500 mt-0.5">{label}</p>
        {sub && <p className="text-[10px] text-gray-400 mt-0.5">{sub}</p>}
      </CardContent>
    </Card>
  );
}

export default function AnalyticsPage() {
  const { workspace } = useWorkspace();
  const a = useRealAnalytics();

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
    <div className="p-6 lg:p-8 max-w-7xl space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Analytics Overview</h1>
          <p className="text-xs text-gray-500 mt-0.5">{workspace?.name} · {getDateRangeLabel(a.range)} · based on your posts and connected accounts</p>
        </div>
        <AnalyticsFilters
          platforms={a.platforms} platform={a.platform} onPlatform={a.setPlatform}
          range={a.range} onRange={a.setRange}
          customStart={a.customStart} customEnd={a.customEnd}
          onCustomStart={a.setCustomStart} onCustomEnd={a.setCustomEnd}
        />
      </div>

      {a.loading ? <LoadingState /> : a.error ? <ErrorState message={a.error} onRetry={a.reload} /> : (
        <>
          {a.truncated && (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
              Only your 5,000 most recent posts are included.
            </p>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <KPICard icon={FileText} label="Posts in range" value={String(a.filtered.length)} bg="bg-blue-50" iconColor="text-blue-600" />
            <KPICard icon={CheckCircle2} label="Published" value={String(status.published)} bg="bg-green-50" iconColor="text-green-600" />
            <KPICard icon={Clock} label="Scheduled" value={String(status.scheduled)} bg="bg-amber-50" iconColor="text-amber-600" />
            <KPICard icon={AlertTriangle} label="Failed" value={String(status.failed)} bg="bg-red-50" iconColor="text-red-500" />
            <KPICard icon={Users} label="Followers" value={followerTotal === null ? 'n/a' : formatMetric(followerTotal)}
              sub={followerTotal === null ? 'No synced count yet' : 'As of last sync'} bg="bg-purple-50" iconColor="text-purple-600" />
            <KPICard icon={Link2} label="Connected accounts" value={String(connected)} bg="bg-teal-50" iconColor="text-teal-600" />
          </div>

          {a.filtered.length === 0 ? (
            <EmptyState title="No posts in this range" text="Change the date range or platform, or publish a post to see it here." />
          ) : (
            <>
              <EngagementCard posts={a.filtered} metrics={a.metrics} failed={a.metricsFailed} platform={a.platform} />

              <Card className="border-gray-100 shadow-none">
                <CardHeader className="pb-2"><CardTitle className="text-base font-semibold text-gray-900">Posts over time</CardTitle></CardHeader>
                <CardContent>
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart data={byDay} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                      <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} allowDecimals={false} />
                      <Tooltip content={<ChartTip />} cursor={{ fill: '#f8fafc' }} />
                      <Bar dataKey="published" stackId="s" fill="#2563eb" name="Published" />
                      <Bar dataKey="scheduled" stackId="s" fill="#f59e0b" name="Scheduled" />
                      <Bar dataKey="failed" stackId="s" fill="#ef4444" name="Failed" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <Card className="border-gray-100 shadow-none">
                  <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Content type mix</CardTitle></CardHeader>
                  <CardContent>
                    <ResponsiveContainer width="100%" height={180}>
                      <PieChart>
                        <Pie data={types} dataKey="count" nameKey="type" cx="50%" cy="50%" innerRadius={45} outerRadius={70} paddingAngle={3}>
                          {types.map((_, i) => <Cell key={i} fill={TYPE_COLORS[i % TYPE_COLORS.length]} />)}
                        </Pie>
                        <Tooltip content={<ChartTip />} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="grid grid-cols-2 gap-2 mt-1">
                      {types.map((t, i) => (
                        <div key={t.type} className="flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: TYPE_COLORS[i % TYPE_COLORS.length] }} />
                          <span className="text-xs text-gray-500 capitalize truncate">{t.type}</span>
                          <span className="text-xs font-semibold text-gray-900 ml-auto">{t.count}</span>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>

                <Card className="border-gray-100 shadow-none lg:col-span-2">
                  <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Posts by platform</CardTitle></CardHeader>
                  <CardContent>
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart data={byPlatform} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                        <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} allowDecimals={false} />
                        <Tooltip content={<ChartTip />} cursor={{ fill: '#f8fafc' }} />
                        <Bar dataKey="published" fill="#2563eb" radius={[4, 4, 0, 0]} barSize={14} name="Published" />
                        <Bar dataKey="scheduled" fill="#f59e0b" radius={[4, 4, 0, 0]} barSize={14} name="Scheduled" />
                        <Bar dataKey="failed" fill="#ef4444" radius={[4, 4, 0, 0]} barSize={14} name="Failed" />
                      </BarChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <Card className="border-gray-100 shadow-none">
                  <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Top hashtags</CardTitle></CardHeader>
                  <CardContent>
                    {tags.length === 0 ? (
                      <p className="text-xs text-gray-400">No hashtags used in this range.</p>
                    ) : (
                      <div className="space-y-3">
                        {tags.map((h, i) => (
                          <div key={h.tag} className="flex items-center gap-3">
                            <span className="text-xs font-bold text-gray-300 w-4">{i + 1}</span>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between mb-1">
                                <span className="text-xs font-semibold text-gray-700 truncate">{h.tag}</span>
                                <span className="text-xs text-gray-400 ml-2">{h.count} {h.count === 1 ? 'post' : 'posts'}</span>
                              </div>
                              <div className="w-full h-1 bg-gray-100 rounded-full">
                                <div className="h-full rounded-full bg-blue-500" style={{ width: `${Math.round((h.count / tags[0].count) * 100)}%` }} />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {slot && (
                      <p className="text-xs text-gray-500 mt-4 flex items-start gap-2">
                        <Calendar className="w-3.5 h-3.5 mt-0.5 text-gray-400 flex-shrink-0" />
                        You publish most on {DAY_NAMES[slot.day]}s around {formatHour(slot.hour)} ({slot.count} {slot.count === 1 ? 'post' : 'posts'}). This is posting volume, not audience response.
                      </p>
                    )}
                  </CardContent>
                </Card>

                <Card className="border-gray-100 shadow-none lg:col-span-2">
                  <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Followers by account</CardTitle></CardHeader>
                  <CardContent>
                    {followers.length === 0 ? (
                      <p className="text-xs text-gray-400">No connected accounts for this platform.</p>
                    ) : (
                      <div className="divide-y divide-gray-50">
                        {followers.map((f) => (
                          <div key={f.id} className="flex items-center gap-3 py-2">
                            <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: platformColor(f.platform) }} />
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium text-gray-900 truncate">{f.name}</p>
                              <p className="text-[10px] text-gray-400">
                                {platformLabel(f.platform)}{f.connected ? '' : ' · not connected'}
                                {f.lastSyncedAt ? ` · synced ${new Date(f.lastSyncedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : ' · never synced'}
                              </p>
                            </div>
                            {f.followers === null
                              ? <span className="text-xs text-gray-400">No count from this network yet</span>
                              : <span className="text-sm font-bold text-gray-900">{formatMetric(f.followers)}</span>}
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
        </>
      )}
    </div>
  );
}
