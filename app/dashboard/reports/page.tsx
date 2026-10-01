'use client';

import { useEffect, useState, useMemo } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { generateKPIs, generateTimeSeries, generatePostMetrics, formatMetric, PLATFORM_META, type Platform } from '@/lib/analytics';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts';
import {
  FileBarChart, Plus, Download, RefreshCw, Calendar, Sparkles,
  Clock, CheckCircle2, AlertCircle, Trash2, Copy, Mail, Eye,
  Printer, FileText, Table, Image as ImageIcon, Settings,
  TrendingUp, Users, BarChart3, Globe, Star, ChevronRight,
  Send, Bell, BookOpen, Layers, X, Save,
} from 'lucide-react';

// ── Types ─────────────────────────────────────────────────────────────────────

type ReportFrequency = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'half_yearly' | 'yearly';
type ReportSection =
  | 'executive_summary' | 'performance_overview' | 'kpi_summary' | 'growth'
  | 'audience' | 'top_posts' | 'competitor_analysis' | 'recommendations'
  | 'platform_comparison' | 'ai_insights';

interface Report {
  id: string;
  name: string;
  type: string;
  status: 'generating' | 'ready' | 'failed';
  file_url: string | null;
  period_start: string | null;
  period_end: string | null;
  created_at: string;
  data: Record<string, unknown>;
}

interface ScheduledReport {
  id: string;
  name: string;
  frequency: ReportFrequency;
  recipients: string[];
  next_run_at: string | null;
  last_sent_at: string | null;
  is_active: boolean;
}

// ── Constants ─────────────────────────────────────────────────────────────────

const REPORT_SECTIONS: { id: ReportSection; label: string; icon: any }[] = [
  { id: 'executive_summary',   label: 'Executive Summary',    icon: BookOpen },
  { id: 'performance_overview', label: 'Performance Overview', icon: BarChart3 },
  { id: 'kpi_summary',          label: 'KPI Summary',          icon: TrendingUp },
  { id: 'growth',               label: 'Growth',               icon: TrendingUp },
  { id: 'audience',             label: 'Audience',             icon: Users },
  { id: 'top_posts',            label: 'Top Posts',            icon: Star },
  { id: 'competitor_analysis',  label: 'Competitor Analysis',  icon: Layers },
  { id: 'recommendations',      label: 'Recommendations',      icon: Sparkles },
  { id: 'platform_comparison',  label: 'Platform Comparison',  icon: Globe },
  { id: 'ai_insights',          label: 'AI Insights',          icon: Sparkles },
];

const FREQUENCIES: { value: ReportFrequency; label: string }[] = [
  { value: 'daily',       label: 'Daily' },
  { value: 'weekly',      label: 'Weekly' },
  { value: 'monthly',     label: 'Monthly' },
  { value: 'quarterly',   label: 'Quarterly' },
  { value: 'half_yearly', label: 'Half-Yearly' },
  { value: 'yearly',      label: 'Yearly' },
];

const DEFAULT_SECTIONS: ReportSection[] = [
  'executive_summary', 'performance_overview', 'kpi_summary',
  'growth', 'top_posts', 'recommendations', 'ai_insights',
];

// ── Helpers ───────────────────────────────────────────────────────────────────

const ChartTip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white border border-gray-100 rounded-xl px-3 py-2 shadow-lg text-xs">
      {label && <p className="text-gray-500 mb-1">{label}</p>}
      {payload.map((e: any, i: number) => (
        <p key={i} className="font-semibold" style={{ color: e.color ?? '#2563eb' }}>
          {formatMetric(e.value)} <span className="font-normal text-gray-400">{e.name}</span>
        </p>
      ))}
    </div>
  );
};

// ── Report Preview ─────────────────────────────────────────────────────────────

