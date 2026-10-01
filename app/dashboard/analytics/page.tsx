'use client';

import { useState, useMemo } from 'react';
import { useWorkspace } from '@/lib/workspace-context';
import {
  generateKPIs, generateTimeSeries, formatMetric, deltaColor, deltaBg,
  PLATFORMS, PLATFORM_META, getDateRangeLabel,
  type Platform, type DateRange,
} from '@/lib/analytics';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  LineChart, Line, AreaChart, Area, BarChart, Bar,
  XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
  PieChart, Pie, Cell, Legend,
} from 'recharts';
import {
  TrendingUp, TrendingDown, Users, Eye, Heart, MessageCircle,
  Share2, Bookmark, Play, Clock, MousePointerClick, Globe,
  UserPlus, Zap, Calendar, ArrowUpRight, ArrowDownRight,
  BarChart3, Sparkles, ChevronDown, RefreshCw,
} from 'lucide-react';

const DATE_RANGES: { value: DateRange; label: string }[] = [
  { value: 'today',       label: 'Today' },
  { value: 'yesterday',   label: 'Yesterday' },
  { value: 'last_7',      label: 'Last 7 Days' },
  { value: 'last_30',     label: 'Last 30 Days' },
  { value: 'monthly',     label: 'Monthly' },
  { value: 'quarterly',   label: 'Quarterly' },
  { value: 'half_yearly', label: 'Half-Yearly' },
  { value: 'yearly',      label: 'Yearly' },
];

const ChartTip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white border border-gray-100 rounded-xl px-3 py-2 shadow-lg text-xs">
      {label && <p className="text-gray-500 mb-1.5 font-medium">{label}</p>}
      {payload.map((e: any, i: number) => (
        <p key={i} className="font-semibold" style={{ color: e.color ?? '#2563eb' }}>
          {formatMetric(e.value)} <span className="font-normal text-gray-400">{e.name}</span>
        </p>
      ))}
    </div>
  );
};

