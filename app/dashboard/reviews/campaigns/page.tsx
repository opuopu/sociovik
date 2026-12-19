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
import { EmptyState, ErrorState } from '@/components/ux/states';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { sendReviewCampaign, useEmailConnected } from '@/lib/email';
import {
  Megaphone, Plus, Trash2, Send, RefreshCw, MessageSquare, Mail, Phone, Calendar,
} from 'lucide-react';

const CHANNEL_CONFIG: Record<string, { label: string; icon: any; color: string; bg: string }> = {
  email:     { label: 'Email',     icon: Mail,         color: 'text-info',  bg: 'bg-info-soft' },
  whatsapp:  { label: 'WhatsApp',  icon: MessageSquare, color: 'text-success', bg: 'bg-success-soft' },
  sms:       { label: 'SMS',       icon: Phone,        color: 'text-accent-foreground', bg: 'bg-accent' },
  multi:     { label: 'Multi-channel', icon: Megaphone, color: 'text-warning', bg: 'bg-warning-soft' },
};

const SEND_DISABLED_REASON = 'Email sending is not connected yet';

const STATUS_COLORS: Record<string, string> = {
  active: 'bg-success-soft text-success',
  draft: 'bg-muted text-muted-foreground',
  paused: 'bg-warning-soft text-warning',
  completed: 'bg-info-soft text-info',
  scheduled: 'bg-accent text-accent-foreground',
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
    else toast({ title: scheduleAt ? 'Campaign scheduled' : 'Draft saved (not sent)', variant: 'success' });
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
      variant: res.ended === 'refused' ? 'destructive' : 'success',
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
    toast({ title: 'Campaign deleted', variant: 'success' });
  };

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Review Campaigns"
        description={`${campaigns.length} campaigns · ${customerCount} customers`}
        actions={canManage && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4 mr-1.5" />New Campaign
          </Button>
        )}
      />

      <div className="space-y-6">
      {loadError && (
        <div className="rounded-xl border border-border/70 bg-card shadow-card">
          <ErrorState title="Could not load some data" message={loadError} onRetry={load} className="py-8" />
        </div>
      )}
      {!emailConnected && (
        <p className="rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning">Email sending is not connected yet. Campaigns can be saved as drafts only.</p>
      )}

      <LoadingSwap loading={loading} skeleton={
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Card key={i} className="p-5"><div className="flex items-center gap-4"><Skeleton className="h-11 w-11 rounded-lg" /><div className="flex-1 space-y-2"><Skeleton className="h-4 w-48" /><Skeleton className="h-3 w-28" /></div></div></Card>
          ))}
        </div>
      }>
      {() => campaigns.length === 0 ? (
        <Card>
          <EmptyState icon={Megaphone} title="No campaigns yet" description="Create your first review campaign."
            actionLabel={canManage ? 'Create Campaign' : undefined} onAction={canManage ? () => setCreateOpen(true) : undefined} />
        </Card>
      ) : (
        <MotionList className="space-y-3">
          {campaigns.map((camp) => {
            const cc = CHANNEL_CONFIG[camp.channel] ?? CHANNEL_CONFIG.email;
            const ChannelIcon = cc.icon;
            const blocked = sendBlockedReason(camp);
            const reallySent = !!camp.send_started_at;
            // Marked as sent before email sending existed, so its stored figures are not real.
            const neverSent = !reallySent && (camp.sent_count > 0 || camp.status === 'active');
            
            return (
              <Card key={camp.id} className="p-5 transition-shadow duration-200 hover:shadow-card-hover">
                <div className="flex flex-wrap items-start gap-4">
                  <div className={`w-11 h-11 ${cc.bg} rounded-lg flex items-center justify-center flex-shrink-0`}>
                    <ChannelIcon className={`w-5 h-5 ${cc.color}`} aria-hidden="true" />
                  </div>
                  <div className="flex-1 min-w-[10rem]">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <p className="break-words text-base font-semibold text-foreground">{camp.name}</p>
                      <Badge className={`border-transparent capitalize ${STATUS_COLORS[camp.status] ?? STATUS_COLORS.draft}`}>{camp.status}</Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">{cc.label} campaign</p>
                    {camp.scheduled_at && (
                      <p className="text-sm text-muted-foreground flex items-center gap-1 mt-0.5">
                        <Calendar className="w-3.5 h-3.5" aria-hidden="true" />{new Date(camp.scheduled_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </p>
                    )}
                  </div>

                  {/* Stats */}
                  <div className="hidden sm:grid grid-cols-4 gap-6 text-center">
                    {[
                      { label: 'Sent',     value: reallySent ? camp.sent_count ?? 0 : neverSent ? '—' : 0 },
                      { label: 'Opened',   value: reallySent || neverSent ? '—' : 0 },
                      { label: 'Clicked',  value: reallySent || neverSent ? '—' : 0 },
                      { label: 'Reviewed', value: reallySent || neverSent ? '—' : 0 },
                    ].map(st => (
                      <div key={st.label}>
                        <p className="text-base font-bold text-foreground tabular-nums">{st.value}</p>
                        <p className="text-xs text-muted-foreground">{st.label}</p>
                      </div>
                    ))}
                  </div>

                  <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:flex-shrink-0">
                    {(camp.status === 'draft' || camp.status === 'scheduled') && (
                      <Button size="sm" className="min-h-10" disabled={!!blocked || sendingId !== null} pending={sendingId === camp.id} title={blocked || undefined}
                        onClick={() => handleSend(camp.id)}>
                        <Send className="w-4 h-4 mr-1.5" />
                        Send Now
                      </Button>
                    )}
                    {canManage && camp.status === 'scheduled' && camp.send_requested_by && (
                      <Button variant="outline" size="sm" className="min-h-10" onClick={() => handleUnschedule(camp.id)}>Cancel schedule</Button>
                    )}
                    {canManage && (
                      <Button variant="outline" size="sm" className="min-h-10 min-w-10 border-destructive/40 text-destructive hover:bg-destructive-soft" aria-label="Delete campaign" onClick={() => handleDelete(camp.id)}>
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    )}
                  </div>
                </div>
                {neverSent && (
                  <p className="mt-3 text-xs text-warning">No emails went out: this campaign was started before email sending existed.</p>
                )}
                {reallySent && camp.status === 'active' && (
                  <p className="mt-3 text-xs text-muted-foreground">Sending. Emails that are still waiting go out automatically every hour.</p>
                )}
                {reallySent && camp.status === 'paused' && (
                  <p className="mt-3 text-xs text-warning">Stopped: the person who sent this campaign is no longer an admin or manager.</p>
                )}
                {(camp.status === 'draft' || camp.status === 'scheduled') && blocked && (
                  <p className="mt-2 text-xs text-muted-foreground">{blocked}</p>
                )}
              </Card>
            );
          })}
        </MotionList>
      )}
      </LoadingSwap>
      </div>

      {/* Create Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><Megaphone className="w-4 h-4 text-primary" />New Campaign</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div><label className="text-sm font-medium text-foreground mb-1.5 block">Campaign Name *</label>
              <Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Q3 Review Drive" className="h-11" /></div>
            <div><label className="text-sm font-medium text-foreground mb-1.5 block">Channel</label>
              <Select value={form.channel} onValueChange={v => setForm({ ...form, channel: v, template_id: '' })}>
                <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(CHANNEL_CONFIG).map(([v, c]) => <SelectItem key={v} value={v}>{c.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {templates.some(t => t.channel === form.channel || form.channel === 'multi') && (
              <div><label className="text-sm font-medium text-foreground mb-1.5 block">Template</label>
                <Select value={form.template_id} onValueChange={v => setForm({ ...form, template_id: v })}>
                  <SelectTrigger className="h-11"><SelectValue placeholder="Select template (optional)" /></SelectTrigger>
                  <SelectContent>{templates.filter(t => t.channel === form.channel || form.channel === 'multi').map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            )}
            <div>
              <label htmlFor="campaign-review-url" className="text-sm font-medium text-foreground mb-1.5 block">Review Link</label>
              <Input id="campaign-review-url" type="url" value={form.review_url} onChange={e => setForm({ ...form, review_url: e.target.value })}
                placeholder="https://g.page/r/your-business/review" className="h-11" />
              <p className="text-xs text-muted-foreground mt-1">The page where customers leave a review. It is needed to send the campaign.</p>
            </div>
            <div>
              <label htmlFor="campaign-schedule" className="text-sm font-medium text-foreground mb-1.5 block">Schedule</label>
              <input id="campaign-schedule" type="datetime-local" disabled={!emailConnected || form.channel !== 'email'}
                title={emailConnected ? undefined : SEND_DISABLED_REASON}
                value={form.schedule_at} onChange={e => setForm({ ...form, schedule_at: e.target.value })}
                className="w-full h-11 px-3 border border-input bg-background rounded-lg text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:bg-muted disabled:text-muted-foreground disabled:cursor-not-allowed" />
              <p className="text-xs text-muted-foreground mt-1">
                {!emailConnected ? SEND_DISABLED_REASON
                  : form.channel !== 'email' ? 'Only email campaigns can be scheduled'
                  : 'Optional. Sending starts within one hour after this time.'}
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1 h-11" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-11" onClick={handleCreate} pending={saving} disabled={!form.name.trim()}>
                {emailConnected && form.channel === 'email' && form.schedule_at ? 'Schedule' : 'Save Draft'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
