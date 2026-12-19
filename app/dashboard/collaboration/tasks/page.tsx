'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { loadActiveMembers, notifyMember, MemberOption } from '@/lib/collaboration';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { MotionList } from '@/components/ux/motion-list';
import { SlidingIndicator } from '@/components/ux/sliding-indicator';
import { EmptyState } from '@/components/ux/states';
import { SkeletonGrid } from '@/components/ux/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import {
  ListChecks, Plus, Trash2, Edit3, CheckSquare, Circle,
  Calendar, User, Flag, Clock, Tag, Search,
} from 'lucide-react';

const STATUS_COLS: { id: string; label: string; color: string; bg: string; border: string }[] = [
  { id: 'todo',        label: 'To Do',      color: 'text-muted-foreground', bg: 'bg-secondary',    border: 'border-transparent' },
  { id: 'in_progress', label: 'In Progress',color: 'text-warning',          bg: 'bg-warning-soft', border: 'border-transparent' },
  { id: 'review',      label: 'In Review',  color: 'text-info',             bg: 'bg-info-soft',    border: 'border-transparent' },
  { id: 'done',        label: 'Done',       color: 'text-success',          bg: 'bg-success-soft', border: 'border-transparent' },
];

const PRIORITY_CONFIG: Record<string, { label: string; color: string; dot: string }> = {
  low:    { label: 'Low',    color: 'text-muted-foreground', dot: 'bg-muted-foreground' },
  normal: { label: 'Normal', color: 'text-primary',          dot: 'bg-primary' },
  high:   { label: 'High',   color: 'text-warning',          dot: 'bg-warning' },
  urgent: { label: 'Urgent', color: 'text-destructive',      dot: 'bg-destructive' },
};

