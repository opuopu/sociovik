'use client';

import { useState, useEffect } from 'react';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { BarChart, Bar, AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, PieChart, Pie, Cell } from 'recharts';
import { TrendingUp, Send, Eye, MousePointer, Star, Clock, RefreshCw, Megaphone } from 'lucide-react';

const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'];

const ChartTip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white border border-gray-100 rounded-xl px-3 py-2 shadow-lg text-xs">
      {label && <p className="text-gray-500 mb-1">{label}</p>}
      {payload.map((e: any, i: number) => (
        <p key={i} style={{ color: e.color }} className="font-semibold">{e.value} <span className="font-normal text-gray-400">{e.name}</span></p>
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
    { name: 'Sent',     value: sent,    color: '#3b82f6' },
    { name: 'Opened',   value: opened,  color: '#10b981' },
    { name: 'Clicked',  value: clicked, color: '#f59e0b' },
    { name: 'Reviewed', value: reviewed, color: '#ef4444' },
  ];

  // Channel breakdown
  const channelMap: Record<string, number> = {};
  requests.forEach(r => { channelMap[r.channel] = (channelMap[r.channel] ?? 0) + 1; });
  const channelData = Object.entries(channelMap).map(([name, value]) => ({ name, value }));

  const KPIs = [
    { label: 'Total Sent',   value: sent,        icon: Send,         color: 'text-blue-600',  bg: 'bg-blue-50' },
    { label: 'Open Rate',    value: `${openRate}%`,   icon: Eye,          color: 'text-green-600', bg: 'bg-green-50' },
    { label: 'Click Rate',   value: `${clickRate}%`,  icon: MousePointer, color: 'text-amber-600', bg: 'bg-amber-50' },
    { label: 'Review Rate',  value: `${reviewRate}%`, icon: Star,         color: 'text-orange-600',bg: 'bg-orange-50' },
    { label: 'Reviews',      value: reviewed,    icon: Star,         color: 'text-yellow-600',bg: 'bg-yellow-50' },
    { label: 'Pending',      value: pending,     icon: Clock,        color: 'text-gray-600',  bg: 'bg-gray-50' },
  ];

  if (loading) return <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>;

  return (
    <div className="p-6 lg:p-8 max-w-6xl space-y-7 animate-fade-in">
      <div>
        <h1 className="text-xl font-bold text-gray-900">Review Analytics</h1>
        <p className="text-xs text-gray-500 mt-0.5">Campaign performance and review collection metrics</p>
        {loadError && <p className="text-xs text-red-500 mt-1">Could not load analytics: {loadError}</p>}
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
        {KPIs.map(k => (
          <div key={k.label} className={`${k.bg} rounded-xl p-4 text-center`}>
            <k.icon className={`w-5 h-5 ${k.color} mx-auto mb-1.5`} />
            <p className={`text-xl font-bold ${k.color}`}>{k.value}</p>
            <p className="text-xs text-gray-500">{k.label}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Campaign performance chart */}
        <div className="lg:col-span-2 bg-white border border-gray-100 rounded-2xl p-5">
          <h3 className="text-sm font-semibold text-gray-900 mb-4">Campaign Performance</h3>
          {campaignData.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48">
              <Megaphone className="w-10 h-10 text-gray-200 mb-2" />
              <p className="text-sm text-gray-400">No campaign data yet</p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={campaignData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTip />} cursor={{ fill: '#f8fafc' }} />
                <Bar dataKey="Sent" fill="#dbeafe" radius={[4,4,0,0]} />
                <Bar dataKey="Opened" fill="#bbf7d0" radius={[4,4,0,0]} />
                <Bar dataKey="Reviewed" fill="#fde68a" radius={[4,4,0,0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Funnel + Channel */}
        <div className="space-y-4">
          <div className="bg-white border border-gray-100 rounded-2xl p-4">
            <h3 className="text-sm font-semibold text-gray-900 mb-3">Conversion Funnel</h3>
            <div className="space-y-2">
              {funnelData.map((d, i) => {
                const pct = funnelData[0].value > 0 ? (d.value / funnelData[0].value) * 100 : 0;
                return (
                  <div key={d.name}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-gray-600">{d.name}</span>
                      <span className="font-semibold text-gray-900">{d.value}</span>
                    </div>
                    <div className="h-2 bg-gray-100 rounded-full">
                      <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: d.color }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-white border border-gray-100 rounded-2xl p-4">
            <h3 className="text-sm font-semibold text-gray-900 mb-3">By Channel</h3>
            {channelData.length === 0 ? (
              <p className="text-xs text-gray-400 text-center py-4">No data yet</p>
            ) : (
              <ResponsiveContainer width="100%" height={100}>
                <PieChart>
                  <Pie data={channelData} cx="50%" cy="50%" innerRadius={25} outerRadius={45} dataKey="value">
                    {channelData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                  </Pie>
                  <Tooltip content={<ChartTip />} />
                </PieChart>
              </ResponsiveContainer>
            )}
            {channelData.map((c, i) => (
              <div key={c.name} className="flex items-center gap-2 text-xs mt-1">
                <div className="w-2 h-2 rounded-full" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                <span className="capitalize text-gray-600">{c.name}</span>
                <span className="font-semibold text-gray-900 ml-auto">{c.value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
