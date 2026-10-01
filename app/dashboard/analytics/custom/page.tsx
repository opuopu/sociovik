'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { generateKPIs, formatMetric, PLATFORM_META, type Platform } from '@/lib/analytics';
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
  platform: Platform;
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
  { type: 'pie',  label: 'Pie Chart',   icon: Zap },
  { type: 'text', label: 'Text Note',   icon: Edit3 },
];

const METRICS = ['followers', 'reach', 'impressions', 'engagement', 'likes', 'comments', 'videoViews', 'clicks'];

function WidgetPreview({ widget, wsId }: { widget: Widget; wsId: string }) {
  const kpis = generateKPIs(wsId, widget.platform, 'last_30');
  const value = (kpis as any)[widget.metric] ?? 0;
  const meta = PLATFORM_META[widget.platform];

  const miniData = Array.from({ length: 7 }, (_, i) => ({
    label: `D${i+1}`,
    value: Math.floor(value * (0.7 + Math.random() * 0.6) / 7),
  }));

  if (widget.type === 'kpi') {
    return (
      <div className="flex items-center gap-3 p-3">
        <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: meta.bg }}>
          <TrendingUp className="w-5 h-5" style={{ color: meta.color }} />
        </div>
        <div>
          <p className="text-xl font-bold text-gray-900">{formatMetric(value)}</p>
          <p className="text-xs text-gray-500">{widget.metric}</p>
        </div>
      </div>
    );
  }

  if (widget.type === 'bar') {
    return (
      <ResponsiveContainer width="100%" height={100}>
        <BarChart data={miniData} margin={{ top:4, right:0, left:-30, bottom:0 }}>
          <Bar dataKey="value" fill={meta.color} radius={[2,2,0,0]} barSize={10} />
          <XAxis dataKey="label" tick={{ fontSize:9, fill:'#94a3b8' }} axisLine={false} tickLine={false} />
          <Tooltip contentStyle={{ fontSize: 11 }} />
        </BarChart>
      </ResponsiveContainer>
    );
  }

  if (widget.type === 'pie') {
    const pieData = [
      { name: 'Likes', value: Math.floor(value * 0.5), fill: '#ec4899' },
      { name: 'Comments', value: Math.floor(value * 0.2), fill: '#3b82f6' },
      { name: 'Shares', value: Math.floor(value * 0.3), fill: '#10b981' },
    ];
    return (
      <ResponsiveContainer width="100%" height={100}>
        <PieChart>
          <Pie data={pieData} cx="50%" cy="50%" innerRadius={25} outerRadius={40} dataKey="value" paddingAngle={3}>
            {pieData.map((e, i) => <Cell key={i} fill={e.fill} />)}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
    );
  }

  // line
  return (
    <ResponsiveContainer width="100%" height={100}>
      <AreaChart data={miniData} margin={{ top:4, right:0, left:-30, bottom:0 }}>
        <defs>
          <linearGradient id={`wg_${widget.id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor={meta.color} stopOpacity={0.2} />
            <stop offset="95%" stopColor={meta.color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <Area type="monotone" dataKey="value" stroke={meta.color} strokeWidth={2} fill={`url(#wg_${widget.id})`} dot={false} />
        <XAxis dataKey="label" tick={{ fontSize:9, fill:'#94a3b8' }} axisLine={false} tickLine={false} />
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
  const [newWidget, setNewWidget] = useState<Partial<Widget>>({ type: 'kpi', metric: 'followers', platform: 'instagram', span: 1 });

  const wsId = workspace?.id ?? 'demo';

  const loadDashboards = async () => {
    if (!workspace) return;
    const { data } = await supabase.from('custom_dashboards').select('*').eq('workspace_id', workspace.id).order('created_at');
    setDashboards((data ?? []) as Dashboard[]);
    if (data?.length && !activeDash) setActiveDash(data[0] as Dashboard);
    setLoading(false);
  };

  useEffect(() => { loadDashboards(); }, [workspace]);

  const createDashboard = async () => {
    if (!workspace || !newName.trim()) return;
    setSaving(true);
    const { data } = await supabase.from('custom_dashboards').insert({
      workspace_id: workspace.id,
      name: newName.trim(),
      description: newDesc.trim() || null,
      widgets: [],
    }).select().single();
    setSaving(false);
    if (data) {
      setCreateOpen(false);
      setNewName(''); setNewDesc('');
      await loadDashboards();
      setActiveDash(data as Dashboard);
    }
  };

  const addWidget = async () => {
    if (!activeDash) return;
    const widget: Widget = {
      id: `w_${Date.now()}`,
      type: (newWidget.type ?? 'kpi') as WidgetType,
      title: `${newWidget.metric} — ${PLATFORM_META[(newWidget.platform ?? 'instagram') as Platform]?.label}`,
      metric: newWidget.metric ?? 'followers',
      platform: (newWidget.platform ?? 'instagram') as Platform,
      span: (newWidget.span ?? 1) as 1 | 2 | 3,
    };
    const updated = { ...activeDash, widgets: [...activeDash.widgets, widget] };
    await supabase.from('custom_dashboards').update({ widgets: updated.widgets }).eq('id', activeDash.id);
    setActiveDash(updated);
    setAddWidgetOpen(false);
    loadDashboards();
  };

  const removeWidget = async (widgetId: string) => {
    if (!activeDash) return;
    const updated = { ...activeDash, widgets: activeDash.widgets.filter((w) => w.id !== widgetId) };
    await supabase.from('custom_dashboards').update({ widgets: updated.widgets }).eq('id', activeDash.id);
    setActiveDash(updated);
    loadDashboards();
  };

  const deleteDashboard = async (id: string) => {
    await supabase.from('custom_dashboards').delete().eq('id', id);
    if (activeDash?.id === id) setActiveDash(null);
    loadDashboards();
  };

  const duplicateDashboard = async (dash: Dashboard) => {
    if (!workspace) return;
    const { data } = await supabase.from('custom_dashboards').insert({
      workspace_id: workspace.id,
      name: `${dash.name} (Copy)`,
      description: dash.description,
      widgets: dash.widgets,
    }).select().single();
    if (data) { await loadDashboards(); setActiveDash(data as Dashboard); }
  };

  const spanClass: Record<number, string> = { 1: 'col-span-1', 2: 'col-span-2', 3: 'col-span-3' };

  return (
    <div className="p-6 lg:p-8 max-w-7xl space-y-5 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Custom Dashboards</h1>
          <p className="text-xs text-gray-500 mt-0.5">Build personalised analytics views with drag-and-drop widgets</p>
        </div>
        <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white self-start sm:self-auto" onClick={() => setCreateOpen(true)}>
          <Plus className="w-4 h-4 mr-1.5" /> New Dashboard
        </Button>
      </div>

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
                        <WidgetPreview widget={widget} wsId={wsId} />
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
              <div className="grid grid-cols-3 gap-2">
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
              <select value={newWidget.platform} onChange={(e) => setNewWidget((w) => ({ ...w, platform: e.target.value as Platform }))}
                className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500">
                {Object.entries(PLATFORM_META).map(([p, m]) => <option key={p} value={p}>{m.label}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Metric</label>
              <select value={newWidget.metric} onChange={(e) => setNewWidget((w) => ({ ...w, metric: e.target.value }))}
                className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500">
                {METRICS.map((m) => <option key={m} value={m}>{m.charAt(0).toUpperCase() + m.slice(1)}</option>)}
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
