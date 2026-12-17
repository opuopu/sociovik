'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import {
  formatMetric, PLATFORMS, PLATFORM_META,
  type Platform,
} from '@/lib/analytics';
import { NotAvailableCard } from '@/components/analytics/analytics-shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Swords, Plus, Trash2, AlertCircle } from 'lucide-react';

interface Competitor {
  id: string;
  platform: Platform;
  handle: string;
  display_name: string | null;
  followers: number | null;
  notes: string | null;
  created_at: string;
}

export default function CompetitorsPage() {
  const { user } = useAuth();
  const { workspace, canDo } = useWorkspace();
  const [competitors, setCompetitors] = useState<Competitor[]>([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({ platform: 'instagram' as Platform, handle: '', display_name: '', notes: '', followers: '' });
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');

  const canManage = canDo('manage_analytics');

  const loadCompetitors = async () => {
    if (!workspace) return;
    setLoading(true);
    setLoadError('');
    const { data, error: loadErr } = await supabase
      .from('competitor_accounts')
      .select('*')
      .eq('workspace_id', workspace.id)
      .order('created_at', { ascending: false });
    if (loadErr) setLoadError(loadErr.message);
    else setCompetitors((data ?? []) as Competitor[]);
    setLoading(false);
  };

  useEffect(() => { loadCompetitors(); }, [workspace]);

  const handleAdd = async () => {
    if (!workspace || !form.handle.trim()) { setError('Handle is required'); return; }
    const followersText = form.followers.trim().replace(/[,\s]/g, '');
    let followers: number | null = null;
    if (followersText !== '') {
      followers = Number(followersText);
      if (!Number.isSafeInteger(followers) || followers < 0) { setError('Followers must be a whole number, or leave it empty'); return; }
    }
    setAdding(true); setError('');
    const { error: err } = await supabase.from('competitor_accounts').insert({
      workspace_id: workspace.id,
      platform: form.platform,
      handle: form.handle.trim().replace('@', ''),
      display_name: form.display_name.trim() || null,
      notes: form.notes.trim() || null,
      followers, // null when left empty: unknown is never saved as 0
      added_by: user!.id,
    });
    setAdding(false);
    if (err) { setError(err.message); return; }
    setAddOpen(false);
    setForm({ platform: 'instagram', handle: '', display_name: '', notes: '', followers: '' });
    loadCompetitors();
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Remove this competitor?')) return;
    const { error: delErr } = await supabase.from('competitor_accounts').delete().eq('id', id);
    if (delErr) { setLoadError(delErr.message); return; }
    loadCompetitors();
  };

  const COMP_COLORS = ['#ef4444', '#f59e0b', '#8b5cf6', '#06b6d4', '#ec4899'];

  return (
    <div className="p-6 lg:p-8 max-w-7xl space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Competitor Analytics</h1>
          <p className="text-xs text-gray-500 mt-0.5">Competitor accounts you track. Their metrics are not available yet.</p>
        </div>
        <div className="flex gap-2">
          {canManage && (
            <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white" onClick={() => setAddOpen(true)}>
              <Plus className="w-4 h-4 mr-1.5" /> Add Competitor
            </Button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
      ) : loadError ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <AlertCircle className="w-8 h-8 text-red-400 mb-3" />
          <h3 className="text-sm font-semibold text-gray-900 mb-1">Something went wrong</h3>
          <p className="text-xs text-gray-400 mb-4 max-w-sm">{loadError}</p>
          <Button variant="outline" size="sm" className="h-8 border-gray-200 text-xs" onClick={loadCompetitors}>Try again</Button>
        </div>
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
              const pmeta = PLATFORM_META[comp.platform] ?? { label: comp.platform };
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
                    <div className="bg-gray-50 rounded-lg p-2 text-center">
                      <p className="text-sm font-bold text-gray-900">{comp.followers != null && comp.followers > 0 ? formatMetric(comp.followers) : 'n/a'}</p>
                      <p className="text-[10px] text-gray-400">Followers (entered by you)</p>
                    </div>
                    {comp.notes && <p className="text-xs text-gray-400 mt-2 italic">&quot;{comp.notes}&quot;</p>}
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <NotAvailableCard title="Engagement, reach, posting frequency and share of voice: not available yet" />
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
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Followers (optional, entered by you)</label>
              <Input value={form.followers} onChange={(e) => setForm({ ...form, followers: e.target.value })}
                inputMode="numeric" placeholder="Leave empty if you do not know" className="h-10 border-gray-200" />
              <p className="text-[10px] text-gray-400 mt-1">This number is not checked or updated automatically.</p>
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
