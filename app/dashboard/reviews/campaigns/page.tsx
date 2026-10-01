'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import {
  Megaphone, Plus, Trash2, Play, Pause, Send, Clock, RefreshCw,
  CheckCircle, Eye, MousePointer, Star, MessageSquare, Mail, Phone,
  Sparkles, Copy, Calendar,
} from 'lucide-react';

const CHANNEL_CONFIG: Record<string, { label: string; icon: any; color: string; bg: string }> = {
  email:     { label: 'Email',     icon: Mail,         color: 'text-blue-600',  bg: 'bg-blue-50' },
  whatsapp:  { label: 'WhatsApp',  icon: MessageSquare, color: 'text-green-600', bg: 'bg-green-50' },
  sms:       { label: 'SMS',       icon: Phone,        color: 'text-purple-600', bg: 'bg-purple-50' },
  multi:     { label: 'Multi-channel', icon: Megaphone, color: 'text-orange-600', bg: 'bg-orange-50' },
};

const STATUS_COLORS: Record<string, string> = {
  active: 'bg-green-50 text-green-700 border-green-200',
  draft: 'bg-gray-100 text-gray-600 border-gray-200',
  paused: 'bg-amber-50 text-amber-700 border-amber-200',
  completed: 'bg-blue-50 text-blue-700 border-blue-200',
  scheduled: 'bg-purple-50 text-purple-700 border-purple-200',
};

