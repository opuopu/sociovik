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
import { AXIS_TICK, ChartTip, CURSOR_STYLE, EmptyState, ErrorState, GRID_STROKE, AnalyticsSkeleton, platformColor, platformLabel } from '@/components/analytics/analytics-shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { MotionList } from '@/components/ux/motion-list';
import { SlidingIndicator } from '@/components/ux/sliding-indicator';
import { useToast } from '@/hooks/use-toast';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PerformanceReportBuilder } from '@/components/reports/performance-report-builder';
import { PerformanceReportView } from '@/components/reports/performance-report-view';
import { ReportTemplateList, listTemplates, type ReportTemplate } from '@/components/reports/report-templates';
import { csvFor, isPerformanceData } from '@/lib/performance-report';
import { CLOSED_PERIOD_TEXT, copyName, parseReportLink, parseSettings, startFromReport, type BuilderStart } from '@/lib/report-templates';
import {
  AreaChart, Area, BarChart, Bar,
  XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts';
import {
  FileBarChart, Plus, Download, Clock, CheckCircle2, AlertCircle, Trash2, Eye,
  Printer, Settings, TrendingUp, Users, BarChart3, Globe, Star,
  Bell, BookOpen, Layers, Save, Hash, Info, Check, LineChart, Copy, LayoutTemplate,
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
  created_by: string | null;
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
  report_config?: unknown;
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
const NO_TEMPLATE = 'none';
const EMPTY_SCHEDULE = { name: '', frequency: 'monthly' as ReportFrequency, recipients: '', templateId: NO_TEMPLATE };
const NO_EMAIL_REASON = 'Email sending is not connected yet';

const REPORT_SECTIONS: { id: ReportSection; label: string; icon: any; needs: string }[] = [
  { id: 'summary',       label: 'Summary',            icon: BookOpen,   needs: 'needs posts in the period' },
  { id: 'status',        label: 'Post status',        icon: BarChart3,  needs: 'needs posts in the period' },
  { id: 'activity',      label: 'Posting activity',   icon: TrendingUp, needs: 'needs posts in the period' },
  { id: 'platforms',     label: 'Platform breakdown', icon: Globe,      needs: 'needs posts in the period' },
  { id: 'content_mix',   label: 'Content types',      icon: Layers,     needs: 'needs posts in the period' },
  { id: 'hashtags',      label: 'Top hashtags',       icon: Hash,       needs: 'needs posts that use hashtags' },
  { id: 'posting_times', label: 'Posting times',      icon: Clock,      needs: 'needs published posts in the period' },
  { id: 'followers',     label: 'Followers',          icon: Users,      needs: 'needs a follower count from a connected account' },
  { id: 'post_list',     label: 'Post list',          icon: Star,       needs: 'needs posts in the period' },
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
    <div className="rounded-xl border border-border p-5 sm:p-6">
      <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold text-foreground">
        <Icon className="h-5 w-5 text-primary" /> {title}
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
    <div id="report-preview" className="bg-card space-y-6 text-sm text-foreground">
      {/* Cover */}
      <div className="rounded-xl p-6 text-white sm:p-8" style={{ backgroundColor: color }}>
        <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
          <div>
            {branding.logo && (
              <img src={branding.logo} alt="Logo" className="h-10 mb-4 rounded-lg" onError={(e) => (e.currentTarget.style.display = 'none')} />
            )}
            <p className="mb-2 text-sm font-medium text-white/80">
              {branding.agency || 'Publishing Report'}
            </p>
            <h1 className="text-2xl font-bold">{snap.name || 'Publishing Report'}</h1>
          </div>
          <div className="sm:text-right">
            <p className="text-sm text-white/80">Generated</p>
            <p className="text-white font-semibold">{fmtDate(snap.generated_at)}</p>
            <p className="mt-1 text-sm capitalize text-white/80">{platformText}</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
          {[
            { label: 'Posts', value: String(totals.posts) },
            { label: 'Published', value: String(st.published) },
            { label: 'Scheduled', value: String(st.scheduled) },
            { label: 'Failed', value: String(st.failed) },
          ].map((m) => (
            <div key={m.label} className="rounded-lg bg-white/10 p-3 text-center">
              <p className="text-2xl font-bold tabular-nums text-white">{m.value}</p>
              <p className="text-sm text-white/80">{m.label}</p>
            </div>
          ))}
        </div>
      </div>

      {sections.length === 0 && (
        <p className="py-4 text-center text-sm text-muted-foreground">No section has data for this period and platform.</p>
      )}

      {has('summary') && (
        <SectionCard icon={BookOpen} title="Summary">
          <p className="text-sm text-muted-foreground leading-relaxed">
            Between {snap.period.start} and {snap.period.end}, {platformText} had <strong>{totals.posts} post{totals.posts !== 1 ? 's' : ''}</strong>:{' '}
            {st.published} published, {st.scheduled} scheduled, {st.draft} draft{st.draft !== 1 ? 's' : ''}
            {st.publishing > 0 ? `, ${st.publishing} publishing` : ''}, and {st.failed} failed.
          </p>
          {snap.notes.trim() && (
            <p className="mt-3 whitespace-pre-wrap border-t border-border pt-3 text-sm leading-relaxed text-muted-foreground">{snap.notes}</p>
          )}
        </SectionCard>
      )}

      {has('status') && (
        <SectionCard icon={BarChart3} title="Post status">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {STATUSES.map((s) => (
              <div key={s} className="rounded-lg bg-secondary p-3">
                <p className="text-xl font-bold tabular-nums text-foreground">{st[s]}</p>
                <p className="text-sm capitalize text-muted-foreground">{s}</p>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {has('activity') && (
        <SectionCard icon={TrendingUp} title="Posting activity">
          <ResponsiveContainer width="100%" height={180}>
            <AreaChart data={snap.by_day} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
              <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} interval="preserveStartEnd" />
              <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip content={<ChartTip />} cursor={{ stroke: GRID_STROKE }} />
              <Area type="monotone" dataKey="total" stroke={color} strokeWidth={2} fill={color} fillOpacity={0.12} dot={false} name="Posts" isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </SectionCard>
      )}

      {has('platforms') && (
        <SectionCard icon={Globe} title="Platform breakdown">
          <div className="space-y-2">
            {snap.by_platform.map((p) => (
              <div key={p.platform} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-secondary p-3">
                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: platformColor(p.platform) }} />
                <p className="flex-1 text-sm font-medium text-foreground">{platformLabel(p.platform)}</p>
                <p className="text-sm text-muted-foreground">
                  {p.total} total · {p.published} published · {p.scheduled} scheduled · {p.failed} failed
                </p>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {has('content_mix') && (
        <SectionCard icon={Layers} title="Content types">
          <div className="space-y-2">
            {snap.content_types.map((c) => (
              <div key={c.type} className="flex items-center gap-3">
                <p className="w-24 flex-shrink-0 text-sm capitalize text-foreground">{c.type}</p>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-secondary">
                  <div className="h-full rounded-full" style={{ width: `${c.pct}%`, backgroundColor: color }} />
                </div>
                <p className="w-20 text-right text-sm text-muted-foreground">{c.count} ({c.pct}%)</p>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {has('hashtags') && (
        <SectionCard icon={Hash} title="Top hashtags">
          <div className="flex flex-wrap gap-2">
            {snap.hashtags.map((h) => (
              <Badge key={h.tag} className="border-0 bg-info-soft text-sm text-info">{h.tag} · {h.count}</Badge>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Counted by how many posts used the tag.</p>
        </SectionCard>
      )}

      {has('posting_times') && (
        <SectionCard icon={Clock} title="Posting times">
          {snap.posting.busiest && (
            <p className="mb-3 text-sm text-muted-foreground">
              Most posts went out on <strong>{DAY_NAMES[snap.posting.busiest.day]}</strong> around{' '}
              <strong>{formatHour(snap.posting.busiest.hour)}</strong> ({snap.posting.busiest.count} post{snap.posting.busiest.count !== 1 ? 's' : ''}).
              This is posting volume, not audience activity.
            </p>
          )}
          <ResponsiveContainer width="100%" height={160}>
            <BarChart data={snap.posting.by_weekday.map((n, i) => ({ label: DAY_NAMES[i].slice(0, 3), count: n }))} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
              <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} />
              <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip content={<ChartTip />} cursor={CURSOR_STYLE} />
              <Bar dataKey="count" fill={color} radius={[3, 3, 0, 0]} name="Published" isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </SectionCard>
      )}

      {has('followers') && (
        <SectionCard icon={Users} title="Followers">
          <p className="mb-3 text-sm text-muted-foreground">
            Total across the accounts below: <strong>{formatMetric(snap.followers.total ?? 0)}</strong>, as of each account&apos;s last sync.
          </p>
          <div className="space-y-2">
            {snap.followers.rows.map((r, i) => (
              <div key={`${r.platform}-${r.name}-${i}`} className="flex items-center gap-3 rounded-lg bg-secondary p-3">
                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: platformColor(r.platform) }} />
                <p className="flex-1 truncate text-sm font-medium text-foreground">{r.name} <span className="font-normal text-muted-foreground">· {platformLabel(r.platform)}</span></p>
                <p className="text-sm tabular-nums text-foreground">{r.followers === null ? 'Not reported' : formatMetric(r.followers)}</p>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {has('post_list') && (
        <SectionCard icon={Star} title="Post list">
          <div className="space-y-2">
            {snap.posts.slice(0, 10).map((p) => (
              <div key={p.id} className="flex items-center gap-3 rounded-lg bg-secondary p-3">
                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: platformColor(p.platform) }} />
                <div className="flex-1 min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{p.title || p.content || '(no text)'}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {platformLabel(p.platform)}{p.date ? ` · ${fmtDate(p.date)}` : ''}
                  </p>
                </div>
                <Badge className="flex-shrink-0 border-0 bg-card capitalize text-muted-foreground">{p.status}</Badge>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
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
  const { workspace, workspaces, switchWorkspace, canDo, role, isOwner, loading: workspaceLoading } = useWorkspace();
  const analytics = useRealAnalytics();
  const { toast } = useToast();

  const [tabState, setTab] = useState<'performance' | 'templates' | 'reports' | 'builder' | 'scheduled'>('performance');
  // Clients do not make performance reports.
  const showPerformance = role !== 'client';
  const tab = !showPerformance && (tabState === 'performance' || tabState === 'templates') ? 'reports' : tabState;
  const [builderStart, setBuilderStart] = useState<BuilderStart | null>(null);
  const [templates, setTemplates] = useState<ReportTemplate[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(true);
  const [templatesError, setTemplatesError] = useState<string | null>(null);
  const [openReport, setOpenReport] = useState<Report | null>(null);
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
  const [scheduleForm, setScheduleForm] = useState<{ name: string; frequency: ReportFrequency; recipients: string; templateId: string }>(EMPTY_SCHEDULE);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [scheduling, setScheduling] = useState(false);

  const canManage = canDo('manage_reports');
  // The database has the same rule: a saved report belongs to its maker, the owner and the admins.
  const isWorkspaceAdmin = isOwner || role === 'admin';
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

  const loadTemplates = useCallback(async () => {
    if (!workspace || !showPerformance) return;
    const res = await listTemplates(workspace.id);
    setTemplates(res.templates);
    setTemplatesError(res.error);
    setTemplatesLoading(false);
  }, [workspace, showPerformance]);

  useEffect(() => { loadTemplates(); }, [loadTemplates]);

  // Opens the builder with other settings. The number makes the same template open again.
  const openBuilder = useCallback((start: BuilderStart) => {
    setBuilderStart({ ...start, key: `${start.key}:${Date.now()}` });
    setTab('performance');
  }, []);

  // Settings belong to one workspace.
  const workspaceId = workspace?.id;
  useEffect(() => { setBuilderStart(null); }, [workspaceId]);

  // The link in a scheduled email. The figures are read with the rights of the person who opens it.
  useEffect(() => {
    if (!workspaceId || workspaceLoading) return;
    const link = parseReportLink(window.location.search);
    if (!link) return;
    let stale = false;
    (async () => {
      const { data, error } = await supabase.from('scheduled_reports').select('id, name, workspace_id, report_config').eq('id', link.scheduleId).maybeSingle();
      if (stale) return;
      // Changing the workspace runs this again, with the link still in the address.
      if (data && data.workspace_id !== workspaceId && workspaces.some((w) => w.id === data.workspace_id)) { switchWorkspace(data.workspace_id); return; }
      window.history.replaceState(null, '', window.location.pathname);
      const settings = parseSettings(data?.report_config);
      if (error || !data || !settings || !showPerformance) {
        setActionError(error ? `Could not open the report: ${error.message}` : 'This report is not available. It may be deleted, or your role cannot open it.');
        return;
      }
      openBuilder({ key: `schedule:${data.id}`, name: data.name, settings, period: { kind: 'custom', start: link.from, end: link.to }, autoRun: true });
    })();
    return () => { stale = true; };
  }, [workspaceId, workspaceLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleCloneReport = (report: Report) => {
    setActionError(null);
    if (isPerformanceData(report.data)) {
      openBuilder(startFromReport(report.id, report.name, report.data));
      return;
    }
    const snap = report.data as unknown as ReportSnapshot;
    setReportName(copyName(report.name, []));
    if (report.type === 'weekly' || report.type === 'monthly') setReportType(report.type);
    setSelectedPlatform(snap.platform ?? 'all');
    setSelectedSections(snap.sections ?? []);
    setBranding({ logo: snap.branding?.logo ?? '', color: snap.branding?.color ?? '#2563eb', agency: snap.branding?.agency ?? '' });
    setNotes(snap.notes ?? '');
    if (snap.period) { setPeriodStart(snap.period.start); setPeriodEnd(snap.period.end); }
    setTab('builder');
  };

  const openSchedule = (template?: ReportTemplate) => {
    setScheduleError(null);
    setScheduleForm(template ? { ...EMPTY_SCHEDULE, name: template.name, templateId: template.id } : EMPTY_SCHEDULE);
    setScheduleOpen(true);
  };
  const withTemplate = scheduleForm.templateId !== NO_TEMPLATE;
  const frequencies = (Object.keys(FREQUENCY_LABEL) as ReportFrequency[]).filter((f) => !withTemplate || f in CLOSED_PERIOD_TEXT);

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
    toast({ title: 'Report saved', variant: 'success' });
    loadData();
  };

  const handleDeleteReport = async (id: string) => {
    if (!window.confirm('Delete this report?')) return;
    setActionError(null);
    const { data, error } = await supabase.from('reports').delete().eq('id', id).select('id');
    if (error || !data?.length) { setActionError(`Could not delete the report: ${error?.message ?? 'only its maker or an admin can.'}`); return; }
    loadData();
  };

  // The database checks the role, the addresses and the date again.
  const handleCreateSchedule = async () => {
    if (!workspace || !user) return;
    const recipients = Array.from(new Set(scheduleForm.recipients.split(/[\s,;]+/).map((r) => r.trim().toLowerCase()).filter(Boolean)));
    if (recipients.length < 1 || recipients.length > 10) { setScheduleError('Add between 1 and 10 email addresses.'); return; }
    const firstRun = nextRunAt(scheduleForm.frequency);
    if (!firstRun || (withTemplate && !(scheduleForm.frequency in CLOSED_PERIOD_TEXT))) { setScheduleError('Choose how often to send the report.'); return; }
    setScheduling(true);
    setScheduleError(null);
    const { error } = await supabase.from('scheduled_reports').insert({
      workspace_id: workspace.id,
      created_by: user.id,
      name: scheduleForm.name.trim(),
      frequency: scheduleForm.frequency,
      recipients,
      // With a template the server picks the first morning after the period.
      ...(withTemplate ? { template_id: scheduleForm.templateId } : { next_run_at: firstRun.toISOString() }),
      is_active: true,
    });
    setScheduling(false);
    if (error) { setScheduleError(error.message); return; }
    setScheduleOpen(false);
    setScheduleForm(EMPTY_SCHEDULE);
    setTab('scheduled');
    toast({ title: 'Report scheduled', variant: 'success' });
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
    const csv = isPerformanceData(report.data)
      ? csvFor(report.data.kind, report.data.rows, report.data.columns)
      : reportCsv(report.data as unknown as ReportSnapshot);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `${report.name.replace(/[^\w.-]+/g, '_') || 'report'}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const statusConfig = {
    ready:      { icon: CheckCircle2, cls: 'bg-success-soft text-success', label: 'Ready' },
    generating: { icon: Clock,        cls: 'bg-warning-soft text-warning', label: 'Generating' },
    failed:     { icon: AlertCircle,  cls: 'bg-destructive-soft text-destructive', label: 'Failed' },
  };

  const tabs = [
    ...(showPerformance ? [{ id: 'performance', label: 'Performance report', icon: LineChart }, { id: 'templates', label: 'Templates', icon: LayoutTemplate }] : []),
    { id: 'reports',   label: 'All reports',    icon: FileBarChart },
    ...(canManage ? [{ id: 'builder', label: 'Report builder', icon: Settings }] : []),
    { id: 'scheduled', label: 'Scheduled',      icon: Clock },
  ];

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Reports"
        description="Build and export reports from your publishing history."
        actions={canManage && (
          <>
            <Button variant="outline" disabled={!emailConnected}
              title={emailConnected ? undefined : NO_EMAIL_REASON} onClick={() => openSchedule()}>
              <Bell className="mr-1.5 h-4 w-4" /> Schedule
            </Button>
            <Button onClick={() => setTab('builder')}>
              <Plus className="mr-1.5 h-4 w-4" /> New Report
            </Button>
          </>
        )}
      />

      {actionError && (
        <div role="alert" className="mb-6 flex items-start gap-2 rounded-lg bg-destructive-soft p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" /> {actionError}
        </div>
      )}

      {/* Tabs */}
      <div role="tablist" aria-label="Report sections" className="group/slide relative isolate mb-6 flex gap-6 overflow-x-auto border-b border-border scrollbar-none">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id as typeof tab)}
            className={`flex min-h-[48px] flex-shrink-0 items-center gap-2 whitespace-nowrap border-b-2 text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
              tab === t.id ? 'border-primary text-primary group-data-[slide=ready]/slide:border-transparent' : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}>
            <t.icon className="h-4 w-4" />{t.label}
            {t.id === 'scheduled' && scheduled.length > 0 && (
              <span className="ml-1 rounded-full bg-info-soft px-2 text-xs font-semibold text-info">{scheduled.length}</span>
            )}
          </button>
        ))}
        <SlidingIndicator selector='[aria-selected="true"]' className="rounded-none">
          <span className="absolute inset-x-0 bottom-0 h-0.5 bg-primary" />
        </SlidingIndicator>
      </div>

      {/* ── Performance Tab ────────────────────────────────────── */}
      {tab === 'performance' && workspace && user && (
        <PerformanceReportBuilder key={`${workspace.id}:${builderStart?.key ?? 'new'}`} workspaceId={workspace.id} userId={user.id} canManage={canManage} onSaved={loadData}
          start={builderStart} onTemplateSaved={() => { toast({ title: 'Template saved', variant: 'success' }); loadTemplates(); }} />
      )}

      {/* ── Templates Tab ──────────────────────────────────────── */}
      {tab === 'templates' && workspace && user && (
        <LoadingSwap loading={templatesLoading} skeleton={<AnalyticsSkeleton stats={3} />}>
          {() => templatesError ? <ErrorState message={templatesError} onRetry={() => { setTemplatesLoading(true); loadTemplates(); }} /> : (
            <ReportTemplateList workspaceId={workspace.id} userId={user.id} isAdmin={isWorkspaceAdmin} templates={templates}
              onUse={(key, settings) => openBuilder({ key, name: '', settings })}
              onSchedule={canManage && emailConnected ? openSchedule : undefined} onChanged={loadTemplates} />
          )}
        </LoadingSwap>
      )}

      {/* ── Reports Tab ────────────────────────────────────────── */}
      {tab === 'reports' && (
        <>
          <LoadingSwap loading={loading} skeleton={<AnalyticsSkeleton stats={3} />}>
          {() => loadError ? (
            <ErrorState message={loadError} onRetry={() => { setLoading(true); loadData(); }} />
          ) : reports.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center animate-fade-in">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-accent">
                <FileBarChart className="h-6 w-6 text-accent-foreground" />
              </div>
              <p className="mb-1.5 text-base font-semibold text-foreground">No reports yet</p>
              <p className="mb-5 max-w-sm text-sm text-muted-foreground">
                {canManage ? 'Use the Report Builder to save a report of your posts for a period. ' : ''}
                {isWorkspaceAdmin ? 'You see the saved reports of everyone in this workspace.' : 'You see only the reports you saved yourself.'}
              </p>
              {canManage && (
                <Button onClick={() => setTab('builder')}>
                  <Plus className="mr-1.5 h-4 w-4" /> Build First Report
                </Button>
              )}
            </div>
          ) : (
            <MotionList className="space-y-3">
              {reports.map((report) => {
                const sc = statusConfig[report.status] ?? statusConfig.ready;
                const StatusIcon = sc.icon;
                const real = isRealReport(report);
                const perf = real && isPerformanceData(report.data);
                const totals = real && !perf ? ((report.data as unknown as ReportSnapshot).totals ?? null) : null;
                return (
                  <div key={report.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-border bg-card p-4 shadow-card sm:flex-nowrap">
                    <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg bg-accent">
                      <FileBarChart className="h-5 w-5 text-accent-foreground" />
                    </div>
                    <div className="min-w-0 flex-1 basis-[calc(100%-4rem)] sm:basis-40">
                      <p className="truncate text-sm font-semibold text-foreground">{report.name}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <Badge className="border-0 bg-secondary capitalize text-muted-foreground">{report.type}</Badge>
                        {!real && (
                          <Badge className="whitespace-nowrap border-0 bg-warning-soft text-warning">Made with sample data</Badge>
                        )}
                        {report.period_start && report.period_end && (
                          <span className="text-sm text-muted-foreground">
                            {new Date(report.period_start).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} –{' '}
                            {new Date(report.period_end).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                          </span>
                        )}
                      </div>
                    </div>

                    {totals && (
                      <div className="hidden items-center gap-6 text-center sm:flex">
                        {[
                          { label: 'Posts',     value: totals.posts },
                          { label: 'Published', value: totals.byStatus?.published ?? 0 },
                          { label: 'Failed',    value: totals.byStatus?.failed ?? 0 },
                        ].map((m) => (
                          <div key={m.label}>
                            <p className="text-base font-bold tabular-nums text-foreground">{m.value}</p>
                            <p className="text-xs text-muted-foreground">{m.label}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    <Badge className={`flex flex-shrink-0 items-center gap-1 border-0 ${sc.cls}`}>
                      <StatusIcon className="h-3.5 w-3.5" />{sc.label}
                    </Badge>
                    <span className="hidden flex-shrink-0 text-sm text-muted-foreground sm:block">
                      {new Date(report.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' })}
                    </span>

                    <div className="ml-auto flex flex-shrink-0 items-center gap-1">
                      <button onClick={() => setOpenReport(report)} disabled={!real}
                        title={real ? 'Open report' : 'Cannot open: made with sample data'}
                        aria-label={real ? 'Open report' : 'Cannot open: made with sample data'}
                        className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted-foreground">
                        <Eye className="h-4 w-4" />
                      </button>
                      <button onClick={() => handleExportCSV(report)} disabled={!real}
                        title={real ? 'Download CSV' : 'Cannot export: made with sample data'}
                        aria-label={real ? 'Download CSV' : 'Cannot export: made with sample data'}
                        className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted-foreground">
                        <Download className="h-4 w-4" />
                      </button>
                      {real && (perf ? showPerformance : canManage) && (
                        <button onClick={() => handleCloneReport(report)} title="Clone report" aria-label="Clone report"
                          className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          <Copy className="h-4 w-4" />
                        </button>
                      )}
                      {(isWorkspaceAdmin || report.created_by === user?.id) && (
                        <button onClick={() => handleDeleteReport(report.id)} title="Delete report" aria-label="Delete report"
                          className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive-soft hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </MotionList>
          )}
          </LoadingSwap>
        </>
      )}

      {/* ── Builder Tab ────────────────────────────────────────── */}
      {tab === 'builder' && canManage && (
        <LoadingSwap loading={dataLoading} skeleton={<AnalyticsSkeleton stats={3} />}>
        {() => dataError ? <ErrorState message={dataError} onRetry={reload} />
        : posts.length === 0 && accounts.length === 0 ? (
          <EmptyState title="Nothing to report yet" text="Reports are built from your posts and connected accounts. Publish or schedule a post, or connect an account, then come back." />
        ) : (
          <div className="stagger grid grid-cols-1 gap-6 lg:grid-cols-5">
            {/* Config panel */}
            <div className="lg:col-span-2 space-y-5">
              {truncated && (
                <div className="flex items-start gap-2 rounded-lg bg-warning-soft p-3 text-sm text-warning">
                  <Info className="mt-0.5 h-4 w-4 flex-shrink-0" /> Only your latest 5,000 posts were loaded, so older periods may be incomplete.
                </div>
              )}
              <Card>
                <CardHeader className="border-b border-border px-5 py-4">
                  <CardTitle>Report settings</CardTitle>
                </CardHeader>
                <CardContent className="p-5 space-y-4">
                  <div>
                    <label className="text-sm font-medium text-foreground mb-1.5 block">Report Name *</label>
                    <Input value={reportName} onChange={(e) => setReportName(e.target.value)}
                      placeholder="July 2026 Monthly Report" className="h-10" />
                  </div>
                  <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                    <div>
                      <label className="text-sm font-medium text-foreground mb-1.5 block">Type</label>
                      <Select value={reportType} onValueChange={(v) => setReportType(v as ReportType)}>
                        <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
                        <SelectContent>{REPORT_TYPES.map((f) => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-foreground mb-1.5 block">Platform</label>
                      <Select value={selectedPlatform} onValueChange={setSelectedPlatform}>
                        <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All platforms</SelectItem>
                          {platforms.map((p) => <SelectItem key={p} value={p}>{platformLabel(p)}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                    <div>
                      <label className="text-sm font-medium text-foreground mb-1.5 block">Period start</label>
                      <input type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)}
                        className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                    </div>
                    <div>
                      <label className="text-sm font-medium text-foreground mb-1.5 block">Period end</label>
                      <input type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)}
                        className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                    </div>
                  </div>
                  {!periodValid && <p className="text-sm text-destructive">Choose a start and end date.</p>}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="border-b border-border px-5 py-4">
                  <CardTitle>Sections</CardTitle>
                </CardHeader>
                <CardContent className="p-3">
                  <div className="space-y-1">
                    {REPORT_SECTIONS.map((s) => {
                      const ok = available.has(s.id);
                      const active = ok && selectedSections.includes(s.id);
                      return (
                        <button key={s.id} onClick={() => toggleSection(s.id)} disabled={!ok}
                          title={ok ? undefined : `Not available: ${s.needs}`}
                          aria-pressed={active}
                          className={`flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            !ok ? 'cursor-not-allowed text-muted-foreground opacity-60' : active ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-secondary'}`}>
                          <s.icon className={`h-4 w-4 flex-shrink-0 ${active ? 'text-primary' : 'text-muted-foreground'}`} />
                          <span className="flex-1">{s.label}{!ok && <span className="block text-xs text-muted-foreground">No data: {s.needs}</span>}</span>
                          <div className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded border ${active ? 'border-primary bg-primary' : 'border-input'}`}>
                            {active && <Check className="h-3.5 w-3.5 text-primary-foreground" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <p className="px-3 pt-3 text-xs text-muted-foreground">
                    Reach, impressions, engagement and audience demographics are not included: they need data from the social networks.
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="border-b border-border px-5 py-4">
                  <CardTitle>Branding</CardTitle>
                </CardHeader>
                <CardContent className="p-5 space-y-3">
                  <div>
                    <label className="text-sm font-medium text-foreground mb-1.5 block">Agency name</label>
                    <Input value={branding.agency} onChange={(e) => setBranding({ ...branding, agency: e.target.value })}
                      placeholder="Your Agency Name" className="h-10" />
                  </div>
                  <div>
                    <label className="text-sm font-medium text-foreground mb-1.5 block">Logo URL</label>
                    <Input value={branding.logo} onChange={(e) => setBranding({ ...branding, logo: e.target.value })}
                      placeholder="https://yourlogo.com/logo.png" className="h-10" />
                  </div>
                  <div>
                    <label className="text-sm font-medium text-foreground mb-1.5 block">Brand color</label>
                    <div className="flex items-center gap-2">
                      <input type="color" value={branding.color} onChange={(e) => setBranding({ ...branding, color: e.target.value })}
                        className="h-10 w-10 cursor-pointer rounded-lg border border-input" />
                      <span className="font-mono text-sm text-muted-foreground">{branding.color}</span>
                    </div>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-foreground mb-1.5 block">Notes / Commentary</label>
                    <textarea value={notes} onChange={(e) => setNotes(e.target.value)}
                      placeholder="Add custom notes for this report..."
                      className="w-full resize-none rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      rows={3} />
                  </div>
                </CardContent>
              </Card>

              <div className="flex gap-2">
                <Button variant="outline" className="h-11 flex-1" onClick={() => setPreviewOpen(true)}>
                  <Eye className="w-4 h-4 mr-1.5" /> Preview
                </Button>
                <Button className="h-11 flex-1"
                  onClick={handleGenerate}
                  pending={generating}
                  disabled={!reportName.trim() || !periodValid || snapshot.sections.length === 0}>
                  <Save className="w-4 h-4 mr-1.5" />Generate
                </Button>
              </div>
            </div>

            {/* Live Preview */}
            <div className="lg:col-span-3">
              <div className="lg:sticky lg:top-4">
                <div className="flex items-center justify-between mb-3">
                  <p className="text-base font-semibold text-foreground">Live preview</p>
                  <div className="flex gap-2">
                    <Button variant="outline" onClick={handlePrint}>
                      <Printer className="mr-1.5 h-4 w-4" /> Print / PDF
                    </Button>
                  </div>
                </div>
                <div className="rounded-xl border border-border bg-card p-4 sm:p-5 lg:max-h-[70vh] lg:overflow-y-auto scrollbar-thin">
                  <ReportPreview snap={snapshot} />
                </div>
              </div>
            </div>
          </div>
        )}
        </LoadingSwap>
      )}

      {/* ── Scheduled Tab ──────────────────────────────────────── */}
      {tab === 'scheduled' && (
        <div className="space-y-6">
          {!emailConnected && (
            <div className="flex items-start gap-2 rounded-lg bg-warning-soft p-3 text-sm text-warning">
              <Info className="mt-0.5 h-4 w-4 flex-shrink-0" />
              <span>{NO_EMAIL_REASON}. New scheduled reports cannot be created, and the ones below are not being sent.</span>
            </div>
          )}
          <LoadingSwap loading={loading} skeleton={<AnalyticsSkeleton stats={3} />}>
          {() => loadError ? (
            <ErrorState message={loadError} onRetry={() => { setLoading(true); loadData(); }} />
          ) : scheduled.length === 0 ? (
            <EmptyState title="No scheduled reports" text={emailConnected ? 'Use the Schedule button to email a report regularly.' : `${NO_EMAIL_REASON}, so reports cannot be scheduled yet.`} />
          ) : (
            <MotionList className="space-y-3">
            {scheduled.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-border bg-card p-4 shadow-card sm:flex-nowrap">
                <div className={`flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg ${s.is_active ? 'bg-accent' : 'bg-secondary'}`}>
                  <Bell className={`h-5 w-5 ${s.is_active ? 'text-accent-foreground' : 'text-muted-foreground'}`} />
                </div>
                <div className="min-w-0 flex-1 basis-[calc(100%-4rem)] sm:basis-40">
                  <p className="truncate text-sm font-semibold text-foreground">{s.name}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <Badge className="border-0 bg-secondary text-muted-foreground">{FREQUENCY_LABEL[s.frequency] ?? s.frequency}</Badge>
                    <Badge className="border-0 bg-secondary text-muted-foreground">{parseSettings(s.report_config) ? 'Performance figures' : 'Post counts'}</Badge>
                    {(s.recipients?.length ?? 0) > 0 && (
                      <span className="text-sm text-muted-foreground">{s.recipients.length} recipient{s.recipients.length !== 1 ? 's' : ''}</span>
                    )}
                    {s.last_sent_at && (
                      <span className="text-sm text-muted-foreground">Last sent: {fmtDate(s.last_sent_at)}</span>
                    )}
                    {emailConnected && s.is_active && s.next_run_at && (
                      <span className="text-sm text-muted-foreground">Next: {fmtDate(s.next_run_at)}</span>
                    )}
                  </div>
                </div>
                <Badge className={`flex-shrink-0 border-0 ${s.is_active ? 'bg-success-soft text-success' : 'bg-secondary text-muted-foreground'}`}>
                  {s.is_active ? 'Active' : 'Paused'}
                </Badge>
                <div className="ml-auto flex flex-shrink-0 items-center gap-1">
                  {canManage && (
                    <button onClick={() => handleToggleSchedule(s)}
                      title={s.is_active ? 'Pause' : 'Resume'} aria-label={s.is_active ? 'Pause' : 'Resume'}
                      className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      {s.is_active ? <Clock className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
                    </button>
                  )}
                  {canManage && (
                    <button onClick={() => handleDeleteSchedule(s.id)} title="Delete schedule" aria-label="Delete schedule"
                      className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive-soft hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            </MotionList>
          )}
          </LoadingSwap>
        </div>
      )}

      {/* Schedule Dialog */}
      <Dialog open={scheduleOpen} onOpenChange={setScheduleOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Schedule a report</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div>
              <label htmlFor="schedule-name" className="text-sm font-medium text-foreground mb-1.5 block">Report Name *</label>
              <Input id="schedule-name" value={scheduleForm.name} maxLength={100} onChange={(e) => setScheduleForm({ ...scheduleForm, name: e.target.value })}
                placeholder="Monthly publishing report" className="h-10" />
            </div>
            {showPerformance && (
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">What to send</label>
                <Select value={scheduleForm.templateId} onValueChange={(v) => setScheduleForm((f) => ({
                  ...f, templateId: v, frequency: v !== NO_TEMPLATE && !(f.frequency in CLOSED_PERIOD_TEXT) ? 'monthly' : f.frequency,
                }))}>
                  <SelectTrigger className="h-10" aria-label="What to send"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_TEMPLATE}>Post counts only</SelectItem>
                    {templates.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                  </SelectContent>
                </Select>
                <p className="mt-1 text-xs text-muted-foreground">
                  {withTemplate ? 'The schedule keeps the template as it is now. Later changes to the template do not change it.'
                    : 'To send performance figures, choose a template. You can save one on the Templates tab.'}
                </p>
              </div>
            )}
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">How often</label>
              <Select value={scheduleForm.frequency} onValueChange={(v) => setScheduleForm({ ...scheduleForm, frequency: v as ReportFrequency })}>
                <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {frequencies.map((f) => <SelectItem key={f} value={f}>{FREQUENCY_LABEL[f]}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="mt-1 text-xs text-muted-foreground">{withTemplate ? CLOSED_PERIOD_TEXT[scheduleForm.frequency]
                : `First report: ${fmtDate((nextRunAt(scheduleForm.frequency) ?? new Date()).toISOString())}`}</p>
            </div>
            <div>
              <label htmlFor="schedule-recipients" className="text-sm font-medium text-foreground mb-1.5 block">Recipients *</label>
              <textarea id="schedule-recipients" value={scheduleForm.recipients} onChange={(e) => setScheduleForm({ ...scheduleForm, recipients: e.target.value })}
                placeholder="name@company.com, client@company.com" rows={2}
                className="w-full resize-none rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
              <p className="mt-1 text-xs text-muted-foreground">Up to 10 addresses. {withTemplate
                ? 'They get the figures of the accounts in the template that you can see. The report stops if you lose access to all of them.'
                : 'They get the post counts of this workspace by status and platform.'}</p>
            </div>
            {scheduleError && <p role="alert" className="text-sm text-destructive">{scheduleError}</p>}
            <div className="flex gap-2">
              <Button variant="outline" className="h-11 flex-1" onClick={() => setScheduleOpen(false)}>Cancel</Button>
              <Button className="h-11 flex-1" onClick={handleCreateSchedule} pending={scheduling}
                disabled={!scheduleForm.name.trim() || !scheduleForm.recipients.trim()}>
                Schedule
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Saved report, old or new */}
      <Dialog open={!!openReport} onOpenChange={(o) => { if (!o) setOpenReport(null); }}>
        <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto [&>*]:min-w-0 print:static print:max-h-none print:max-w-none print:!transform-none print:overflow-visible print:border-0 print:p-0 print:shadow-none">
          <DialogHeader><DialogTitle>{openReport?.name ?? 'Report'}</DialogTitle></DialogHeader>
          {openReport && (isPerformanceData(openReport.data)
            ? <PerformanceReportView data={openReport.data} />
            : isRealReport(openReport) && <ReportPreview snap={openReport.data as unknown as ReportSnapshot} />)}
        </DialogContent>
      </Dialog>

      {/* Full Preview Dialog */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto [&>*]:min-w-0">
          <DialogHeader>
            <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
              <DialogTitle>Report preview</DialogTitle>
              <div className="flex gap-2">
                <Button variant="outline" onClick={handlePrint}>
                  <Printer className="mr-1.5 h-4 w-4" /> Print / PDF
                </Button>
              </div>
            </div>
          </DialogHeader>
          <div className="mt-2">
            <ReportPreview snap={{ ...snapshot, name: reportName || 'Untitled Report' }} />
          </div>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
