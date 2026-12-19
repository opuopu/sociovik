'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import {
  formatMetric, PLATFORMS, PLATFORM_META,
  type Platform,
} from '@/lib/analytics';
import { NotAvailableCard, AnalyticsSkeleton } from '@/components/analytics/analytics-shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { MotionList } from '@/components/ux/motion-list';
import { useToast } from '@/hooks/use-toast';
import { EmptyState, ErrorState } from '@/components/ux/states';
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
  const { toast } = useToast();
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
    toast({ title: 'Competitor added', variant: 'success' });
    setForm({ platform: 'instagram', handle: '', display_name: '', notes: '', followers: '' });
    loadCompetitors();
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Remove this competitor?')) return;
    const { error: delErr } = await supabase.from('competitor_accounts').delete().eq('id', id);
    if (delErr) { setLoadError(delErr.message); return; }
    loadCompetitors();
  };

  const COMP_COLORS = ['hsl(var(--chart-1))', 'hsl(var(--chart-2))', 'hsl(var(--chart-3))', 'hsl(var(--chart-4))', 'hsl(var(--chart-5))'];

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Competitor Analytics"
        description="Competitor accounts you track. Their metrics are not available yet."
        actions={canManage && (
          <Button onClick={() => setAddOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" /> Add Competitor
          </Button>
        )}
      />
      <LoadingSwap loading={loading && competitors.length === 0} skeleton={<AnalyticsSkeleton stats={3} />}>
      {() => loadError ? (
        <ErrorState message={loadError} onRetry={loadCompetitors} />
      ) : competitors.length === 0 ? (
        <EmptyState
          icon={Swords}
          title="No competitors tracked yet"
          description="Add competitor accounts to benchmark your performance against them."
          actionLabel={canManage ? 'Add First Competitor' : undefined}
          onAction={canManage ? () => setAddOpen(true) : undefined}
        />
      ) : (
        <div className="space-y-6">
          {/* Competitor cards */}
          <MotionList className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {competitors.map((comp, i) => {
              const pmeta = PLATFORM_META[comp.platform] ?? { label: comp.platform };
              return (
                <Card key={comp.id} className="transition-shadow hover:shadow-card-hover">
                  <CardContent className="p-5">
                    <div className="mb-4 flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-xl flex items-center justify-center font-bold text-white text-base"
                          style={{ backgroundColor: COMP_COLORS[i % COMP_COLORS.length] }}>
                          {(comp.display_name ?? comp.handle)[0].toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">{comp.display_name ?? comp.handle}</p>
                          <p className="truncate text-sm text-muted-foreground">@{comp.handle} · {pmeta.label}</p>
                        </div>
                      </div>
                      {canManage && (
                        <button onClick={() => handleDelete(comp.id)}
                          aria-label="Remove competitor"
                          className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive-soft hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    <div className="rounded-lg bg-secondary p-3 text-center">
                      <p className="text-lg font-bold tabular-nums text-foreground">{comp.followers != null && comp.followers > 0 ? formatMetric(comp.followers) : 'n/a'}</p>
                      <p className="text-xs text-muted-foreground">Followers (entered by you)</p>
                    </div>
                    {comp.notes && <p className="text-sm text-muted-foreground mt-3 italic">&quot;{comp.notes}&quot;</p>}
                  </CardContent>
                </Card>
              );
            })}
          </MotionList>

          <NotAvailableCard title="Engagement, reach, posting frequency and share of voice: not available yet" />
        </div>
      )}
      </LoadingSwap>

      {/* Add Competitor Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><Swords className="w-4 h-4 text-primary" />Add Competitor</DialogTitle></DialogHeader>
          {error && (
            <div className="flex items-center gap-2 rounded-lg bg-destructive-soft p-3 text-sm text-destructive">
              <AlertCircle className="w-4 h-4" />{error}
            </div>
          )}
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Platform</label>
              <Select value={form.platform} onValueChange={(v) => setForm({ ...form, platform: v as Platform })}>
                <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PLATFORMS.map((p) => <SelectItem key={p} value={p}>{PLATFORM_META[p].label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Handle / Username *</label>
              <Input value={form.handle} onChange={(e) => setForm({ ...form, handle: e.target.value })}
                placeholder="@competitor_handle" className="h-10" />
            </div>
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Display Name</label>
              <Input value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })}
                placeholder="Competitor Brand Name" className="h-10" />
            </div>
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Followers (optional, entered by you)</label>
              <Input value={form.followers} onChange={(e) => setForm({ ...form, followers: e.target.value })}
                inputMode="numeric" placeholder="Leave empty if you do not know" className="h-10" />
              <p className="text-xs text-muted-foreground mt-1">This number is not checked or updated automatically.</p>
            </div>
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Notes (optional)</label>
              <Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Key notes about this competitor" className="h-10" />
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1 h-11" onClick={() => setAddOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-11" onClick={handleAdd} pending={adding} disabled={!form.handle.trim()}>
                Add Competitor
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
