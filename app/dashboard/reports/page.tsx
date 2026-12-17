'use client';

import { useEffect, useState, useMemo, useCallback } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { formatMetric } from '@/lib/analytics';
import { useRealAnalytics } from '@/lib/use-real-analytics';
import { useEmailConnected } from '@/lib/email';
import {
  STATUSES, DAY_NAMES, busiestSlot, contentTypeMix, countByDay, countByPlatform, countByStatus,
  extractHashtags, filterPosts, followersByAccount, formatHour, hashtagFrequency, nextRunAt, parseDateInput,
  postEventDate, postingHeatmap, resolveWindow, toCsv, toDateInput, totalFollowers,
  type DayCount, type PostStatus,
} from '@/lib/real-analytics';
import { ChartTip, EmptyState, ErrorState, LoadingState, platformColor, platformLabel } from '@/components/analytics/analytics-shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AreaChart, Area, BarChart, Bar,
  XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts';
import {
  FileBarChart, Plus, Download, Clock, CheckCircle2, AlertCircle, Trash2, Eye,
  Printer, Settings, TrendingUp, Users, BarChart3, Globe, Star,
  Bell, BookOpen, Layers, Save, Hash, Info,
} from 'lucide-react';

// ── Types ─────────────────────────────────────────────────────────────────────

type ReportFrequency = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'half_yearly' | 'yearly';
// Types the reports table accepts for new reports.
type ReportType = 'weekly' | 'monthly';
type ReportSection =
  | 'summary' | 'status' | 'activity' | 'platforms' | 'content_mix'
  | 'hashtags' | 'posting_times' | 'followers' | 'post_list';

