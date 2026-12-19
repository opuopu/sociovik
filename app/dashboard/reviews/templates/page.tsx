'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { Skeleton } from '@/components/ux/skeleton';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { MotionList } from '@/components/ux/motion-list';
import { EmptyState } from '@/components/ux/states';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { FileText, Plus, Trash2, Edit3, Copy, RefreshCw, Mail, MessageSquare, Phone, Star } from 'lucide-react';

const CHANNEL_CONFIG: Record<string, { label: string; icon: any; color: string; bg: string }> = {
  email:    { label: 'Email',    icon: Mail,          color: 'text-info',  bg: 'bg-info-soft' },
  whatsapp: { label: 'WhatsApp', icon: MessageSquare, color: 'text-success', bg: 'bg-success-soft' },
  sms:      { label: 'SMS',      icon: Phone,         color: 'text-accent-foreground', bg: 'bg-accent' },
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
    toast({ title: `${DEFAULT_TEMPLATES.length} starter templates added`, variant: 'success' });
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
    toast({ title: editTemplate ? 'Template updated' : 'Template created', variant: 'success' });
  };

  const handleDuplicate = async (t: any) => {
    if (!workspace) return;
    const { error } = await supabase.from('review_templates').insert({ workspace_id: workspace.id, name: `${t.name} (Copy)`, channel: t.channel, subject: t.subject, body: t.body, cta_text: t.cta_text });
    if (error) {
      toast({ title: 'Could not duplicate template', description: error.message, variant: 'destructive' });
      return;
    }
    load();
    toast({ title: 'Template duplicated', variant: 'success' });
  };

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from('review_templates').delete().eq('id', id);
    if (error) {
      toast({ title: 'Could not delete template', description: error.message, variant: 'destructive' });
      return;
    }
    setTemplates(prev => prev.filter(t => t.id !== id));
    toast({ title: 'Template deleted', variant: 'success' });
  };

  return (
    <PageContainer className="max-w-5xl animate-fade-up">
      <PageHeader
        title="Review Templates"
        icon={FileText}
        description="Email, WhatsApp, and SMS review request templates"
        actions={
          <>
            {templates.length === 0 && (
              <Button variant="outline" size="lg" onClick={handleSeed}>
                <FileText className="w-4 h-4 mr-1.5" />Load Starters
              </Button>
            )}
            <Button size="lg" onClick={openCreate}>
              <Plus className="w-4 h-4 mr-1.5" />New Template
            </Button>
          </>
        }
      />

      <LoadingSwap loading={loading} skeleton={
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Card key={i} className="p-5 space-y-3"><Skeleton className="h-10 w-48" /><Skeleton className="h-3 w-full" /><Skeleton className="h-3 w-3/4" /></Card>
          ))}
        </div>
      }>
      {() => templates.length === 0 ? (
        <Card>
          <EmptyState icon={FileText} title="No templates yet" description="Write a message once and reuse it in every campaign."
            actionLabel="Create Template" onAction={openCreate} />
        </Card>
      ) : (
        <MotionList className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {templates.map((t) => {
            const cc = CHANNEL_CONFIG[t.channel] ?? CHANNEL_CONFIG.email;
            return (
              <Card key={t.id} className="p-5 transition-shadow duration-200 hover:shadow-card-hover flex flex-col">
                <div className="flex items-start gap-3 mb-3">
                  <div className={`w-11 h-11 ${cc.bg} rounded-lg flex items-center justify-center flex-shrink-0`}>
                    <cc.icon className={`w-5 h-5 ${cc.color}`} aria-hidden="true" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="break-words text-base font-semibold text-foreground">{t.name}</p>
                    <Badge className={`${cc.bg} ${cc.color} border-transparent mt-1`}>{cc.label}</Badge>
                  </div>
                  {t.is_default && <Badge variant="warning" className="flex-shrink-0">Default</Badge>}
                </div>
                {t.subject && <p className="text-sm font-medium text-foreground mb-1 truncate">Subject: {t.subject}</p>}
                <p className="text-sm text-muted-foreground line-clamp-3 flex-1 leading-relaxed">{t.body}</p>
                <div className="border-t border-border/70 pt-4 mt-4 flex gap-2">
                  <Button variant="outline" size="sm" className="flex-1 min-h-10" onClick={() => openEdit(t)}><Edit3 className="w-4 h-4 mr-1.5" />Edit</Button>
                  <Button variant="outline" size="sm" className="min-h-10 min-w-10" aria-label={`Duplicate ${t.name}`} onClick={() => handleDuplicate(t)}><Copy className="w-4 h-4" /></Button>
                  <Button variant="outline" size="sm" className="min-h-10 min-w-10 border-destructive/40 text-destructive hover:bg-destructive-soft" aria-label={`Delete ${t.name}`} onClick={() => handleDelete(t.id)}><Trash2 className="w-4 h-4" /></Button>
                </div>
              </Card>
            );
          })}
        </MotionList>
      )}
      </LoadingSwap>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>{editTemplate ? 'Edit Template' : 'New Template'}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div><label className="text-sm font-medium text-foreground mb-1.5 block">Name *</label>
                <Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className="h-11" /></div>
              <div><label className="text-sm font-medium text-foreground mb-1.5 block">Channel</label>
                <Select value={form.channel} onValueChange={v => setForm({ ...form, channel: v })}>
                  <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(CHANNEL_CONFIG).map(([v, c]) => <SelectItem key={v} value={v}>{c.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            {form.channel === 'email' && (
              <div><label className="text-sm font-medium text-foreground mb-1.5 block">Email Subject</label>
                <Input value={form.subject} onChange={e => setForm({ ...form, subject: e.target.value })} placeholder="How was your experience?" className="h-11" /></div>
            )}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-sm font-medium text-foreground">Message Body *</label>
              </div>
              <textarea value={form.body} onChange={e => setForm({ ...form, body: e.target.value })}
                placeholder="Use {{customer_name}}, {{business_name}}, {{review_link}}, {{cta_button}} as variables."
                className="w-full px-3 py-2 border border-input bg-background rounded-lg text-sm resize-none focus:outline-none focus:ring-2 focus:ring-ring min-h-[120px]" />
              <div className="mt-2 rounded-lg bg-muted p-3">
                <p className="text-xs font-semibold text-muted-foreground mb-1">Preview (sample values, not real customer data)</p>
                <p className="text-xs text-muted-foreground mb-1">The review link shown here is only a sample. When a campaign is sent, {'{{review_link}}'} is replaced with the review link set on that campaign.</p>
                {form.channel === 'email' && form.subject && <p className="text-sm font-medium text-foreground mb-1">{renderSample(form.subject)}</p>}
                <p className="text-sm text-foreground whitespace-pre-wrap">{form.body ? renderSample(form.body, form.cta_text) : 'Start typing to see a preview.'}</p>
              </div>
              <p className="text-xs text-muted-foreground mt-1">Variables: &#123;&#123;customer_name&#125;&#125;, &#123;&#123;business_name&#125;&#125;, &#123;&#123;review_link&#125;&#125;, &#123;&#123;cta_button&#125;&#125;</p>
            </div>
            <div><label className="text-sm font-medium text-foreground mb-1.5 block">CTA Button Text</label>
              <Input value={form.cta_text} onChange={e => setForm({ ...form, cta_text: e.target.value })} className="h-11" /></div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1 h-11" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-11" onClick={handleSave} pending={saving} disabled={!form.name.trim() || !form.body.trim()}>
                {editTemplate ? 'Update' : 'Create'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