function ReportPreview({
  reportName, sections, platform, wsId, branding,
}: {
  reportName: string; sections: ReportSection[]; platform: Platform; wsId: string;
  branding: { logo: string; color: string; agency: string };
}) {
  const kpis = useMemo(() => generateKPIs(wsId, platform, 'monthly'), [wsId, platform]);
  const series = useMemo(() => generateTimeSeries(wsId, platform, 'monthly'), [wsId, platform]);
  const posts = useMemo(() => generatePostMetrics(wsId, platform, 5), [wsId, platform]);
  const meta = PLATFORM_META[platform];

  const aiInsights = [
    `${meta.label} posts published at ${kpis.bestPostingHour}:00 on ${kpis.bestPostingDay}s received 3.2× higher engagement.`,
    `Carousel posts outperformed single images by 47% in saves and 2.8× in reach.`,
    `Your audience grew by ${formatMetric(kpis.audienceGrowth)} followers this period — above industry average.`,
    `Top hashtag ${kpis.topHashtags[0]?.tag} drove ${formatMetric(kpis.topHashtags[0]?.count)} additional impressions.`,
  ];

  return (
    <div id="report-preview" className="bg-white space-y-6 text-sm">
      {/* Cover */}
      <div className="rounded-2xl p-8 text-white" style={{ backgroundColor: branding.color || '#2563eb' }}>
        <div className="flex items-start justify-between mb-8">
          <div>
            {branding.logo && (
              <img src={branding.logo} alt="Logo" className="h-10 mb-4 rounded-lg" onError={(e) => (e.currentTarget.style.display = 'none')} />
            )}
            <p className="text-white/70 text-xs font-medium uppercase tracking-widest mb-2">
              {branding.agency || 'Analytics Report'}
            </p>
            <h1 className="text-2xl font-bold">{reportName || 'Performance Report'}</h1>
          </div>
          <div className="text-right">
            <p className="text-white/70 text-xs">Generated</p>
            <p className="text-white font-semibold">{new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
            <p className="text-white/70 text-xs mt-1">{meta.label}</p>
          </div>
        </div>
        <div className="grid grid-cols-4 gap-4">
          {[
            { label: 'Followers', value: formatMetric(kpis.followers) },
            { label: 'Reach',     value: formatMetric(kpis.reach) },
            { label: 'Engagement', value: formatMetric(kpis.engagement) },
            { label: 'Posts',     value: String(kpis.postsPublished) },
          ].map((m) => (
            <div key={m.label} className="bg-white/10 rounded-xl p-3 text-center">
              <p className="text-lg font-bold text-white">{m.value}</p>
              <p className="text-white/70 text-xs">{m.label}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Sections */}
      {sections.includes('executive_summary') && (
        <div className="p-5 border border-gray-100 rounded-xl">
          <h2 className="text-base font-bold text-gray-900 mb-3 flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-blue-600" /> Executive Summary
          </h2>
          <p className="text-sm text-gray-600 leading-relaxed">
            This month, {meta.label} delivered strong performance with <strong>{formatMetric(kpis.reach)} total reach</strong> and
            an engagement rate of <strong>{kpis.engagementRate}%</strong>. Follower growth stands at{' '}
            <strong>+{formatMetric(kpis.followersDelta)}</strong> compared to the previous period.
            Content quality averaged an AI score of <strong>7.4/10</strong>, with Reels continuing to outperform
            other formats. The team published <strong>{kpis.postsPublished} posts</strong>, hitting the
            planned content cadence.
          </p>
        </div>
      )}

      {sections.includes('kpi_summary') && (
        <div className="p-5 border border-gray-100 rounded-xl">
          <h2 className="text-base font-bold text-gray-900 mb-4 flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-blue-600" /> KPI Summary
          </h2>
          <div className="grid grid-cols-3 gap-3">
            {[
              { label: 'Followers',     value: formatMetric(kpis.followers),    delta: `+${kpis.followersDelta}%` },
              { label: 'Reach',         value: formatMetric(kpis.reach),        delta: `+${kpis.reachDelta}%` },
              { label: 'Impressions',   value: formatMetric(kpis.impressions),  delta: `+${kpis.impressionsDelta}%` },
              { label: 'Engagement',    value: formatMetric(kpis.engagement),   delta: `+${kpis.engagementDelta}%` },
              { label: 'Eng. Rate',     value: `${kpis.engagementRate}%`,       delta: '' },
              { label: 'Video Views',   value: formatMetric(kpis.videoViews),   delta: '' },
              { label: 'Website Clicks', value: formatMetric(kpis.websiteClicks), delta: '' },
              { label: 'Leads',         value: formatMetric(kpis.leads),        delta: '' },
              { label: 'Conversions',   value: formatMetric(kpis.conversions),  delta: '' },
            ].map((m) => (
              <div key={m.label} className="p-3 bg-gray-50 rounded-lg">
                <p className="text-sm font-bold text-gray-900">{m.value}</p>
                <p className="text-xs text-gray-500">{m.label}</p>
                {m.delta && <p className="text-[10px] text-green-600 font-semibold">{m.delta}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      {sections.includes('growth') && (
        <div className="p-5 border border-gray-100 rounded-xl">
          <h2 className="text-base font-bold text-gray-900 mb-4 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-blue-600" /> Growth Trend
          </h2>
          <ResponsiveContainer width="100%" height={180}>
            <AreaChart data={series.slice(-14)} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="rptGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%"  stopColor={branding.color || '#2563eb'} stopOpacity={0.15} />
                  <stop offset="95%" stopColor={branding.color || '#2563eb'} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
              <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} tickFormatter={formatMetric} />
              <Tooltip content={<ChartTip />} cursor={{ stroke: '#e2e8f0' }} />
              <Area type="monotone" dataKey="followers" stroke={branding.color || '#2563eb'} strokeWidth={2}
                fill="url(#rptGrad)" dot={false} name="Followers" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      {sections.includes('top_posts') && (
        <div className="p-5 border border-gray-100 rounded-xl">
          <h2 className="text-base font-bold text-gray-900 mb-3 flex items-center gap-2">
            <Star className="w-4 h-4 text-blue-600" /> Top Posts
          </h2>
          <div className="space-y-2">
            {posts.slice(0, 3).map((post, i) => (
              <div key={post.id} className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg">
                <span className="text-sm font-bold text-gray-300 w-5">#{i + 1}</span>
                <div className="w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs text-white flex-shrink-0"
                  style={{ backgroundColor: meta.color }}>
                  {post.postType[0].toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-gray-900 truncate">{post.caption}</p>
                  <p className="text-[10px] text-gray-400 mt-0.5">
                    {formatMetric(post.likes)} likes · {formatMetric(post.comments)} comments · {formatMetric(post.reach)} reach
                  </p>
                </div>
                <Badge className="text-[10px] bg-blue-50 text-blue-700 border-0 flex-shrink-0">{post.aiScore}/10</Badge>
              </div>
            ))}
          </div>
        </div>
      )}

      {sections.includes('ai_insights') && (
        <div className="p-5 border border-blue-100 rounded-xl bg-blue-50">
          <h2 className="text-base font-bold text-gray-900 mb-3 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-blue-600" /> AI Insights
          </h2>
          <div className="space-y-2">
            {aiInsights.map((insight, i) => (
              <div key={i} className="flex items-start gap-2">
                <div className="w-5 h-5 rounded-full bg-blue-600 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <span className="text-[10px] font-bold text-white">{i + 1}</span>
                </div>
                <p className="text-xs text-blue-800 leading-relaxed">{insight}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {sections.includes('recommendations') && (
        <div className="p-5 border border-gray-100 rounded-xl">
          <h2 className="text-base font-bold text-gray-900 mb-3 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-blue-600" /> Recommendations
          </h2>
          <div className="grid grid-cols-2 gap-3">
            {[
              { title: 'Increase Reel frequency to 4×/week', priority: 'High' },
              { title: `Post at ${kpis.bestPostingHour}:00 on ${kpis.bestPostingDay}s`, priority: 'High' },
              { title: 'Add stronger CTAs to carousel posts', priority: 'Medium' },
              { title: 'Expand hashtag set with niche tags', priority: 'Low' },
            ].map((r) => (
              <div key={r.title} className="p-3 border border-gray-100 rounded-lg">
                <p className="text-xs font-semibold text-gray-900 mb-1">{r.title}</p>
                <Badge className={`text-[10px] border ${r.priority === 'High' ? 'bg-green-50 text-green-700 border-green-200' : r.priority === 'Medium' ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-gray-50 text-gray-600 border-gray-200'}`}>
                  {r.priority} Impact
                </Badge>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Main Page ──────────────────────────────────────────────────────────────────

export default function ReportsPage() {
  const { user, profile } = useAuth();
  const { workspace, canDo } = useWorkspace();

  const [tab, setTab] = useState<'reports' | 'builder' | 'scheduled'>('reports');
  const [reports, setReports] = useState<Report[]>([]);
  const [scheduled, setScheduled] = useState<ScheduledReport[]>([]);
  const [loading, setLoading] = useState(true);

  // Builder state
  const [reportName, setReportName] = useState('');
  const [reportType, setReportType] = useState<ReportFrequency>('monthly');
  const [selectedPlatform, setSelectedPlatform] = useState<Platform>('instagram');
  const [selectedSections, setSelectedSections] = useState<ReportSection[]>(DEFAULT_SECTIONS);
  const [branding, setBranding] = useState({ logo: '', color: '#2563eb', agency: '' });
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [notes, setNotes] = useState('');
  const [generating, setGenerating] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  // Schedule state
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [schedForm, setSchedForm] = useState({ name: '', frequency: 'monthly' as ReportFrequency, recipients: '' });
  const [scheduling, setScheduling] = useState(false);

  const canManage = canDo('manage_reports');
  const wsId = workspace?.id ?? 'demo';

  const loadData = async () => {
    if (!workspace) return;
    const [rRes, sRes] = await Promise.all([
      supabase.from('reports').select('*').eq('workspace_id', workspace.id).order('created_at', { ascending: false }),
      supabase.from('scheduled_reports').select('*').eq('workspace_id', workspace.id).order('created_at', { ascending: false }),
    ]);
    setReports(rRes.data ?? []);
    setScheduled(sRes.data ?? []);
    setLoading(false);
  };

  useEffect(() => { loadData(); }, [workspace]);

  const toggleSection = (s: ReportSection) => {
    setSelectedSections((prev) =>
      prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]
    );
  };

  const handleGenerate = async () => {
    if (!workspace || !reportName.trim()) return;
    setGenerating(true);

    const [genRes, schedRes, acctRes] = await Promise.all([
      supabase.from('ai_generations').select('id', { count: 'exact' }).eq('user_id', user!.id),
      supabase.from('scheduled_posts').select('id', { count: 'exact' }).eq('user_id', user!.id),
      supabase.from('social_accounts').select('id', { count: 'exact' }).eq('user_id', user!.id).eq('is_active', true),
    ]);

    const kpis = generateKPIs(wsId, selectedPlatform, 'monthly');

    const reportData = {
      platform: selectedPlatform,
      sections: selectedSections,
      branding,
      total_generations: genRes.count ?? 0,
      scheduled_posts: schedRes.count ?? 0,
      connected_accounts: acctRes.count ?? 0,
      tokens_used: profile?.tokens_used_this_month ?? 0,
      kpis: { followers: kpis.followers, reach: kpis.reach, engagement: kpis.engagement, engagementRate: kpis.engagementRate },
      notes,
      generated_at: new Date().toISOString(),
    };

    await supabase.from('reports').insert({
      workspace_id: workspace.id,
      name: reportName,
      type: reportType,
      status: 'ready',
      data: reportData,
      period_start: periodStart || null,
      period_end: periodEnd || null,
      created_by: user!.id,
    });

    setGenerating(false);
    setTab('reports');
    loadData();
  };

  const handleSchedule = async () => {
    if (!workspace || !schedForm.name.trim()) return;
    setScheduling(true);
    const recipients = schedForm.recipients.split(',').map((e) => e.trim()).filter(Boolean);
    const nextRun = new Date();
    if (schedForm.frequency === 'weekly')  nextRun.setDate(nextRun.getDate() + 7);
    if (schedForm.frequency === 'monthly') nextRun.setMonth(nextRun.getMonth() + 1);
    if (schedForm.frequency === 'daily')   nextRun.setDate(nextRun.getDate() + 1);

    await supabase.from('scheduled_reports').insert({
      workspace_id: workspace.id,
      name: schedForm.name,
      frequency: schedForm.frequency,
      recipients,
      next_run_at: nextRun.toISOString(),
      is_active: true,
    });
    setScheduling(false);
    setScheduleOpen(false);
    setSchedForm({ name: '', frequency: 'monthly', recipients: '' });
    loadData();
  };

  const handleDeleteReport = async (id: string) => {
    await supabase.from('reports').delete().eq('id', id);
    loadData();
  };

  const handleToggleSchedule = async (id: string, current: boolean) => {
    await supabase.from('scheduled_reports').update({ is_active: !current }).eq('id', id);
    loadData();
  };

  const handleDeleteSchedule = async (id: string) => {
    await supabase.from('scheduled_reports').delete().eq('id', id);
    loadData();
  };

  const handlePrint = () => {
    window.print();
  };

  const handleExportCSV = (report: Report) => {
    const data = report.data as any;
    const rows = [
      ['Report', report.name],
      ['Type', report.type],
      ['Generated', report.created_at],
      ['Followers', data.kpis?.followers ?? ''],
      ['Reach', data.kpis?.reach ?? ''],
      ['Engagement', data.kpis?.engagement ?? ''],
      ['Engagement Rate', data.kpis?.engagementRate ?? ''],
      ['Total AI Generations', data.total_generations ?? ''],
      ['Tokens Used', data.tokens_used ?? ''],
    ];
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `${report.name.replace(/\s+/g, '_')}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const statusConfig = {
    ready:      { icon: CheckCircle2, text: 'text-green-700', bg: 'bg-green-50', border: 'border-green-200', label: 'Ready' },
    generating: { icon: Clock,        text: 'text-yellow-700', bg: 'bg-yellow-50', border: 'border-yellow-200', label: 'Generating' },
    failed:     { icon: AlertCircle,  text: 'text-red-700',   bg: 'bg-red-50',   border: 'border-red-200',   label: 'Failed' },
  };

  return (
    <div className="p-6 lg:p-8 max-w-6xl animate-fade-in">
      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <FileBarChart className="w-6 h-6 text-blue-600" /> Reports
          </h1>
          <p className="text-gray-500 mt-1 text-sm">Build, schedule, and export professional analytics reports.</p>
        </div>
        {canManage && (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" className="h-9 border-gray-200" onClick={() => setScheduleOpen(true)}>
              <Bell className="w-4 h-4 mr-1.5" /> Schedule
            </Button>
            <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white" onClick={() => setTab('builder')}>
              <Plus className="w-4 h-4 mr-1.5" /> New Report
            </Button>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-gray-100 mb-6">
        {[
          { id: 'reports',   label: 'All Reports',    icon: FileBarChart },
          { id: 'builder',   label: 'Report Builder', icon: Settings },
          { id: 'scheduled', label: 'Scheduled',      icon: Clock },
        ].map((t) => (
          <button key={t.id} onClick={() => setTab(t.id as any)}
            className={`flex items-center gap-1.5 px-4 py-3 text-sm font-medium border-b-2 transition-colors ${
              tab === t.id ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-500 hover:text-gray-900'
            }`}>
            <t.icon className="w-4 h-4" />{t.label}
            {t.id === 'scheduled' && scheduled.length > 0 && (
              <span className="ml-1 text-[10px] bg-blue-100 text-blue-700 rounded-full px-1.5 font-semibold">{scheduled.length}</span>
            )}
          </button>
        ))}
      </div>

      {/* ── Reports Tab ────────────────────────────────────────── */}
      {tab === 'reports' && (
        <>
          {loading ? (
            <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
          ) : reports.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="w-14 h-14 bg-blue-50 rounded-2xl flex items-center justify-center mb-3">
                <FileBarChart className="w-7 h-7 text-blue-300" />
              </div>
              <p className="text-sm font-semibold text-gray-900 mb-1">No reports yet</p>
              <p className="text-xs text-gray-400 mb-4 max-w-xs">Use the Report Builder to create your first professional analytics report.</p>
              {canManage && (
                <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" onClick={() => setTab('builder')}>
                  <Plus className="w-4 h-4 mr-1.5" /> Build First Report
                </Button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {reports.map((report) => {
                const sc = statusConfig[report.status];
                const StatusIcon = sc.icon;
                const kpis = (report.data as any)?.kpis;
                return (
                  <div key={report.id} className="flex items-center gap-4 p-4 bg-white border border-gray-100 rounded-xl hover:shadow-sm transition-all group">
                    <div className="w-10 h-10 bg-blue-50 rounded-xl flex items-center justify-center flex-shrink-0">
                      <FileBarChart className="w-5 h-5 text-blue-600" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-900 truncate">{report.name}</p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <Badge className="text-[10px] bg-gray-100 text-gray-600 border-0 capitalize">{report.type}</Badge>
                        {report.period_start && report.period_end && (
                          <span className="text-xs text-gray-400">
                            {new Date(report.period_start).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} –{' '}
                            {new Date(report.period_end).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                          </span>
                        )}
                      </div>
                    </div>

                    {kpis && (
                      <div className="hidden sm:flex items-center gap-6 text-center">
                        {[
                          { label: 'Followers', value: formatMetric(kpis.followers ?? 0) },
                          { label: 'Reach',     value: formatMetric(kpis.reach ?? 0) },
                          { label: 'Eng. Rate', value: `${kpis.engagementRate ?? 0}%` },
                        ].map((m) => (
                          <div key={m.label}>
                            <p className="text-sm font-bold text-gray-900">{m.value}</p>
                            <p className="text-[10px] text-gray-400">{m.label}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    <Badge className={`text-[10px] border ${sc.bg} ${sc.text} ${sc.border} flex items-center gap-1 flex-shrink-0`}>
                      <StatusIcon className="w-3 h-3" />{sc.label}
                    </Badge>
                    <span className="text-xs text-gray-400 hidden sm:block flex-shrink-0">
                      {new Date(report.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' })}
                    </span>

                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-all flex-shrink-0">
                      <button onClick={() => handleExportCSV(report)} title="Download CSV"
                        className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-md">
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      {canManage && (
                        <button onClick={() => handleDeleteReport(report.id)}
                          className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-md">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* ── Builder Tab ────────────────────────────────────────── */}
      {tab === 'builder' && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          {/* Config panel */}
          <div className="lg:col-span-2 space-y-5">
            <Card className="border-gray-100 shadow-none">
              <CardHeader className="px-5 py-4 border-b border-gray-50">
                <CardTitle className="text-sm font-semibold text-gray-900">Report Settings</CardTitle>
              </CardHeader>
              <CardContent className="p-5 space-y-4">
                <div>
                  <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Report Name *</label>
                  <Input value={reportName} onChange={(e) => setReportName(e.target.value)}
                    placeholder="July 2026 Monthly Report" className="h-10 border-gray-200" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Frequency</label>
                    <Select value={reportType} onValueChange={(v) => setReportType(v as ReportFrequency)}>
                      <SelectTrigger className="h-10 border-gray-200 text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>{FREQUENCIES.map((f) => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Platform</label>
                    <Select value={selectedPlatform} onValueChange={(v) => setSelectedPlatform(v as Platform)}>
                      <SelectTrigger className="h-10 border-gray-200 text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>{Object.entries(PLATFORM_META).map(([p, m]) => <SelectItem key={p} value={p}>{m.label}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Period Start</label>
                    <input type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)}
                      className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Period End</label>
                    <input type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)}
                      className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-gray-100 shadow-none">
              <CardHeader className="px-5 py-4 border-b border-gray-50">
                <CardTitle className="text-sm font-semibold text-gray-900">Sections</CardTitle>
              </CardHeader>
              <CardContent className="p-3">
                <div className="space-y-1">
                  {REPORT_SECTIONS.map((s) => {
                    const active = selectedSections.includes(s.id);
                    return (
                      <button key={s.id} onClick={() => toggleSection(s.id)}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors text-left ${active ? 'bg-blue-50 text-blue-700' : 'text-gray-600 hover:bg-gray-50'}`}>
                        <s.icon className={`w-4 h-4 flex-shrink-0 ${active ? 'text-blue-600' : 'text-gray-400'}`} />
                        <span className="flex-1">{s.label}</span>
                        <div className={`w-4 h-4 rounded border flex items-center justify-center flex-shrink-0 ${active ? 'bg-blue-600 border-blue-600' : 'border-gray-300'}`}>
                          {active && <span className="text-white text-[8px] font-bold">✓</span>}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </CardContent>
            </Card>

            <Card className="border-gray-100 shadow-none">
              <CardHeader className="px-5 py-4 border-b border-gray-50">
                <CardTitle className="text-sm font-semibold text-gray-900">Branding</CardTitle>
              </CardHeader>
              <CardContent className="p-5 space-y-3">
                <div>
                  <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Agency Name</label>
                  <Input value={branding.agency} onChange={(e) => setBranding({ ...branding, agency: e.target.value })}
                    placeholder="Your Agency Name" className="h-10 border-gray-200 text-sm" />
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Logo URL</label>
                  <Input value={branding.logo} onChange={(e) => setBranding({ ...branding, logo: e.target.value })}
                    placeholder="https://yourlogo.com/logo.png" className="h-10 border-gray-200 text-sm" />
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Brand Color</label>
                  <div className="flex items-center gap-2">
                    <input type="color" value={branding.color} onChange={(e) => setBranding({ ...branding, color: e.target.value })}
                      className="w-10 h-10 rounded-lg border border-gray-200 cursor-pointer" />
                    <span className="text-sm text-gray-600 font-mono">{branding.color}</span>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Notes / Commentary</label>
                  <textarea value={notes} onChange={(e) => setNotes(e.target.value)}
                    placeholder="Add custom notes for this report..."
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
                    rows={3} />
                </div>
              </CardContent>
            </Card>

            <div className="flex gap-2">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setPreviewOpen(true)}>
                <Eye className="w-4 h-4 mr-1.5" /> Preview
              </Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white"
                onClick={handleGenerate} disabled={generating || !reportName.trim()}>
                {generating
                  ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  : <><Save className="w-4 h-4 mr-1.5" />Generate</>
                }
              </Button>
            </div>
          </div>

          {/* Live Preview */}
          <div className="lg:col-span-3">
            <div className="sticky top-4">
              <div className="flex items-center justify-between mb-3">
                <p className="text-sm font-semibold text-gray-700">Live Preview</p>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" className="h-8 border-gray-200 text-xs" onClick={handlePrint}>
                    <Printer className="w-3.5 h-3.5 mr-1" /> Print / PDF
                  </Button>
                </div>
              </div>
              <div className="border border-gray-100 rounded-2xl p-5 bg-white max-h-[70vh] overflow-y-auto scrollbar-thin">
                <ReportPreview
                  reportName={reportName}
                  sections={selectedSections}
                  platform={selectedPlatform}
                  wsId={wsId}
                  branding={branding}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Scheduled Tab ──────────────────────────────────────── */}
      {tab === 'scheduled' && (
        <div className="space-y-4">
          {scheduled.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="w-14 h-14 bg-blue-50 rounded-2xl flex items-center justify-center mb-3">
                <Bell className="w-7 h-7 text-blue-300" />
              </div>
              <p className="text-sm font-semibold text-gray-900 mb-1">No scheduled reports</p>
              <p className="text-xs text-gray-400 mb-4">Set up automatic reports delivered to your inbox.</p>
              {canManage && (
                <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" onClick={() => setScheduleOpen(true)}>
                  <Plus className="w-4 h-4 mr-1.5" /> Schedule Report
                </Button>
              )}
            </div>
          ) : (
            scheduled.map((s) => (
              <div key={s.id} className="flex items-center gap-4 p-4 bg-white border border-gray-100 rounded-xl hover:shadow-sm transition-all group">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${s.is_active ? 'bg-blue-50' : 'bg-gray-100'}`}>
                  <Bell className={`w-5 h-5 ${s.is_active ? 'text-blue-600' : 'text-gray-400'}`} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-900 truncate">{s.name}</p>
                  <div className="flex items-center gap-2 mt-0.5">
                    <Badge className="text-[10px] bg-gray-100 text-gray-600 border-0 capitalize">{s.frequency}</Badge>
                    {s.recipients.length > 0 && (
                      <span className="text-xs text-gray-400">{s.recipients.length} recipient{s.recipients.length !== 1 ? 's' : ''}</span>
                    )}
                    {s.next_run_at && (
                      <span className="text-xs text-gray-400">
                        Next: {new Date(s.next_run_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                      </span>
                    )}
                  </div>
                </div>
                <Badge className={`text-[10px] border flex-shrink-0 ${s.is_active ? 'bg-green-50 text-green-700 border-green-200' : 'bg-gray-50 text-gray-500 border-gray-200'}`}>
                  {s.is_active ? 'Active' : 'Paused'}
                </Badge>
                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-all flex-shrink-0">
                  <button onClick={() => handleToggleSchedule(s.id, s.is_active)}
                    className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-md">
                    {s.is_active ? <Clock className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  </button>
                  {canManage && (
                    <button onClick={() => handleDeleteSchedule(s.id)}
                      className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-md">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Schedule Dialog */}
      <Dialog open={scheduleOpen} onOpenChange={setScheduleOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><Bell className="w-4 h-4 text-blue-600" />Schedule Report</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Report Name *</label>
              <Input value={schedForm.name} onChange={(e) => setSchedForm({ ...schedForm, name: e.target.value })}
                placeholder="Monthly Performance Report" className="h-10 border-gray-200" />
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Frequency</label>
              <Select value={schedForm.frequency} onValueChange={(v) => setSchedForm({ ...schedForm, frequency: v as ReportFrequency })}>
                <SelectTrigger className="h-10 border-gray-200"><SelectValue /></SelectTrigger>
                <SelectContent>{FREQUENCIES.map((f) => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Email Recipients</label>
              <Input value={schedForm.recipients} onChange={(e) => setSchedForm({ ...schedForm, recipients: e.target.value })}
                placeholder="email@client.com, another@agency.com" className="h-10 border-gray-200" />
              <p className="text-xs text-gray-400 mt-1">Separate multiple emails with commas.</p>
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setScheduleOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white"
                onClick={handleSchedule} disabled={scheduling || !schedForm.name.trim()}>
                {scheduling ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : 'Schedule'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Full Preview Dialog */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center justify-between">
              <DialogTitle>Report Preview</DialogTitle>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" className="h-8 border-gray-200 text-xs" onClick={handlePrint}>
                  <Printer className="w-3.5 h-3.5 mr-1" /> Print / PDF
                </Button>
              </div>
            </div>
          </DialogHeader>
          <div className="mt-2">
            <ReportPreview
              reportName={reportName || 'Untitled Report'}
              sections={selectedSections}
              platform={selectedPlatform}
              wsId={wsId}
              branding={branding}
            />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
