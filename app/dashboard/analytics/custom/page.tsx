'use client';

import { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { formatMetric } from '@/lib/analytics';
import { countByDay, countByStatus, followersByAccount, totalFollowers, resolveWindow, filterPosts, type PostRow, type AccountRow } from '@/lib/real-analytics';
import { useRealAnalytics } from '@/lib/use-real-analytics';
import { platformColor, platformLabel } from '@/components/analytics/analytics-shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts';
import {
  LayoutGrid, Plus, Trash2, Edit3, Copy, Share2, Save, BarChart3,
  TrendingUp, Users, Eye, Zap, Heart, Globe, Settings, X, GripVertical,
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
  { type: 'line', label: 'Line Chart',  icon: TrendingUp },
  { type: 'bar',  label: 'Bar Chart',   icon: BarChart3 },
  { type: 'pie',  label: 'Status Split', icon: Zap },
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

const STATUS_FILL = { published: '#2563eb', scheduled: '#f59e0b', failed: '#ef4444', draft: '#94a3b8' };

function Unavailable({ text }: { text: string }) {
  return <p className="text-xs text-gray-400 p-3">{text}</p>;
}

function WidgetPreview({ widget, posts, accounts }: { widget: Widget; posts: PostRow[]; accounts: AccountRow[] }) {
  const platform = widget.platform || 'all';
  const color = platform === 'all' ? '#2563eb' : platformColor(platform);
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
      <ResponsiveContainer width="100%" height={100}>
        <PieChart>
          <Pie data={pieData} cx="50%" cy="50%" innerRadius={25} outerRadius={40} dataKey="value" paddingAngle={3}>
            {pieData.map((e, i) => <Cell key={i} fill={e.fill} />)}
          </Pie>
          <Tooltip contentStyle={{ fontSize: 11 }} />
        </PieChart>
      </ResponsiveContainer>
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
        <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: `${color}1a` }}>
          <TrendingUp className="w-5 h-5" style={{ color }} />
        </div>
        <div>
          <p className="text-xl font-bold text-gray-900">{value === null ? 'n/a' : formatMetric(value)}</p>
          <p className="text-xs text-gray-500">{METRIC_LABEL[widget.metric]}{widget.metric === 'followers' ? '' : ' (30 days)'}</p>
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
      <ResponsiveContainer width="100%" height={100}>
        <BarChart data={daily} margin={{ top:4, right:0, left:-30, bottom:0 }}>
          <Bar dataKey={key} fill={color} radius={[2,2,0,0]} barSize={6} name={METRIC_LABEL[widget.metric]} />
          <XAxis dataKey="label" tick={{ fontSize:9, fill:'#94a3b8' }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
          <Tooltip contentStyle={{ fontSize: 11 }} />
        </BarChart>
      </ResponsiveContainer>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={100}>
      <AreaChart data={daily} margin={{ top:4, right:0, left:-30, bottom:0 }}>
        <defs>
          <linearGradient id={`wg_${widget.id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor={color} stopOpacity={0.2} />
            <stop offset="95%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <Area type="monotone" dataKey={key} stroke={color} strokeWidth={2} fill={`url(#wg_${widget.id})`} dot={false} name={METRIC_LABEL[widget.metric]} />
        <XAxis dataKey="label" tick={{ fontSize:9, fill:'#94a3b8' }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
        <Tooltip contentStyle={{ fontSize: 11 }} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export default function CustomDashboardsPage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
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

  const spanClass: Record<number, string> = { 1: 'col-span-1', 2: 'col-span-2', 3: 'col-span-3' };

  return (
    <div className="p-6 lg:p-8 max-w-7xl space-y-5 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Custom Dashboards</h1>
          <p className="text-xs text-gray-500 mt-0.5">Build analytics views from your posts and connected accounts</p>
        </div>
        <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white self-start sm:self-auto" onClick={() => setCreateOpen(true)}>
          <Plus className="w-4 h-4 mr-1.5" /> New Dashboard
        </Button>
      </div>

      {error && (
        <div className="flex items-center justify-between gap-2 p-2.5 bg-red-50 border border-red-100 rounded-lg text-xs text-red-600">
          <span>{error}</span>
          <button onClick={() => setError('')} className="font-semibold">Dismiss</button>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
      ) : dashboards.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <div className="w-16 h-16 bg-blue-50 rounded-2xl flex items-center justify-center mb-4">
            <LayoutGrid className="w-8 h-8 text-blue-300" />
          </div>
          <h3 className="text-sm font-semibold text-gray-900 mb-2">No custom dashboards yet</h3>
          <p className="text-xs text-gray-400 mb-4 max-w-xs">Create a dashboard and add widgets to track the metrics that matter most to you.</p>
          <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4 mr-1.5" /> Create First Dashboard
          </Button>
        </div>
      ) : (
        <div className="flex gap-5">
          {/* Dashboard list */}
          <div className="w-52 flex-shrink-0 space-y-1.5">
            <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider px-1 mb-2">My Dashboards</p>
            {dashboards.map((dash) => (
              <button key={dash.id} onClick={() => setActiveDash(dash)}
                className={`w-full text-left px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${activeDash?.id === dash.id ? 'bg-blue-50 text-blue-700' : 'text-gray-600 hover:bg-gray-50'}`}>
                <span className="truncate block">{dash.name}</span>
                <span className="text-[10px] text-gray-400">{dash.widgets.length} widget{dash.widgets.length !== 1 ? 's' : ''}</span>
              </button>
            ))}
          </div>

          {/* Active dashboard */}
          {activeDash && (
            <div className="flex-1 min-w-0">
              {/* Toolbar */}
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-base font-bold text-gray-900">{activeDash.name}</h2>
                  {activeDash.description && <p className="text-xs text-gray-400">{activeDash.description}</p>}
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" className="h-8 border-gray-200 text-xs" onClick={() => setAddWidgetOpen(true)}>
                    <Plus className="w-3.5 h-3.5 mr-1" /> Widget
                  </Button>
                  <Button variant="outline" size="sm" className="h-8 border-gray-200 text-xs" onClick={() => duplicateDashboard(activeDash)}>
                    <Copy className="w-3.5 h-3.5 mr-1" /> Duplicate
                  </Button>
                  <Button variant="outline" size="sm" className="h-8 border-red-200 text-red-500 hover:bg-red-50 text-xs" onClick={() => deleteDashboard(activeDash.id)}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>

              {/* Widgets grid */}
              {activeDash.widgets.length === 0 ? (
                <div className="border-2 border-dashed border-gray-200 rounded-2xl flex flex-col items-center justify-center py-16 text-center">
                  <LayoutGrid className="w-10 h-10 text-gray-200 mb-3" />
                  <p className="text-sm text-gray-400 mb-3">No widgets yet</p>
                  <Button size="sm" className="bg-blue-600 hover:bg-blue-700 text-white h-8 text-xs" onClick={() => setAddWidgetOpen(true)}>
                    <Plus className="w-3.5 h-3.5 mr-1" /> Add Widget
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-4">
                  {activeDash.widgets.map((widget) => (
                    <Card key={widget.id} className={`border-gray-100 shadow-none hover:shadow-sm transition-all ${spanClass[widget.span] ?? 'col-span-1'}`}>
                      <CardHeader className="pb-1 pt-3 px-4">
                        <div className="flex items-center justify-between">
                          <p className="text-xs font-semibold text-gray-700 truncate">{widget.title}</p>
                          <button onClick={() => removeWidget(widget.id)}
                            className="p-1 text-gray-300 hover:text-red-400 rounded transition-colors flex-shrink-0">
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      </CardHeader>
                      <CardContent className="px-3 pb-3 pt-0">
                        <WidgetPreview widget={widget} posts={data.posts} accounts={data.accounts} />
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Create Dashboard Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Create Dashboard</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Dashboard Name *</label>
              <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Q3 Performance" className="h-10 border-gray-200" />
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Description</label>
              <Input value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="Optional description" className="h-10 border-gray-200" />
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={createDashboard} disabled={saving || !newName.trim()}>
                {saving ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : 'Create'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Add Widget Dialog */}
      <Dialog open={addWidgetOpen} onOpenChange={setAddWidgetOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Add Widget</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-2 block">Widget Type</label>
              <div className="grid grid-cols-2 gap-2">
                {WIDGET_TYPES.map((wt) => (
                  <button key={wt.type} onClick={() => setNewWidget((w) => ({ ...w, type: wt.type }))}
                    className={`p-2.5 border rounded-xl text-xs font-medium transition-colors text-center ${newWidget.type === wt.type ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-600 hover:border-gray-300'}`}>
                    <wt.icon className="w-4 h-4 mx-auto mb-1" />
                    {wt.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Platform</label>
              <select value={newWidget.platform} onChange={(e) => setNewWidget((w) => ({ ...w, platform: e.target.value }))}
                className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500">
                <option value="all">All platforms</option>
                {data.platforms.map((p) => <option key={p} value={p}>{platformLabel(p)}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Metric</label>
              <select value={newWidget.metric} onChange={(e) => setNewWidget((w) => ({ ...w, metric: e.target.value }))}
                className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500">
                {METRICS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Width</label>
              <div className="flex gap-2">
                {([1, 2, 3] as const).map((s) => (
                  <button key={s} onClick={() => setNewWidget((w) => ({ ...w, span: s }))}
                    className={`flex-1 py-2 border rounded-lg text-xs font-medium transition-colors ${newWidget.span === s ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-600 hover:border-gray-300'}`}>
                    {s === 1 ? '1/3' : s === 2 ? '2/3' : 'Full'}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setAddWidgetOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={addWidget}>Add Widget</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
