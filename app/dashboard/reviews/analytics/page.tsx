'use client';

import { useState, useEffect } from 'react';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { BarChart, Bar, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, CartesianGrid, PieChart, Pie, Cell } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { StatCard } from '@/components/ux/stat-card';
import { Skeleton } from '@/components/ux/skeleton';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { useChartMotion } from '@/components/analytics/analytics-shared';
import { ErrorState } from '@/components/ux/states';
import { TrendingUp, Send, Eye, MousePointer, Star, Clock, RefreshCw, Megaphone, BarChart3 } from 'lucide-react';

const COLORS = [1, 2, 3, 4, 5].map((n) => `hsl(var(--chart-${n}))`);

const ChartTip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-card border border-border rounded-lg px-3 py-2 shadow-float text-xs">
      {label && <p className="text-muted-foreground mb-1">{label}</p>}
      {payload.map((e: any, i: number) => (
        <p key={i} className="flex items-center gap-2 font-semibold text-foreground"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: e.color ?? e.payload?.fill }} />{e.value} <span className="font-normal text-muted-foreground">{e.name}</span></p>
      ))}
    </div>
  );
};

export default function ReviewAnalyticsPage() {
  const { workspace } = useWorkspace();
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const motion = useChartMotion(!loading);

  useEffect(() => {
    const load = async () => {
      if (!workspace) { setLoading(false); return; }
      const [campRes, reqRes] = await Promise.all([
        supabase.from('review_campaigns').select('*').eq('workspace_id', workspace.id),
        supabase.from('review_requests').select('status, created_at, channel').eq('workspace_id', workspace.id),
      ]);
      const err = campRes.error ?? reqRes.error;
      setLoadError(err ? err.message : null);
      setCampaigns(campRes.data ?? []);
      setRequests(reqRes.data ?? []);
      setLoading(false);
    };
    load();
  }, [workspace]);

  // Aggregate stats
  const total = requests.length;
  const sent      = requests.filter(r => r.status !== 'pending').length;
  const opened    = requests.filter(r => ['opened','clicked','reviewed'].includes(r.status)).length;
  const clicked   = requests.filter(r => ['clicked','reviewed'].includes(r.status)).length;
  const reviewed  = requests.filter(r => r.status === 'reviewed').length;
  const pending   = requests.filter(r => r.status === 'pending').length;

  const openRate    = sent > 0 ? ((opened / sent) * 100).toFixed(1) : '0';
  const clickRate   = opened > 0 ? ((clicked / opened) * 100).toFixed(1) : '0';
  const reviewRate  = sent > 0 ? ((reviewed / sent) * 100).toFixed(1) : '0';

  // Campaign performance for chart
  const campaignData = campaigns.slice(0, 8).map(c => ({
    name: c.name.slice(0, 14),
    Sent: c.sent_count ?? 0,
    Reviewed: c.reviewed_count ?? 0,
    Opened: c.opened_count ?? 0,
  }));

  // Status funnel
  const funnelData = [
    { name: 'Sent',     value: sent,    color: COLORS[0] },
    { name: 'Opened',   value: opened,  color: COLORS[1] },
    { name: 'Clicked',  value: clicked, color: COLORS[2] },
    { name: 'Reviewed', value: reviewed, color: COLORS[3] },
  ];

  // Channel breakdown
  const channelMap: Record<string, number> = {};
  requests.forEach(r => { channelMap[r.channel] = (channelMap[r.channel] ?? 0) + 1; });
  const channelData = Object.entries(channelMap).map(([name, value]) => ({ name, value }));

  const KPIs = [
    { label: 'Total Sent',   value: sent,        icon: Send,         tone: 'info' as const },
    { label: 'Open Rate',    value: `${openRate}%`,   icon: Eye,          tone: 'primary' as const },
    { label: 'Click Rate',   value: `${clickRate}%`,  icon: MousePointer, tone: 'default' as const },
    { label: 'Review Rate',  value: `${reviewRate}%`, icon: Star,         tone: 'brand' as const },
    { label: 'Reviews',      value: reviewed,    icon: Star,         tone: 'success' as const },
    { label: 'Pending',      value: pending,     icon: Clock,        tone: 'warning' as const },
  ];

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Review Analytics"
        icon={BarChart3}
        description={
          <>
            Campaign performance and review collection metrics
          </>
        }
      />

      <div className="space-y-6">
      {loadError && (
        <div className="rounded-xl border border-border/70 bg-card shadow-card">
          <ErrorState title="Could not load analytics" message={loadError} className="py-8" />
        </div>
      )}
      {/* KPI row */}
      <section aria-label="Review figures" className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6 stagger">
        {KPIs.map(k => (
          <StatCard key={k.label} label={k.label} value={k.value} icon={k.icon} tone={k.tone} loading={loading} />
        ))}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Campaign performance chart */}
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Campaign Performance</CardTitle></CardHeader>
          <CardContent>
          <LoadingSwap loading={loading} skeleton={<Skeleton className="h-64 w-full" />}>
          {() => campaignData.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-56 text-center">
              <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-accent"><Megaphone className="w-6 h-6 text-accent-foreground" aria-hidden="true" /></div>
              <p className="text-sm text-muted-foreground">No campaign data yet</p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={campaignData} margin={{ top: 4, right: 4, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip content={<ChartTip />} cursor={{ fill: 'hsl(var(--muted))' }} />
                <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Sent" fill={COLORS[0]} radius={[4,4,0,0]} {...motion} />
                <Bar dataKey="Opened" fill={COLORS[1]} radius={[4,4,0,0]} {...motion} />
                <Bar dataKey="Reviewed" fill={COLORS[2]} radius={[4,4,0,0]} {...motion} />
              </BarChart>
            </ResponsiveContainer>
          )}
          </LoadingSwap>
          </CardContent>
        </Card>

        {/* Funnel + Channel */}
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Conversion Funnel</CardTitle></CardHeader>
            <CardContent>
            {loading ? (
              <div className="space-y-4"><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /></div>
            ) : (
            <div className="space-y-4">
              {funnelData.map((d) => {
                const pct = funnelData[0].value > 0 ? (d.value / funnelData[0].value) * 100 : 0;
                return (
                  <div key={d.name}>
                    <div className="flex justify-between text-sm mb-1.5">
                      <span className="text-muted-foreground">{d.name}</span>
                      <span className="font-semibold text-foreground tabular-nums">{d.value}</span>
                    </div>
                    <div className="h-2.5 bg-muted rounded-full">
                      <div className="h-full rounded-full transition-all duration-300" style={{ width: `${pct}%`, backgroundColor: d.color }} />
                    </div>
                  </div>
                );
              })}
            </div>
            )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>By Channel</CardTitle></CardHeader>
            <CardContent>
            {loading ? (
              <Skeleton className="h-28 w-full" />
            ) : channelData.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">No data yet</p>
            ) : (
              <ResponsiveContainer width="100%" height={120}>
                <PieChart>
                  <Pie data={channelData} cx="50%" cy="50%" innerRadius={30} outerRadius={52} dataKey="value" nameKey="name" stroke="hsl(var(--card))" {...motion}>
                    {channelData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                  </Pie>
                  <Tooltip content={<ChartTip />} />
                </PieChart>
              </ResponsiveContainer>
            )}
            {!loading && channelData.map((c, i) => (
              <div key={c.name} className="flex items-center gap-2 text-sm mt-2">
                <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                <span className="capitalize text-muted-foreground">{c.name}</span>
                <span className="font-semibold text-foreground ml-auto tabular-nums">{c.value}</span>
              </div>
            ))}
            </CardContent>
          </Card>
        </div>
      </div>
      </div>
    </PageContainer>
  );
}
