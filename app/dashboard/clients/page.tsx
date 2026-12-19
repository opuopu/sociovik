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
  Building, Plus, Search, MoreHorizontal, Globe, Mail, User,
  ArrowRight, Edit2, Archive, RefreshCw
} from 'lucide-react';

interface Client {
  id: string;
  company_name: string;
  website: string | null;
  industry: string | null;
  logo_url: string | null;
  contact_email: string | null;
  contact_name: string | null;
  brand_voice: string | null;
  status: 'active' | 'inactive' | 'archived';
  notes: string | null;
  created_at: string;
}

const INDUSTRIES = [
  'Technology','Marketing','Healthcare','Finance','E-commerce','Education',
  'Real Estate','Hospitality','Media','Fashion','Food & Beverage','Other',
];

const STATUS_COLORS = {
  active: 'bg-success-soft text-success',
  inactive: 'bg-secondary text-muted-foreground',
  archived: 'bg-warning-soft text-warning',
};

function ClientsPageInner() {
  const { toast } = useToast();
  const { user } = useAuth();
  const { workspace, canDo } = useWorkspace();
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editClient, setEditClient] = useState<Client | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionId, setActionId] = useState<string | null>(null);

  const canManage = canDo('manage_clients');

  const [form, setForm] = useState({
    company_name: '',
    website: '',
    industry: '',
    contact_email: '',
    contact_name: '',
    brand_voice: '',
    notes: '',
    status: 'active' as const,
  });

  const loadClients = async () => {
    if (!workspace) return;
    const { data, error } = await supabase
      .from('clients')
      .select('*')
      .eq('workspace_id', workspace.id)
      .order('created_at', { ascending: false });
    if (error) {
      toast({ title: 'Could not load clients', description: error.message, variant: 'destructive' });
    } else {
      setClients(data ?? []);
    }
    setLoading(false);
  };

  useEffect(() => { loadClients(); }, [workspace]);

  const resetForm = () => setForm({ company_name: '', website: '', industry: '', contact_email: '', contact_name: '', brand_voice: '', notes: '', status: 'active' });

  const openEdit = (c: Client) => {
    setActionId(null);
    setEditClient(c);
    setForm({
      company_name: c.company_name,
      website: c.website ?? '',
      industry: c.industry ?? '',
      contact_email: c.contact_email ?? '',
      contact_name: c.contact_name ?? '',
      brand_voice: c.brand_voice ?? '',
      notes: c.notes ?? '',
      status: (c.status as 'active') ?? 'active',
    });
    setCreateOpen(true);
  };

  const handleSave = async () => {
    if (!workspace || !form.company_name.trim()) return;
    setSaving(true);
    const payload = { ...form, workspace_id: workspace.id, created_by: user!.id };
    let errMsg: string | null = null;
    if (editClient) {
      const { data, error } = await supabase.from('clients').update({ ...form, updated_at: new Date().toISOString() }).eq('id', editClient.id).select('id');
      if (error) errMsg = error.message;
      else if (!data || data.length === 0) errMsg = 'No client was updated. You may not have permission.';
    } else {
      const { error } = await supabase.from('clients').insert(payload);
      if (error) errMsg = error.message;
    }
    setSaving(false);
    if (errMsg) {
      toast({ title: 'Could not save client', description: errMsg, variant: 'destructive' });
      return;
    }
    toast({ title: editClient ? 'Client updated' : 'Client added', variant: 'success' });
    setCreateOpen(false);
    setEditClient(null);
    resetForm();
    loadClients();
  };

  const handleArchive = async (id: string) => {
    const { data, error } = await supabase.from('clients').update({ status: 'archived' }).eq('id', id).select('id');
    setActionId(null);
    if (error || !data || data.length === 0) {
      toast({ title: 'Could not archive client', description: error?.message ?? 'No client was updated. You may not have permission.', variant: 'destructive' });
      return;
    }
    toast({ title: 'Client archived', variant: 'success' });
    loadClients();
  };

  const filtered = clients.filter((c) =>
    c.company_name.toLowerCase().includes(search.toLowerCase()) ||
    (c.contact_email ?? '').toLowerCase().includes(search.toLowerCase())
  );

  const activeCount = clients.filter((c) => c.status === 'active').length;

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Clients"
        icon={Building}
        description={`${activeCount} active client${activeCount !== 1 ? 's' : ''} in this workspace.`}
        actions={canManage && (
          <Button onClick={() => { resetForm(); setEditClient(null); setCreateOpen(true); }}>
            <Plus className="w-4 h-4 mr-1.5" /> Add Client
          </Button>
        )}
      />

      {/* Search */}
      <div className="flex items-center gap-3 mb-6">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
          <Input placeholder="Search clients..." aria-label="Search clients" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9 h-10 text-sm" />
        </div>
        <Button variant="outline" size="icon" onClick={loadClients} aria-label="Refresh clients">
          <RefreshCw className="w-4 h-4" />
        </Button>
      </div>

      {/* Grid */}
      <LoadingSwap loading={loading} skeleton={<div role="status" aria-label="Loading clients"><SkeletonGrid /></div>}>
      {filtered.length === 0 ? (
        <EmptyState
          icon={Building}
          title={search ? 'No clients found' : 'No clients yet'}
          description={search ? 'Try a different search term.' : 'Add your first client to get started.'}
          actionLabel={canManage && !search ? 'Add First Client' : undefined}
          onAction={canManage && !search ? () => { resetForm(); setCreateOpen(true); } : undefined}
        />
      ) : (
        <MotionList className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {filtered.map((client) => (
            <Card key={client.id} className="h-full">
              <CardContent className="flex h-full flex-col p-5">
                <div className="flex items-start justify-between mb-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-accent text-accent-foreground flex items-center justify-center font-bold text-sm flex-shrink-0">
                      {client.company_name[0].toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground text-base truncate">{client.company_name}</p>
                      {client.industry && <p className="text-xs text-muted-foreground truncate">{client.industry}</p>}
                    </div>
                  </div>
                  <div className="relative">
                    <button
                      onClick={() => setActionId(actionId === client.id ? null : client.id)}
                      aria-label={`Actions for ${client.company_name}`}
                      className="flex h-10 w-10 -mr-2 -mt-2 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>
                    {actionId === client.id && (
                      <div className="absolute right-0 top-full mt-1 bg-popover border border-border rounded-xl shadow-float z-20 py-1 w-40 animate-scale-in">
                        {canManage && (
                          <button onClick={() => openEdit(client)} className="w-full text-left px-3 min-h-10 text-sm text-foreground hover:bg-muted flex items-center gap-2">
                            <Edit2 className="w-3.5 h-3.5" /> Edit
                          </button>
                        )}
                        {canManage && client.status !== 'archived' && (
                          <button onClick={() => handleArchive(client.id)} className="w-full text-left px-3 min-h-10 text-sm text-warning hover:bg-warning-soft flex items-center gap-2">
                            <Archive className="w-3.5 h-3.5" /> Archive
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5 mb-4">
                  {client.contact_email && (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Mail className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{client.contact_email}</span>
                    </div>
                  )}
                  {client.contact_name && (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <User className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{client.contact_name}</span>
                    </div>
                  )}
                  {client.website && (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Globe className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{client.website}</span>
                    </div>
                  )}
                </div>

                <div className="mt-auto flex items-center justify-between">
                  <Badge className={`border-transparent capitalize ${STATUS_COLORS[client.status]}`}>{client.status}</Badge>
                  <span className="text-xs text-muted-foreground">
                    {new Date(client.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                  </span>
                </div>
              </CardContent>
            </Card>
          ))}
        </MotionList>
      )}
      </LoadingSwap>

      {/* Create/Edit Dialog */}
      <Dialog open={createOpen} onOpenChange={(o) => { setCreateOpen(o); if (!o) { setEditClient(null); resetForm(); } }}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editClient ? 'Edit Client' : 'Add New Client'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            <div>
              <label htmlFor="client-company-name" className="text-sm font-semibold text-foreground mb-1.5 block">Company Name *</label>
              <Input id="client-company-name" value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} placeholder="Acme Corp" className="h-10" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="client-website" className="text-sm font-semibold text-foreground mb-1.5 block">Website</label>
                <Input id="client-website" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} placeholder="https://example.com" className="h-10" />
              </div>
              <div>
                <label htmlFor="client-industry" className="text-sm font-semibold text-foreground mb-1.5 block">Industry</label>
                <Select value={form.industry} onValueChange={(v) => setForm({ ...form, industry: v })}>
                  <SelectTrigger id="client-industry" className="h-10"><SelectValue placeholder="Select..." /></SelectTrigger>
                  <SelectContent>{INDUSTRIES.map((i) => <SelectItem key={i} value={i}>{i}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="client-contact-name" className="text-sm font-semibold text-foreground mb-1.5 block">Contact Name</label>
                <Input id="client-contact-name" value={form.contact_name} onChange={(e) => setForm({ ...form, contact_name: e.target.value })} placeholder="John Smith" className="h-10" />
              </div>
              <div>
                <label htmlFor="client-contact-email" className="text-sm font-semibold text-foreground mb-1.5 block">Contact Email</label>
                <Input id="client-contact-email" type="email" value={form.contact_email} onChange={(e) => setForm({ ...form, contact_email: e.target.value })} placeholder="john@example.com" className="h-10" />
              </div>
            </div>
            <div>
              <label htmlFor="client-brand-voice" className="text-sm font-semibold text-foreground mb-1.5 block">Brand Voice</label>
              <Textarea id="client-brand-voice" value={form.brand_voice} onChange={(e) => setForm({ ...form, brand_voice: e.target.value })} placeholder="Professional, friendly, informative..." rows={2} className="resize-none text-sm" />
            </div>
            <div>
              <label htmlFor="client-notes" className="text-sm font-semibold text-foreground mb-1.5 block">Notes</label>
              <Textarea id="client-notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Internal notes about this client..." rows={2} className="resize-none text-sm" />
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1 h-10" onClick={() => { setCreateOpen(false); setEditClient(null); resetForm(); }}>Cancel</Button>
              <Button className="flex-1 h-10" pending={saving} onClick={handleSave} disabled={!form.company_name.trim() || saving}>
                {editClient ? 'Save Changes' : 'Add Client'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}

export default function ClientsPage() {
  return (
    <RouteGuard require="manage_clients">
      <ClientsPageInner />
    </RouteGuard>
  );
}
