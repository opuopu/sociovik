'use client';

import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { Skeleton } from '@/components/ux/skeleton';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { EmptyState } from '@/components/ux/states';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { parseCustomerCsv } from '@/lib/csv-import';
import { toCsv } from '@/lib/real-analytics';
import {
  Users, Plus, Trash2, Upload, Search, Tag, Phone, Mail,
  Download, RefreshCw, Edit3, X, Check, Star,
} from 'lucide-react';

interface Customer { id: string; name: string; email: string | null; phone: string | null; source: string; tags: string[]; review_count: number; created_at: string; }

export default function CustomersPage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const { toast } = useToast();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [form, setForm] = useState({ name: '', email: '', phone: '', tags: '' });
  const [csvText, setCsvText] = useState('');
  const [unsubscribed, setUnsubscribed] = useState<Set<string>>(new Set());
  const fileRef = useRef<HTMLInputElement>(null);

  const load = async () => {
    if (!workspace) { setLoading(false); return; }
    const { data, error } = await supabase.from('review_customers').select('*').eq('workspace_id', workspace.id).order('created_at', { ascending: false });
    if (error) {
      toast({ title: 'Could not load customers', description: error.message, variant: 'destructive' });
    }
    setCustomers(data ?? []);
    // Only managers can read the unsubscribe list; for others it stays empty.
    const { data: unsub } = await supabase.from('email_unsubscribes').select('email').eq('workspace_id', workspace.id);
    setUnsubscribed(new Set((unsub ?? []).map((u: { email: string }) => u.email)));
    setLoading(false);
  };

  const isUnsubscribed = (c: Customer) => !!c.email && unsubscribed.has(c.email.trim().toLowerCase());

  useEffect(() => { load(); }, [workspace]);

  const handleCreate = async () => {
    if (!workspace || !form.name.trim()) return;
    setSaving(true);
    const { error } = await supabase.from('review_customers').insert({
      workspace_id: workspace.id,
      name: form.name.trim(),
      email: form.email.trim() || null,
      phone: form.phone.trim() || null,
      tags: form.tags.split(',').map(t => t.trim()).filter(Boolean),
      source: 'manual',
    });
    setSaving(false);
    if (error) {
      toast({ title: 'Could not add customer', description: error.message, variant: 'destructive' });
      return;
    }
    setCreateOpen(false);
    setForm({ name: '', email: '', phone: '', tags: '' });
    load();
    toast({ title: 'Customer added', variant: 'success' });
  };

  const handleCSVImport = async () => {
    if (!workspace || !csvText.trim()) return;
    setSaving(true);
    const parsed = parseCustomerCsv(csvText);
    if (parsed.error) { toast({ title: parsed.error, variant: 'destructive' }); setSaving(false); return; }
    const rows = parsed.customers.map(c => ({ workspace_id: workspace.id, ...c, source: 'csv' }));
    let skipped = parsed.skipped;

    let imported = 0;
    let firstError: string | null = null;
    for (let i = 0; i < rows.length; i += 50) {
      const batch = rows.slice(i, i + 50);
      const { error } = await supabase.from('review_customers').insert(batch);
      if (error) {
        skipped += batch.length;
        firstError = firstError ?? error.message;
      } else {
        imported += batch.length;
      }
    }
    setSaving(false);
    if (imported > 0) {
      setImportOpen(false);
      setCsvText('');
      load();
    }
    toast({
      title: `${imported} imported, ${skipped} skipped`,
      description: firstError ? `Some rows failed: ${firstError}` : skipped > 0 ? 'Skipped rows had no name.' : undefined,
      variant: imported === 0 ? 'destructive' : 'success',
    });
  };

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from('review_customers').delete().eq('id', id);
    if (error) {
      toast({ title: 'Could not delete customer', description: error.message, variant: 'destructive' });
      return;
    }
    setCustomers(prev => prev.filter(c => c.id !== id));
    toast({ title: 'Customer deleted', variant: 'success' });
  };

  const handleBulkDelete = async () => {
    if (selected.size === 0) return;
    const ids = Array.from(selected);
    const { error } = await supabase.from('review_customers').delete().in('id', ids);
    if (error) {
      toast({ title: 'Could not delete customers', description: error.message, variant: 'destructive' });
      return;
    }
    setCustomers(prev => prev.filter(c => !selected.has(c.id)));
    setSelected(new Set());
    toast({ title: `${ids.length} customers deleted` });
  };

  const handleExport = () => {
    const csv = toCsv([
      ['name', 'email', 'phone', 'tags', 'reviews', 'unsubscribed'],
      ...filtered.map(c => [c.name, c.email, c.phone, c.tags.join('|'), c.review_count, isUnsubscribed(c) ? 'yes' : 'no']),
    ]);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'customers.csv'; a.click();
    URL.revokeObjectURL(url);
  };

  const toggleSelect = (id: string) => setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const filtered = customers.filter(c => !search || c.name.toLowerCase().includes(search.toLowerCase()) || (c.email ?? '').toLowerCase().includes(search.toLowerCase()) || (c.phone ?? '').includes(search));

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Customers"
        description={`${customers.length} total · ${filtered.length} shown`}
        actions={
          <>
            {selected.size > 0 && (
              <Button variant="outline" className="min-h-10 border-destructive/40 text-destructive hover:bg-destructive-soft" onClick={handleBulkDelete}>
                <Trash2 className="w-4 h-4 mr-1.5" />Delete {selected.size}
              </Button>
            )}
            <Button variant="outline" className="min-h-10" onClick={handleExport}><Download className="w-4 h-4 mr-1.5" />Export</Button>
            <Button variant="outline" className="min-h-10" onClick={() => setImportOpen(true)}><Upload className="w-4 h-4 mr-1.5" />Import CSV</Button>
            <Button className="min-h-10" onClick={() => setCreateOpen(true)}><Plus className="w-4 h-4 mr-1.5" />Add Customer</Button>
          </>
        }
      />

      <div className="space-y-6">
      <div className="relative w-full sm:max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
        <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name, email, phone…" aria-label="Search customers" className="pl-9 h-10 text-sm" />
      </div>

      <LoadingSwap loading={loading} skeleton={
        <div className="rounded-xl border border-border/70 bg-card shadow-card divide-y divide-border/70">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center gap-4 px-4 py-4"><Skeleton className="h-5 w-5" /><div className="flex-1 space-y-2"><Skeleton className="h-4 w-40" /><Skeleton className="h-3 w-56" /></div></div>
          ))}
        </div>
      }>
      {() => filtered.length === 0 ? (
        <div className="rounded-xl border border-border/70 bg-card shadow-card">
          <EmptyState icon={Users} title={customers.length === 0 ? 'No customers yet' : 'No results'}
            description={customers.length === 0 ? 'Import a CSV or add customers manually.' : 'Try a different search.'}
            actionLabel={customers.length === 0 ? 'Import CSV' : undefined} onAction={customers.length === 0 ? () => setImportOpen(true) : undefined} />
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-card">
          <div className="hidden sm:grid grid-cols-[1.25rem_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_4rem_2.5rem] gap-4 px-4 py-3 bg-muted text-xs font-semibold text-muted-foreground">
            <div className="w-5" /><div>Name</div><div>Email</div><div>Phone</div><div>Reviews</div><div className="w-10" />
          </div>
          <div className="divide-y divide-border/70">
            {filtered.map((c) => (
              <div key={c.id} className="grid grid-cols-[auto_1fr_auto] sm:grid-cols-[1.25rem_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_4rem_2.5rem] gap-x-4 gap-y-1 items-center px-4 py-3 hover:bg-muted/60 transition-colors">
                <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggleSelect(c.id)} aria-label={`Select ${c.name}`}
                  className="w-5 h-5 rounded border-input accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                <div className="min-w-0">
                  <p className="break-words text-sm font-medium text-foreground">{c.name}</p>
                  <div className="flex flex-wrap gap-1 mt-0.5">
                    {isUnsubscribed(c) && <span className="text-xs bg-destructive-soft text-destructive px-2 py-0.5 rounded">Unsubscribed</span>}
                    {c.tags.slice(0, 2).map(t => <span key={t} className="text-xs bg-muted text-muted-foreground px-2 py-0.5 rounded">{t}</span>)}
                  </div>
                  <p className="sm:hidden mt-1 text-sm text-muted-foreground"><span className="block break-all">{c.email ?? '—'}</span>{c.phone && <span className="block">{c.phone}</span>}</p>
                </div>
                <p className="hidden sm:block text-sm text-muted-foreground truncate">{c.email ?? '—'}</p>
                <p className="hidden sm:block text-sm text-muted-foreground">{c.phone ?? '—'}</p>
                <div className="hidden sm:flex items-center gap-1">
                  <Star className="w-4 h-4 text-warning" aria-hidden="true" />
                  <span className="text-sm font-medium text-foreground tabular-nums">{c.review_count}</span>
                </div>
                <button onClick={() => handleDelete(c.id)} aria-label={`Delete ${c.name}`}
                  className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive-soft transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      </LoadingSwap>
      </div>

      {/* Add Customer Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Add Customer</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div><label className="text-sm font-medium text-foreground mb-1.5 block">Name *</label>
              <Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Customer name" className="h-11" /></div>
            <div><label className="text-sm font-medium text-foreground mb-1.5 block">Email</label>
              <Input value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} placeholder="email@example.com" className="h-11" /></div>
            <div><label className="text-sm font-medium text-foreground mb-1.5 block">Phone</label>
              <Input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="+91 98765 43210" className="h-11" /></div>
            <div><label className="text-sm font-medium text-foreground mb-1.5 block">Tags</label>
              <Input value={form.tags} onChange={e => setForm({ ...form, tags: e.target.value })} placeholder="vip, loyal, new (comma-separated)" className="h-11 text-sm" /></div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1 h-11" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-11" onClick={handleCreate} pending={saving} disabled={!form.name.trim()}>
                Add
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Import CSV Dialog */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>Import Customers (CSV)</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="p-4 bg-info-soft rounded-lg text-sm text-info">
              <p className="font-semibold mb-1">CSV Format</p>
              <p className="font-mono">name,email,phone,tags</p>
              <p className="font-mono">John Smith,john@example.com,+91 98765 43210,vip|loyal</p>
              <p className="mt-1">Only &quot;name&quot; is required. Put a cell in quotes if it contains a comma. Separate tags with |.</p>
            </div>
            <div className="p-4 bg-warning-soft rounded-lg text-sm text-warning">
              Only add people who have agreed to be contacted by you. Do not import purchased or scraped lists. People who unsubscribe are never emailed again.
            </div>
            <textarea value={csvText} onChange={e => setCsvText(e.target.value)}
              placeholder="Paste CSV here or upload a file…"
              className="w-full px-3 py-2 border border-input bg-background rounded-lg text-sm font-mono resize-none min-h-[140px] focus:outline-none focus:ring-2 focus:ring-ring" />
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1 h-11" onClick={() => setImportOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-11" onClick={handleCSVImport} pending={saving} disabled={!csvText.trim()}>
                Import
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
