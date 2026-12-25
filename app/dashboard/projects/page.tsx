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
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { MotionList } from '@/components/ux/motion-list';
import { EmptyState } from '@/components/ux/states';
import { SkeletonGrid } from '@/components/ux/skeleton';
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
  active:    { icon: Circle, bg: 'bg-success-soft', text: 'text-success', border: 'border-transparent', label: 'Active' },
  paused:    { icon: Pause,  bg: 'bg-warning-soft', text: 'text-warning', border: 'border-transparent', label: 'Paused' },
  completed: { icon: CheckCircle2, bg: 'bg-info-soft', text: 'text-info', border: 'border-transparent', label: 'Completed' },
  archived:  { icon: Archive, bg: 'bg-secondary', text: 'text-muted-foreground', border: 'border-transparent', label: 'Archived' },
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
    setActionId(null);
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
    toast({ title: editProject ? 'Project updated' : 'Project created', variant: 'success' });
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
    toast({ title: 'Project status updated', variant: 'success' });
    loadData();
  };

  const filtered = projects.filter((p) =>
    p.name.toLowerCase().includes(search.toLowerCase()) ||
    (p.client?.company_name ?? '').toLowerCase().includes(search.toLowerCase())
  );

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Projects"
        description={`${projects.filter((p) => p.status === 'active').length} active projects.`}
        actions={canManage && (
          <Button onClick={() => { resetForm(); setEditProject(null); setCreateOpen(true); }}>
            <Plus className="w-4 h-4 mr-1.5" /> New Project
          </Button>
        )}
      />

      <div className="flex items-center gap-3 mb-6">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
          <Input placeholder="Search projects..." aria-label="Search projects" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9 h-10 text-sm" />
        </div>
        <Button variant="outline" size="icon" onClick={loadData} aria-label="Refresh projects">
          <RefreshCw className="w-4 h-4" />
        </Button>
      </div>

      <LoadingSwap loading={loading} skeleton={<div role="status" aria-label="Loading projects"><SkeletonGrid /></div>}>
      {filtered.length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          title={search ? 'No projects found' : 'No projects yet'}
          description={search ? 'Try a different search term.' : 'Create your first project to organise campaigns and content.'}
          actionLabel={canManage && !search ? 'Create First Project' : undefined}
          onAction={canManage && !search ? () => { resetForm(); setCreateOpen(true); } : undefined}
        />
      ) : (
        <MotionList className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((project) => {
            const sc = STATUS_CONFIG[project.status];
            return (
              <Card key={project.id} className="h-full">
                <CardContent className="flex h-full flex-col p-5">
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="w-1.5 h-10 rounded-full flex-shrink-0" style={{ backgroundColor: project.color }} />
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground text-base truncate">{project.name}</p>
                        {project.client?.company_name && (
                          <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                            <Building className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{project.client.company_name}</span>
                          </p>
                        )}
                      </div>
                    </div>
                    {canManage && (
                      <div className="relative">
                        <button onClick={() => setActionId(actionId === project.id ? null : project.id)} aria-label={`Actions for ${project.name}`} className="flex h-10 w-10 -mr-2 -mt-2 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          <MoreHorizontal className="w-4 h-4" />
                        </button>
                        {actionId === project.id && (
                          <div className="absolute right-0 top-full mt-1 bg-popover border border-border rounded-xl shadow-float z-20 py-1 w-40 animate-scale-in">
                            <button onClick={() => openEdit(project)} className="w-full text-left px-3 min-h-10 text-sm text-foreground hover:bg-muted flex items-center gap-2"><Edit2 className="w-3.5 h-3.5" />Edit</button>
                            {project.status === 'active' && <button onClick={() => handleStatusChange(project.id, 'paused')} className="w-full text-left px-3 min-h-10 text-sm text-warning hover:bg-warning-soft flex items-center gap-2"><Pause className="w-3.5 h-3.5" />Pause</button>}
                            {project.status === 'paused' && <button onClick={() => handleStatusChange(project.id, 'active')} className="w-full text-left px-3 min-h-10 text-sm text-success hover:bg-success-soft flex items-center gap-2"><Circle className="w-3.5 h-3.5" />Activate</button>}
                            {project.status !== 'completed' && <button onClick={() => handleStatusChange(project.id, 'completed')} className="w-full text-left px-3 min-h-10 text-sm text-info hover:bg-info-soft flex items-center gap-2"><CheckCircle2 className="w-3.5 h-3.5" />Complete</button>}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {project.description && (
                    <p className="text-sm text-muted-foreground mb-3 line-clamp-2">{project.description}</p>
                  )}

                  <div className="mt-auto flex items-center justify-between pt-1">
                    <Badge className={`${sc.bg} ${sc.text} ${sc.border}`}>{sc.label}</Badge>
                    {project.due_date && (
                      <span className="text-xs text-muted-foreground flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        {new Date(project.due_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                      </span>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </MotionList>
      )}
      </LoadingSwap>

      <Dialog open={createOpen} onOpenChange={(o) => { setCreateOpen(o); if (!o) { setEditProject(null); resetForm(); } }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader><DialogTitle>{editProject ? 'Edit Project' : 'New Project'}</DialogTitle></DialogHeader>
          <div className="space-y-4 mt-2">
            <div>
              <label htmlFor="project-project-name" className="text-sm font-semibold text-foreground mb-1.5 block">Project Name *</label>
              <Input id="project-project-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Summer Campaign 2026" className="h-10" />
            </div>
            <div>
              <label htmlFor="project-description" className="text-sm font-semibold text-foreground mb-1.5 block">Description</label>
              <Textarea id="project-description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} className="resize-none text-sm" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="project-client" className="text-sm font-semibold text-foreground mb-1.5 block">Client</label>
                <Select value={form.client_id} onValueChange={(v) => setForm({ ...form, client_id: v })}>
                  <SelectTrigger id="project-client" className="h-10"><SelectValue placeholder="None" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {clientOptions.map((c) => <SelectItem key={c.id} value={c.id}>{c.company_name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label htmlFor="project-due-date" className="text-sm font-semibold text-foreground mb-1.5 block">Due date</label>
                <Input id="project-due-date" type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} className="h-10" />
              </div>
            </div>
            <div>
              <label className="text-sm font-semibold text-foreground mb-2 block">Project color</label>
              <div className="flex gap-2 flex-wrap">
                {PROJECT_COLORS.map((c) => (
                  <button key={c} aria-label={`Colour ${c}`} aria-pressed={form.color === c} onClick={() => setForm({ ...form, color: c })} className={`w-10 h-10 rounded-full transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${form.color === c ? 'ring-2 ring-offset-2 ring-foreground scale-110' : 'hover:scale-105'}`} style={{ backgroundColor: c }} />
                ))}
              </div>
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1 h-10" onClick={() => { setCreateOpen(false); setEditProject(null); resetForm(); }}>Cancel</Button>
              <Button className="flex-1 h-10" pending={saving} onClick={handleSave} disabled={!form.name.trim() || saving}>
                {editProject ? 'Save Changes' : 'Create Project'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}

export default function ProjectsPage() {
  return (
    <RouteGuard require="manage_projects">
      <ProjectsPageInner />
    </RouteGuard>
  );
}
