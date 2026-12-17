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
import {
  Activity, ListChecks, CheckSquare, MessageSquare, Clock,
  User, FileText, ArrowRight, Plus, TrendingUp, Link as LinkIcon,
} from 'lucide-react';

const ACTION_CONFIG: Record<string, { color: string; bg: string; icon: any }> = {
  commented:        { color: 'text-blue-700',  bg: 'bg-blue-100',   icon: MessageSquare },
  approved:         { color: 'text-green-700', bg: 'bg-green-100',  icon: CheckSquare },
  rejected:         { color: 'text-red-700',   bg: 'bg-red-100',    icon: CheckSquare },
  changes_requested:{ color: 'text-amber-700', bg: 'bg-amber-100',  icon: CheckSquare },
  assigned:         { color: 'text-purple-700',bg: 'bg-purple-100', icon: User },
  created:          { color: 'text-gray-700',  bg: 'bg-gray-100',   icon: Plus },
  updated:          { color: 'text-gray-700',  bg: 'bg-gray-100',   icon: FileText },
  completed:        { color: 'text-green-700', bg: 'bg-green-100',  icon: CheckSquare },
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
    <div className="p-6 lg:p-8 max-w-6xl space-y-7 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
            <Activity className="w-5 h-5 text-blue-600" />Collaboration
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">{workspace?.name} · Team activity feed</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="h-9 border-gray-200" asChild>
            <Link href="/dashboard/collaboration/tasks"><ListChecks className="w-4 h-4 mr-1.5" />Tasks</Link>
          </Button>
          <Button variant="outline" size="sm" className="h-9 border-gray-200" asChild>
            <Link href="/dashboard/collaboration/approvals"><LinkIcon className="w-4 h-4 mr-1.5" />Client review links</Link>
          </Button>
          <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white" asChild>
            <Link href="/dashboard/approvals"><CheckSquare className="w-4 h-4 mr-1.5" />Approvals</Link>
          </Button>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { label: 'Open Tasks',       value: counts.open,       icon: ListChecks,  color: 'text-blue-600',   bg: 'bg-blue-50',   href: '/dashboard/collaboration/tasks' },
          { label: 'In Progress',      value: counts.inProgress, icon: TrendingUp,  color: 'text-amber-600',  bg: 'bg-amber-50',  href: '/dashboard/collaboration/tasks' },
          { label: 'Pending Approvals',value: counts.approvals,      icon: CheckSquare, color: 'text-purple-600', bg: 'bg-purple-50', href: '/dashboard/approvals' },
          { label: 'Client Reviews',   value: counts.clientReviews,  icon: LinkIcon,    color: 'text-indigo-600', bg: 'bg-indigo-50', href: '/dashboard/collaboration/approvals' },
          { label: 'Activity Today',   value: counts.today, icon: Activity, color: 'text-green-600', bg: 'bg-green-50', href: '/dashboard/collaboration/activity' },
        ].map(c => (
          <Link key={c.label} href={c.href} className={`${c.bg} rounded-xl p-4 hover:shadow-sm transition-all`}>
            <c.icon className={`w-5 h-5 ${c.color} mb-1.5`} />
            <p className={`text-2xl font-bold ${c.color}`}>{c.value ?? '–'}</p>
            <p className="text-xs text-gray-500 mt-0.5">{c.label}</p>
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Pending client reviews */}
        <div className="bg-white border border-gray-100 rounded-2xl overflow-hidden">
          <div className="flex items-center justify-between p-4 border-b border-gray-50">
            <h3 className="text-sm font-semibold text-gray-900">Pending Client Reviews</h3>
            <Link href="/dashboard/collaboration/approvals" className="text-xs text-blue-600 flex items-center gap-1 hover:underline">View all <ArrowRight className="w-3 h-3" /></Link>
          </div>
          {loading ? (
            <div className="flex justify-center py-8"><div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
          ) : approvals.length === 0 ? (
            <div className="text-center py-8"><CheckSquare className="w-10 h-10 text-gray-200 mx-auto mb-2" /><p className="text-xs text-gray-400">No pending client reviews</p></div>
          ) : (
            <div className="divide-y divide-gray-50">
              {approvals.map(a => (
                <div key={a.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="w-8 h-8 bg-purple-50 rounded-lg flex items-center justify-center"><CheckSquare className="w-4 h-4 text-purple-600" /></div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{a.entity_title ?? a.entity_id}</p>
                    <p className="text-xs text-gray-400">{a.entity_type} · {timeAgo(a.created_at)}</p>
                  </div>
                  <Badge className="text-[10px] bg-amber-50 text-amber-700 border-0">Pending</Badge>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Open Tasks */}
        <div className="bg-white border border-gray-100 rounded-2xl overflow-hidden">
          <div className="flex items-center justify-between p-4 border-b border-gray-50">
            <h3 className="text-sm font-semibold text-gray-900">Open Tasks</h3>
            <Link href="/dashboard/collaboration/tasks" className="text-xs text-blue-600 flex items-center gap-1 hover:underline">View all <ArrowRight className="w-3 h-3" /></Link>
          </div>
          {loading ? (
            <div className="flex justify-center py-8"><div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
          ) : tasks.length === 0 ? (
            <div className="text-center py-8"><ListChecks className="w-10 h-10 text-gray-200 mx-auto mb-2" /><p className="text-xs text-gray-400">No open tasks</p></div>
          ) : (
            <div className="divide-y divide-gray-50">
              {tasks.map(t => (
                <div key={t.id} className="flex items-center gap-3 px-4 py-3">
                  <div className={`w-2 h-2 rounded-full flex-shrink-0 ${t.priority === 'urgent' ? 'bg-red-400' : t.priority === 'high' ? 'bg-orange-400' : 'bg-blue-400'}`} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{t.title}</p>
                    <p className="text-xs text-gray-400">{t.due_date ? `Due ${new Date(t.due_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : 'No due date'}</p>
                  </div>
                  <Badge className={`text-[10px] border capitalize ${t.status === 'in_progress' ? 'bg-amber-50 text-amber-700 border-amber-100' : 'bg-gray-100 text-gray-500 border-gray-200'}`}>{t.status.replace('_', ' ')}</Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Activity Feed */}
      <div className="bg-white border border-gray-100 rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between p-4 border-b border-gray-50">
          <h3 className="text-sm font-semibold text-gray-900">Workspace Activity</h3>
          <Link href="/dashboard/collaboration/activity" className="text-xs text-blue-600 flex items-center gap-1 hover:underline">Full log <ArrowRight className="w-3 h-3" /></Link>
        </div>
        {loading ? (
          <div className="flex justify-center py-8"><div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
        ) : activity.length === 0 ? (
          <div className="text-center py-10">
            <Activity className="w-10 h-10 text-gray-200 mx-auto mb-2" />
            <p className="text-xs text-gray-400">No activity yet</p>
          </div>
        ) : (
          <div className="divide-y divide-gray-50">
            {activity.map(a => {
              const cfg = ACTION_CONFIG[a.action] ?? ACTION_CONFIG.updated;
              const AIcon = cfg.icon;
              return (
                <div key={a.id} className="flex items-center gap-3 px-4 py-3">
                  <div className={`w-7 h-7 ${cfg.bg} rounded-lg flex items-center justify-center flex-shrink-0`}>
                    <AIcon className={`w-3.5 h-3.5 ${cfg.color}`} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-gray-800">
                      <span className="font-semibold">{actorName(a.user_id)}</span> {a.action.replace('_', ' ')} <span className="font-medium">{a.entity_title ?? a.entity_id ?? a.entity_type}</span>
                    </p>
                    <p className="text-[10px] text-gray-400">{timeAgo(a.created_at)}</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
