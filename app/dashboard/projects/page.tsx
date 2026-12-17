'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { RouteGuard } from '@/components/route-guard';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  FolderOpen, Plus, Search, MoreHorizontal, Calendar, Building,
  Edit2, Archive, RefreshCw, CheckCircle2, Pause, Circle
} from 'lucide-react';

interface Project {
  id: string;
  workspace_id: string;
  client_id: string | null;
  name: string;
  description: string | null;
  status: 'active' | 'paused' | 'completed' | 'archived';
  due_date: string | null;
  color: string;
  created_at: string;
  client?: { company_name: string } | null;
}

interface ClientOption {
  id: string;
  company_name: string;
}

const STATUS_CONFIG = {
  active:    { icon: Circle, bg: 'bg-green-50', text: 'text-green-700', border: 'border-green-200', label: 'Active' },
  paused:    { icon: Pause,  bg: 'bg-yellow-50', text: 'text-yellow-700', border: 'border-yellow-200', label: 'Paused' },
  completed: { icon: CheckCircle2, bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200', label: 'Completed' },
  archived:  { icon: Archive, bg: 'bg-gray-50', text: 'text-gray-600', border: 'border-gray-200', label: 'Archived' },
};

const PROJECT_COLORS = ['#3B82F6','#10B981','#F59E0B','#EF4444','#8B5CF6','#EC4899','#14B8A6','#F97316'];

function ProjectsPageInner() {
  const { toast } = useToast();
  const { user } = useAuth();
  const { workspace, canDo } = useWorkspace();
  const [projects, setProjects] = useState<Project[]>([]);
  const [clientOptions, setClientOptions] = useState<ClientOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editProject, setEditProject] = useState<Project | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionId, setActionId] = useState<string | null>(null);

  const canManage = canDo('manage_projects');

  const [form, setForm] = useState({
    name: '', description: '', client_id: 'none', status: 'active' as const,
    due_date: '', color: PROJECT_COLORS[0],
  });

  const loadData = async () => {
    if (!workspace) return;
    const [projRes, clientRes] = await Promise.all([
      supabase.from('projects').select('*, client:clients(company_name)').eq('workspace_id', workspace.id).order('created_at', { ascending: false }),
      supabase.from('clients').select('id, company_name').eq('workspace_id', workspace.id).eq('status', 'active'),
    ]);
    if (projRes.error || clientRes.error) {
      toast({ title: 'Could not load projects', description: (projRes.error ?? clientRes.error)!.message, variant: 'destructive' });
    } else {
      setProjects(projRes.data ?? []);
      setClientOptions(clientRes.data ?? []);
    }
    setLoading(false);
  };

  useEffect(() => { loadData(); }, [workspace]);

  const resetForm = () => setForm({ name: '', description: '', client_id: 'none', status: 'active', due_date: '', color: PROJECT_COLORS[0] });

  const openEdit = (p: Project) => {
    setEditProject(p);
    setForm({ name: p.name, description: p.description ?? '', client_id: p.client_id ?? 'none', status: p.status as 'active', due_date: p.due_date ?? '', color: p.color });
    setCreateOpen(true);
  };

  const handleSave = async () => {
    if (!workspace || !form.name.trim()) return;
    setSaving(true);
    const payload = {
      name: form.name, description: form.description || null,
      client_id: form.client_id && form.client_id !== 'none' ? form.client_id : null, status: form.status,
      due_date: form.due_date || null, color: form.color,
      workspace_id: workspace.id, created_by: user!.id,
    };
    let errMsg: string | null = null;
    if (editProject) {
      const { data, error } = await supabase.from('projects').update({ ...payload, updated_at: new Date().toISOString() }).eq('id', editProject.id).select('id');
      if (error) errMsg = error.message;
      else if (!data || data.length === 0) errMsg = 'No project was updated. You may not have permission.';
    } else {
      const { error } = await supabase.from('projects').insert(payload);
      if (error) errMsg = error.message;
    }
    setSaving(false);
    if (errMsg) {
      toast({ title: 'Could not save project', description: errMsg, variant: 'destructive' });
      return;
    }
    toast({ title: editProject ? 'Project updated' : 'Project created' });
    setCreateOpen(false);
    setEditProject(null);
    resetForm();
    loadData();
  };

  const handleStatusChange = async (id: string, status: Project['status']) => {
    const { data, error } = await supabase.from('projects').update({ status }).eq('id', id).select('id');
    setActionId(null);
    if (error || !data || data.length === 0) {
      toast({ title: 'Could not change project status', description: error?.message ?? 'No project was updated. You may not have permission.', variant: 'destructive' });
      return;
    }
    toast({ title: 'Project status updated' });
    loadData();
  };

  const filtered = projects.filter((p) =>
    p.name.toLowerCase().includes(search.toLowerCase()) ||
    (p.client?.company_name ?? '').toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="p-6 lg:p-8 max-w-6xl animate-fade-in">
      <div className="flex items-start justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <FolderOpen className="w-6 h-6 text-blue-600" /> Projects
          </h1>
          <p className="text-gray-500 mt-1 text-sm">{projects.filter((p) => p.status === 'active').length} active projects.</p>
        </div>
        {canManage && (
          <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" onClick={() => { resetForm(); setEditProject(null); setCreateOpen(true); }}>
            <Plus className="w-4 h-4 mr-1.5" /> New Project
          </Button>
        )}
      </div>

      <div className="flex items-center gap-3 mb-5">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input placeholder="Search projects..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9 h-9 border-gray-200 text-sm" />
        </div>
        <Button variant="outline" size="sm" onClick={loadData} className="h-9 border-gray-200">
          <RefreshCw className="w-3.5 h-3.5" />
        </Button>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <div className="w-16 h-16 bg-blue-50 rounded-2xl flex items-center justify-center mb-4">
            <FolderOpen className="w-8 h-8 text-blue-300" />
          </div>
          <p className="text-base font-semibold text-gray-700 mb-1">{search ? 'No projects found' : 'No projects yet'}</p>
          <p className="text-sm text-gray-400 mb-4">Create your first project to organise campaigns and content.</p>
          {canManage && !search && (
            <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" onClick={() => { resetForm(); setCreateOpen(true); }}>
              <Plus className="w-4 h-4 mr-1.5" /> Create First Project
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((project) => {
            const sc = STATUS_CONFIG[project.status];
            return (
              <Card key={project.id} className="border-gray-100 shadow-none hover:shadow-sm transition-all group">
                <CardContent className="p-5">
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-2.5 h-10 rounded-full flex-shrink-0" style={{ backgroundColor: project.color }} />
                      <div className="min-w-0">
                        <p className="font-semibold text-gray-900 text-sm truncate">{project.name}</p>
                        {project.client?.company_name && (
                          <p className="text-xs text-gray-400 flex items-center gap-1 mt-0.5">
                            <Building className="w-3 h-3" />{project.client.company_name}
                          </p>
                        )}
                      </div>
                    </div>
                    {canManage && (
                      <div className="relative">
                        <button onClick={() => setActionId(actionId === project.id ? null : project.id)} className="p-1 rounded-md text-gray-300 hover:text-gray-500 hover:bg-gray-100 opacity-0 group-hover:opacity-100 transition-all">
                          <MoreHorizontal className="w-4 h-4" />
                        </button>
                        {actionId === project.id && (
                          <div className="absolute right-0 top-full mt-1 bg-white border border-gray-100 rounded-xl shadow-lg z-20 py-1 w-36">
                            <button onClick={() => openEdit(project)} className="w-full text-left px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2"><Edit2 className="w-3.5 h-3.5" />Edit</button>
                            {project.status === 'active' && <button onClick={() => handleStatusChange(project.id, 'paused')} className="w-full text-left px-3 py-1.5 text-xs text-yellow-600 hover:bg-yellow-50 flex items-center gap-2"><Pause className="w-3.5 h-3.5" />Pause</button>}
                            {project.status === 'paused' && <button onClick={() => handleStatusChange(project.id, 'active')} className="w-full text-left px-3 py-1.5 text-xs text-green-600 hover:bg-green-50 flex items-center gap-2"><Circle className="w-3.5 h-3.5" />Activate</button>}
                            {project.status !== 'completed' && <button onClick={() => handleStatusChange(project.id, 'completed')} className="w-full text-left px-3 py-1.5 text-xs text-blue-600 hover:bg-blue-50 flex items-center gap-2"><CheckCircle2 className="w-3.5 h-3.5" />Complete</button>}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {project.description && (
                    <p className="text-xs text-gray-500 mb-3 line-clamp-2">{project.description}</p>
                  )}

                  <div className="flex items-center justify-between">
                    <Badge className={`text-[10px] border ${sc.bg} ${sc.text} ${sc.border}`}>{sc.label}</Badge>
                    {project.due_date && (
                      <span className="text-xs text-gray-400 flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        {new Date(project.due_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                      </span>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={(o) => { setCreateOpen(o); if (!o) { setEditProject(null); resetForm(); } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{editProject ? 'Edit Project' : 'New Project'}</DialogTitle></DialogHeader>
          <div className="space-y-4 mt-2">
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Project Name *</label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Summer Campaign 2026" className="h-10 border-gray-200" />
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Description</label>
              <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} className="border-gray-200 resize-none text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Client</label>
                <Select value={form.client_id} onValueChange={(v) => setForm({ ...form, client_id: v })}>
                  <SelectTrigger className="h-10 border-gray-200"><SelectValue placeholder="None" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {clientOptions.map((c) => <SelectItem key={c.id} value={c.id}>{c.company_name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Due Date</label>
                <Input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} className="h-10 border-gray-200" />
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-2 block">Project Color</label>
              <div className="flex gap-2 flex-wrap">
                {PROJECT_COLORS.map((c) => (
                  <button key={c} onClick={() => setForm({ ...form, color: c })} className={`w-6 h-6 rounded-full transition-all ${form.color === c ? 'ring-2 ring-offset-1 ring-gray-400 scale-110' : 'hover:scale-105'}`} style={{ backgroundColor: c }} />
                ))}
              </div>
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => { setCreateOpen(false); setEditProject(null); resetForm(); }}>Cancel</Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleSave} disabled={!form.name.trim() || saving}>
                {saving ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : (editProject ? 'Save Changes' : 'Create Project')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function ProjectsPage() {
  return (
    <RouteGuard require="manage_projects">
      <ProjectsPageInner />
    </RouteGuard>
  );
}
