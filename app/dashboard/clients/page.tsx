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
  active: 'bg-green-50 text-green-700 border-green-200',
  inactive: 'bg-gray-50 text-gray-600 border-gray-200',
  archived: 'bg-yellow-50 text-yellow-700 border-yellow-200',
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
    toast({ title: editClient ? 'Client updated' : 'Client added' });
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
    toast({ title: 'Client archived' });
    loadClients();
  };

  const filtered = clients.filter((c) =>
    c.company_name.toLowerCase().includes(search.toLowerCase()) ||
    (c.contact_email ?? '').toLowerCase().includes(search.toLowerCase())
  );

  const activeCount = clients.filter((c) => c.status === 'active').length;

  return (
    <div className="p-6 lg:p-8 max-w-6xl animate-fade-in">
      <div className="flex items-start justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Building className="w-6 h-6 text-blue-600" /> Clients
          </h1>
          <p className="text-gray-500 mt-1 text-sm">{activeCount} active client{activeCount !== 1 ? 's' : ''} in this workspace.</p>
        </div>
        {canManage && (
          <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" onClick={() => { resetForm(); setEditClient(null); setCreateOpen(true); }}>
            <Plus className="w-4 h-4 mr-1.5" /> Add Client
          </Button>
        )}
      </div>

      {/* Search */}
      <div className="flex items-center gap-3 mb-5">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input placeholder="Search clients..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9 h-9 border-gray-200 text-sm" />
        </div>
        <Button variant="outline" size="sm" onClick={loadClients} className="h-9 border-gray-200">
          <RefreshCw className="w-3.5 h-3.5" />
        </Button>
      </div>

      {/* Grid */}
      {loading ? (
        <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <div className="w-16 h-16 bg-blue-50 rounded-2xl flex items-center justify-center mb-4">
            <Building className="w-8 h-8 text-blue-300" />
          </div>
          <p className="text-base font-semibold text-gray-700 mb-1">{search ? 'No clients found' : 'No clients yet'}</p>
          <p className="text-sm text-gray-400 mb-4">{search ? 'Try a different search term.' : 'Add your first client to get started.'}</p>
          {canManage && !search && (
            <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" onClick={() => { resetForm(); setCreateOpen(true); }}>
              <Plus className="w-4 h-4 mr-1.5" /> Add First Client
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((client) => (
            <Card key={client.id} className="border-gray-100 shadow-none hover:shadow-sm hover:border-blue-100 transition-all group">
              <CardContent className="p-5">
                <div className="flex items-start justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center text-white font-bold text-sm flex-shrink-0">
                      {client.company_name[0].toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-gray-900 text-sm truncate">{client.company_name}</p>
                      {client.industry && <p className="text-xs text-gray-400 truncate">{client.industry}</p>}
                    </div>
                  </div>
                  <div className="relative">
                    <button
                      onClick={() => setActionId(actionId === client.id ? null : client.id)}
                      className="p-1 rounded-md text-gray-300 hover:text-gray-500 hover:bg-gray-100 opacity-0 group-hover:opacity-100 transition-all"
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>
                    {actionId === client.id && (
                      <div className="absolute right-0 top-full mt-1 bg-white border border-gray-100 rounded-xl shadow-lg z-20 py-1 w-32">
                        {canManage && (
                          <button onClick={() => openEdit(client)} className="w-full text-left px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2">
                            <Edit2 className="w-3.5 h-3.5" /> Edit
                          </button>
                        )}
                        {canManage && client.status !== 'archived' && (
                          <button onClick={() => handleArchive(client.id)} className="w-full text-left px-3 py-1.5 text-xs text-yellow-600 hover:bg-yellow-50 flex items-center gap-2">
                            <Archive className="w-3.5 h-3.5" /> Archive
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5 mb-4">
                  {client.contact_email && (
                    <div className="flex items-center gap-2 text-xs text-gray-500">
                      <Mail className="w-3 h-3 text-gray-400" />
                      <span className="truncate">{client.contact_email}</span>
                    </div>
                  )}
                  {client.contact_name && (
                    <div className="flex items-center gap-2 text-xs text-gray-500">
                      <User className="w-3 h-3 text-gray-400" />
                      <span className="truncate">{client.contact_name}</span>
                    </div>
                  )}
                  {client.website && (
                    <div className="flex items-center gap-2 text-xs text-gray-500">
                      <Globe className="w-3 h-3 text-gray-400" />
                      <span className="truncate">{client.website}</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between">
                  <Badge className={`text-[10px] border ${STATUS_COLORS[client.status]}`}>{client.status}</Badge>
                  <span className="text-xs text-gray-400">
                    {new Date(client.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                  </span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Create/Edit Dialog */}
      <Dialog open={createOpen} onOpenChange={(o) => { setCreateOpen(o); if (!o) { setEditClient(null); resetForm(); } }}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editClient ? 'Edit Client' : 'Add New Client'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Company Name *</label>
              <Input value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} placeholder="Acme Corp" className="h-10 border-gray-200" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Website</label>
                <Input value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} placeholder="https://example.com" className="h-10 border-gray-200" />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Industry</label>
                <Select value={form.industry} onValueChange={(v) => setForm({ ...form, industry: v })}>
                  <SelectTrigger className="h-10 border-gray-200"><SelectValue placeholder="Select..." /></SelectTrigger>
                  <SelectContent>{INDUSTRIES.map((i) => <SelectItem key={i} value={i}>{i}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Contact Name</label>
                <Input value={form.contact_name} onChange={(e) => setForm({ ...form, contact_name: e.target.value })} placeholder="John Smith" className="h-10 border-gray-200" />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Contact Email</label>
                <Input type="email" value={form.contact_email} onChange={(e) => setForm({ ...form, contact_email: e.target.value })} placeholder="john@example.com" className="h-10 border-gray-200" />
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Brand Voice</label>
              <Textarea value={form.brand_voice} onChange={(e) => setForm({ ...form, brand_voice: e.target.value })} placeholder="Professional, friendly, informative..." rows={2} className="border-gray-200 resize-none text-sm" />
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Notes</label>
              <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Internal notes about this client..." rows={2} className="border-gray-200 resize-none text-sm" />
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => { setCreateOpen(false); setEditClient(null); resetForm(); }}>Cancel</Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleSave} disabled={!form.company_name.trim() || saving}>
                {saving ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : (editClient ? 'Save Changes' : 'Add Client')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function ClientsPage() {
  return (
    <RouteGuard require="manage_clients">
      <ClientsPageInner />
    </RouteGuard>
  );
}