export default function CampaignsPage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const { toast } = useToast();
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', channel: 'email', template_id: '', scheduled_at: '' });

  const load = async () => {
    if (!workspace) return;
    const [campRes, tmplRes, custRes] = await Promise.all([
      supabase.from('review_campaigns').select('*').eq('workspace_id', workspace.id).order('created_at', { ascending: false }),
      supabase.from('review_templates').select('id, name, channel').eq('workspace_id', workspace.id),
      supabase.from('review_customers').select('id', { count: 'exact' }).eq('workspace_id', workspace.id),
    ]);
    setCampaigns(campRes.data ?? []);
    setTemplates(tmplRes.data ?? []);
    setCustomers(custRes.data ?? []);
    setLoading(false);
  };

  useEffect(() => { load(); }, [workspace]);

  const handleCreate = async () => {
    if (!workspace || !form.name.trim()) return;
    setSaving(true);
    await supabase.from('review_campaigns').insert({
      workspace_id: workspace.id,
      name: form.name,
      channel: form.channel,
      template_id: form.template_id || null,
      scheduled_at: form.scheduled_at ? new Date(form.scheduled_at).toISOString() : null,
      status: form.scheduled_at ? 'scheduled' : 'draft',
      created_by: user!.id,
    });
    setSaving(false);
    setCreateOpen(false);
    setForm({ name: '', channel: 'email', template_id: '', scheduled_at: '' });
    load();
    toast({ title: 'Campaign created' });
  };

  const handleToggle = async (camp: any) => {
    const newStatus = camp.status === 'active' ? 'paused' : 'active';
    await supabase.from('review_campaigns').update({ status: newStatus }).eq('id', camp.id);
    load();
    toast({ title: newStatus === 'active' ? 'Campaign activated' : 'Campaign paused' });
  };

  const handleSend = async (camp: any) => {
    // Simulate sending to all customers
    const { count } = await supabase.from('review_customers').select('id', { count: 'exact' }).eq('workspace_id', workspace!.id);
    await supabase.from('review_campaigns').update({
      status: 'active',
      sent_count: count ?? 0,
    }).eq('id', camp.id);
    toast({ title: `Sending to ${count ?? 0} customers…` });
    load();
  };

  const handleDelete = async (id: string) => {
    await supabase.from('review_campaigns').delete().eq('id', id);
    setCampaigns(prev => prev.filter(c => c.id !== id));
    toast({ title: 'Campaign deleted' });
  };

  return (
    <div className="p-6 lg:p-8 max-w-5xl space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Review Campaigns</h1>
          <p className="text-xs text-gray-500 mt-0.5">{campaigns.length} campaigns · {customers.length} customers</p>
        </div>
        <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white" onClick={() => setCreateOpen(true)}>
          <Plus className="w-4 h-4 mr-1.5" />New Campaign
        </Button>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
      ) : campaigns.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <Megaphone className="w-12 h-12 text-gray-200 mb-3" />
          <p className="text-sm text-gray-400 mb-3">No campaigns yet. Create your first review campaign.</p>
          <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4 mr-1.5" />Create Campaign
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {campaigns.map((camp) => {
            const cc = CHANNEL_CONFIG[camp.channel] ?? CHANNEL_CONFIG.email;
            const ChannelIcon = cc.icon;
            const convRate = camp.sent_count > 0 ? ((camp.reviewed_count / camp.sent_count) * 100).toFixed(1) : '0';
            return (
              <div key={camp.id} className="bg-white border border-gray-100 rounded-xl p-4 hover:shadow-sm transition-all">
                <div className="flex items-start gap-4">
                  <div className={`w-10 h-10 ${cc.bg} rounded-xl flex items-center justify-center flex-shrink-0`}>
                    <ChannelIcon className={`w-5 h-5 ${cc.color}`} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <p className="text-sm font-semibold text-gray-900">{camp.name}</p>
                      <Badge className={`text-[10px] border capitalize ${STATUS_COLORS[camp.status] ?? STATUS_COLORS.draft}`}>{camp.status}</Badge>
                    </div>
                    <p className="text-xs text-gray-400">{cc.label} campaign</p>
                    {camp.scheduled_at && (
                      <p className="text-xs text-gray-400 flex items-center gap-1 mt-0.5">
                        <Calendar className="w-3 h-3" />{new Date(camp.scheduled_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </p>
                    )}
                  </div>

                  {/* Stats */}
                  <div className="hidden sm:grid grid-cols-4 gap-4 text-center">
                    {[
                      { icon: Send,         label: 'Sent',     value: camp.sent_count ?? 0 },
                      { icon: Eye,          label: 'Opened',   value: camp.opened_count ?? 0 },
                      { icon: MousePointer, label: 'Clicked',  value: camp.clicked_count ?? 0 },
                      { icon: Star,         label: 'Reviewed', value: camp.reviewed_count ?? 0 },
                    ].map(s => (
                      <div key={s.label}>
                        <p className="text-sm font-bold text-gray-900">{s.value}</p>
                        <p className="text-[10px] text-gray-400">{s.label}</p>
                      </div>
                    ))}
                  </div>

                  <div className="flex gap-2 flex-shrink-0">
                    {camp.status === 'draft' && (
                      <Button size="sm" className="h-8 bg-blue-600 hover:bg-blue-700 text-white text-xs" onClick={() => handleSend(camp)}>
                        <Send className="w-3.5 h-3.5 mr-1" />Send Now
                      </Button>
                    )}
                    {(camp.status === 'active' || camp.status === 'paused') && (
                      <Button variant="outline" size="sm" className="h-8 border-gray-200 text-xs" onClick={() => handleToggle(camp)}>
                        {camp.status === 'active' ? <><Pause className="w-3.5 h-3.5 mr-1" />Pause</> : <><Play className="w-3.5 h-3.5 mr-1" />Resume</>}
                      </Button>
                    )}
                    <Button variant="outline" size="sm" className="h-8 border-red-200 text-red-500 hover:bg-red-50 text-xs" onClick={() => handleDelete(camp.id)}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
                {camp.sent_count > 0 && (
                  <div className="mt-3 flex items-center gap-2">
                    <div className="flex-1 h-1.5 bg-gray-100 rounded-full">
                      <div className="h-full bg-green-400 rounded-full transition-all" style={{ width: `${convRate}%` }} />
                    </div>
                    <span className="text-xs text-gray-500">{convRate}% conversion</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Create Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><Megaphone className="w-4 h-4 text-blue-600" />New Campaign</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Campaign Name *</label>
              <Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Q3 Review Drive" className="h-10 border-gray-200" /></div>
            <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Channel</label>
              <Select value={form.channel} onValueChange={v => setForm({ ...form, channel: v })}>
                <SelectTrigger className="h-10 border-gray-200"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(CHANNEL_CONFIG).map(([v, c]) => <SelectItem key={v} value={v}>{c.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {templates.length > 0 && (
              <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Template</label>
                <Select value={form.template_id} onValueChange={v => setForm({ ...form, template_id: v })}>
                  <SelectTrigger className="h-10 border-gray-200"><SelectValue placeholder="Select template (optional)" /></SelectTrigger>
                  <SelectContent>{templates.map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            )}
            <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Schedule (optional)</label>
              <input type="datetime-local" value={form.scheduled_at} onChange={e => setForm({ ...form, scheduled_at: e.target.value })}
                className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" /></div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleCreate} disabled={saving || !form.name.trim()}>
                {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Create Campaign'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
