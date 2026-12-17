'use client';

import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
    toast({ title: 'Customer added' });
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
      variant: imported === 0 ? 'destructive' : undefined,
    });
  };

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from('review_customers').delete().eq('id', id);
    if (error) {
      toast({ title: 'Could not delete customer', description: error.message, variant: 'destructive' });
      return;
    }
    setCustomers(prev => prev.filter(c => c.id !== id));
    toast({ title: 'Customer deleted' });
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
    <div className="p-6 lg:p-8 max-w-5xl space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Customers</h1>
          <p className="text-xs text-gray-500 mt-0.5">{customers.length} total · {filtered.length} shown</p>
        </div>
        <div className="flex gap-2">
          {selected.size > 0 && (
            <Button variant="outline" size="sm" className="h-9 border-red-200 text-red-600 text-xs" onClick={handleBulkDelete}>
              <Trash2 className="w-3.5 h-3.5 mr-1" />Delete {selected.size}
            </Button>
          )}
          <Button variant="outline" size="sm" className="h-9 border-gray-200" onClick={handleExport}><Download className="w-4 h-4 mr-1.5" />Export</Button>
          <Button variant="outline" size="sm" className="h-9 border-gray-200" onClick={() => setImportOpen(true)}><Upload className="w-4 h-4 mr-1.5" />Import CSV</Button>
          <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white" onClick={() => setCreateOpen(true)}><Plus className="w-4 h-4 mr-1.5" />Add Customer</Button>
        </div>
      </div>

      <div className="relative max-w-xs">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-300" />
        <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name, email, phone…" className="pl-9 h-9 border-gray-200 text-sm" />
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <Users className="w-12 h-12 text-gray-200 mb-3" />
          <p className="text-sm text-gray-400 mb-3">{customers.length === 0 ? 'No customers yet. Import a CSV or add manually.' : 'No results'}</p>
          {customers.length === 0 && <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" onClick={() => setImportOpen(true)}><Upload className="w-4 h-4 mr-1.5" />Import CSV</Button>}
        </div>
      ) : (
        <div className="bg-white border border-gray-100 rounded-xl overflow-hidden">
          <div className="grid grid-cols-[auto_1fr_1fr_1fr_auto_auto] gap-3 px-4 py-2 bg-gray-50 text-[10px] font-semibold text-gray-500 uppercase tracking-wider">
            <div /><div>Name</div><div>Email</div><div>Phone</div><div>Reviews</div><div />
          </div>
          <div className="divide-y divide-gray-50">
            {filtered.map((c) => (
              <div key={c.id} className="grid grid-cols-[auto_1fr_1fr_1fr_auto_auto] gap-3 items-center px-4 py-3 hover:bg-gray-50 group">
                <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggleSelect(c.id)}
                  className="w-4 h-4 rounded border-gray-300 text-blue-600 opacity-0 group-hover:opacity-100 transition-opacity" />
                <div>
                  <p className="text-sm font-medium text-gray-900">{c.name}</p>
                  <div className="flex flex-wrap gap-1 mt-0.5">
                    {isUnsubscribed(c) && <span className="text-[10px] bg-red-50 text-red-600 px-1.5 py-0.5 rounded">Unsubscribed</span>}
                    {c.tags.slice(0, 2).map(t => <span key={t} className="text-[10px] bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded">{t}</span>)}
                  </div>
                </div>
                <p className="text-xs text-gray-500 truncate">{c.email ?? '—'}</p>
                <p className="text-xs text-gray-500">{c.phone ?? '—'}</p>
                <div className="flex items-center gap-1">
                  <Star className="w-3 h-3 text-amber-400" />
                  <span className="text-xs font-medium text-gray-700">{c.review_count}</span>
                </div>
                <button onClick={() => handleDelete(c.id)} className="p-1.5 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-md opacity-0 group-hover:opacity-100 transition-all">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Add Customer Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Add Customer</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Name *</label>
              <Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Customer name" className="h-10 border-gray-200" /></div>
            <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Email</label>
              <Input value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} placeholder="email@example.com" className="h-10 border-gray-200" /></div>
            <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Phone</label>
              <Input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="+91 98765 43210" className="h-10 border-gray-200" /></div>
            <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Tags</label>
              <Input value={form.tags} onChange={e => setForm({ ...form, tags: e.target.value })} placeholder="vip, loyal, new (comma-separated)" className="h-10 border-gray-200 text-sm" /></div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleCreate} disabled={saving || !form.name.trim()}>
                {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Add'}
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
            <div className="p-3 bg-blue-50 rounded-xl text-xs text-blue-700">
              <p className="font-semibold mb-1">CSV Format</p>
              <p className="font-mono">name,email,phone,tags</p>
              <p className="font-mono">John Smith,john@example.com,+91 98765 43210,vip|loyal</p>
              <p className="mt-1">Only &quot;name&quot; is required. Put a cell in quotes if it contains a comma. Separate tags with |.</p>
            </div>
            <div className="p-3 bg-amber-50 rounded-xl text-xs text-amber-800">
              Only add people who have agreed to be contacted by you. Do not import purchased or scraped lists. People who unsubscribe are never emailed again.
            </div>
            <textarea value={csvText} onChange={e => setCsvText(e.target.value)}
              placeholder="Paste CSV here or upload a file…"
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs font-mono resize-none min-h-[140px] focus:outline-none focus:ring-2 focus:ring-blue-500" />
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setImportOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleCSVImport} disabled={saving || !csvText.trim()}>
                {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Import'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
