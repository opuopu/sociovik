'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { APPROVAL_COLUMNS, loadActiveMembers, loadProfileNames } from '@/lib/collaboration';
import { useToast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { StatCard, type StatCardTone } from '@/components/ux/stat-card';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { EmptyState } from '@/components/ux/states';
import { SkeletonList } from '@/components/ux/skeleton';
import { Card } from '@/components/ui/card';
import {
  Activity, ListChecks, CheckSquare, MessageSquare, Clock,
  User, FileText, ArrowRight, Plus, TrendingUp, Link as LinkIcon,
} from 'lucide-react';

const ACTION_CONFIG: Record<string, { color: string; bg: string; icon: any }> = {
  commented:        { color: 'text-info',        bg: 'bg-info-soft',        icon: MessageSquare },
  approved:         { color: 'text-success',     bg: 'bg-success-soft',     icon: CheckSquare },
  rejected:         { color: 'text-destructive', bg: 'bg-destructive-soft', icon: CheckSquare },
  changes_requested:{ color: 'text-warning',     bg: 'bg-warning-soft',     icon: CheckSquare },
  assigned:         { color: 'text-accent-foreground', bg: 'bg-accent',     icon: User },
  created:          { color: 'text-muted-foreground',  bg: 'bg-secondary',  icon: Plus },
  updated:          { color: 'text-muted-foreground',  bg: 'bg-secondary',  icon: FileText },
  completed:        { color: 'text-success',     bg: 'bg-success-soft',     icon: CheckSquare },
};

const OPEN_STATUSES = ['todo', 'in_progress', 'review'];

// null means the count could not be loaded.
type Counts = Record<'open' | 'inProgress' | 'approvals' | 'clientReviews' | 'today', number | null>;

export default function CollaborationPage() {
  const { user, profile } = useAuth();
  const { toast } = useToast();
  const { workspace } = useWorkspace();
  const [activity, setActivity] = useState<any[]>([]);
  const [tasks, setTasks] = useState<any[]>([]);
  const [approvals, setApprovals] = useState<any[]>([]);
  const [counts, setCounts] = useState<Counts>({ open: null, inProgress: null, approvals: null, clientReviews: null, today: null });
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      if (!workspace) return;
      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      const countRows = (table: string) => supabase.from(table).select('id', { count: 'exact', head: true }).eq('workspace_id', workspace.id);
      const [actRes, taskRes, apprRes, memberRes, openRes, progressRes, workflowRes, reviewRes, todayRes] = await Promise.all([
        supabase.from('collab_activity').select('*').eq('workspace_id', workspace.id).order('created_at', { ascending: false }).limit(10),
        supabase.from('collab_tasks').select('*').eq('workspace_id', workspace.id).in('status', OPEN_STATUSES).order('created_at', { ascending: false }).limit(5),
        supabase.from('collab_approvals').select(APPROVAL_COLUMNS).eq('workspace_id', workspace.id).eq('status', 'pending').order('created_at', { ascending: false }).limit(5),
        loadActiveMembers(workspace.id),
        countRows('collab_tasks').in('status', OPEN_STATUSES),
        countRows('collab_tasks').eq('status', 'in_progress'),
        countRows('approval_workflows').eq('status', 'pending_review'),
        countRows('collab_approvals').eq('status', 'pending'),
        countRows('collab_activity').gte('created_at', startOfToday.toISOString()),
      ]);

      // People who left the workspace can still appear in the feed.
      const nameMap: Record<string, string> = {};
      memberRes.members.forEach(m => { nameMap[m.user_id] = m.name; });
      const missing = Array.from(new Set((actRes.data ?? []).map(a => a.user_id).filter(id => id && !nameMap[id])));
      const former = await loadProfileNames(missing);

      const queries = [actRes, taskRes, apprRes, openRes, progressRes, workflowRes, reviewRes, todayRes];
      // Count requests have no response body, so their error message can be empty.
      const failed = queries.find(r => r.error);
      const loadError = failed ? failed.error?.message || 'Some figures could not be loaded.' : memberRes.error ?? former.error;
      if (loadError) toast({ title: 'Failed to load collaboration data', description: loadError, variant: 'destructive' });

      setActivity(actRes.data ?? []);
      setTasks(taskRes.data ?? []);
      setApprovals(apprRes.data ?? []);
      setCounts({
        open: openRes.error ? null : openRes.count,
        inProgress: progressRes.error ? null : progressRes.count,
        approvals: workflowRes.error ? null : workflowRes.count,
        clientReviews: reviewRes.error ? null : reviewRes.count,
        today: todayRes.error ? null : todayRes.count,
      });
      setNames({ ...nameMap, ...former.names });
      setLoading(false);
    };
    load();
  }, [workspace]);

  const timeAgo = (dt: string) => {
    const diff = Date.now() - new Date(dt).getTime();
    if (diff < 60000) return 'just now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
    return `${Math.floor(diff / 86400000)}d ago`;
  };

  const actorName = (id: string | null) => {
    if (!id) return 'Someone';
    if (id === user?.id) return profile?.full_name || names[id] || 'You';
    return names[id] ?? 'Former member';
  };

  return (
    <PageContainer className="space-y-8 animate-fade-up">
      <PageHeader
        className="!mb-0"
        title="Collaboration"
        icon={Activity}
        description={`${workspace?.name ?? ''} · Team activity feed`}
        actions={
          <>
            <Button variant="outline" size="sm" asChild>
              <Link href="/dashboard/collaboration/tasks"><ListChecks className="w-4 h-4 mr-1.5" />Tasks</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/dashboard/collaboration/approvals"><LinkIcon className="w-4 h-4 mr-1.5" />Client review links</Link>
            </Button>
            <Button asChild>
              <Link href="/dashboard/approvals"><CheckSquare className="w-4 h-4 mr-1.5" />Approvals</Link>
            </Button>
          </>
        }
      />

      {/* Summary cards */}
      <div className="stagger grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4 [&>*:last-child]:col-span-2 lg:[&>*:last-child]:col-span-1">
        {([
          { label: 'Open Tasks',       value: counts.open,       icon: ListChecks,  tone: 'primary', href: '/dashboard/collaboration/tasks' },
          { label: 'In Progress',      value: counts.inProgress, icon: TrendingUp,  tone: 'warning', href: '/dashboard/collaboration/tasks' },
          { label: 'Pending Approvals',value: counts.approvals,      icon: CheckSquare, tone: 'info', href: '/dashboard/approvals' },
          { label: 'Client Reviews',   value: counts.clientReviews,  icon: LinkIcon,    tone: 'default', href: '/dashboard/collaboration/approvals' },
          { label: 'Activity Today',   value: counts.today, icon: Activity, tone: 'success', href: '/dashboard/collaboration/activity' },
        ] as { label: string; value: number | null; icon: any; tone: StatCardTone; href: string }[]).map(c => (
          <StatCard key={c.label} label={c.label} value={c.value ?? '–'} icon={c.icon} tone={c.tone} href={c.href} loading={loading} className="h-full" />
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Pending client reviews */}
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-border/70">
            <h2 className="text-lg font-semibold text-foreground">Pending Client Reviews</h2>
            <Link href="/dashboard/collaboration/approvals" className="shrink-0 text-sm text-primary font-medium flex items-center gap-1 min-h-10 hover:underline">View all <ArrowRight className="w-4 h-4" /></Link>
          </div>
          <LoadingSwap loading={loading} skeleton={<div role="status" aria-label="Loading"><SkeletonList count={3} /></div>}>
          {approvals.length === 0 ? (
            <EmptyState icon={CheckSquare} title="No pending client reviews" className="py-10" />
          ) : (
            <div className="divide-y divide-border/70">
              {approvals.map(a => (
                <div key={a.id} className="flex items-center gap-3 px-5 py-3.5">
                  <div className="w-9 h-9 bg-info-soft rounded-lg flex items-center justify-center"><CheckSquare className="w-4 h-4 text-info" /></div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{a.entity_title ?? a.entity_id}</p>
                    <p className="text-xs text-muted-foreground">{a.entity_type} · {timeAgo(a.created_at)}</p>
                  </div>
                  <Badge variant="warning">Pending</Badge>
                </div>
              ))}
            </div>
          )}
          </LoadingSwap>
        </Card>

        {/* Open Tasks */}
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-border/70">
            <h2 className="text-lg font-semibold text-foreground">Open Tasks</h2>
            <Link href="/dashboard/collaboration/tasks" className="shrink-0 text-sm text-primary font-medium flex items-center gap-1 min-h-10 hover:underline">View all <ArrowRight className="w-4 h-4" /></Link>
          </div>
          <LoadingSwap loading={loading} skeleton={<div role="status" aria-label="Loading"><SkeletonList count={3} /></div>}>
          {tasks.length === 0 ? (
            <EmptyState icon={ListChecks} title="No open tasks" className="py-10" />
          ) : (
            <div className="divide-y divide-border/70">
              {tasks.map(t => (
                <div key={t.id} className="flex items-center gap-3 px-5 py-3.5">
                  <div className={`w-2 h-2 rounded-full flex-shrink-0 ${t.priority === 'urgent' ? 'bg-destructive' : t.priority === 'high' ? 'bg-warning' : 'bg-primary'}`} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{t.title}</p>
                    <p className="text-xs text-muted-foreground">{t.due_date ? `Due ${new Date(t.due_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : 'No due date'}</p>
                  </div>
                  <Badge variant={t.status === 'in_progress' ? 'warning' : 'neutral'} className="capitalize">{t.status.replace('_', ' ')}</Badge>
                </div>
              ))}
            </div>
          )}
          </LoadingSwap>
        </Card>
      </div>

      {/* Activity Feed */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-border/70">
          <h2 className="text-lg font-semibold text-foreground">Workspace Activity</h2>
          <Link href="/dashboard/collaboration/activity" className="shrink-0 text-sm text-primary font-medium flex items-center gap-1 min-h-10 hover:underline">Full log <ArrowRight className="w-4 h-4" /></Link>
        </div>
        <LoadingSwap loading={loading} skeleton={<div role="status" aria-label="Loading"><SkeletonList count={5} /></div>}>
        {activity.length === 0 ? (
          <EmptyState icon={Activity} title="No activity yet" className="py-10" />
        ) : (
          <div className="divide-y divide-border/70">
            {activity.map(a => {
              const cfg = ACTION_CONFIG[a.action] ?? ACTION_CONFIG.updated;
              const AIcon = cfg.icon;
              return (
                <div key={a.id} className="flex items-center gap-3 px-5 py-3.5">
                  <div className={`w-9 h-9 ${cfg.bg} rounded-lg flex items-center justify-center flex-shrink-0`}>
                    <AIcon className={`w-4 h-4 ${cfg.color}`} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="break-words text-sm text-foreground">
                      <span className="font-semibold">{actorName(a.user_id)}</span> {a.action.replace('_', ' ')} <span className="font-medium">{a.entity_title ?? a.entity_id ?? a.entity_type}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">{timeAgo(a.created_at)}</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        </LoadingSwap>
      </Card>
    </PageContainer>
  );
}