interface Report {
  id: string;
  name: string;
  type: string;
  status: 'generating' | 'ready' | 'failed';
  file_url: string | null;
  period_start: string | null;
  period_end: string | null;
  created_at: string;
  data: Record<string, unknown> | null;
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

interface ReportPost {
  id: string;
  date: string | null;
  platform: string;
  status: string;
  content_type: string | null;
  title: string | null;
  content: string | null;
  hashtags: string[];
  link: string | null;
}

interface Branding { logo: string; color: string; agency: string }

// What a saved report stores. data_source marks it as built from real rows.
interface ReportSnapshot {
  data_source: 'real';
  generated_at: string;
  name: string;
  platform: string;
  period: { start: string; end: string };
  sections: ReportSection[];
  branding: Branding;
  notes: string;
  totals: { posts: number; byStatus: Record<PostStatus, number> };
  by_platform: { platform: string; total: number; published: number; scheduled: number; failed: number }[];
  by_day: DayCount[];
  content_types: { type: string; count: number; pct: number }[];
  hashtags: { tag: string; count: number }[];
  posting: { published: number; busiest: { day: number; hour: number; count: number } | null; by_weekday: number[] };
  followers: { total: number | null; rows: { platform: string; name: string; followers: number | null; last_synced_at: string | null }[] };
  posts: ReportPost[];
  posts_truncated: boolean;
}

// ── Constants ─────────────────────────────────────────────────────────────────

const MAX_REPORT_POSTS = 1000;
const NO_EMAIL_REASON = 'Email sending is not connected yet';

const REPORT_SECTIONS: { id: ReportSection; label: string; icon: any; needs: string }[] = [
  { id: 'summary',       label: 'Summary',            icon: BookOpen,   needs: 'needs posts in the period' },
  { id: 'status',        label: 'Post Status',        icon: BarChart3,  needs: 'needs posts in the period' },
  { id: 'activity',      label: 'Posting Activity',   icon: TrendingUp, needs: 'needs posts in the period' },
  { id: 'platforms',     label: 'Platform Breakdown', icon: Globe,      needs: 'needs posts in the period' },
  { id: 'content_mix',   label: 'Content Types',      icon: Layers,     needs: 'needs posts in the period' },
  { id: 'hashtags',      label: 'Top Hashtags',       icon: Hash,       needs: 'needs posts that use hashtags' },
  { id: 'posting_times', label: 'Posting Times',      icon: Clock,      needs: 'needs published posts in the period' },
  { id: 'followers',     label: 'Followers',          icon: Users,      needs: 'needs a follower count from a connected account' },
  { id: 'post_list',     label: 'Post List',          icon: Star,       needs: 'needs posts in the period' },
];

const REPORT_TYPES: { value: ReportType; label: string }[] = [
  { value: 'weekly',  label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
];

const FREQUENCY_LABEL: Record<ReportFrequency, string> = {
  daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly',
  quarterly: 'Quarterly', half_yearly: 'Half-Yearly', yearly: 'Yearly',
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function isRealReport(r: Report): boolean {
  return (r.data as { data_source?: unknown } | null)?.data_source === 'real';
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

interface SnapshotInput {
  name: string;
  platform: string;
  periodStart: string;
  periodEnd: string;
  branding: Branding;
  notes: string;
  posts: Parameters<typeof filterPosts>[0];
  accounts: Parameters<typeof followersByAccount>[0];
}

// Builds the report figures from real rows. Sections are filled in later by pickSections.
function buildSnapshot(i: SnapshotInput): Omit<ReportSnapshot, 'sections'> {
  const window = resolveWindow('custom', i.periodStart, i.periodEnd);
  const posts = filterPosts(i.posts, { platform: i.platform, window });
  const heat = postingHeatmap(posts);
  const followerRows = followersByAccount(i.accounts, i.platform);
  const byWeekday = heat.grid.map((row) => row.reduce((s, n) => s + n, 0));

  const rows: ReportPost[] = posts
    .map((p) => ({ p, d: postEventDate(p) }))
    .sort((a, b) => (b.d?.getTime() ?? 0) - (a.d?.getTime() ?? 0))
    .slice(0, MAX_REPORT_POSTS)
    .map(({ p, d }) => ({
      id: p.id,
      date: d ? d.toISOString() : null,
      platform: p.platform,
      status: String(p.status),
      content_type: p.content_type,
      title: p.title,
      content: p.content ? p.content.slice(0, 500) : null,
      hashtags: extractHashtags(p),
      link: p.external_permalink,
    }));

  return {
    data_source: 'real',
    generated_at: new Date().toISOString(),
    name: i.name,
    platform: i.platform,
    period: { start: toDateInput(window.start), end: toDateInput(window.end) },
    branding: i.branding,
    notes: i.notes,
    totals: { posts: posts.length, byStatus: countByStatus(posts) },
    by_platform: countByPlatform(posts),
    by_day: countByDay(posts, window),
    content_types: contentTypeMix(posts),
    hashtags: hashtagFrequency(posts, 10),
    posting: { published: heat.total, busiest: busiestSlot(heat), by_weekday: byWeekday },
    followers: {
      total: totalFollowers(followerRows),
      rows: followerRows.map((r) => ({ platform: r.platform, name: r.name, followers: r.followers, last_synced_at: r.lastSyncedAt })),
    },
    posts: rows,
    posts_truncated: posts.length > MAX_REPORT_POSTS,
  };
}

// Only sections that have real data behind them.
function availableSections(s: Omit<ReportSnapshot, 'sections'>): Set<ReportSection> {
  const has = s.totals.posts > 0;
  const out = new Set<ReportSection>();
  if (has) (['summary', 'status', 'activity', 'platforms', 'content_mix', 'post_list'] as ReportSection[]).forEach((x) => out.add(x));
  if (s.hashtags.length > 0) out.add('hashtags');
  if (s.posting.published > 0) out.add('posting_times');
  if (s.followers.total !== null) out.add('followers');
  return out;
}

function reportCsv(snap: ReportSnapshot): string {
  const rows: (string | number | null)[][] = [
    ['Date', 'Platform', 'Status', 'Content type', 'Title', 'Content', 'Hashtags', 'Link'],
  ];
  for (const p of snap.posts) {
    rows.push([
      p.date ? p.date.slice(0, 10) : '',
      p.platform, p.status, p.content_type ?? '', p.title ?? '', p.content ?? '',
      p.hashtags.join(' '), p.link ?? '',
    ]);
  }
  return toCsv(rows);
}

// ── Report Preview ─────────────────────────────────────────────────────────────

function SectionCard({ icon: Icon, title, children }: { icon: any; title: string; children: React.ReactNode }) {
  return (
    <div className="p-5 border border-gray-100 rounded-xl">
      <h2 className="text-base font-bold text-gray-900 mb-3 flex items-center gap-2">
        <Icon className="w-4 h-4 text-blue-600" /> {title}
      </h2>
      {children}
    </div>
  );
}

function ReportPreview({ snap }: { snap: ReportSnapshot }) {
  const { branding, sections, totals } = snap;
  const color = branding.color || '#2563eb';
  const has = (s: ReportSection) => sections.includes(s);
  const platformText = snap.platform === 'all' ? 'all platforms' : platformLabel(snap.platform);
  const st = totals.byStatus;

  return (
    <div id="report-preview" className="bg-white space-y-6 text-sm">
      {/* Cover */}
      <div className="rounded-2xl p-8 text-white" style={{ backgroundColor: color }}>
        <div className="flex items-start justify-between mb-8">
          <div>
            {branding.logo && (
              <img src={branding.logo} alt="Logo" className="h-10 mb-4 rounded-lg" onError={(e) => (e.currentTarget.style.display = 'none')} />
            )}
            <p className="text-white/70 text-xs font-medium uppercase tracking-widest mb-2">
              {branding.agency || 'Publishing Report'}
            </p>
            <h1 className="text-2xl font-bold">{snap.name || 'Publishing Report'}</h1>
          </div>
          <div className="text-right">
            <p className="text-white/70 text-xs">Generated</p>
            <p className="text-white font-semibold">{fmtDate(snap.generated_at)}</p>
            <p className="text-white/70 text-xs mt-1 capitalize">{platformText}</p>
          </div>
        </div>
        <div className="grid grid-cols-4 gap-4">
          {[
            { label: 'Posts', value: String(totals.posts) },
            { label: 'Published', value: String(st.published) },
            { label: 'Scheduled', value: String(st.scheduled) },
            { label: 'Failed', value: String(st.failed) },
          ].map((m) => (
            <div key={m.label} className="bg-white/10 rounded-xl p-3 text-center">
              <p className="text-lg font-bold text-white">{m.value}</p>
              <p className="text-white/70 text-xs">{m.label}</p>
            </div>
          ))}
        </div>
      </div>

      {sections.length === 0 && (
        <p className="text-xs text-gray-400 text-center py-4">No section has data for this period and platform.</p>
      )}

      {has('summary') && (
        <SectionCard icon={BookOpen} title="Summary">
          <p className="text-sm text-gray-600 leading-relaxed">
            Between {snap.period.start} and {snap.period.end}, {platformText} had <strong>{totals.posts} post{totals.posts !== 1 ? 's' : ''}</strong>:{' '}
            {st.published} published, {st.scheduled} scheduled, {st.draft} draft{st.draft !== 1 ? 's' : ''}
            {st.publishing > 0 ? `, ${st.publishing} publishing` : ''}, and {st.failed} failed.
          </p>
          {snap.notes.trim() && (
            <p className="text-sm text-gray-600 leading-relaxed mt-3 pt-3 border-t border-gray-100 whitespace-pre-wrap">{snap.notes}</p>
          )}
        </SectionCard>
      )}

      {has('status') && (
        <SectionCard icon={BarChart3} title="Post Status">
          <div className="grid grid-cols-5 gap-3">
            {STATUSES.map((s) => (
              <div key={s} className="p-3 bg-gray-50 rounded-lg">
                <p className="text-sm font-bold text-gray-900">{st[s]}</p>
                <p className="text-xs text-gray-500 capitalize">{s}</p>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {has('activity') && (
        <SectionCard icon={TrendingUp} title="Posting Activity">
          <ResponsiveContainer width="100%" height={180}>
            <AreaChart data={snap.by_day} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="rptGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={color} stopOpacity={0.15} />
                  <stop offset="95%" stopColor={color} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
              <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip content={<ChartTip />} cursor={{ stroke: '#e2e8f0' }} />
              <Area type="monotone" dataKey="total" stroke={color} strokeWidth={2} fill="url(#rptGrad)" dot={false} name="Posts" />
            </AreaChart>
          </ResponsiveContainer>
        </SectionCard>
      )}

      {has('platforms') && (
        <SectionCard icon={Globe} title="Platform Breakdown">
          <div className="space-y-2">
            {snap.by_platform.map((p) => (
              <div key={p.platform} className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg">
                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: platformColor(p.platform) }} />
                <p className="text-xs font-medium text-gray-900 flex-1">{platformLabel(p.platform)}</p>
                <p className="text-xs text-gray-500">
                  {p.total} total · {p.published} published · {p.scheduled} scheduled · {p.failed} failed
                </p>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {has('content_mix') && (
        <SectionCard icon={Layers} title="Content Types">
          <div className="space-y-2">
            {snap.content_types.map((c) => (
              <div key={c.type} className="flex items-center gap-3">
                <p className="text-xs text-gray-700 w-24 capitalize flex-shrink-0">{c.type}</p>
                <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${c.pct}%`, backgroundColor: color }} />
                </div>
                <p className="text-xs text-gray-500 w-20 text-right">{c.count} ({c.pct}%)</p>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {has('hashtags') && (
        <SectionCard icon={Hash} title="Top Hashtags">
          <div className="flex flex-wrap gap-2">
            {snap.hashtags.map((h) => (
              <Badge key={h.tag} className="text-xs bg-blue-50 text-blue-700 border-0">{h.tag} · {h.count}</Badge>
            ))}
          </div>
          <p className="text-[10px] text-gray-400 mt-2">Counted by how many posts used the tag.</p>
        </SectionCard>
      )}

      {has('posting_times') && (
        <SectionCard icon={Clock} title="Posting Times">
          {snap.posting.busiest && (
            <p className="text-xs text-gray-600 mb-3">
              Most posts went out on <strong>{DAY_NAMES[snap.posting.busiest.day]}</strong> around{' '}
              <strong>{formatHour(snap.posting.busiest.hour)}</strong> ({snap.posting.busiest.count} post{snap.posting.busiest.count !== 1 ? 's' : ''}).
              This is posting volume, not audience activity.
            </p>
          )}
          <ResponsiveContainer width="100%" height={140}>
            <BarChart data={snap.posting.by_weekday.map((n, i) => ({ label: DAY_NAMES[i].slice(0, 3), count: n }))} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip content={<ChartTip />} cursor={{ fill: '#f8fafc' }} />
              <Bar dataKey="count" fill={color} radius={[3, 3, 0, 0]} name="Published" />
            </BarChart>
          </ResponsiveContainer>
        </SectionCard>
      )}

      {has('followers') && (
        <SectionCard icon={Users} title="Followers">
          <p className="text-xs text-gray-600 mb-3">
            Total across the accounts below: <strong>{formatMetric(snap.followers.total ?? 0)}</strong>, as of each account&apos;s last sync.
          </p>
          <div className="space-y-2">
            {snap.followers.rows.map((r, i) => (
              <div key={`${r.platform}-${r.name}-${i}`} className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg">
                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: platformColor(r.platform) }} />
                <p className="text-xs font-medium text-gray-900 flex-1 truncate">{r.name} <span className="text-gray-400 font-normal">· {platformLabel(r.platform)}</span></p>
                <p className="text-xs text-gray-700">{r.followers === null ? 'Not reported' : formatMetric(r.followers)}</p>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {has('post_list') && (
        <SectionCard icon={Star} title="Post List">
          <div className="space-y-2">
            {snap.posts.slice(0, 10).map((p) => (
              <div key={p.id} className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg">
                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: platformColor(p.platform) }} />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-gray-900 truncate">{p.title || p.content || '(no text)'}</p>
                  <p className="text-[10px] text-gray-400 mt-0.5">
                    {platformLabel(p.platform)}{p.date ? ` · ${fmtDate(p.date)}` : ''}
                  </p>
                </div>
                <Badge className="text-[10px] bg-gray-100 text-gray-600 border-0 capitalize flex-shrink-0">{p.status}</Badge>
              </div>
            ))}
          </div>
          <p className="text-[10px] text-gray-400 mt-2">
            Showing 10 of {totals.posts}. The CSV export lists {snap.posts_truncated ? `the latest ${MAX_REPORT_POSTS}` : 'every post'}.
          </p>
        </SectionCard>
      )}
    </div>
  );
}

// ── Main Page ──────────────────────────────────────────────────────────────────

export default function ReportsPage() {
  const { user } = useAuth();
  const { workspace, canDo } = useWorkspace();
  const analytics = useRealAnalytics();

  const [tab, setTab] = useState<'reports' | 'builder' | 'scheduled'>('reports');
  const [reports, setReports] = useState<Report[]>([]);
  const [scheduled, setScheduled] = useState<ScheduledReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Builder state
  const [reportName, setReportName] = useState('');
  const [reportType, setReportType] = useState<ReportType>('monthly');
  const [selectedPlatform, setSelectedPlatform] = useState('all');
  const [selectedSections, setSelectedSections] = useState<ReportSection[]>(REPORT_SECTIONS.map((s) => s.id));
  const [branding, setBranding] = useState<Branding>({ logo: '', color: '#2563eb', agency: '' });
  const [periodStart, setPeriodStart] = useState(() => {
    const d = new Date(); d.setDate(d.getDate() - 29); return toDateInput(d);
  });
  const [periodEnd, setPeriodEnd] = useState(() => toDateInput(new Date()));
  const [notes, setNotes] = useState('');
  const [generating, setGenerating] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  // Schedule dialog
  const emailConnected = useEmailConnected();
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleForm, setScheduleForm] = useState<{ name: string; frequency: ReportFrequency; recipients: string }>({ name: '', frequency: 'monthly', recipients: '' });
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [scheduling, setScheduling] = useState(false);

  const canManage = canDo('manage_reports');
  const { posts, accounts, platforms, loading: dataLoading, error: dataError, reload, truncated } = analytics;

  const periodValid = !!parseDateInput(periodStart) && !!parseDateInput(periodEnd);

  const baseSnapshot = useMemo(
    () => buildSnapshot({ name: reportName, platform: selectedPlatform, periodStart, periodEnd, branding, notes, posts, accounts }),
    [reportName, selectedPlatform, periodStart, periodEnd, branding, notes, posts, accounts],
  );
  const available = useMemo(() => availableSections(baseSnapshot), [baseSnapshot]);
  const snapshot: ReportSnapshot = useMemo(
    () => ({ ...baseSnapshot, sections: selectedSections.filter((s) => available.has(s)) }),
    [baseSnapshot, selectedSections, available],
  );

  const loadData = useCallback(async () => {
    if (!workspace) return;
    const [rRes, sRes] = await Promise.all([
      supabase.from('reports').select('*').eq('workspace_id', workspace.id).order('created_at', { ascending: false }),
      supabase.from('scheduled_reports').select('*').eq('workspace_id', workspace.id).order('created_at', { ascending: false }),
    ]);
    const err = rRes.error?.message ?? sRes.error?.message ?? null;
    setLoadError(err);
    if (!rRes.error) setReports((rRes.data ?? []) as Report[]);
    if (!sRes.error) setScheduled((sRes.data ?? []) as ScheduledReport[]);
    setLoading(false);
  }, [workspace]);

  useEffect(() => { loadData(); }, [loadData]);

  // A platform that is no longer in the data cannot stay selected.
  useEffect(() => {
    if (selectedPlatform !== 'all' && !platforms.includes(selectedPlatform)) setSelectedPlatform('all');
  }, [platforms, selectedPlatform]);

  const toggleSection = (s: ReportSection) => {
    setSelectedSections((prev) => prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]);
  };

  const handleGenerate = async () => {
    if (!workspace || !user || !reportName.trim() || !periodValid) return;
    setGenerating(true);
    setActionError(null);

    const { error } = await supabase.from('reports').insert({
      workspace_id: workspace.id,
      name: reportName.trim(),
      type: reportType,
      status: 'ready',
      data: { ...snapshot, name: reportName.trim() },
      period_start: snapshot.period.start,
      period_end: snapshot.period.end,
      created_by: user.id,
    });

    setGenerating(false);
    if (error) {
      setActionError(`Could not save the report: ${error.message}`);
      return;
    }
    setTab('reports');
    loadData();
  };

  const handleDeleteReport = async (id: string) => {
    if (!window.confirm('Delete this report?')) return;
    setActionError(null);
    const { error } = await supabase.from('reports').delete().eq('id', id);
    if (error) { setActionError(`Could not delete the report: ${error.message}`); return; }
    loadData();
  };

  // The database checks the role, the addresses and the date again.
  const handleCreateSchedule = async () => {
    if (!workspace || !user) return;
    const recipients = Array.from(new Set(scheduleForm.recipients.split(/[\s,;]+/).map((r) => r.trim().toLowerCase()).filter(Boolean)));
    if (recipients.length < 1 || recipients.length > 10) { setScheduleError('Add between 1 and 10 email addresses.'); return; }
    const firstRun = nextRunAt(scheduleForm.frequency);
    if (!firstRun) { setScheduleError('Choose how often to send the report.'); return; }
    setScheduling(true);
    setScheduleError(null);
    const { error } = await supabase.from('scheduled_reports').insert({
      workspace_id: workspace.id,
      created_by: user.id,
      name: scheduleForm.name.trim(),
      frequency: scheduleForm.frequency,
      recipients,
      next_run_at: firstRun.toISOString(),
      is_active: true,
    });
    setScheduling(false);
    if (error) { setScheduleError(error.message); return; }
    setScheduleOpen(false);
    setScheduleForm({ name: '', frequency: 'monthly', recipients: '' });
    setTab('scheduled');
    loadData();
  };

  const handleToggleSchedule = async (s: ScheduledReport) => {
    setActionError(null);
    // A schedule that was paused starts again from today, so an old date does not send at once.
    const patch = s.is_active ? { is_active: false } : { is_active: true, next_run_at: nextRunAt(s.frequency)?.toISOString() ?? null };
    const { data, error } = await supabase.from('scheduled_reports').update(patch).eq('id', s.id).select('id');
    if (error || !data?.length) {
      setActionError(`Could not update the schedule: ${error?.message ?? 'only an admin or manager can change it.'}`);
      return;
    }
    loadData();
  };

  const handleDeleteSchedule = async (id: string) => {
    if (!window.confirm('Delete this scheduled report?')) return;
    setActionError(null);
    const { error } = await supabase.from('scheduled_reports').delete().eq('id', id);
    if (error) { setActionError(`Could not delete the schedule: ${error.message}`); return; }
    loadData();
  };

  const handlePrint = () => {
    window.print();
  };

  const handleExportCSV = (report: Report) => {
    if (!isRealReport(report)) return;
    const csv = reportCsv(report.data as unknown as ReportSnapshot);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `${report.name.replace(/[^\w.-]+/g, '_') || 'report'}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const statusConfig = {
    ready:      { icon: CheckCircle2, text: 'text-green-700', bg: 'bg-green-50', border: 'border-green-200', label: 'Ready' },
    generating: { icon: Clock,        text: 'text-yellow-700', bg: 'bg-yellow-50', border: 'border-yellow-200', label: 'Generating' },
    failed:     { icon: AlertCircle,  text: 'text-red-700',   bg: 'bg-red-50',   border: 'border-red-200',   label: 'Failed' },
  };

  const tabs = [
    { id: 'reports',   label: 'All Reports',    icon: FileBarChart },
    ...(canManage ? [{ id: 'builder', label: 'Report Builder', icon: Settings }] : []),
    { id: 'scheduled', label: 'Scheduled',      icon: Clock },
  ];

  return (
    <div className="p-6 lg:p-8 max-w-6xl animate-fade-in">
      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <FileBarChart className="w-6 h-6 text-blue-600" /> Reports
          </h1>
          <p className="text-gray-500 mt-1 text-sm">Build and export reports from your publishing history.</p>
        </div>
        {canManage && (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" className="h-9 border-gray-200" disabled={!emailConnected}
              title={emailConnected ? undefined : NO_EMAIL_REASON} onClick={() => { setScheduleError(null); setScheduleOpen(true); }}>
              <Bell className="w-4 h-4 mr-1.5" /> Schedule
            </Button>
            <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white" onClick={() => setTab('builder')}>
              <Plus className="w-4 h-4 mr-1.5" /> New Report
            </Button>
          </div>
        )}
      </div>

      {actionError && (
        <div className="mb-4 flex items-start gap-2 p-3 bg-red-50 border border-red-100 rounded-xl text-xs text-red-700">
          <AlertCircle className="w-4 h-4 flex-shrink-0" /> {actionError}
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 border-b border-gray-100 mb-6">
        {tabs.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id as typeof tab)}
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
            <LoadingState />
          ) : loadError ? (
            <ErrorState message={loadError} onRetry={() => { setLoading(true); loadData(); }} />
          ) : reports.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="w-14 h-14 bg-blue-50 rounded-2xl flex items-center justify-center mb-3">
                <FileBarChart className="w-7 h-7 text-blue-300" />
              </div>
              <p className="text-sm font-semibold text-gray-900 mb-1">No reports yet</p>
              <p className="text-xs text-gray-400 mb-4 max-w-xs">Use the Report Builder to save a report of your posts for a period.</p>
              {canManage && (
                <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" onClick={() => setTab('builder')}>
                  <Plus className="w-4 h-4 mr-1.5" /> Build First Report
                </Button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {reports.map((report) => {
                const sc = statusConfig[report.status] ?? statusConfig.ready;
                const StatusIcon = sc.icon;
                const real = isRealReport(report);
                const totals = real ? (report.data as unknown as ReportSnapshot).totals : null;
                return (
                  <div key={report.id} className="flex items-center gap-4 p-4 bg-white border border-gray-100 rounded-xl hover:shadow-sm transition-all group">
                    <div className="w-10 h-10 bg-blue-50 rounded-xl flex items-center justify-center flex-shrink-0">
                      <FileBarChart className="w-5 h-5 text-blue-600" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-900 truncate">{report.name}</p>
                      <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                        <Badge className="text-[10px] bg-gray-100 text-gray-600 border-0 capitalize">{report.type}</Badge>
                        {!real && (
                          <Badge className="text-[10px] bg-yellow-50 text-yellow-700 border border-yellow-200">Made with sample data</Badge>
                        )}
                        {report.period_start && report.period_end && (
                          <span className="text-xs text-gray-400">
                            {new Date(report.period_start).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} –{' '}
                            {new Date(report.period_end).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                          </span>
                        )}
                      </div>
                    </div>

                    {totals && (
                      <div className="hidden sm:flex items-center gap-6 text-center">
                        {[
                          { label: 'Posts',     value: totals.posts },
                          { label: 'Published', value: totals.byStatus?.published ?? 0 },
                          { label: 'Failed',    value: totals.byStatus?.failed ?? 0 },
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

                    <div className="flex items-center gap-1 flex-shrink-0">
                      <button onClick={() => handleExportCSV(report)} disabled={!real}
                        title={real ? 'Download CSV' : 'Cannot export: made with sample data'}
                        aria-label={real ? 'Download CSV' : 'Cannot export: made with sample data'}
                        className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-md disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-gray-400 disabled:cursor-not-allowed">
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      {canManage && (
                        <button onClick={() => handleDeleteReport(report.id)} title="Delete report" aria-label="Delete report"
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
      {tab === 'builder' && canManage && (
        dataLoading ? <LoadingState />
        : dataError ? <ErrorState message={dataError} onRetry={reload} />
        : posts.length === 0 && accounts.length === 0 ? (
          <EmptyState title="Nothing to report yet" text="Reports are built from your posts and connected accounts. Publish or schedule a post, or connect an account, then come back." />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
            {/* Config panel */}
            <div className="lg:col-span-2 space-y-5">
              {truncated && (
                <div className="flex items-start gap-2 p-3 bg-yellow-50 border border-yellow-100 rounded-xl text-xs text-yellow-700">
                  <Info className="w-4 h-4 flex-shrink-0" /> Only your latest 5,000 posts were loaded, so older periods may be incomplete.
                </div>
              )}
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
                      <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Type</label>
                      <Select value={reportType} onValueChange={(v) => setReportType(v as ReportType)}>
                        <SelectTrigger className="h-10 border-gray-200 text-sm"><SelectValue /></SelectTrigger>
                        <SelectContent>{REPORT_TYPES.map((f) => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Platform</label>
                      <Select value={selectedPlatform} onValueChange={setSelectedPlatform}>
                        <SelectTrigger className="h-10 border-gray-200 text-sm"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All platforms</SelectItem>
                          {platforms.map((p) => <SelectItem key={p} value={p}>{platformLabel(p)}</SelectItem>)}
                        </SelectContent>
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
                  {!periodValid && <p className="text-xs text-red-600">Choose a start and end date.</p>}
                </CardContent>
              </Card>

              <Card className="border-gray-100 shadow-none">
                <CardHeader className="px-5 py-4 border-b border-gray-50">
                  <CardTitle className="text-sm font-semibold text-gray-900">Sections</CardTitle>
                </CardHeader>
                <CardContent className="p-3">
                  <div className="space-y-1">
                    {REPORT_SECTIONS.map((s) => {
                      const ok = available.has(s.id);
                      const active = ok && selectedSections.includes(s.id);
                      return (
                        <button key={s.id} onClick={() => toggleSection(s.id)} disabled={!ok}
                          title={ok ? undefined : `Not available: ${s.needs}`}
                          className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors text-left ${
                            !ok ? 'text-gray-300 cursor-not-allowed' : active ? 'bg-blue-50 text-blue-700' : 'text-gray-600 hover:bg-gray-50'}`}>
                          <s.icon className={`w-4 h-4 flex-shrink-0 ${active ? 'text-blue-600' : ok ? 'text-gray-400' : 'text-gray-300'}`} />
                          <span className="flex-1">{s.label}{!ok && <span className="block text-[10px] text-gray-400">No data: {s.needs}</span>}</span>
                          <div className={`w-4 h-4 rounded border flex items-center justify-center flex-shrink-0 ${active ? 'bg-blue-600 border-blue-600' : 'border-gray-300'}`}>
                            {active && <span className="text-white text-[8px] font-bold">✓</span>}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[10px] text-gray-400 px-3 pt-3">
                    Reach, impressions, engagement and audience demographics are not included: they need data from the social networks.
                  </p>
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
                  onClick={handleGenerate}
                  disabled={generating || !reportName.trim() || !periodValid || snapshot.sections.length === 0}>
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
                  <ReportPreview snap={snapshot} />
                </div>
              </div>
            </div>
          </div>
        )
      )}

      {/* ── Scheduled Tab ──────────────────────────────────────── */}
      {tab === 'scheduled' && (
        <div className="space-y-4">
          {!emailConnected && (
            <div className="flex items-start gap-2 p-3 bg-yellow-50 border border-yellow-100 rounded-xl text-xs text-yellow-800">
              <Info className="w-4 h-4 flex-shrink-0" />
              <span>{NO_EMAIL_REASON}. New scheduled reports cannot be created, and the ones below are not being sent.</span>
            </div>
          )}
          {loading ? (
            <LoadingState />
          ) : loadError ? (
            <ErrorState message={loadError} onRetry={() => { setLoading(true); loadData(); }} />
          ) : scheduled.length === 0 ? (
            <EmptyState title="No scheduled reports" text={emailConnected ? 'Use the Schedule button to email a report regularly.' : `${NO_EMAIL_REASON}, so reports cannot be scheduled yet.`} />
          ) : (
            scheduled.map((s) => (
              <div key={s.id} className="flex items-center gap-4 p-4 bg-white border border-gray-100 rounded-xl hover:shadow-sm transition-all group">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${s.is_active ? 'bg-blue-50' : 'bg-gray-100'}`}>
                  <Bell className={`w-5 h-5 ${s.is_active ? 'text-blue-600' : 'text-gray-400'}`} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-900 truncate">{s.name}</p>
                  <div className="flex items-center gap-2 mt-0.5">
                    <Badge className="text-[10px] bg-gray-100 text-gray-600 border-0">{FREQUENCY_LABEL[s.frequency] ?? s.frequency}</Badge>
                    {(s.recipients?.length ?? 0) > 0 && (
                      <span className="text-xs text-gray-400">{s.recipients.length} recipient{s.recipients.length !== 1 ? 's' : ''}</span>
                    )}
                    {s.last_sent_at && (
                      <span className="text-xs text-gray-400">Last sent: {fmtDate(s.last_sent_at)}</span>
                    )}
                    {emailConnected && s.is_active && s.next_run_at && (
                      <span className="text-xs text-gray-400">Next: {fmtDate(s.next_run_at)}</span>
                    )}
                  </div>
                </div>
                <Badge className={`text-[10px] border flex-shrink-0 ${s.is_active ? 'bg-green-50 text-green-700 border-green-200' : 'bg-gray-50 text-gray-500 border-gray-200'}`}>
                  {s.is_active ? 'Active' : 'Paused'}
                </Badge>
                <div className="flex items-center gap-1 flex-shrink-0">
                  {canManage && (
                    <button onClick={() => handleToggleSchedule(s)}
                      title={s.is_active ? 'Pause' : 'Resume'} aria-label={s.is_active ? 'Pause' : 'Resume'}
                      className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-md">
                      {s.is_active ? <Clock className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                    </button>
                  )}
                  {canManage && (
                    <button onClick={() => handleDeleteSchedule(s.id)} title="Delete schedule" aria-label="Delete schedule"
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
          <DialogHeader><DialogTitle>Schedule a report</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div>
              <label htmlFor="schedule-name" className="text-xs font-semibold text-gray-700 mb-1.5 block">Report Name *</label>
              <Input id="schedule-name" value={scheduleForm.name} maxLength={100} onChange={(e) => setScheduleForm({ ...scheduleForm, name: e.target.value })}
                placeholder="Monthly publishing report" className="h-10 border-gray-200" />
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">How often</label>
              <Select value={scheduleForm.frequency} onValueChange={(v) => setScheduleForm({ ...scheduleForm, frequency: v as ReportFrequency })}>
                <SelectTrigger className="h-10 border-gray-200 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(FREQUENCY_LABEL) as ReportFrequency[]).map((f) => <SelectItem key={f} value={f}>{FREQUENCY_LABEL[f]}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-[10px] text-gray-400 mt-1">First report: {fmtDate((nextRunAt(scheduleForm.frequency) ?? new Date()).toISOString())}</p>
            </div>
            <div>
              <label htmlFor="schedule-recipients" className="text-xs font-semibold text-gray-700 mb-1.5 block">Recipients *</label>
              <textarea id="schedule-recipients" value={scheduleForm.recipients} onChange={(e) => setScheduleForm({ ...scheduleForm, recipients: e.target.value })}
                placeholder="name@company.com, client@company.com" rows={2}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500" />
              <p className="text-[10px] text-gray-400 mt-1">Up to 10 addresses. They get the post counts of this workspace by status and platform.</p>
            </div>
            {scheduleError && <p role="alert" className="text-xs text-red-600">{scheduleError}</p>}
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setScheduleOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleCreateSchedule}
                disabled={scheduling || !scheduleForm.name.trim() || !scheduleForm.recipients.trim()}>
                {scheduling ? 'Saving...' : 'Schedule'}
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
            <ReportPreview snap={{ ...snapshot, name: reportName || 'Untitled Report' }} />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
