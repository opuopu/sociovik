'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { loadActiveMembers, notifyMember, MemberOption } from '@/lib/collaboration';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import {
  ListChecks, Plus, Trash2, Edit3, CheckSquare, Circle,
  Calendar, User, RefreshCw, Flag, Clock, Tag, Search,
} from 'lucide-react';

const STATUS_COLS: { id: string; label: string; color: string; bg: string; border: string }[] = [
  { id: 'todo',        label: 'To Do',      color: 'text-gray-700',  bg: 'bg-gray-50',    border: 'border-gray-200' },
  { id: 'in_progress', label: 'In Progress',color: 'text-amber-700', bg: 'bg-amber-50',   border: 'border-amber-200' },
  { id: 'review',      label: 'In Review',  color: 'text-blue-700',  bg: 'bg-blue-50',    border: 'border-blue-200' },
  { id: 'done',        label: 'Done',       color: 'text-green-700', bg: 'bg-green-50',   border: 'border-green-200' },
];

const PRIORITY_CONFIG: Record<string, { label: string; color: string; dot: string }> = {
  low:    { label: 'Low',    color: 'text-gray-500',  dot: 'bg-gray-400' },
  normal: { label: 'Normal', color: 'text-blue-500',  dot: 'bg-blue-400' },
  high:   { label: 'High',   color: 'text-orange-500',dot: 'bg-orange-400' },
  urgent: { label: 'Urgent', color: 'text-red-500',   dot: 'bg-red-400' },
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
    toast({ title, description: description || undefined, variant: description ? 'destructive' : 'default' });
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
    toast({ title: 'Task deleted' });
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

  const TaskCard = ({ task }: { task: any }) => {
    const pc = PRIORITY_CONFIG[task.priority] ?? PRIORITY_CONFIG.normal;
    const isOverdue = task.due_date && new Date(task.due_date) < new Date() && task.status !== 'done';
    return (
      <div className="bg-white border border-gray-100 rounded-xl p-3 hover:shadow-sm transition-all group">
        <div className="flex items-start justify-between gap-2 mb-2">
          <p className="text-sm font-medium text-gray-900 flex-1">{task.title}</p>
          <button onClick={() => handleDelete(task.id)} className="opacity-0 group-hover:opacity-100 p-1 text-gray-300 hover:text-red-500 rounded transition-all">
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
        {task.description && <p className="text-xs text-gray-500 line-clamp-2 mb-2">{task.description}</p>}
        <div className="flex flex-wrap items-center gap-1.5 mt-2">
          <span className={`flex items-center gap-1 text-[10px] font-medium ${pc.color}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${pc.dot}`} />{pc.label}
          </span>
          {task.due_date && (
            <span className={`flex items-center gap-1 text-[10px] ${isOverdue ? 'text-red-500 font-semibold' : 'text-gray-400'}`}>
              <Calendar className="w-3 h-3" />{new Date(task.due_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
            </span>
          )}
          {task.tags?.slice(0, 2).map((tag: string) => (
            <span key={tag} className="text-[10px] bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded">{tag}</span>
          ))}
        </div>
        <div className="mt-2 pt-2 border-t border-gray-50 space-y-1.5">
          {assigneeSelect(task, 'h-6 text-[11px] border-gray-200 px-2 py-0')}
          <Select value={task.status} onValueChange={v => handleStatusChange(task.id, v)}>
            <SelectTrigger className="h-6 text-[11px] border-gray-200 px-2 py-0"><SelectValue /></SelectTrigger>
            <SelectContent>{STATUS_COLS.map(s => <SelectItem key={s.id} value={s.id} className="text-xs">{s.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
    );
  };

  return (
    <div className="p-6 lg:p-8 max-w-7xl space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Tasks</h1>
          <p className="text-xs text-gray-500 mt-0.5">{tasks.length} tasks · {tasks.filter(t => t.status === 'done').length} completed</p>
        </div>
        <div className="flex gap-2">
          <div className="flex rounded-lg border border-gray-200 overflow-hidden">
            {(['kanban','list'] as const).map(v => (
              <button key={v} onClick={() => setViewMode(v)}
                className={`px-3 py-1.5 text-xs font-medium capitalize transition-colors ${viewMode === v ? 'bg-blue-600 text-white' : 'text-gray-600 hover:bg-gray-50'}`}>{v}</button>
            ))}
          </div>
          <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white" onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4 mr-1.5" />New Task
          </Button>
        </div>
      </div>

      <div className="flex gap-3">
        <div className="relative max-w-xs flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-300" />
          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search tasks…" className="pl-9 h-9 border-gray-200 text-sm" />
        </div>
        <Select value={filterStatus} onValueChange={setFilterStatus}>
          <SelectTrigger className="h-9 w-36 border-gray-200 text-sm"><SelectValue placeholder="All statuses" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {STATUS_COLS.map(s => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
      ) : viewMode === 'kanban' ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {STATUS_COLS.map(col => {
            const colTasks = filtered.filter(t => t.status === col.id);
            return (
              <div key={col.id} className="bg-gray-50 rounded-2xl p-3">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <span className={`text-xs font-semibold ${col.color}`}>{col.label}</span>
                    <span className="text-[10px] bg-white border border-gray-200 text-gray-500 rounded-full px-1.5 font-semibold">{colTasks.length}</span>
                  </div>
                  <button onClick={() => { setForm(f => ({ ...f, status: col.id })); setCreateOpen(true); }}
                    className="p-1 hover:bg-white rounded-lg text-gray-400 hover:text-gray-600 transition-colors">
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="space-y-2">
                  {colTasks.length === 0 ? (
                    <div className="text-center py-6 text-[11px] text-gray-300">Empty</div>
                  ) : colTasks.map(t => <TaskCard key={t.id} task={t} />)}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <ListChecks className="w-12 h-12 text-gray-200 mb-3" />
              <p className="text-sm text-gray-400">No tasks yet</p>
            </div>
          ) : filtered.map(task => {
            const sc = STATUS_COLS.find(s => s.id === task.status) ?? STATUS_COLS[0];
            const pc = PRIORITY_CONFIG[task.priority] ?? PRIORITY_CONFIG.normal;
            const isOverdue = task.due_date && new Date(task.due_date) < new Date() && task.status !== 'done';
            return (
              <div key={task.id} className="flex items-center gap-3 p-4 bg-white border border-gray-100 rounded-xl hover:shadow-sm transition-all group">
                <span className={`w-2 h-2 rounded-full flex-shrink-0 ${pc.dot}`} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{task.title}</p>
                  <div className="flex items-center gap-2 mt-0.5">
                    {task.due_date && <span className={`text-xs flex items-center gap-1 ${isOverdue ? 'text-red-500' : 'text-gray-400'}`}><Calendar className="w-3 h-3" />{new Date(task.due_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>}
                    {task.tags?.slice(0, 2).map((tag: string) => <span key={tag} className="text-[10px] bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded">{tag}</span>)}
                  </div>
                </div>
                <Badge className={`text-[10px] border ${sc.bg} ${sc.color} ${sc.border} flex-shrink-0 capitalize`}>{sc.label}</Badge>
                {assigneeSelect(task, 'h-7 w-36 border-gray-200 text-xs flex-shrink-0')}
                <Select value={task.status} onValueChange={v => handleStatusChange(task.id, v)}>
                  <SelectTrigger className="h-7 w-28 border-gray-200 text-xs flex-shrink-0"><SelectValue /></SelectTrigger>
                  <SelectContent>{STATUS_COLS.map(s => <SelectItem key={s.id} value={s.id} className="text-xs">{s.label}</SelectItem>)}</SelectContent>
                </Select>
                <button onClick={() => handleDelete(task.id)} className="p-1.5 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-md opacity-0 group-hover:opacity-100 transition-all">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>New Task</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Title *</label>
              <Input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="Task title" className="h-10 border-gray-200" /></div>
            <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Description</label>
              <textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="Optional description…" className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-[72px]" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Priority</label>
                <Select value={form.priority} onValueChange={v => setForm({ ...form, priority: v })}>
                  <SelectTrigger className="h-10 border-gray-200 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(PRIORITY_CONFIG).map(([v, c]) => <SelectItem key={v} value={v}>{c.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Status</label>
                <Select value={form.status} onValueChange={v => setForm({ ...form, status: v })}>
                  <SelectTrigger className="h-10 border-gray-200 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>{STATUS_COLS.map(s => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Assignee</label>
              <Select value={form.assigned_to} onValueChange={v => setForm({ ...form, assigned_to: v })}>
                <SelectTrigger className="h-10 border-gray-200 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Unassigned</SelectItem>
                  {members.map(m => <SelectItem key={m.user_id} value={m.user_id}>{m.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Due Date</label>
              <input type="date" value={form.due_date} onChange={e => setForm({ ...form, due_date: e.target.value })} className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" /></div>
            <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Tags</label>
              <Input value={form.tags} onChange={e => setForm({ ...form, tags: e.target.value })} placeholder="design, urgent, client-a" className="h-10 border-gray-200 text-sm" /></div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleCreate} disabled={saving || !form.title.trim()}>
                {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Create Task'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
