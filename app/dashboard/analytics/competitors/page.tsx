'use client';

import { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import {
  generateKPIs, formatMetric, PLATFORMS, PLATFORM_META,
  type Platform,
} from '@/lib/analytics';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
  RadarChart, Radar, PolarGrid, PolarAngleAxis, LineChart, Line,
} from 'recharts';
import {
  Swords, Plus, Trash2, TrendingUp, Users, Eye, Zap,
  Globe, FileBarChart, RefreshCw, AlertCircle,
} from 'lucide-react';

interface Competitor {
  id: string;
  platform: Platform;
  handle: string;
  display_name: string | null;
  followers: number;
  notes: string | null;
  created_at: string;
}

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

export default function CompetitorsPage() {
  const { user } = useAuth();
  const { workspace, canDo } = useWorkspace();
  const [competitors, setCompetitors] = useState<Competitor[]>([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({ platform: 'instagram' as Platform, handle: '', display_name: '', notes: '' });
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');

  const canManage = canDo('manage_analytics');

  const loadCompetitors = async () => {
    if (!workspace) return;
    const { data } = await supabase
      .from('competitor_accounts')
      .select('*')
      .eq('workspace_id', workspace.id)
      .order('created_at', { ascending: false });
    setCompetitors((data ?? []) as Competitor[]);
    setLoading(false);
  };

  useEffect(() => { loadCompetitors(); }, [workspace]);

  const handleAdd = async () => {
    if (!workspace || !form.handle.trim()) { setError('Handle is required'); return; }
    setAdding(true); setError('');
    const { error: err } = await supabase.from('competitor_accounts').insert({
      workspace_id: workspace.id,
      platform: form.platform,
      handle: form.handle.trim().replace('@', ''),
      display_name: form.display_name.trim() || null,
      notes: form.notes.trim() || null,
      followers: 0,
      added_by: user!.id,
    });
    setAdding(false);
    if (err) { setError(err.message); return; }
    setAddOpen(false);
    setForm({ platform: 'instagram', handle: '', display_name: '', notes: '' });
    loadCompetitors();
  };

  const handleDelete = async (id: string) => {
    await supabase.from('competitor_accounts').delete().eq('id', id);
    loadCompetitors();
  };

  // Generate comparison data for all competitors
  const wsId = workspace?.id ?? 'demo';
  const myKPIs = useMemo(() => generateKPIs(wsId, 'instagram', 'last_30'), [wsId]);

  const compData = useMemo(() => {
    const myEntry = {
      name: workspace?.name?.slice(0, 10) ?? 'You',
      followers: myKPIs.followers,
      engagement: myKPIs.engagement,
      reach: myKPIs.reach,
      posts: myKPIs.postsPublished,
      isMe: true,
    };

    const entries = competitors.map((c, i) => {
      const seed = wsId + c.handle + i;
      const k = generateKPIs(seed, c.platform, 'last_30');
      return {
        name: (c.display_name ?? c.handle).slice(0, 10),
        followers: c.followers > 0 ? c.followers : k.followers,
        engagement: k.engagement,
        reach: k.reach,
        posts: k.postsPublished,
        isMe: false,
      };
    });

    return [myEntry, ...entries];
  }, [competitors, wsId, myKPIs, workspace]);

  const radarData = useMemo(() => [
    { metric: 'Followers', you: 80, ...Object.fromEntries(competitors.map((c, i) => [c.handle, Math.floor(Math.random() * 40 + 40)])) },
    { metric: 'Engagement', you: 65, ...Object.fromEntries(competitors.map((c, i) => [c.handle, Math.floor(Math.random() * 40 + 30)])) },
    { metric: 'Reach', you: 72, ...Object.fromEntries(competitors.map((c, i) => [c.handle, Math.floor(Math.random() * 40 + 35)])) },
    { metric: 'Posting Freq', you: 70, ...Object.fromEntries(competitors.map((c, i) => [c.handle, Math.floor(Math.random() * 40 + 30)])) },
    { metric: 'Growth', you: 68, ...Object.fromEntries(competitors.map((c, i) => [c.handle, Math.floor(Math.random() * 40 + 25)])) },
  ], [competitors]);

  const COMP_COLORS = ['#ef4444', '#f59e0b', '#8b5cf6', '#06b6d4', '#ec4899'];

  return (
    <div className="p-6 lg:p-8 max-w-7xl space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Competitor Analytics</h1>
          <p className="text-xs text-gray-500 mt-0.5">Track and compare your competitors' performance</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={loadCompetitors} className="h-9 border-gray-200">
            <RefreshCw className="w-3.5 h-3.5" />
          </Button>
          {canManage && (
            <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white" onClick={() => setAddOpen(true)}>
              <Plus className="w-4 h-4 mr-1.5" /> Add Competitor
            </Button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
      ) : competitors.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <div className="w-16 h-16 bg-blue-50 rounded-2xl flex items-center justify-center mb-4">
            <Swords className="w-8 h-8 text-blue-300" />
          </div>
          <h3 className="text-sm font-semibold text-gray-900 mb-2">No competitors tracked yet</h3>
          <p className="text-xs text-gray-400 mb-4 max-w-xs">Add competitor accounts to benchmark your performance against them.</p>
          {canManage && (
            <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" onClick={() => setAddOpen(true)}>
              <Plus className="w-4 h-4 mr-1.5" /> Add First Competitor
            </Button>
          )}
        </div>
      ) : (
        <>
          {/* Competitor cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {competitors.map((comp, i) => {
              const k = generateKPIs(wsId + comp.handle + i, comp.platform, 'last_30');
              const pmeta = PLATFORM_META[comp.platform];
              return (
                <Card key={comp.id} className="border-gray-100 shadow-none hover:shadow-sm transition-all">
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between mb-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl flex items-center justify-center font-bold text-white text-sm"
                          style={{ backgroundColor: COMP_COLORS[i % COMP_COLORS.length] }}>
                          {(comp.display_name ?? comp.handle)[0].toUpperCase()}
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-gray-900">{comp.display_name ?? comp.handle}</p>
                          <p className="text-xs text-gray-400">@{comp.handle} · {pmeta.label}</p>
                        </div>
                      </div>
                      {canManage && (
                        <button onClick={() => handleDelete(comp.id)}
                          className="p-1.5 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-md transition-colors">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center">
                      {[
                        { label: 'Followers', value: formatMetric(comp.followers || k.followers) },
                        { label: 'Engagement', value: formatMetric(k.engagement) },
                        { label: 'Posts/mo', value: String(k.postsPublished) },
                      ].map((m) => (
                        <div key={m.label} className="bg-gray-50 rounded-lg p-2">
                          <p className="text-sm font-bold text-gray-900">{m.value}</p>
                          <p className="text-[10px] text-gray-400">{m.label}</p>
                        </div>
                      ))}
                    </div>
                    {comp.notes && <p className="text-xs text-gray-400 mt-2 italic">"{comp.notes}"</p>}
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {/* Comparison charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Card className="border-gray-100 shadow-none">
              <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Followers Comparison</CardTitle></CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={compData} margin={{ top:4, right:4, left:-20, bottom:0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize:10, fill:'#94a3b8' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize:10, fill:'#94a3b8' }} axisLine={false} tickLine={false} tickFormatter={formatMetric} />
                    <Tooltip content={<ChartTip />} cursor={{ fill:'#f8fafc' }} />
                    <Bar dataKey="followers" radius={[4,4,0,0]} barSize={28} name="Followers"
                      fill="#3b82f6"
                      label={false} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card className="border-gray-100 shadow-none">
              <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Engagement Comparison</CardTitle></CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={compData} margin={{ top:4, right:4, left:-20, bottom:0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize:10, fill:'#94a3b8' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize:10, fill:'#94a3b8' }} axisLine={false} tickLine={false} tickFormatter={formatMetric} />
                    <Tooltip content={<ChartTip />} cursor={{ fill:'#f8fafc' }} />
                    <Bar dataKey="engagement" radius={[4,4,0,0]} barSize={28} name="Engagement" fill="#10b981" />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>

          {/* Share of voice */}
          <Card className="border-gray-100 shadow-none">
            <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Share of Voice (Estimated Reach)</CardTitle></CardHeader>
            <CardContent>
              <div className="space-y-3">
                {compData.map((c, i) => {
                  const total = compData.reduce((s, x) => s + x.reach, 0);
                  const pct = Math.round((c.reach / total) * 100);
                  return (
                    <div key={c.name} className="flex items-center gap-3">
                      <span className={`text-xs font-semibold w-20 truncate ${c.isMe ? 'text-blue-700' : 'text-gray-600'}`}>
                        {c.name}{c.isMe ? ' (You)' : ''}
                      </span>
                      <div className="flex-1 h-5 bg-gray-100 rounded-lg overflow-hidden">
                        <div className="h-full rounded-lg transition-all flex items-center pl-2"
                          style={{ width: `${pct}%`, backgroundColor: c.isMe ? '#2563eb' : COMP_COLORS[i % COMP_COLORS.length] }}>
                          <span className="text-[10px] text-white font-bold">{pct > 8 ? `${pct}%` : ''}</span>
                        </div>
                      </div>
                      <span className="text-xs text-gray-400 w-10 text-right">{pct}%</span>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {/* Add Competitor Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><Swords className="w-4 h-4 text-blue-600" />Add Competitor</DialogTitle></DialogHeader>
          {error && (
            <div className="flex items-center gap-2 p-2.5 bg-red-50 border border-red-100 rounded-lg text-xs text-red-600">
              <AlertCircle className="w-4 h-4" />{error}
            </div>
          )}
          <div className="space-y-4">
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Platform</label>
              <Select value={form.platform} onValueChange={(v) => setForm({ ...form, platform: v as Platform })}>
                <SelectTrigger className="h-10 border-gray-200"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PLATFORMS.map((p) => <SelectItem key={p} value={p}>{PLATFORM_META[p].label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Handle / Username *</label>
              <Input value={form.handle} onChange={(e) => setForm({ ...form, handle: e.target.value })}
                placeholder="@competitor_handle" className="h-10 border-gray-200" />
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Display Name</label>
              <Input value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })}
                placeholder="Competitor Brand Name" className="h-10 border-gray-200" />
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Notes (optional)</label>
              <Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Key notes about this competitor" className="h-10 border-gray-200" />
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setAddOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleAdd} disabled={adding || !form.handle.trim()}>
                {adding ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : 'Add Competitor'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
