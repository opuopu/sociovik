'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { FileText, Plus, Trash2, Edit3, Copy, RefreshCw, Mail, MessageSquare, Phone, Star } from 'lucide-react';

const CHANNEL_CONFIG: Record<string, { label: string; icon: any; color: string; bg: string }> = {
  email:    { label: 'Email',    icon: Mail,          color: 'text-blue-600',  bg: 'bg-blue-50' },
  whatsapp: { label: 'WhatsApp', icon: MessageSquare, color: 'text-green-600', bg: 'bg-green-50' },
  sms:      { label: 'SMS',      icon: Phone,         color: 'text-purple-600', bg: 'bg-purple-50' },
};

const DEFAULT_TEMPLATES = [
  { name: 'Post-Purchase Email', channel: 'email', subject: 'How was your experience with us?', body: `Hi {{customer_name}},\n\nThank you for choosing {{business_name}}! We hope you had a great experience.\n\nWe'd love to hear your feedback — it takes less than 2 minutes and helps us serve you better.\n\n{{cta_button}}\n\nThank you,\n{{business_name}} Team`, cta_text: 'Leave a Review' },
  { name: 'WhatsApp Follow-Up', channel: 'whatsapp', subject: null, body: `Hi {{customer_name}} 👋\n\nThank you for visiting {{business_name}}! We hope we exceeded your expectations.\n\nCould you take 30 seconds to share your experience? Your review means the world to us! ⭐⭐⭐⭐⭐\n\n{{review_link}}`, cta_text: 'Share Your Experience' },
  { name: 'SMS Review Request', channel: 'sms', subject: null, body: `Hi {{customer_name}}, thanks for choosing {{business_name}}! Please leave us a review: {{review_link}}. Reply STOP to opt out.`, cta_text: 'Review Now' },
];

const SAMPLE_VALUES: Record<string, string> = {
  customer_name: 'Alex Sample',
  business_name: 'Your Business',
  review_link: 'https://example.com/review',
};

function renderSample(text: string, cta?: string) {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, key) => {
    if (key === 'cta_button') return `[${cta || 'Leave a Review'}]`;
    return SAMPLE_VALUES[key] ?? m;
  });
}

