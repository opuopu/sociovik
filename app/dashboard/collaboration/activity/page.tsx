'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { toCsv } from '@/lib/real-analytics';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { EmptyState } from '@/components/ux/states';
import { SkeletonList } from '@/components/ux/skeleton';
import { Activity, Search, Filter, RefreshCw, MessageSquare, CheckSquare, Plus, FileText, User, Download } from 'lucide-react';

const ACTION_CONFIG: Record<string, { label: string; color: string; bg: string; icon: any }> = {
  commented:         { label: 'Commented',          color: 'text-info',        bg: 'bg-info-soft',        icon: MessageSquare },
  approved:          { label: 'Approved',           color: 'text-success',     bg: 'bg-success-soft',     icon: CheckSquare },
  rejected:          { label: 'Rejected',           color: 'text-destructive', bg: 'bg-destructive-soft', icon: CheckSquare },
  changes_requested: { label: 'Changes Requested',  color: 'text-warning',     bg: 'bg-warning-soft',     icon: MessageSquare },
  assigned:          { label: 'Assigned',           color: 'text-accent-foreground', bg: 'bg-accent',     icon: User },
  created:           { label: 'Created',            color: 'text-muted-foreground',  bg: 'bg-secondary',  icon: Plus },
  updated:           { label: 'Updated',            color: 'text-muted-foreground',  bg: 'bg-secondary',  icon: FileText },
  completed:         { label: 'Completed',          color: 'text-success',     bg: 'bg-success-soft',     icon: CheckSquare },
  deleted:           { label: 'Deleted',            color: 'text-destructive', bg: 'bg-destructive-soft', icon: FileText },
};

export default function ActivityLogPage() {
  const { workspace } = useWorkspace();
  const [activity, setActivity] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterAction, setFilterAction] = useState('all');
  const [filterEntity, setFilterEntity] = useState('all');
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const PAGE = 30;

  const load = async (reset = false) => {
    if (!workspace) return;
    if (reset) setLoading(true);
    const from = reset ? 0 : page * PAGE;
    const { data, error, count } = await supabase.from('collab_activity').select('*', { count: 'exact' }).eq('workspace_id', workspace.id).order('created_at', { ascending: false }).range(from, from + PAGE - 1);
    setLoadError(error ? error.message : null);
    if (count !== null) setTotal(count);
    if (reset) setActivity(data ?? []);
    else setActivity(prev => [...prev, ...(data ?? [])]);
    setPage(reset ? 1 : page + 1);
    setLoading(false);
  };

  useEffect(() => { load(true); }, [workspace]);

  const handleExport = () => {
    const csv = toCsv([
      ['action', 'entity_type', 'entity_title', 'created_at'],
      ...filtered.map(a => [a.action, a.entity_type, a.entity_title, a.created_at]),
    ]);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'activity-log.csv'; a.click();
    URL.revokeObjectURL(url);
  };

  const filtered = activity.filter(a => {
    if (filterAction !== 'all' && a.action !== filterAction) return false;
    if (filterEntity !== 'all' && a.entity_type !== filterEntity) return false;
    if (search && !(a.entity_title ?? '').toLowerCase().includes(search.toLowerCase()) && !(a.action ?? '').toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const grouped = filtered.reduce((acc, a) => {
    const date = new Date(a.created_at).toDateString();
    if (!acc[date]) acc[date] = [];
    acc[date].push(a);
    return acc;
  }, {} as Record<string, any[]>);

  return (
    <PageContainer size="narrow" className="space-y-6 animate-fade-up">
      <PageHeader
        className="!mb-0"
        title="Audit Log"
        icon={Activity}
        description={`${total ?? activity.length} events recorded${activity.length < (total ?? 0) ? ` · ${activity.length} loaded` : ''}`}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={handleExport}>
              <Download className="w-4 h-4 mr-1.5" />Export CSV
            </Button>
            <Button variant="outline" size="sm" onClick={() => load(true)}>
              <RefreshCw className="w-4 h-4 mr-1.5" />Refresh
            </Button>
          </>
        }
      />

      {loadError && <p className="rounded-xl bg-destructive-soft p-4 text-sm font-medium text-destructive" role="alert">Could not load activity: {loadError}</p>}

      <div className="flex gap-3 flex-wrap">
        <div className="relative w-full sm:w-auto sm:flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search activity…" aria-label="Search activity" className="pl-9 h-10 text-sm" />
        </div>
        <Select value={filterAction} onValueChange={setFilterAction}>
          <SelectTrigger aria-label="Filter by action" className="h-10 min-w-0 flex-1 sm:w-40 sm:flex-none text-sm"><SelectValue placeholder="All actions" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All actions</SelectItem>
            {Object.entries(ACTION_CONFIG).map(([v, c]) => <SelectItem key={v} value={v}>{c.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filterEntity} onValueChange={setFilterEntity}>
          <SelectTrigger aria-label="Filter by type" className="h-10 min-w-0 flex-1 sm:w-40 sm:flex-none text-sm"><SelectValue placeholder="All types" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            {['post','draft','task','approval','campaign','asset','comment'].map(t => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <LoadingSwap loading={loading} skeleton={<div role="status" aria-label="Loading activity" className="rounded-xl border border-border/70 bg-card shadow-card"><SkeletonList count={8} /></div>}>
      {filtered.length === 0 ? (
        <EmptyState icon={Activity} title="No activity recorded yet" description="Actions across the workspace will appear here" />
      ) : (
        <div className="space-y-6">
          {(Object.entries(grouped) as [string, any[]][]).map(([dateStr, events]) => (
            <div key={dateStr}>
              <h2 className="text-sm font-semibold text-muted-foreground mb-2">
                {dateStr === new Date().toDateString() ? 'Today' : dateStr === new Date(Date.now() - 86400000).toDateString() ? 'Yesterday' : dateStr}
              </h2>
              <div className="bg-card border border-border/70 rounded-xl shadow-card overflow-hidden divide-y divide-border/70">
                {events.map((a: any) => {
                  const cfg = ACTION_CONFIG[a.action] ?? ACTION_CONFIG.updated;
                  const AIcon = cfg.icon;
                  return (
                    <div key={a.id} className="flex items-center gap-3 px-4 py-3.5 sm:px-5 hover:bg-muted transition-colors">
                      <div className={`w-9 h-9 ${cfg.bg} rounded-lg flex items-center justify-center flex-shrink-0`}>
                        <AIcon className={`w-4 h-4 ${cfg.color}`} aria-hidden="true" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="break-words text-sm text-foreground">
                          <span className={`font-semibold ${cfg.color}`}>{cfg.label}</span>
                          {a.entity_title && <> — <span className="font-medium text-foreground">{a.entity_title}</span></>}
                          {a.entity_type && <span className="text-muted-foreground capitalize"> ({a.entity_type})</span>}
                        </p>
                      </div>
                      <span className="text-xs text-muted-foreground flex-shrink-0">
                        {new Date(a.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          {activity.length < (total ?? 0) && (
            <Button variant="outline" className="w-full" onClick={() => load(false)}>Load More</Button>
          )}
        </div>
      )}
      </LoadingSwap>
    </PageContainer>
  );
}