function KPICard({
  icon: Icon, label, value, delta, deltaLabel, bg, iconColor,
}: {
  icon: any; label: string; value: string; delta?: number; deltaLabel?: string; bg: string; iconColor: string;
}) {
  const pos = (delta ?? 0) >= 0;
  return (
    <Card className="border-gray-100 shadow-none hover:shadow-sm transition-all">
      <CardContent className="p-4">
        <div className="flex items-center justify-between mb-3">
          <div className={`w-9 h-9 ${bg} rounded-lg flex items-center justify-center`}>
            <Icon className={`w-4 h-4 ${iconColor}`} />
          </div>
          {delta !== undefined && (
            <span className={`flex items-center gap-0.5 text-xs font-semibold px-1.5 py-0.5 rounded-md ${pos ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600'}`}>
              {pos ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
              {Math.abs(delta ?? 0)}%
            </span>
          )}
        </div>
        <p className="text-xl font-bold text-gray-900">{value}</p>
        <p className="text-xs text-gray-500 mt-0.5">{label}</p>
        {deltaLabel && <p className="text-[10px] text-gray-400 mt-0.5">{deltaLabel}</p>}
      </CardContent>
    </Card>
  );
}

export default function AnalyticsPage() {
  const { workspace } = useWorkspace();
  const [platform, setPlatform] = useState<Platform>('instagram');
  const [range, setRange] = useState<DateRange>('last_30');
  const [metric, setMetric] = useState<'followers' | 'reach' | 'engagement' | 'impressions'>('followers');
  const [platformOpen, setPlatformOpen] = useState(false);
  const [rangeOpen, setRangeOpen] = useState(false);

  const wsId = workspace?.id ?? 'demo';
  const kpis = useMemo(() => generateKPIs(wsId, platform, range), [wsId, platform, range]);
  const series = useMemo(() => generateTimeSeries(wsId, platform, range), [wsId, platform, range]);
  const meta = PLATFORM_META[platform];

  const platformCompare = useMemo(() =>
    PLATFORMS.slice(0, 6).map((p) => {
      const k = generateKPIs(wsId, p, range);
      return { platform: PLATFORM_META[p].label, engagement: k.engagement, reach: k.reach, followers: k.followers };
    }), [wsId, range]);

  const kpiCards = [
    { icon: Users,              label: 'Followers',      value: formatMetric(kpis.followers),     delta: kpis.followersDelta, bg: 'bg-blue-50',   iconColor: 'text-blue-600' },
    { icon: Eye,                label: 'Reach',          value: formatMetric(kpis.reach),         delta: kpis.reachDelta,     bg: 'bg-teal-50',   iconColor: 'text-teal-600' },
    { icon: BarChart3,          label: 'Impressions',    value: formatMetric(kpis.impressions),   delta: kpis.impressionsDelta, bg: 'bg-green-50', iconColor: 'text-green-600' },
    { icon: UserPlus,           label: 'Profile Visits', value: formatMetric(kpis.profileVisits), delta: kpis.profileVisitsDelta, bg: 'bg-purple-50', iconColor: 'text-purple-600' },
    { icon: Zap,                label: 'Engagement',     value: formatMetric(kpis.engagement),    delta: kpis.engagementDelta, bg: 'bg-orange-50', iconColor: 'text-orange-500' },
    { icon: TrendingUp,         label: 'Eng. Rate',      value: `${kpis.engagementRate}%`,        bg: 'bg-amber-50',  iconColor: 'text-amber-600' },
    { icon: Heart,              label: 'Likes',          value: formatMetric(kpis.likes),         bg: 'bg-pink-50',   iconColor: 'text-pink-600' },
    { icon: MessageCircle,      label: 'Comments',       value: formatMetric(kpis.comments),      bg: 'bg-blue-50',   iconColor: 'text-blue-500' },
    { icon: Share2,             label: 'Shares',         value: formatMetric(kpis.shares),        bg: 'bg-green-50',  iconColor: 'text-green-500' },
    { icon: Bookmark,           label: 'Saves',          value: formatMetric(kpis.saves),         bg: 'bg-violet-50', iconColor: 'text-violet-600' },
    { icon: Play,               label: 'Video Views',    value: formatMetric(kpis.videoViews),    bg: 'bg-red-50',    iconColor: 'text-red-500' },
    { icon: Clock,              label: 'Watch Time',     value: `${formatMetric(kpis.watchTime)}m`, bg: 'bg-gray-50',  iconColor: 'text-gray-600' },
    { icon: MousePointerClick,  label: 'Clicks',         value: formatMetric(kpis.clicks),        bg: 'bg-cyan-50',   iconColor: 'text-cyan-600' },
    { icon: Globe,              label: 'Web Clicks',     value: formatMetric(kpis.websiteClicks), bg: 'bg-teal-50',   iconColor: 'text-teal-500' },
    { icon: TrendingUp,         label: 'Leads',          value: formatMetric(kpis.leads),         bg: 'bg-lime-50',   iconColor: 'text-lime-600' },
    { icon: ArrowUpRight,       label: 'Conversions',    value: formatMetric(kpis.conversions),   bg: 'bg-emerald-50', iconColor: 'text-emerald-600' },
    { icon: Calendar,           label: 'Posts Published', value: String(kpis.postsPublished),     bg: 'bg-blue-50',   iconColor: 'text-blue-600' },
    { icon: UserPlus,           label: 'Audience Growth', value: `+${formatMetric(kpis.audienceGrowth)}`, bg: 'bg-green-50', iconColor: 'text-green-600' },
  ];

  const METRICS = [
    { value: 'followers',   label: 'Followers' },
    { value: 'reach',       label: 'Reach' },
    { value: 'engagement',  label: 'Engagement' },
    { value: 'impressions', label: 'Impressions' },
  ] as const;

  return (
    <div className="p-6 lg:p-8 max-w-7xl space-y-6 animate-fade-in">

      {/* Header + filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Analytics Overview</h1>
          <p className="text-xs text-gray-500 mt-0.5">{workspace?.name} · {getDateRangeLabel(range)}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {/* Platform picker */}
          <div className="relative">
            <button
              onClick={() => { setPlatformOpen((o) => !o); setRangeOpen(false); }}
              className="flex items-center gap-2 h-9 px-3 rounded-lg border border-gray-200 bg-white text-sm font-medium text-gray-700 hover:border-gray-300 transition-colors"
            >
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: meta.color }} />
              {meta.label}
              <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
            </button>
            {platformOpen && (
              <div className="absolute right-0 top-full mt-1 w-52 bg-white border border-gray-100 rounded-xl shadow-xl z-20 py-1.5">
                {PLATFORMS.map((p) => (
                  <button key={p} onClick={() => { setPlatform(p); setPlatformOpen(false); }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-gray-50 text-left ${platform === p ? 'text-blue-700 font-semibold' : 'text-gray-700'}`}>
                    <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: PLATFORM_META[p].color }} />
                    {PLATFORM_META[p].label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Date range picker */}
          <div className="relative">
            <button
              onClick={() => { setRangeOpen((o) => !o); setPlatformOpen(false); }}
              className="flex items-center gap-2 h-9 px-3 rounded-lg border border-gray-200 bg-white text-sm font-medium text-gray-700 hover:border-gray-300 transition-colors"
            >
              <Calendar className="w-3.5 h-3.5 text-gray-400" />
              {getDateRangeLabel(range)}
              <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
            </button>
            {rangeOpen && (
              <div className="absolute right-0 top-full mt-1 w-44 bg-white border border-gray-100 rounded-xl shadow-xl z-20 py-1.5">
                {DATE_RANGES.map((r) => (
                  <button key={r.value} onClick={() => { setRange(r.value); setRangeOpen(false); }}
                    className={`w-full px-3 py-2 text-sm text-left hover:bg-gray-50 ${range === r.value ? 'text-blue-700 font-semibold' : 'text-gray-700'}`}>
                    {r.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Best Posting insights row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Best Posting Time', value: `${kpis.bestPostingHour}:00`, sub: 'Peak engagement hour', icon: Clock, bg: 'bg-blue-600' },
          { label: 'Best Day',          value: kpis.bestPostingDay,           sub: 'Highest engagement', icon: Calendar, bg: 'bg-green-600' },
          { label: 'CTR',               value: `${kpis.ctr}%`,                sub: 'Click-through rate', icon: MousePointerClick, bg: 'bg-orange-500' },
          { label: 'Eng. Rate',         value: `${kpis.engagementRate}%`,     sub: 'Above industry avg', icon: TrendingUp, bg: 'bg-purple-600' },
        ].map((item) => (
          <div key={item.label} className="bg-white border border-gray-100 rounded-xl p-4 flex items-center gap-3">
            <div className={`w-10 h-10 ${item.bg} rounded-xl flex items-center justify-center flex-shrink-0`}>
              <item.icon className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <p className="text-base font-bold text-gray-900 truncate">{item.value}</p>
              <p className="text-xs text-gray-500">{item.label}</p>
            </div>
          </div>
        ))}
      </div>

      {/* KPI grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {kpiCards.map((card) => (
          <KPICard key={card.label} {...card} />
        ))}
      </div>

      {/* Main trend chart */}
      <Card className="border-gray-100 shadow-none">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base font-semibold text-gray-900">Growth Trend</CardTitle>
            <div className="flex gap-1">
              {METRICS.map((m) => (
                <button key={m.value} onClick={() => setMetric(m.value as any)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${metric === m.value ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={series} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="metricGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%"  stopColor={meta.color} stopOpacity={0.15} />
                  <stop offset="95%" stopColor={meta.color} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
              <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} tickFormatter={formatMetric} />
              <Tooltip content={<ChartTip />} cursor={{ stroke: '#e2e8f0' }} />
              <Area type="monotone" dataKey={metric} stroke={meta.color} strokeWidth={2}
                fill="url(#metricGrad)" dot={false} activeDot={{ r: 4, fill: meta.color }} />
            </AreaChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Engagement breakdown */}
        <Card className="border-gray-100 shadow-none">
          <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Engagement Breakdown</CardTitle></CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={200}>
              <PieChart>
                <Pie data={[
                  { name: 'Likes',    value: kpis.likes,    fill: '#ec4899' },
                  { name: 'Comments', value: kpis.comments, fill: '#3b82f6' },
                  { name: 'Shares',   value: kpis.shares,   fill: '#10b981' },
                  { name: 'Saves',    value: kpis.saves,    fill: '#f59e0b' },
                ]} cx="50%" cy="50%" innerRadius={50} outerRadius={75} paddingAngle={3} dataKey="value">
                  {['#ec4899','#3b82f6','#10b981','#f59e0b'].map((c, i) => <Cell key={i} fill={c} />)}
                </Pie>
                <Tooltip content={<ChartTip />} />
              </PieChart>
            </ResponsiveContainer>
            <div className="grid grid-cols-2 gap-2 mt-1">
              {[
                { label: 'Likes',    value: kpis.likes,    color: '#ec4899' },
                { label: 'Comments', value: kpis.comments, color: '#3b82f6' },
                { label: 'Shares',   value: kpis.shares,   color: '#10b981' },
                { label: 'Saves',    value: kpis.saves,    color: '#f59e0b' },
              ].map((item) => (
                <div key={item.label} className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: item.color }} />
                  <span className="text-xs text-gray-500">{item.label}</span>
                  <span className="text-xs font-semibold text-gray-900 ml-auto">{formatMetric(item.value)}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Platform comparison */}
        <Card className="border-gray-100 shadow-none lg:col-span-2">
          <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Platform Comparison</CardTitle></CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={platformCompare} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis dataKey="platform" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} tickFormatter={formatMetric} />
                <Tooltip content={<ChartTip />} cursor={{ fill: '#f8fafc' }} />
                <Bar dataKey="reach"      fill="#3b82f6" radius={[4, 4, 0, 0]} barSize={12} name="Reach" />
                <Bar dataKey="engagement" fill="#10b981" radius={[4, 4, 0, 0]} barSize={12} name="Engagement" />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Posts timeline + Top hashtags */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="border-gray-100 shadow-none lg:col-span-2">
          <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Posts Published & Reach</CardTitle></CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={series.slice(-14)} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <YAxis yAxisId="left"  tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} tickFormatter={formatMetric} />
                <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTip />} cursor={{ fill: '#f8fafc' }} />
                <Bar yAxisId="left"  dataKey="reach"          fill="#dbeafe" radius={[4,4,0,0]} barSize={16} name="Reach" />
                <Bar yAxisId="right" dataKey="postsPublished" fill="#2563eb" radius={[4,4,0,0]} barSize={8}  name="Posts" />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="border-gray-100 shadow-none">
          <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Top Hashtags</CardTitle></CardHeader>
          <CardContent>
            <div className="space-y-3">
              {kpis.topHashtags.map((h, i) => (
                <div key={h.tag} className="flex items-center gap-3">
                  <span className="text-xs font-bold text-gray-300 w-4">#{i + 1}</span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-semibold text-gray-700 truncate">{h.tag}</span>
                      <span className="text-xs text-gray-400 ml-2">{formatMetric(h.count)}</span>
                    </div>
                    <div className="w-full h-1 bg-gray-100 rounded-full">
                      <div className="h-full rounded-full bg-blue-500"
                        style={{ width: `${Math.round((h.count / kpis.topHashtags[0].count) * 100)}%` }} />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* AI insight */}
            <div className="mt-4 p-3 bg-blue-50 rounded-xl border border-blue-100">
              <div className="flex items-start gap-2">
                <Sparkles className="w-4 h-4 text-blue-600 flex-shrink-0 mt-0.5" />
                <p className="text-xs text-blue-700">
                  <strong>AI Insight:</strong> {meta.label} posts with {kpis.topHashtags[0]?.tag} get{' '}
                  {Math.floor(Math.random() * 30 + 20)}% more reach on {kpis.bestPostingDay}s at {kpis.bestPostingHour}:00.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
