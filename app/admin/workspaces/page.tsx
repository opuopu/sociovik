'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { StatCard } from '@/components/ux/stat-card';
import { StatGrid } from '@/components/ux/stat-grid';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { SkeletonList } from '@/components/ux/skeleton';
import { MotionList } from '@/components/ux/motion-list';
import { PlanBadge } from '@/components/ux/plan-badge';
import { useToast } from '@/hooks/use-toast';
import {
  Layers, Search, RefreshCw, Globe, Building, Clock, Trash2
} from 'lucide-react';

interface Workspace {
  id: string;
  name: string;
  owner_id: string;
  website: string | null;
  industry: string | null;
  plan: string;
  created_at: string;
  // null means the count could not be loaded; it must not look like zero.
  member_count?: number | null;
  client_count?: number | null;
}

export default function AdminWorkspacesPage() {
  const { toast } = useToast();
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadWorkspaces = async () => {
    const { data, error } = await supabase
      .from('workspaces')
      .select('*')
      .order('created_at', { ascending: false });

    setLoadError(error ? error.message : null);
    if (!data) { setLoading(false); return; }

    // Enrich with counts
    const enriched = await Promise.all(
      data.map(async (ws: Workspace) => {
        const [membersRes, clientsRes] = await Promise.all([
          supabase.from('workspace_members').select('id', { count: 'exact' }).eq('workspace_id', ws.id),
          supabase.from('clients').select('id', { count: 'exact' }).eq('workspace_id', ws.id),
        ]);
        return { ...ws, member_count: membersRes.error ? null : membersRes.count ?? 0, client_count: clientsRes.error ? null : clientsRes.count ?? 0 };
      })
    );

    setWorkspaces(enriched);
    setLoading(false);
  };

  useEffect(() => { loadWorkspaces(); }, []);

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this workspace? This cannot be undone.')) return;
    // A delete that the access rules block returns no rows and no error.
    const { data, error } = await supabase.from('workspaces').delete().eq('id', id).select('id');
    if (error || !data?.length) {
      toast({
        title: 'Workspace not deleted',
        description: error?.message ?? 'It was already removed, or you are not allowed to delete it.',
        variant: 'destructive',
      });
    } else {
      toast({ title: 'Workspace deleted', variant: 'success' });
    }
    loadWorkspaces();
  };

  const filtered = workspaces.filter((ws) =>
    ws.name.toLowerCase().includes(search.toLowerCase()) ||
    (ws.industry ?? '').toLowerCase().includes(search.toLowerCase())
  );

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="All Workspaces"
        description={loadError ? 'Every workspace on the platform.' : `${workspaces.length} workspaces on the platform.`}
        actions={
          <Button variant="outline" onClick={loadWorkspaces}>
            <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" /> Refresh
          </Button>
        }
      />

      <StatGrid columns={4} className="mb-6">
        <StatCard label="Total Workspaces" value={loadError ? '–' : workspaces.length} tone="primary" icon={Layers} loading={loading} />
        <StatCard label="Free Workspaces" value={loadError ? '–' : workspaces.filter((w) => w.plan === 'free').length} icon={Building} loading={loading} />
        <StatCard label="Essential Workspaces" value={loadError ? '–' : workspaces.filter((w) => w.plan === 'essential').length} tone="info" icon={Building} loading={loading} />
        <StatCard label="Premium+ Workspaces" value={loadError ? '–' : workspaces.filter((w) => ['premium','ultimate'].includes(w.plan)).length} tone="success" icon={Building} loading={loading} />
      </StatGrid>

      <div className="mb-6">
        <div className="relative sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input placeholder="Search workspaces..." aria-label="Search workspaces" value={search} onChange={(e) => setSearch(e.target.value)} className="h-10 pl-9 text-sm" />
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          <LoadingSwap loading={loading} skeleton={<div role="status" aria-label="Loading"><SkeletonList /></div>}>
          {loadError ? (
            <div role="alert"><ErrorState title="Could not load workspaces" message={loadError} onRetry={loadWorkspaces} /></div>
          ) : filtered.length === 0 ? (
            <EmptyState icon={Layers} title="No workspaces found." />
          ) : (
            <MotionList className="divide-y divide-border/70">
              {filtered.map((ws) => (
                <div key={ws.id} className="group flex items-center gap-3 px-4 py-4 transition-colors hover:bg-muted sm:gap-4 sm:px-5">
                  <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
                    {ws.name[0].toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-foreground">{ws.name}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3">
                      {ws.industry && <span className="text-xs text-muted-foreground">{ws.industry}</span>}
                      {ws.website && (
                        <span className="flex min-w-0 items-center gap-1 break-all text-xs text-muted-foreground">
                          <Globe className="h-3 w-3 shrink-0" aria-hidden="true" />{ws.website}
                        </span>
                      )}
                      <span className="text-xs text-muted-foreground sm:hidden">{ws.member_count ?? '–'} members, {ws.client_count ?? '–'} clients</span>
                    </div>
                  </div>
                  <div className="hidden items-center gap-4 text-center sm:flex">
                    <div className="w-16">
                      <p className="text-sm font-bold text-foreground">{ws.member_count ?? '–'}</p>
                      <p className="text-xs text-muted-foreground">Members</p>
                    </div>
                    <div className="w-16">
                      <p className="text-sm font-bold text-foreground">{ws.client_count ?? '–'}</p>
                      <p className="text-xs text-muted-foreground">Clients</p>
                    </div>
                  </div>
                  <div className="sm:w-24"><PlanBadge plan={ws.plan} /></div>
                  <span className="hidden w-28 text-right text-xs text-muted-foreground sm:block">
                    <Clock className="mr-0.5 inline h-3 w-3" aria-hidden="true" />
                    {new Date(ws.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </span>
                  <button
                    onClick={() => handleDelete(ws.id)}
                    aria-label={`Delete workspace ${ws.name}`}
                    className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive-soft hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </MotionList>
          )}
          </LoadingSwap>
        </CardContent>
      </Card>
    </PageContainer>
  );
}
