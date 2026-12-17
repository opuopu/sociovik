'use client';

import { useMemo } from 'react';
import { formatMetric } from '@/lib/analytics';
import { followersByAccount, postingHeatmap, totalFollowers, DAY_NAMES } from '@/lib/real-analytics';
import { useRealAnalytics } from '@/lib/use-real-analytics';
import {
  AnalyticsFilters, ChartTip, EmptyState, ErrorState, LoadingState, NotAvailableCard,
  platformColor, platformLabel,
} from '@/components/analytics/analytics-shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell } from 'recharts';
import { Users, Link2 } from 'lucide-react';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HOURS = Array.from({ length: 24 }, (_, i) => `${i}h`);

export default function AudienceAnalyticsPage() {
  const a = useRealAnalytics();

  const followers = useMemo(() => followersByAccount(a.accounts, a.platform), [a.accounts, a.platform]);
  const total = totalFollowers(followers);
  const chartData = followers
    .filter((f) => f.followers !== null)
    .map((f) => ({ name: f.name.slice(0, 14), platform: f.platform, followers: f.followers as number }));
  const heat = useMemo(() => postingHeatmap(a.filtered), [a.filtered]);

  const cellColor = (count: number) => {
    if (!count || !heat.max) return '#f1f5f9';
    return `rgba(37, 99, 235, ${(0.2 + 0.8 * (count / heat.max)).toFixed(2)})`;
  };

  return (
    <div className="p-6 lg:p-8 max-w-7xl space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Audience Analytics</h1>
          <p className="text-xs text-gray-500 mt-0.5">Followers on your connected accounts and when you publish</p>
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
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <Card className="border-gray-100 shadow-none"><CardContent className="p-4">
              <div className="w-9 h-9 bg-blue-50 rounded-lg flex items-center justify-center mb-3"><Users className="w-4 h-4 text-blue-600" /></div>
              <p className="text-xl font-bold text-gray-900">{total === null ? 'n/a' : formatMetric(total)}</p>
              <p className="text-xs text-gray-500 mt-0.5">Total followers</p>
              <p className="text-[10px] text-gray-400 mt-0.5">As of each account&apos;s last sync</p>
            </CardContent></Card>
            <Card className="border-gray-100 shadow-none"><CardContent className="p-4">
              <div className="w-9 h-9 bg-teal-50 rounded-lg flex items-center justify-center mb-3"><Link2 className="w-4 h-4 text-teal-600" /></div>
              <p className="text-xl font-bold text-gray-900">{followers.length}</p>
              <p className="text-xs text-gray-500 mt-0.5">Accounts</p>
            </CardContent></Card>
          </div>

          {followers.length === 0 ? (
            <EmptyState title="No connected accounts" text="Connect a social account to see its follower count here." />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <Card className="border-gray-100 shadow-none">
                <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Followers per account</CardTitle></CardHeader>
                <CardContent>
                  {chartData.length === 0 ? (
                    <p className="text-xs text-gray-400 py-8 text-center">No follower counts have been synced yet.</p>
                  ) : (
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart data={chartData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                        <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} tickFormatter={formatMetric} />
                        <Tooltip content={<ChartTip />} cursor={{ fill: '#f8fafc' }} />
                        <Bar dataKey="followers" name="Followers" radius={[4, 4, 0, 0]} barSize={28}>
                          {chartData.map((d, i) => <Cell key={i} fill={platformColor(d.platform)} />)}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </CardContent>
              </Card>

              <Card className="border-gray-100 shadow-none">
                <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Accounts</CardTitle></CardHeader>
                <CardContent>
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
                </CardContent>
              </Card>
            </div>
          )}

          <Card className="border-gray-100 shadow-none">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold text-gray-900">When you publish</CardTitle>
              <p className="text-xs text-gray-400">Published posts by weekday and hour in the selected range. This shows your posting habits, not when your audience is active.</p>
            </CardHeader>
            <CardContent>
              {heat.total === 0 ? (
                <p className="text-xs text-gray-400 py-6 text-center">No published posts in this range.</p>
              ) : (
                <div className="overflow-x-auto">
                  <div className="min-w-[640px]">
                    <div className="flex ml-10 mb-1">
                      {HOURS.map((h, i) => (
                        <span key={h} className="flex-1 text-[9px] text-gray-400 text-center">{i % 3 === 0 ? h : ''}</span>
                      ))}
                    </div>
                    {DAYS.map((d, di) => (
                      <div key={d} className="flex items-center mb-1">
                        <span className="w-10 text-[10px] text-gray-500">{d}</span>
                        {heat.grid[di].map((count, hi) => (
                          <div key={hi} className="flex-1 h-6 mx-px rounded-sm"
                            style={{ backgroundColor: cellColor(count) }}
                            title={`${DAY_NAMES[di]} ${hi}:00: ${count} ${count === 1 ? 'post' : 'posts'}`} />
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <NotAvailableCard title="Age, gender, location, language, device and follower growth: not available yet" />
        </>
      )}
    </div>
  );
}
