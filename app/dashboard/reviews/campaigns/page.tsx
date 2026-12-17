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
import { sendReviewCampaign, useEmailConnected } from '@/lib/email';
import {
  Megaphone, Plus, Trash2, Send, RefreshCw, MessageSquare, Mail, Phone, Calendar,
} from 'lucide-react';

const CHANNEL_CONFIG: Record<string, { label: string; icon: any; color: string; bg: string }> = {
  email:     { label: 'Email',     icon: Mail,         color: 'text-blue-600',  bg: 'bg-blue-50' },
  whatsapp:  { label: 'WhatsApp',  icon: MessageSquare, color: 'text-green-600', bg: 'bg-green-50' },
  sms:       { label: 'SMS',       icon: Phone,        color: 'text-purple-600', bg: 'bg-purple-50' },
  multi:     { label: 'Multi-channel', icon: Megaphone, color: 'text-orange-600', bg: 'bg-orange-50' },
};

const SEND_DISABLED_REASON = 'Email sending is not connected yet';

const STATUS_COLORS: Record<string, string> = {
  active: 'bg-green-50 text-green-700 border-green-200',
  draft: 'bg-gray-100 text-gray-600 border-gray-200',
  paused: 'bg-amber-50 text-amber-700 border-amber-200',
  completed: 'bg-blue-50 text-blue-700 border-blue-200',
  scheduled: 'bg-purple-50 text-purple-700 border-purple-200',
};

const EMPTY_FORM = { name: '', channel: 'email', template_id: '', review_url: '', schedule_at: '' };

