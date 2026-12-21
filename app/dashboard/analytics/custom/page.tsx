'use client';

import { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { formatMetric } from '@/lib/analytics';
import { countByDay, countByStatus, followersByAccount, totalFollowers, resolveWindow, filterPosts, type PostRow, type AccountRow } from '@/lib/real-analytics';
import { useRealAnalytics } from '@/lib/use-real-analytics';
import { AXIS_TICK, AnalyticsSkeleton, ChartLegend, ChartTip, CURSOR_STYLE, platformColor, platformLabel, useChartMotion } from '@/components/analytics/analytics-shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { MotionList } from '@/components/ux/motion-list';
import { SlidingIndicator } from '@/components/ux/sliding-indicator';
import { useToast } from '@/hooks/use-toast';
import { EmptyState } from '@/components/ux/states';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts';
import {
  LayoutGrid, Plus, Trash2, Copy, BarChart3, TrendingUp, Zap, X,
} from 'lucide-react';

type WidgetType = 'kpi' | 'line' | 'bar' | 'pie' | 'text';

interface Widget {
  id: string;
  type: WidgetType;
  title: string;
  metric: string;
  platform: string;
  span: 1 | 2 | 3;
}

interface Dashboard {
  id: string;
  name: string;
  description: string | null;
  widgets: Widget[];
  is_shared: boolean;
  share_token: string;
  created_at: string;
}

const WIDGET_TYPES: { type: WidgetType; label: string; icon: any }[] = [
  { type: 'kpi',  label: 'KPI Card',    icon: TrendingUp },
  { type: 'line', label: 'Line chart',  icon: TrendingUp },
  { type: 'bar',  label: 'Bar chart',   icon: BarChart3 },
  { type: 'pie',  label: 'Status split', icon: Zap },
];

// Only metrics backed by real data. Saved widgets using any other metric show a placeholder.
const METRICS: { value: string; label: string }[] = [
  { value: 'totalPosts',     label: 'Total posts' },
  { value: 'postsPublished', label: 'Posts published' },
  { value: 'postsScheduled', label: 'Posts scheduled' },
  { value: 'postsFailed',    label: 'Posts failed' },
  { value: 'followers',      label: 'Followers' },
];
const METRIC_LABEL: Record<string, string> = Object.fromEntries(METRICS.map((m) => [m.value, m.label]));

const STATUS_FILL = { published: 'hsl(var(--chart-1))', scheduled: 'hsl(var(--chart-3))', failed: 'hsl(var(--chart-5))', draft: 'hsl(var(--muted-foreground))' };

function Unavailable({ text }: { text: string }) {
  return <p className="p-3 text-sm text-muted-foreground">{text}</p>;
}

function WidgetPreview({ widget, posts, accounts, ready }: { widget: Widget; posts: PostRow[]; accounts: AccountRow[]; ready: boolean }) {
  const motion = useChartMotion(ready);
  const platform = widget.platform || 'all';
  const color = platform === 'all' ? 'hsl(var(--chart-1))' : platformColor(platform);
  const window30 = useMemo(() => resolveWindow('last_30'), []);
  const scoped = useMemo(() => filterPosts(posts, { platform, window: window30 }), [posts, platform, window30]);
  const status = useMemo(() => countByStatus(scoped), [scoped]);
  const daily = useMemo(() => countByDay(scoped, window30), [scoped, window30]);

  if (widget.type === 'text') return <Unavailable text="Text notes are no longer supported." />;

  if (widget.type === 'pie') {
    const pieData = [
      { name: 'Published', value: status.published, fill: STATUS_FILL.published },
      { name: 'Scheduled', value: status.scheduled, fill: STATUS_FILL.scheduled },
      { name: 'Failed', value: status.failed, fill: STATUS_FILL.failed },
      { name: 'Draft', value: status.draft, fill: STATUS_FILL.draft },
    ].filter((d) => d.value > 0);
    if (!pieData.length) return <Unavailable text="No posts in the last 30 days." />;
    return (
      <div className="px-2 pb-2">
        <ChartLegend items={pieData.map((d) => ({ label: `${d.name} (${d.value})`, color: d.fill }))} />
        <ResponsiveContainer width="100%" height={140}>
          <PieChart>
            <Pie data={pieData} cx="50%" cy="50%" innerRadius={35} outerRadius={58} dataKey="value" paddingAngle={3} stroke="hsl(var(--card))" strokeWidth={2} {...motion}>
              {pieData.map((e, i) => <Cell key={i} fill={e.fill} />)}
            </Pie>
            <Tooltip content={<ChartTip />} />
          </PieChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (!METRIC_LABEL[widget.metric]) {
    return <Unavailable text="Not available yet: needs data from the social networks." />;
  }

  if (widget.type === 'kpi') {
    let value: number | null;
    if (widget.metric === 'followers') value = totalFollowers(followersByAccount(accounts, platform));
    else if (widget.metric === 'postsPublished') value = status.published;
    else if (widget.metric === 'postsScheduled') value = status.scheduled;
    else if (widget.metric === 'postsFailed') value = status.failed;
    else value = scoped.length;
    return (
      <div className="flex items-center gap-3 p-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-secondary">
          <TrendingUp className="h-5 w-5" style={{ color }} />
        </div>
        <div>
          {value === null
            ? <p className="text-sm font-medium text-muted-foreground">No data yet</p>
            : <p className="text-2xl font-bold tabular-nums text-foreground">{formatMetric(value)}</p>}
          <p className="text-sm text-muted-foreground">{METRIC_LABEL[widget.metric]}{widget.metric === 'followers' ? '' : ' (30 days)'}</p>
        </div>
      </div>
    );
  }

  if (widget.metric === 'followers') {
    return <Unavailable text="Follower history is not available yet. Use a KPI card for the current count." />;
  }
  const key = widget.metric === 'postsPublished' ? 'published' : widget.metric === 'postsScheduled' ? 'scheduled' : widget.metric === 'postsFailed' ? 'failed' : 'total';

  if (widget.type === 'bar') {
    return (
      <ResponsiveContainer width="100%" height={150}>
        <BarChart data={daily} margin={{ top:4, right:8, left:0, bottom:0 }}>
          <Bar dataKey={key} fill={color} radius={[4,4,0,0]} barSize={8} name={METRIC_LABEL[widget.metric]} {...motion} />
          <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} interval="preserveStartEnd" />
          <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} width={32} />
          <Tooltip content={<ChartTip />} cursor={CURSOR_STYLE} />
        </BarChart>
      </ResponsiveContainer>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={150}>
      <AreaChart data={daily} margin={{ top:4, right:8, left:0, bottom:0 }}>
        <Area type="monotone" dataKey={key} stroke={color} strokeWidth={2} fill={color} fillOpacity={0.12} dot={false} name={METRIC_LABEL[widget.metric]} {...motion} />
        <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} interval="preserveStartEnd" />
        <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} width={32} />
        <Tooltip content={<ChartTip />} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export default function CustomDashboardsPage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const { toast } = useToast();
  const [dashboards, setDashboards] = useState<Dashboard[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeDash, setActiveDash] = useState<Dashboard | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [addWidgetOpen, setAddWidgetOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [saving, setSaving] = useState(false);
  const [newWidget, setNewWidget] = useState<Partial<Widget>>({ type: 'kpi', metric: 'totalPosts', platform: 'all', span: 1 });
  const [error, setError] = useState('');
  const data = useRealAnalytics();

  const normalise = (rows: any[]): Dashboard[] =>
    rows.map((r) => ({ ...r, widgets: Array.isArray(r.widgets) ? r.widgets : [] }));

  const loadDashboards = async () => {
    if (!workspace) return;
    const { data: rows, error: loadErr } = await supabase.from('custom_dashboards').select('*').eq('workspace_id', workspace.id).order('created_at');
    if (loadErr) { setError(loadErr.message); setLoading(false); return; }
    const list = normalise(rows ?? []);
    setDashboards(list);
    setActiveDash((cur) => (cur ? list.find((d) => d.id === cur.id) ?? list[0] ?? null : list[0] ?? null));
    setLoading(false);
  };

  useEffect(() => { loadDashboards(); }, [workspace]);

  const createDashboard = async () => {
    if (!workspace || !newName.trim()) return;
    setSaving(true);
    const { data, error: insErr } = await supabase.from('custom_dashboards').insert({
      workspace_id: workspace.id,
      name: newName.trim(),
      description: newDesc.trim() || null,
      widgets: [],
    }).select().single();
    setSaving(false);
    if (insErr) { setError(insErr.message); return; }
    if (data) {
      setCreateOpen(false);
      setNewName(''); setNewDesc('');
      await loadDashboards();
      setActiveDash(normalise([data])[0]);
      toast({ title: 'Dashboard created', variant: 'success' });
    }
  };

  const addWidget = async () => {
    if (!activeDash) return;
    const widget: Widget = {
      id: `w_${Date.now()}`,
      type: (newWidget.type ?? 'kpi') as WidgetType,
      title: `${newWidget.type === 'pie' ? 'Post status' : METRIC_LABEL[newWidget.metric ?? 'totalPosts']} — ${newWidget.platform === 'all' || !newWidget.platform ? 'All platforms' : platformLabel(newWidget.platform)}`,
      metric: newWidget.metric ?? 'totalPosts',
      platform: newWidget.platform ?? 'all',
      span: (newWidget.span ?? 1) as 1 | 2 | 3,
    };
    const updated = { ...activeDash, widgets: [...activeDash.widgets, widget] };
    const { error: upErr } = await supabase.from('custom_dashboards').update({ widgets: updated.widgets }).eq('id', activeDash.id);
    if (upErr) { setError(upErr.message); return; }
    setActiveDash(updated);
    setAddWidgetOpen(false);
    toast({ title: 'Widget added', variant: 'success' });
    loadDashboards();
  };

  const removeWidget = async (widgetId: string) => {
    if (!activeDash) return;
    const updated = { ...activeDash, widgets: activeDash.widgets.filter((w) => w.id !== widgetId) };
    const { error: upErr } = await supabase.from('custom_dashboards').update({ widgets: updated.widgets }).eq('id', activeDash.id);
    if (upErr) { setError(upErr.message); return; }
    setActiveDash(updated);
    loadDashboards();
  };

  const deleteDashboard = async (id: string) => {
    if (!window.confirm('Delete this dashboard?')) return;
    const { error: delErr } = await supabase.from('custom_dashboards').delete().eq('id', id);
    if (delErr) { setError(delErr.message); return; }
    if (activeDash?.id === id) setActiveDash(null);
    loadDashboards();
  };

  const duplicateDashboard = async (dash: Dashboard) => {
    if (!workspace) return;
    const { data, error: dupErr } = await supabase.from('custom_dashboards').insert({
      workspace_id: workspace.id,
      name: `${dash.name} (Copy)`,
      description: dash.description,
      widgets: dash.widgets,
    }).select().single();
    if (dupErr) { setError(dupErr.message); return; }
    if (data) { await loadDashboards(); setActiveDash(normalise([data])[0]); }
  };

  const spanClass: Record<number, string> = { 1: 'col-span-1', 2: 'sm:col-span-2', 3: 'sm:col-span-2 lg:col-span-3' };

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Custom dashboards"
        description="Build analytics views from the posts and accounts you can use"
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" /> New Dashboard
          </Button>
        }
      />
      <div className="space-y-6">
      {error && (
        <div role="alert" className="flex items-center justify-between gap-2 rounded-lg bg-destructive-soft p-3 text-sm text-destructive">
          <span>{error}</span>
          <button onClick={() => setError('')} className="min-h-[40px] px-2 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Dismiss</button>
        </div>
      )}

      <LoadingSwap loading={loading} skeleton={<AnalyticsSkeleton stats={3} />}>
      {() => dashboards.length === 0 ? (
        <EmptyState
          icon={LayoutGrid}
          title="No custom dashboards yet"
          description="Create a dashboard and add widgets to track the metrics that matter most to you."
          actionLabel="Create first dashboard"
          onAction={() => setCreateOpen(true)}
        />
      ) : (
        <div className="flex flex-col gap-6 lg:flex-row">
          {/* Dashboard list */}
          <div className="flex-shrink-0 lg:w-56">
            <p className="mb-2 flex items-center text-sm font-semibold text-foreground lg:mb-4 lg:min-h-10">My dashboards</p>
            <div className="group/slide relative isolate -mx-1 flex gap-2 overflow-x-auto px-1 pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
              {dashboards.map((dash) => (
                <button key={dash.id} onClick={() => setActiveDash(dash)}
                  aria-current={activeDash?.id === dash.id ? 'true' : undefined}
                  className={`min-h-[48px] w-44 flex-shrink-0 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:w-full ${activeDash?.id === dash.id ? 'bg-accent text-accent-foreground group-data-[slide=ready]/slide:bg-transparent' : 'text-muted-foreground hover:bg-secondary'}`}>
                  <span className="block truncate">{dash.name}</span>
                  <span className="text-xs text-muted-foreground">{dash.widgets.length} widget{dash.widgets.length !== 1 ? 's' : ''}</span>
                </button>
              ))}
              <SlidingIndicator selector='[aria-current="true"]' className="rounded-lg bg-accent" />
            </div>
          </div>

          {/* Active dashboard */}
          {activeDash && (
            <div className="flex-1 min-w-0">
              {/* Toolbar */}
              <div className="mb-4 flex min-h-10 flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold text-foreground">{activeDash.name}</h2>
                  {activeDash.description && <p className="text-sm text-muted-foreground">{activeDash.description}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => setAddWidgetOpen(true)}>
                    <Plus className="mr-1.5 h-4 w-4" /> Widget
                  </Button>
                  <Button variant="outline" onClick={() => duplicateDashboard(activeDash)}>
                    <Copy className="mr-1.5 h-4 w-4" /> Duplicate
                  </Button>
                  <Button variant="outline" className="text-destructive hover:bg-destructive-soft hover:text-destructive" aria-label="Delete dashboard" onClick={() => deleteDashboard(activeDash.id)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              {/* Widgets grid */}
              {activeDash.widgets.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-border py-16 text-center">
                  <LayoutGrid className="mb-3 h-10 w-10 text-muted-foreground" />
                  <p className="mb-3 text-sm text-muted-foreground">No widgets yet</p>
                  <Button onClick={() => setAddWidgetOpen(true)}>
                    <Plus className="mr-1.5 h-4 w-4" /> Add Widget
                  </Button>
                </div>
              ) : (
                <MotionList className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {activeDash.widgets.map((widget) => (
                    <Card key={widget.id} className={`${spanClass[widget.span] ?? 'col-span-1'}`}>
                      <CardHeader className="px-4 pb-1 pt-4">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-sm font-semibold text-foreground">{widget.title}</p>
                          <button onClick={() => removeWidget(widget.id)}
                            aria-label={`Remove widget ${widget.title}`}
                            className="-mr-2 flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive-soft hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      </CardHeader>
                      <CardContent className="px-3 pb-4 pt-0">
                        <WidgetPreview widget={widget} posts={data.posts} accounts={data.accounts} ready={!data.loading} />
                      </CardContent>
                    </Card>
                  ))}
                </MotionList>
              )}
            </div>
          )}
        </div>
      )}
      </LoadingSwap>
      </div>

      {/* Create Dashboard Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Create dashboard</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Dashboard Name *</label>
              <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Q3 Performance" className="h-10" />
            </div>
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Description</label>
              <Input value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="Optional description" className="h-10" />
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1 h-11" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-11" onClick={createDashboard} pending={saving} disabled={!newName.trim()}>
                Create
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Add Widget Dialog */}
      <Dialog open={addWidgetOpen} onOpenChange={setAddWidgetOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Add widget</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium text-foreground mb-2 block">Widget type</label>
              <div className="grid grid-cols-2 gap-2">
                {WIDGET_TYPES.map((wt) => (
                  <button key={wt.type} onClick={() => setNewWidget((w) => ({ ...w, type: wt.type }))}
                    aria-pressed={newWidget.type === wt.type}
                    className={`min-h-[56px] rounded-lg border p-2.5 text-center text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${newWidget.type === wt.type ? 'border-primary bg-accent text-accent-foreground' : 'border-input text-muted-foreground hover:bg-secondary'}`}>
                    <wt.icon className="w-4 h-4 mx-auto mb-1" />
                    {wt.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Platform</label>
              <Select value={newWidget.platform} onValueChange={(v) => setNewWidget((w) => ({ ...w, platform: v }))}>
                <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All platforms</SelectItem>
                  {data.platforms.map((p) => <SelectItem key={p} value={p}>{platformLabel(p)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Metric</label>
              <Select value={newWidget.metric} onValueChange={(v) => setNewWidget((w) => ({ ...w, metric: v }))}>
                <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {METRICS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Width</label>
              <div className="flex gap-2">
                {([1, 2, 3] as const).map((s) => (
                  <button key={s} onClick={() => setNewWidget((w) => ({ ...w, span: s }))}
                    aria-pressed={newWidget.span === s}
                    className={`min-h-[44px] flex-1 rounded-lg border text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${newWidget.span === s ? 'border-primary bg-accent text-accent-foreground' : 'border-input text-muted-foreground hover:bg-secondary'}`}>
                    {s === 1 ? '1/3' : s === 2 ? '2/3' : 'Full'}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1 h-11" onClick={() => setAddWidgetOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-11" onClick={addWidget}>Add widget</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
