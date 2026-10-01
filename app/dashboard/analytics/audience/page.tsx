'use client';

import { useState, useMemo } from 'react';
import { useWorkspace } from '@/lib/workspace-context';
import {
  generateAudienceDemographics, generateTimeSeries, formatMetric,
  PLATFORMS, PLATFORM_META, type Platform,
} from '@/lib/analytics';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
  PieChart, Pie, Cell, AreaChart, Area, LineChart, Line,
} from 'recharts';
import { ChevronDown, Users, Globe, Smartphone, Clock, TrendingUp } from 'lucide-react';

const ChartTip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white border border-gray-100 rounded-xl px-3 py-2 shadow-lg text-xs">
      {label && <p className="text-gray-500 mb-1">{label}</p>}
      {payload.map((e: any, i: number) => (
        <p key={i} className="font-semibold" style={{ color: e.color ?? '#2563eb' }}>
          {typeof e.value === 'number' && e.value < 100 ? `${e.value}%` : formatMetric(e.value)}{' '}
          <span className="font-normal text-gray-400">{e.name}</span>
        </p>
      ))}
    </div>
  );
};

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HOURS = Array.from({ length: 24 }, (_, i) => `${i}h`);

export default function AudienceAnalyticsPage() {
  const { workspace } = useWorkspace();
  const [platform, setPlatform] = useState<Platform>('instagram');
  const [platformOpen, setPlatformOpen] = useState(false);

  const wsId = workspace?.id ?? 'demo';
  const demo  = useMemo(() => generateAudienceDemographics(wsId, platform), [wsId, platform]);
  const series = useMemo(() => generateTimeSeries(wsId, platform, 'last_30'), [wsId, platform]);
  const meta   = PLATFORM_META[platform];

  const normAge = (() => {
    const total = demo.ageDistribution.reduce((s, a) => s + a.pct, 0);
    return demo.ageDistribution.map((a) => ({ ...a, pct: Math.round((a.pct / total) * 100) }));
  })();

  const normCountries = (() => {
    const total = demo.topCountries.reduce((s, c) => s + c.pct, 0);
    return demo.topCountries.map((c) => ({ ...c, pct: Math.round((c.pct / total) * 100) }));
  })();

  const genderData = [
    { name: 'Female', value: demo.genderSplit.female, fill: '#ec4899' },
    { name: 'Male',   value: demo.genderSplit.male,   fill: '#3b82f6' },
    { name: 'Other',  value: demo.genderSplit.other,  fill: '#9ca3af' },
  ];

  const deviceData = [
    { name: 'Mobile',  value: demo.deviceSplit.mobile,  fill: meta.color },
    { name: 'Desktop', value: demo.deviceSplit.desktop, fill: '#94a3b8' },
    { name: 'Tablet',  value: demo.deviceSplit.tablet,  fill: '#d1d5db' },
  ];

  // Heatmap: 7 days × 24 hours heat values
  const heatmapMax = Math.max(...demo.activeHours);
  const heatCell = (dayIdx: number, hour: number) => {
    const dayWeight = demo.activeDays[dayIdx] / 100;
    const hourWeight = demo.activeHours[hour] / heatmapMax;
    const intensity = dayWeight * hourWeight;
    const opacity = 0.1 + intensity * 0.9;
    return { opacity, value: Math.round(intensity * 100) };
  };

  return (
    <div className="p-6 lg:p-8 max-w-7xl space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Audience Analytics</h1>
          <p className="text-xs text-gray-500 mt-0.5">Demographics, behaviour, and growth trends</p>
        </div>
        <div className="relative">
          <button onClick={() => setPlatformOpen((o) => !o)}
            className="flex items-center gap-2 h-9 px-3 rounded-lg border border-gray-200 bg-white text-sm font-medium text-gray-700 hover:border-gray-300">
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: meta.color }} />
            {meta.label} <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
          </button>
          {platformOpen && (
            <div className="absolute right-0 top-full mt-1 w-52 bg-white border border-gray-100 rounded-xl shadow-xl z-20 py-1.5">
              {PLATFORMS.map((p) => (
                <button key={p} onClick={() => { setPlatform(p); setPlatformOpen(false); }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-gray-50 text-left ${platform === p ? 'text-blue-700 font-semibold' : 'text-gray-700'}`}>
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: PLATFORM_META[p].color }} />
                  {PLATFORM_META[p].label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Summary row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Total Followers', value: formatMetric(12400), icon: Users,      bg: 'bg-blue-50',   color: 'text-blue-600' },
          { label: 'Top Country',     value: demo.topCountries[0]?.country ?? '—',         icon: Globe,      bg: 'bg-green-50',  color: 'text-green-600' },
          { label: 'Top Device',      value: 'Mobile',                                     icon: Smartphone, bg: 'bg-purple-50', color: 'text-purple-600' },
          { label: 'Peak Hour',       value: `${demo.activeHours.indexOf(Math.max(...demo.activeHours))}:00`, icon: Clock, bg: 'bg-orange-50', color: 'text-orange-500' },
        ].map((s) => (
          <div key={s.label} className={`${s.bg} rounded-xl p-4 flex items-center gap-3`}>
            <s.icon className={`w-5 h-5 ${s.color} flex-shrink-0`} />
            <div>
              <p className={`text-base font-bold ${s.color}`}>{s.value}</p>
              <p className="text-xs text-gray-500">{s.label}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Age distribution */}
        <Card className="border-gray-100 shadow-none">
          <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Age Distribution</CardTitle></CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={normAge} layout="vertical" margin={{ top:0, right:8, left:0, bottom:0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                <XAxis type="number" tick={{ fontSize:10, fill:'#94a3b8' }} axisLine={false} tickLine={false} unit="%" />
                <YAxis dataKey="group" type="category" tick={{ fontSize:10, fill:'#6b7280' }} axisLine={false} tickLine={false} width={40} />
                <Tooltip content={<ChartTip />} cursor={{ fill:'#f8fafc' }} />
                <Bar dataKey="pct" fill={meta.color} radius={[0,4,4,0]} barSize={14} name="Audience %" />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Gender split */}
        <Card className="border-gray-100 shadow-none">
          <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Gender Split</CardTitle></CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={180}>
              <PieChart>
                <Pie data={genderData} cx="50%" cy="50%" innerRadius={50} outerRadius={75} paddingAngle={3} dataKey="value">
                  {genderData.map((e, i) => <Cell key={i} fill={e.fill} />)}
                </Pie>
                <Tooltip content={<ChartTip />} />
              </PieChart>
            </ResponsiveContainer>
            <div className="flex justify-center gap-4 mt-2">
              {genderData.map((g) => (
                <div key={g.name} className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: g.fill }} />
                  <span className="text-xs text-gray-600">{g.name}</span>
                  <span className="text-xs font-semibold text-gray-900">{g.value}%</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Device split */}
        <Card className="border-gray-100 shadow-none">
          <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Device Split</CardTitle></CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={180}>
              <PieChart>
                <Pie data={deviceData} cx="50%" cy="50%" innerRadius={50} outerRadius={75} paddingAngle={3} dataKey="value">
                  {deviceData.map((e, i) => <Cell key={i} fill={e.fill} />)}
                </Pie>
                <Tooltip content={<ChartTip />} />
              </PieChart>
            </ResponsiveContainer>
            <div className="flex justify-center gap-3 mt-2 flex-wrap">
              {deviceData.map((d) => (
                <div key={d.name} className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: d.fill }} />
                  <span className="text-xs text-gray-600">{d.name} {d.value}%</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Top countries + languages */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card className="border-gray-100 shadow-none">
          <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Top Countries</CardTitle></CardHeader>
          <CardContent>
            <div className="space-y-3">
              {normCountries.map((c, i) => (
                <div key={c.country} className="flex items-center gap-3">
                  <span className="text-xs font-bold text-gray-300 w-4">{i + 1}</span>
                  <div className="flex-1">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-medium text-gray-700">{c.country}</span>
                      <span className="text-xs text-gray-400">{c.pct}%</span>
                    </div>
                    <div className="w-full h-1.5 bg-gray-100 rounded-full">
                      <div className="h-full rounded-full" style={{ width: `${c.pct}%`, backgroundColor: meta.color }} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="border-gray-100 shadow-none">
          <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Top Languages</CardTitle></CardHeader>
          <CardContent>
            <div className="space-y-3">
              {demo.topLanguages.map((l, i) => (
                <div key={l.lang} className="flex items-center gap-3">
                  <span className="text-xs font-bold text-gray-300 w-4">{i + 1}</span>
                  <div className="flex-1">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-medium text-gray-700">{l.lang}</span>
                      <span className="text-xs text-gray-400">{l.pct}%</span>
                    </div>
                    <div className="w-full h-1.5 bg-gray-100 rounded-full">
                      <div className="h-full rounded-full bg-blue-500" style={{ width: `${l.pct}%` }} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4 pt-4 border-t border-gray-50 space-y-2">
              <p className="text-xs font-semibold text-gray-700 mb-2">Top Cities</p>
              {demo.topCities.map((c) => (
                <div key={c.city} className="flex items-center justify-between">
                  <span className="text-xs text-gray-600">{c.city}</span>
                  <span className="text-xs text-gray-400">{c.pct}%</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Active hours heatmap */}
      <Card className="border-gray-100 shadow-none">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold text-gray-900 flex items-center gap-2">
            <Clock className="w-4 h-4 text-blue-600" /> Audience Activity Heatmap
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <div className="min-w-[600px]">
              {/* Hour labels */}
              <div className="flex ml-10 mb-1">
                {[0,3,6,9,12,15,18,21].map((h) => (
                  <div key={h} className="flex-1 text-center text-[9px] text-gray-400">{h}h</div>
                ))}
              </div>
              {DAYS.map((day, di) => (
                <div key={day} className="flex items-center gap-1 mb-1">
                  <span className="text-[10px] text-gray-400 w-9 text-right pr-2 flex-shrink-0">{day}</span>
                  <div className="flex gap-0.5 flex-1">
                    {Array.from({ length: 24 }, (_, h) => {
                      const { opacity, value } = heatCell(di, h);
                      return (
                        <div key={h} title={`${day} ${h}:00 — ${value}% activity`}
                          className="flex-1 h-6 rounded-sm cursor-pointer hover:opacity-80 transition-opacity"
                          style={{ backgroundColor: meta.color, opacity }} />
                      );
                    })}
                  </div>
                </div>
              ))}
              <div className="flex items-center gap-2 mt-3 ml-10">
                <span className="text-[10px] text-gray-400">Low</span>
                <div className="flex gap-0.5">
                  {[0.1, 0.3, 0.5, 0.7, 0.9].map((o) => (
                    <div key={o} className="w-5 h-3 rounded-sm" style={{ backgroundColor: meta.color, opacity: o }} />
                  ))}
                </div>
                <span className="text-[10px] text-gray-400">High</span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Growth trend */}
      <Card className="border-gray-100 shadow-none">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold text-gray-900 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-blue-600" /> Follower Growth Trend (Last 30 Days)
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart data={series} margin={{ top:4, right:4, left:-20, bottom:0 }}>
              <defs>
                <linearGradient id="growthGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%"  stopColor={meta.color} stopOpacity={0.2} />
                  <stop offset="95%" stopColor={meta.color} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize:10, fill:'#94a3b8' }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
              <YAxis tick={{ fontSize:10, fill:'#94a3b8' }} axisLine={false} tickLine={false} tickFormatter={formatMetric} />
              <Tooltip content={<ChartTip />} cursor={{ stroke:'#e2e8f0' }} />
              <Area type="monotone" dataKey="followers" stroke={meta.color} strokeWidth={2}
                fill="url(#growthGrad)" dot={false} activeDot={{ r:4, fill: meta.color }} name="Followers" />
            </AreaChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>
    </div>
  );
}