export default function CampaignsPage() {
  const { user } = useAuth();
  const { workspace, canDo } = useWorkspace();
  const emailConnected = useEmailConnected();
  const canManage = canDo('manage_campaigns');
  const { toast } = useToast();
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [customerCount, setCustomerCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [sendingId, setSendingId] = useState<string | null>(null);

  const load = async () => {
    if (!workspace) { setLoading(false); return; }
    const [campRes, tmplRes, custRes] = await Promise.all([
      supabase.from('review_campaigns').select('*').eq('workspace_id', workspace.id).order('created_at', { ascending: false }),
      supabase.from('review_templates').select('id, name, channel').eq('workspace_id', workspace.id),
      supabase.from('review_customers').select('id', { count: 'exact', head: true }).eq('workspace_id', workspace.id),
    ]);
    const err = campRes.error ?? tmplRes.error ?? custRes.error;
    setLoadError(err ? err.message : null);
    setCampaigns(campRes.data ?? []);
    setTemplates(tmplRes.data ?? []);
    setCustomerCount(custRes.count ?? 0);
    setLoading(false);
  };

  useEffect(() => { load(); }, [workspace]);

  // Saves a draft first. The server then checks it and schedules it when a time is chosen.
  const handleCreate = async () => {
    if (!workspace || !user || !form.name.trim()) return;
    const reviewUrl = form.review_url.trim();
    if (reviewUrl && !/^https:\/\/\S+$/.test(reviewUrl)) {
      toast({ title: 'Check the review link', description: 'It must start with https://', variant: 'destructive' });
      return;
    }
    const scheduleAt = emailConnected && form.channel === 'email' && form.schedule_at ? new Date(form.schedule_at) : null;
    if (scheduleAt && !(scheduleAt.getTime() > Date.now())) {
      toast({ title: 'Choose a time in the future', variant: 'destructive' });
      return;
    }
    setSaving(true);
    const { data: created, error } = await supabase.from('review_campaigns').insert({
      workspace_id: workspace.id,
      name: form.name.trim(),
      channel: form.channel,
      template_id: form.template_id || null,
      settings: reviewUrl ? { review_url: reviewUrl } : {},
      status: 'draft',
      created_by: user.id,
    }).select('id').single();
    if (error) {
      setSaving(false);
      toast({ title: 'Could not save draft', description: error.message, variant: 'destructive' });
      return;
    }
    const scheduleError = scheduleAt
      ? (await supabase.rpc('schedule_review_campaign', { p_campaign_id: created.id, p_at: scheduleAt.toISOString() })).error
      : null;
    setSaving(false);
    setCreateOpen(false);
    setForm(EMPTY_FORM);
    load();
    if (scheduleError) toast({ title: 'Saved as a draft, not scheduled', description: scheduleError.message, variant: 'destructive' });
    else toast({ title: scheduleAt ? 'Campaign scheduled' : 'Draft saved (not sent)' });
  };

  const handleSend = async (id: string) => {
    if (!window.confirm('Send this campaign now to all customers with an email address? This cannot be undone.')) return;
    setSendingId(id);
    const res = await sendReviewCampaign(id);
    setSendingId(null);
    load();
    if (res.error) {
      toast({ title: 'Campaign not sent', description: res.error, variant: 'destructive' });
      return;
    }
    const later: Record<string, string> = {
      limit: 'The daily email limit is reached. The rest is sent automatically later.',
      refused: 'The email service does not accept emails now. The rest is tried again every hour.',
      time: 'The rest is sent automatically within the next hours.',
      stopped: 'The campaign was stopped.',
    };
    toast({
      title: `${res.sent} email${res.sent === 1 ? '' : 's'} sent`,
      description: [res.failed > 0 ? `${res.failed} could not be confirmed or failed.` : '', later[res.ended] ?? ''].filter(Boolean).join(' ') || undefined,
      variant: res.ended === 'refused' ? 'destructive' : undefined,
    });
  };

  const handleUnschedule = async (id: string) => {
    const { error } = await supabase.rpc('schedule_review_campaign', { p_campaign_id: id, p_at: null });
    if (error) {
      toast({ title: 'Could not cancel the schedule', description: error.message, variant: 'destructive' });
      return;
    }
    load();
    toast({ title: 'Schedule cancelled. The campaign is a draft again.' });
  };

  // Empty when the campaign can be sent.
  const sendBlockedReason = (camp: any): string => {
    if (!emailConnected) return SEND_DISABLED_REASON;
    if (camp.channel !== 'email') return 'Only email campaigns can be sent';
    return canManage ? '' : 'Only an admin or manager can send campaigns';
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Delete this campaign?')) return;
    const { data, error } = await supabase.from('review_campaigns').delete().eq('id', id).select('id');
    if (error || !data?.length) {
      toast({ title: 'Could not delete campaign', description: error?.message ?? 'Only an admin or manager can delete campaigns.', variant: 'destructive' });
      return;
    }
    setCampaigns(prev => prev.filter(c => c.id !== id));
    toast({ title: 'Campaign deleted' });
  };

  return (
    <div className="p-6 lg:p-8 max-w-5xl space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Review Campaigns</h1>
          <p className="text-xs text-gray-500 mt-0.5">{campaigns.length} campaigns · {customerCount} customers</p>
        </div>
        {canManage && (
          <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white" onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4 mr-1.5" />New Campaign
          </Button>
        )}
      </div>

      {loadError && <p className="text-xs text-red-500">Could not load some data: {loadError}</p>}
      {!emailConnected && (
        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">Email sending is not connected yet. Campaigns can be saved as drafts only.</p>
      )}

      {loading ? (
        <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
      ) : campaigns.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <Megaphone className="w-12 h-12 text-gray-200 mb-3" />
          <p className="text-sm text-gray-400 mb-3">No campaigns yet. Create your first review campaign.</p>
          {canManage && (
            <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4 mr-1.5" />Create Campaign
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {campaigns.map((camp) => {
            const cc = CHANNEL_CONFIG[camp.channel] ?? CHANNEL_CONFIG.email;
            const ChannelIcon = cc.icon;
            const blocked = sendBlockedReason(camp);
            const reallySent = !!camp.send_started_at;
            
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
                      { label: 'Sent',     value: camp.sent_count ?? 0 },
                      { label: 'Opened',   value: reallySent ? '—' : camp.opened_count ?? 0 },
                      { label: 'Clicked',  value: reallySent ? '—' : camp.clicked_count ?? 0 },
                      { label: 'Reviewed', value: reallySent ? '—' : camp.reviewed_count ?? 0 },
                    ].map(st => (
                      <div key={st.label}>
                        <p className="text-sm font-bold text-gray-900">{st.value}</p>
                        <p className="text-[10px] text-gray-400">{st.label}</p>
                      </div>
                    ))}
                  </div>

                  <div className="flex gap-2 flex-shrink-0">
                    {(camp.status === 'draft' || camp.status === 'scheduled') && (
                      <Button size="sm" className="h-8 bg-blue-600 text-white text-xs" disabled={!!blocked || sendingId !== null} title={blocked || undefined}
                        onClick={() => handleSend(camp.id)}>
                        {sendingId === camp.id ? <RefreshCw className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Send className="w-3.5 h-3.5 mr-1" />}
                        {sendingId === camp.id ? 'Sending...' : 'Send Now'}
                      </Button>
                    )}
                    {canManage && camp.status === 'scheduled' && camp.send_requested_by && (
                      <Button variant="outline" size="sm" className="h-8 border-gray-200 text-xs" onClick={() => handleUnschedule(camp.id)}>Cancel schedule</Button>
                    )}
                    {canManage && (
                      <Button variant="outline" size="sm" className="h-8 border-red-200 text-red-500 hover:bg-red-50 text-xs" aria-label="Delete campaign" onClick={() => handleDelete(camp.id)}>
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
                {!reallySent && (camp.sent_count > 0 || camp.status === 'active') && (
                  <p className="mt-3 text-[11px] text-amber-700">Not sent: these figures were recorded before email sending existed and do not reflect real deliveries.</p>
                )}
                {reallySent && camp.status === 'active' && (
                  <p className="mt-3 text-[11px] text-gray-500">Sending. Emails that are still waiting go out automatically every hour.</p>
                )}
                {reallySent && camp.status === 'paused' && (
                  <p className="mt-3 text-[11px] text-amber-700">Stopped: the person who sent this campaign is no longer an admin or manager.</p>
                )}
                {(camp.status === 'draft' || camp.status === 'scheduled') && blocked && (
                  <p className="mt-2 text-[11px] text-gray-400">{blocked}</p>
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
              <Select value={form.channel} onValueChange={v => setForm({ ...form, channel: v, template_id: '' })}>
                <SelectTrigger className="h-10 border-gray-200"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(CHANNEL_CONFIG).map(([v, c]) => <SelectItem key={v} value={v}>{c.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {templates.some(t => t.channel === form.channel || form.channel === 'multi') && (
              <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Template</label>
                <Select value={form.template_id} onValueChange={v => setForm({ ...form, template_id: v })}>
                  <SelectTrigger className="h-10 border-gray-200"><SelectValue placeholder="Select template (optional)" /></SelectTrigger>
                  <SelectContent>{templates.filter(t => t.channel === form.channel || form.channel === 'multi').map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            )}
            <div>
              <label htmlFor="campaign-review-url" className="text-xs font-semibold text-gray-700 mb-1.5 block">Review Link</label>
              <Input id="campaign-review-url" type="url" value={form.review_url} onChange={e => setForm({ ...form, review_url: e.target.value })}
                placeholder="https://g.page/r/your-business/review" className="h-10 border-gray-200" />
              <p className="text-[10px] text-gray-400 mt-1">The page where customers leave a review. It is needed to send the campaign.</p>
            </div>
            <div>
              <label htmlFor="campaign-schedule" className="text-xs font-semibold text-gray-700 mb-1.5 block">Schedule</label>
              <input id="campaign-schedule" type="datetime-local" disabled={!emailConnected || form.channel !== 'email'}
                title={emailConnected ? undefined : SEND_DISABLED_REASON}
                value={form.schedule_at} onChange={e => setForm({ ...form, schedule_at: e.target.value })}
                className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm disabled:bg-gray-50 disabled:text-gray-400 disabled:cursor-not-allowed" />
              <p className="text-[10px] text-gray-400 mt-1">
                {!emailConnected ? SEND_DISABLED_REASON
                  : form.channel !== 'email' ? 'Only email campaigns can be scheduled'
                  : 'Optional. Sending starts within one hour after this time.'}
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleCreate} disabled={saving || !form.name.trim()}>
                {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : emailConnected && form.channel === 'email' && form.schedule_at ? 'Schedule' : 'Save Draft'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