export default function ReviewTemplatesPage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const { toast } = useToast();
  const [templates, setTemplates] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [editTemplate, setEditTemplate] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', channel: 'email', subject: '', body: '', cta_text: 'Leave a Review' });

  const load = async () => {
    if (!workspace) { setLoading(false); return; }
    const { data, error } = await supabase.from('review_templates').select('*').eq('workspace_id', workspace.id).order('created_at', { ascending: false });
    if (error) toast({ title: 'Could not load templates', description: error.message, variant: 'destructive' });
    setTemplates(data ?? []);
    setLoading(false);
  };

  useEffect(() => { load(); }, [workspace]);

  const handleSeed = async () => {
    if (!workspace) return;
    const { error } = await supabase.from('review_templates').insert(DEFAULT_TEMPLATES.map(t => ({ ...t, workspace_id: workspace.id })));
    if (error) {
      toast({ title: 'Could not add starter templates', description: error.message, variant: 'destructive' });
      return;
    }
    load();
    toast({ title: `${DEFAULT_TEMPLATES.length} starter templates added` });
  };

  const openCreate = () => {
    setEditTemplate(null);
    setForm({ name: '', channel: 'email', subject: '', body: '', cta_text: 'Leave a Review' });
    setCreateOpen(true);
  };

  const openEdit = (t: any) => {
    setEditTemplate(t);
    setForm({ name: t.name, channel: t.channel, subject: t.subject ?? '', body: t.body, cta_text: t.cta_text ?? 'Leave a Review' });
    setCreateOpen(true);
  };

  const handleSave = async () => {
    if (!workspace || !form.name.trim() || !form.body.trim()) return;
    setSaving(true);
    const payload = { workspace_id: workspace.id, name: form.name, channel: form.channel, subject: form.subject || null, body: form.body, cta_text: form.cta_text };
    const { error } = editTemplate
      ? await supabase.from('review_templates').update(payload).eq('id', editTemplate.id)
      : await supabase.from('review_templates').insert(payload);
    setSaving(false);
    if (error) {
      toast({ title: 'Could not save template', description: error.message, variant: 'destructive' });
      return;
    }
    setCreateOpen(false);
    load();
    toast({ title: editTemplate ? 'Template updated' : 'Template created' });
  };

  const handleDuplicate = async (t: any) => {
    if (!workspace) return;
    const { error } = await supabase.from('review_templates').insert({ workspace_id: workspace.id, name: `${t.name} (Copy)`, channel: t.channel, subject: t.subject, body: t.body, cta_text: t.cta_text });
    if (error) {
      toast({ title: 'Could not duplicate template', description: error.message, variant: 'destructive' });
      return;
    }
    load();
    toast({ title: 'Template duplicated' });
  };

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from('review_templates').delete().eq('id', id);
    if (error) {
      toast({ title: 'Could not delete template', description: error.message, variant: 'destructive' });
      return;
    }
    setTemplates(prev => prev.filter(t => t.id !== id));
    toast({ title: 'Template deleted' });
  };

  return (
    <div className="p-6 lg:p-8 max-w-5xl space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Review Templates</h1>
          <p className="text-xs text-gray-500 mt-0.5">Email, WhatsApp, and SMS review request templates</p>
        </div>
        <div className="flex gap-2">
          {templates.length === 0 && (
            <Button variant="outline" size="sm" className="h-9 border-gray-200 text-xs" onClick={handleSeed}>
              <FileText className="w-4 h-4 mr-1.5" />Load Starters
            </Button>
          )}
          <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white" onClick={openCreate}>
            <Plus className="w-4 h-4 mr-1.5" />New Template
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
      ) : templates.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <FileText className="w-12 h-12 text-gray-200 mb-3" />
          <p className="text-sm text-gray-400 mb-3">No templates yet</p>
          <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" onClick={openCreate}><Plus className="w-4 h-4 mr-1.5" />Create Template</Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {templates.map((t) => {
            const cc = CHANNEL_CONFIG[t.channel] ?? CHANNEL_CONFIG.email;
            return (
              <div key={t.id} className="bg-white border border-gray-100 rounded-xl p-4 hover:shadow-md transition-all group flex flex-col">
                <div className="flex items-start gap-3 mb-3">
                  <div className={`w-9 h-9 ${cc.bg} rounded-xl flex items-center justify-center flex-shrink-0`}>
                    <cc.icon className={`w-4 h-4 ${cc.color}`} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-900">{t.name}</p>
                    <Badge className={`text-[10px] ${cc.bg} ${cc.color} border-0 mt-0.5`}>{cc.label}</Badge>
                  </div>
                  {t.is_default && <Badge className="text-[10px] bg-amber-50 text-amber-700 border-0 flex-shrink-0">Default</Badge>}
                </div>
                {t.subject && <p className="text-xs font-medium text-gray-600 mb-1 truncate">Subject: {t.subject}</p>}
                <p className="text-xs text-gray-500 line-clamp-3 flex-1 leading-relaxed">{t.body}</p>
                <div className="border-t border-gray-50 pt-3 mt-3 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                  <Button variant="outline" size="sm" className="flex-1 h-8 border-gray-200 text-xs" onClick={() => openEdit(t)}><Edit3 className="w-3 h-3 mr-1" />Edit</Button>
                  <Button variant="outline" size="sm" className="h-8 border-gray-200 text-xs" onClick={() => handleDuplicate(t)}><Copy className="w-3 h-3" /></Button>
                  <Button variant="outline" size="sm" className="h-8 border-red-200 text-red-500 text-xs" onClick={() => handleDelete(t.id)}><Trash2 className="w-3 h-3" /></Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>{editTemplate ? 'Edit Template' : 'New Template'}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Name *</label>
                <Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className="h-10 border-gray-200" /></div>
              <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Channel</label>
                <Select value={form.channel} onValueChange={v => setForm({ ...form, channel: v })}>
                  <SelectTrigger className="h-10 border-gray-200"><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(CHANNEL_CONFIG).map(([v, c]) => <SelectItem key={v} value={v}>{c.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            {form.channel === 'email' && (
              <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Email Subject</label>
                <Input value={form.subject} onChange={e => setForm({ ...form, subject: e.target.value })} placeholder="How was your experience?" className="h-10 border-gray-200" /></div>
            )}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-gray-700">Message Body *</label>
              </div>
              <textarea value={form.body} onChange={e => setForm({ ...form, body: e.target.value })}
                placeholder="Use {{customer_name}}, {{business_name}}, {{review_link}}, {{cta_button}} as variables."
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-[120px]" />
              <div className="mt-2 border border-gray-100 rounded-lg bg-gray-50 p-3">
                <p className="text-[10px] font-semibold text-gray-500 mb-1">Preview (sample values, not real customer data)</p>
                <p className="text-[10px] text-gray-400 mb-1">The review link shown here is only a sample. When a campaign is sent, {'{{review_link}}'} is replaced with the review link set on that campaign.</p>
                {form.channel === 'email' && form.subject && <p className="text-xs font-medium text-gray-700 mb-1">{renderSample(form.subject)}</p>}
                <p className="text-xs text-gray-600 whitespace-pre-wrap">{form.body ? renderSample(form.body, form.cta_text) : 'Start typing to see a preview.'}</p>
              </div>
              <p className="text-[10px] text-gray-400 mt-1">Variables: &#123;&#123;customer_name&#125;&#125;, &#123;&#123;business_name&#125;&#125;, &#123;&#123;review_link&#125;&#125;, &#123;&#123;cta_button&#125;&#125;</p>
            </div>
            <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">CTA Button Text</label>
              <Input value={form.cta_text} onChange={e => setForm({ ...form, cta_text: e.target.value })} className="h-10 border-gray-200" /></div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleSave} disabled={saving || !form.name.trim() || !form.body.trim()}>
                {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : editTemplate ? 'Update' : 'Create'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