export default function TasksPage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const { toast } = useToast();
  const [tasks, setTasks] = useState<any[]>([]);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('kanban');
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [form, setForm] = useState({ title: '', description: '', priority: 'normal', assigned_to: 'none', due_date: '', status: 'todo', tags: '' });

  const load = async () => {
    if (!workspace) return;
    const [taskRes, memberRes] = await Promise.all([
      supabase.from('collab_tasks').select('*').eq('workspace_id', workspace.id).order('created_at', { ascending: false }),
      loadActiveMembers(workspace.id),
    ]);
    const loadError = taskRes.error?.message ?? memberRes.error;
    if (loadError) toast({ title: 'Failed to load tasks', description: loadError, variant: 'destructive' });
    if (!taskRes.error) setTasks(taskRes.data ?? []);
    setMembers(memberRes.members);
    setLoading(false);
  };

  useEffect(() => { load(); }, [workspace]);

  const memberName = (id: string) => members.find(m => m.user_id === id)?.name ?? 'Former member';

  const logActivity = async (action: string, task: { id: string; title?: string }) => {
    if (!workspace || !user) return null;
    const { error } = await supabase.from('collab_activity').insert({ workspace_id: workspace.id, user_id: user.id, action, entity_type: 'task', entity_id: task.id, entity_title: task.title ?? null });
    return error ? `Activity was not recorded: ${error.message}` : null;
  };

  const notifyAssignee = async (task: { title: string; assigned_to: string | null }) => {
    if (!workspace || !task.assigned_to || task.assigned_to === user?.id) return null;
    const error = await notifyMember({
      userId: task.assigned_to,
      workspaceId: workspace.id,
      type: 'task_assigned',
      title: 'Task assigned to you',
      message: `"${task.title}" in ${workspace.name}.`,
      actionUrl: '/dashboard/collaboration/tasks',
    });
    return error ? `The assignee was not notified: ${error}` : null;
  };

  // One toast for the saved change, plus any follow-up step that failed.
  const reportSaved = (title: string, problems: (string | null)[]) => {
    const description = problems.filter(Boolean).join(' ');
    toast({ title, description: description || undefined, variant: description ? 'destructive' : 'success' });
  };

  const handleCreate = async () => {
    if (!workspace || !form.title.trim()) return;
    setSaving(true);
    const { data, error } = await supabase.from('collab_tasks').insert({
      workspace_id: workspace.id,
      title: form.title,
      description: form.description || null,
      priority: form.priority,
      assigned_to: form.assigned_to === 'none' ? null : form.assigned_to,
      due_date: form.due_date || null,
      status: form.status,
      tags: form.tags.split(',').map(t => t.trim()).filter(Boolean),
      created_by: user!.id,
    }).select().single();
    if (error) {
      setSaving(false);
      toast({ title: 'Failed to create task', description: error.message, variant: 'destructive' });
      return;
    }
    setTasks(prev => [data, ...prev]);
    const problems = await Promise.all([logActivity('created', data), notifyAssignee(data)]);
    setSaving(false);
    setCreateOpen(false);
    setForm({ title: '', description: '', priority: 'normal', assigned_to: 'none', due_date: '', status: 'todo', tags: '' });
    reportSaved('Task created', problems);
  };

  const handleStatusChange = async (id: string, newStatus: string) => {
    const completed_at = newStatus === 'done' ? new Date().toISOString() : null;
    const { data, error } = await supabase.from('collab_tasks').update({ status: newStatus, completed_at, updated_at: new Date().toISOString() }).eq('id', id).select().maybeSingle();
    if (error || !data) {
      toast({ title: 'Failed to update task', description: error?.message ?? 'The task no longer exists, or you do not have access to change it.', variant: 'destructive' });
      return;
    }
    setTasks(prev => prev.map(t => t.id === id ? data : t));
    const problem = await logActivity(newStatus === 'done' ? 'completed' : 'updated', data);
    if (problem) reportSaved('Task updated', [problem]);
  };

  const handleAssign = async (id: string, value: string) => {
    const { data, error } = await supabase.from('collab_tasks').update({ assigned_to: value === 'none' ? null : value, updated_at: new Date().toISOString() }).eq('id', id).select().maybeSingle();
    if (error || !data) {
      toast({ title: 'Failed to assign task', description: error?.message ?? 'The task no longer exists, or you do not have access to change it.', variant: 'destructive' });
      return;
    }
    setTasks(prev => prev.map(t => t.id === id ? data : t));
    const problems = await Promise.all([logActivity(data.assigned_to ? 'assigned' : 'updated', data), notifyAssignee(data)]);
    reportSaved(data.assigned_to ? `Assigned to ${memberName(data.assigned_to)}` : 'Assignee removed', problems);
  };

  const handleDelete = async (id: string) => {
    const { data, error } = await supabase.from('collab_tasks').delete().eq('id', id).select('id');
    if (error || !data?.length) {
      toast({ title: 'Failed to delete task', description: error?.message ?? 'The task no longer exists, or you do not have access to delete it.', variant: 'destructive' });
      return;
    }
    setTasks(prev => prev.filter(t => t.id !== id));
    toast({ title: 'Task deleted', variant: 'success' });
  };

  const filtered = tasks.filter(t => {
    if (filterStatus !== 'all' && t.status !== filterStatus) return false;
    if (search && !t.title.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const assigneeSelect = (task: any, className: string) => (
    <Select value={task.assigned_to ?? 'none'} onValueChange={v => handleAssign(task.id, v)}>
      <SelectTrigger aria-label="Assignee" className={className}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="none" className="text-xs">Unassigned</SelectItem>
        {task.assigned_to && !members.some(m => m.user_id === task.assigned_to) && <SelectItem value={task.assigned_to} className="text-xs">{memberName(task.assigned_to)}</SelectItem>}
        {members.map(m => <SelectItem key={m.user_id} value={m.user_id} className="text-xs">{m.name}</SelectItem>)}
      </SelectContent>
    </Select>
  );

  const renderTaskCard = (task: any) => {
    const pc = PRIORITY_CONFIG[task.priority] ?? PRIORITY_CONFIG.normal;
    const isOverdue = task.due_date && new Date(task.due_date) < new Date() && task.status !== 'done';
    return (
      <div key={task.id} className="rounded-xl bg-card p-4 shadow-card">
        <div className="flex items-start justify-between gap-2 mb-2">
          <p className="min-w-0 flex-1 break-words text-sm font-semibold text-foreground">{task.title}</p>
          <button onClick={() => handleDelete(task.id)} aria-label={`Delete task ${task.title}`} className="-mr-1.5 -mt-1.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive-soft transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
        {task.description && <p className="text-sm text-muted-foreground line-clamp-2 mb-2">{task.description}</p>}
        <div className="flex flex-wrap items-center gap-1.5 mt-2">
          <span className={`flex items-center gap-1 text-xs font-medium ${pc.color}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${pc.dot}`} />{pc.label}
          </span>
          {task.due_date && (
            <span className={`flex items-center gap-1 text-xs ${isOverdue ? 'text-destructive font-semibold' : 'text-muted-foreground'}`}>
              <Calendar className="w-3.5 h-3.5" />{new Date(task.due_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
            </span>
          )}
          {task.tags?.slice(0, 2).map((tag: string) => (
            <span key={tag} className="text-xs bg-secondary text-muted-foreground px-1.5 py-0.5 rounded">{tag}</span>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-1">
          {assigneeSelect(task, 'h-10 min-w-0 text-xs px-3 py-0')}
          <Select value={task.status} onValueChange={v => handleStatusChange(task.id, v)}>
            <SelectTrigger aria-label="Status" className="h-10 min-w-0 text-xs px-3 py-0"><SelectValue /></SelectTrigger>
            <SelectContent>{STATUS_COLS.map(s => <SelectItem key={s.id} value={s.id} className="text-xs">{s.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
    );
  };

  return (
    <PageContainer className="space-y-6 animate-fade-up">
      <PageHeader
        className="!mb-0"
        title="Tasks"
        icon={ListChecks}
        description={`${tasks.length} tasks · ${tasks.filter(t => t.status === 'done').length} completed`}
        actions={
          <>
            <div className="group/slide relative isolate flex rounded-lg bg-secondary p-1" role="group" aria-label="View">
              {(['kanban','list'] as const).map(v => (
                <button key={v} onClick={() => setViewMode(v)} aria-pressed={viewMode === v}
                  className={`min-h-10 rounded-md px-4 text-sm font-semibold capitalize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${viewMode === v ? 'bg-background text-foreground shadow-sm group-data-[slide=ready]/slide:bg-transparent group-data-[slide=ready]/slide:shadow-none' : 'text-muted-foreground hover:text-foreground'}`}>{v}</button>
              ))}
              <SlidingIndicator className="rounded-md bg-background shadow-sm" />
            </div>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4 mr-1.5" />New Task
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap gap-3">
        <div className="relative max-w-xs flex-1 min-w-[180px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search tasks…" aria-label="Search tasks" className="pl-9 h-10 text-sm" />
        </div>
        <Select value={filterStatus} onValueChange={setFilterStatus}>
          <SelectTrigger aria-label="Filter by status" className="h-10 w-40 text-sm"><SelectValue placeholder="All statuses" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {STATUS_COLS.map(s => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <LoadingSwap loading={loading} skeleton={<div role="status" aria-label="Loading tasks"><SkeletonGrid /></div>}>
      {viewMode === 'kanban' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
          {STATUS_COLS.map(col => {
            const colTasks = filtered.filter(t => t.status === col.id);
            return (
              <div key={col.id} className="bg-secondary rounded-xl p-3">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <span className={`text-sm font-semibold ${col.color}`}>{col.label}</span>
                    <span className="text-xs bg-background border border-border text-muted-foreground rounded-full px-2 font-semibold">{colTasks.length}</span>
                  </div>
                  <button onClick={() => { setForm(f => ({ ...f, status: col.id })); setCreateOpen(true); }}
                    aria-label={`Add task to ${col.label}`}
                    className="flex h-10 w-10 items-center justify-center hover:bg-background rounded-lg text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
                {colTasks.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">Empty</p>}
                <MotionList className="space-y-2">{colTasks.map(renderTaskCard)}</MotionList>
              </div>
            );
          })}
        </div>
      ) : (
        <>
        {filtered.length === 0 && <EmptyState icon={ListChecks} title="No tasks yet" />}
        <MotionList className="space-y-3">
          {filtered.map(task => {
            const sc = STATUS_COLS.find(s => s.id === task.status) ?? STATUS_COLS[0];
            const pc = PRIORITY_CONFIG[task.priority] ?? PRIORITY_CONFIG.normal;
            const isOverdue = task.due_date && new Date(task.due_date) < new Date() && task.status !== 'done';
            return (
              <div key={task.id} className="flex flex-wrap sm:flex-nowrap items-center gap-3 p-4 bg-card border border-border/70 rounded-xl shadow-card">
                <div className="order-1 min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold text-foreground">{task.title}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className={`flex items-center gap-1.5 text-xs font-medium ${pc.color}`}><span className={`h-1.5 w-1.5 rounded-full ${pc.dot}`} />{pc.label}</span>
                    {task.due_date && <span className={`text-xs flex items-center gap-1 ${isOverdue ? 'text-destructive' : 'text-muted-foreground'}`}><Calendar className="w-3.5 h-3.5" />{new Date(task.due_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>}
                    {task.tags?.slice(0, 2).map((tag: string) => <span key={tag} className="text-xs bg-secondary text-muted-foreground px-1.5 py-0.5 rounded">{tag}</span>)}
                  </div>
                </div>
                {assigneeSelect(task, 'order-3 h-10 min-w-0 flex-1 basis-[40%] text-xs sm:order-2 sm:w-40 sm:flex-none')}
                <Select value={task.status} onValueChange={v => handleStatusChange(task.id, v)}>
                  <SelectTrigger aria-label="Status" className={`order-3 h-10 min-w-0 flex-1 basis-[40%] text-xs font-semibold sm:w-32 sm:flex-none ${sc.bg} ${sc.color} ${sc.border}`}><SelectValue /></SelectTrigger>
                  <SelectContent>{STATUS_COLS.map(s => <SelectItem key={s.id} value={s.id} className="text-xs">{s.label}</SelectItem>)}</SelectContent>
                </Select>
                <button onClick={() => handleDelete(task.id)} aria-label={`Delete task ${task.title}`} className="order-2 flex h-10 w-10 shrink-0 items-center justify-center text-muted-foreground sm:order-4 hover:text-destructive hover:bg-destructive-soft rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </MotionList>
        </>
      )}
      </LoadingSwap>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader><DialogTitle>New Task</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div><label htmlFor="task-title" className="text-sm font-semibold text-foreground mb-1.5 block">Title *</label>
              <Input id="task-title" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="Task title" className="h-10" /></div>
            <div><label htmlFor="task-description" className="text-sm font-semibold text-foreground mb-1.5 block">Description</label>
              <Textarea id="task-description" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="Optional description…" className="resize-none min-h-[72px]" /></div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><label htmlFor="task-priority" className="text-sm font-semibold text-foreground mb-1.5 block">Priority</label>
                <Select value={form.priority} onValueChange={v => setForm({ ...form, priority: v })}>
                  <SelectTrigger id="task-priority" className="h-10 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(PRIORITY_CONFIG).map(([v, c]) => <SelectItem key={v} value={v}>{c.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div><label htmlFor="task-status" className="text-sm font-semibold text-foreground mb-1.5 block">Status</label>
                <Select value={form.status} onValueChange={v => setForm({ ...form, status: v })}>
                  <SelectTrigger id="task-status" className="h-10 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>{STATUS_COLS.map(s => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div><label htmlFor="task-assignee" className="text-sm font-semibold text-foreground mb-1.5 block">Assignee</label>
              <Select value={form.assigned_to} onValueChange={v => setForm({ ...form, assigned_to: v })}>
                <SelectTrigger id="task-assignee" className="h-10 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Unassigned</SelectItem>
                  {members.map(m => <SelectItem key={m.user_id} value={m.user_id}>{m.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div><label htmlFor="task-due-date" className="text-sm font-semibold text-foreground mb-1.5 block">Due Date</label>
              <Input id="task-due-date" type="date" value={form.due_date} onChange={e => setForm({ ...form, due_date: e.target.value })} className="h-10" /></div>
            <div><label htmlFor="task-tags" className="text-sm font-semibold text-foreground mb-1.5 block">Tags</label>
              <Input id="task-tags" value={form.tags} onChange={e => setForm({ ...form, tags: e.target.value })} placeholder="design, urgent, client-a" className="h-10 text-sm" /></div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1 h-10" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-10" pending={saving} onClick={handleCreate} disabled={saving || !form.title.trim()}>
                Create Task
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
