'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { PLATFORM_PUBLISH_CONFIG, QUEUE_PRESETS, nextFreeSlot, type PostQueue, type PostQueueItem, type PostStatus, type SocialAccount } from '@/lib/publish';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { MotionList } from '@/components/ux/motion-list';
import { PostRow, PostListLoading, RowIconButton } from '@/components/publish/post-row';
import { AccountPicker } from '@/components/publish/account-picker';
import { useNeedsApproval } from '@/components/publish/use-approval';
import { RequeueCard } from '@/components/publish/requeue-card';
import { listAllWorkspaceAccounts, submitPostsForApproval } from '@/lib/team-access';
import { APPROVAL_NOTICE } from '@/lib/compose-plan';
import {
  AlignLeft, Plus, Trash2, ChevronUp, ChevronDown, Clock,
  Play, Pause,
} from 'lucide-react';
import { useLocalisation } from '@/lib/use-localisation';
import { formatStamp } from '@/lib/localisation';

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_LABELS: Record<string, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };

export default function QueuePage() {
  const loc = useLocalisation();
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const { toast } = useToast();

  const [queues, setQueues] = useState<PostQueue[]>([]);
  const [queueItems, setQueueItems] = useState<Record<string, PostQueueItem[]>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeQueue, setActiveQueue] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [addItemOpen, setAddItemOpen] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', platform: '', schedule_times: [] as { day: string; time: string }[] });
  const [newItem, setNewItem] = useState({ content: '', accountId: '' });
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [postInfo, setPostInfo] = useState<Record<string, { status: PostStatus; error_message: string | null }>>({});
  const [saving, setSaving] = useState(false);
  const [accountsError, setAccountsError] = useState<string | null>(null);
  const approval = useNeedsApproval();

  const loadQueues = async () => {
    if (!workspace) return;
    const { data, error } = await supabase.from('post_queues').select('*').eq('workspace_id', workspace.id).order('created_at');
    if (error) {
      setLoadError(error.message);
      toast({ title: 'Could not load queues', description: error.message, variant: 'destructive' });
      setLoading(false);
      return;
    }
    setLoadError(null);
    const qs = (data ?? []) as PostQueue[];
    setQueues(qs);
    if (qs.length > 0 && !activeQueue) setActiveQueue(qs[0].id);

    const itemResults = await Promise.all(
      qs.map((q) => supabase.from('post_queue_items').select('*').eq('queue_id', q.id).order('position'))
    );
    const itemErr = itemResults.find((r) => r.error)?.error;
    if (itemErr) toast({ title: 'Could not load queue items', description: itemErr.message, variant: 'destructive' });
    const itemMap: Record<string, PostQueueItem[]> = {};
    qs.forEach((q, i) => { itemMap[q.id] = (itemResults[i].data ?? []) as PostQueueItem[]; });
    setQueueItems(itemMap);

    // Post state lives in publishing_posts (ADR-001)
    const postIds = Object.values(itemMap).flat().map((i) => i.post_id).filter(Boolean) as string[];
    if (postIds.length > 0) {
      const { data: posts } = await supabase.from('publishing_posts').select('id, status, error_message').in('id', postIds);
      const info: Record<string, { status: PostStatus; error_message: string | null }> = {};
      (posts ?? []).forEach((p: any) => { info[p.id] = { status: p.status, error_message: p.error_message }; });
      setPostInfo(info);
    } else {
      setPostInfo({});
    }
    setLoading(false);
  };

  useEffect(() => { loadQueues(); }, [workspace]);

  // Accounts the user may post to. A failed load shows an error with Retry, never another source.
  const loadAccounts = async () => {
    if (!workspace) return;
    setAccountsError(null);
    const res = await listAllWorkspaceAccounts(workspace.id);
    if (res.error) { setAccounts([]); setAccountsError(res.error); return; }
    setAccounts(res.accounts
      .filter((a) => a.can_post && a.is_active !== false && a.platform !== 'whatsapp' && (!a.connection_status || a.connection_status === 'connected'))
      .map((a) => ({
        id: a.id,
        platform: a.platform,
        account_username: a.username ?? '',
        account_display_name: a.name ?? '',
        is_active: true,
        connection_status: a.connection_status ?? undefined,
        user_id: a.connected_by ?? '',
      })));
  };

  useEffect(() => { loadAccounts(); }, [workspace]);

  const handleCreate = async () => {
    if (!workspace || !form.name.trim()) return;
    setSaving(true);
    try {
      const { data, error } = await supabase.from('post_queues').insert({
        workspace_id: workspace.id,
        name: form.name,
        description: form.description || null,
        platform: form.platform || null,
        schedule_times: form.schedule_times,
        is_active: true,
      }).select().single();
      if (error || !data) {
        toast({ title: 'Could not create queue', description: error?.message, variant: 'destructive' });
        return;
      }
      setCreateOpen(false);
      setForm({ name: '', description: '', platform: '', schedule_times: [] });
      await loadQueues();
      setActiveQueue(data.id);
    } finally {
      setSaving(false);
    }
  };

  const handleApplyPreset = (preset: typeof QUEUE_PRESETS[0]) => {
    setForm((f) => ({ ...f, name: preset.name, description: preset.description, schedule_times: preset.times }));
  };

  const toggleTime = (day: string, time: string) => {
    const exists = form.schedule_times.find((t) => t.day === day && t.time === time);
    if (exists) {
      setForm((f) => ({ ...f, schedule_times: f.schedule_times.filter((t) => !(t.day === day && t.time === time)) }));
    } else {
      setForm((f) => ({ ...f, schedule_times: [...f.schedule_times, { day, time }] }));
    }
  };

  const handleAddItem = async () => {
    if (!activeQueue || !workspace || !user || !newItem.content.trim()) return;
    const acct = accounts.find((a) => a.id === newItem.accountId);
    const q = queues.find((x) => x.id === activeQueue);
    if (!acct || !q) { toast({ title: 'Choose an account', variant: 'destructive' }); return; }
    if (!approval.ready) { toast({ title: 'Your role is still loading', description: 'Try again in a moment.', variant: 'destructive' }); return; }
    setSaving(true);
    try {
      const items = queueItems[activeQueue] ?? [];
      const taken = items.map((i) => i.scheduled_for).filter(Boolean) as string[];
      const slot = nextFreeSlot((q.schedule_times ?? []) as any, taken);
      if (!slot) { toast({ title: 'No free slot', description: 'Add schedule times to this queue first.', variant: 'destructive' }); return; }
      const slotIso = slot.toISOString();

      const { data: row, error: postErr } = await supabase.from('publishing_posts').insert({
        user_id: user.id,
        workspace_id: workspace.id,
        social_account_id: acct.id,
        platform: acct.platform,
        content: newItem.content,
        title: newItem.content.slice(0, 80),
        // A post that needs approval waits as a draft with its wanted time.
        status: approval.needs ? 'draft' : 'scheduled',
        scheduled_at: slotIso,
      }).select('id').single();
      if (postErr || !row) { toast({ title: 'Could not add post', description: postErr?.message, variant: 'destructive' }); return; }

      const nextPos = Math.max(0, ...items.map((i) => i.position ?? 0)) + 1;
      const { error: linkErr } = await supabase.from('post_queue_items').insert({
        queue_id: activeQueue,
        workspace_id: workspace.id,
        post_id: row.id,
        content: newItem.content,
        platform: acct.platform,
        position: nextPos,
        scheduled_for: slotIso,
        status: 'queued',
      });
      if (linkErr) {
        // Do not leave an unlinked scheduled post behind
        await supabase.from('publishing_posts').update({ status: 'cancelled' }).eq('id', row.id);
        toast({ title: 'Could not add post to queue', description: linkErr.message, variant: 'destructive' });
        return;
      }
      setAddItemOpen(false);
      setNewItem({ content: '', accountId: '' });
      let submitError: string | null = null;
      if (approval.needs) submitError = await submitPostsForApproval([row.id]);
      await loadQueues();
      if (submitError) {
        toast({ title: 'Added to the queue as a draft, not sent for approval', description: `${submitError} The draft is kept. Open Drafts and select Send for approval.`, variant: 'destructive' });
      } else if (approval.needs) {
        toast({ title: 'Sent for approval', variant: 'success', description: `${APPROVAL_NOTICE} Wanted time: ${formatStamp(slot, loc)}` });
      } else {
        toast({ title: 'Post added to queue', variant: 'success', description: `Scheduled for ${formatStamp(slot, loc)}` });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteItem = async (item: PostQueueItem) => {
    if (!window.confirm('Remove this post from the queue? It will be cancelled.')) return;
    if (item.post_id) {
      const { error: cErr } = await supabase.from('publishing_posts').update({ status: 'cancelled' }).eq('id', item.post_id).in('status', ['scheduled', 'draft']);
      if (cErr) { toast({ title: 'Could not cancel post', description: cErr.message, variant: 'destructive' }); return; }
    }
    const { error } = await supabase.from('post_queue_items').delete().eq('id', item.id);
    if (error) { toast({ title: 'Could not remove item', description: error.message, variant: 'destructive' }); return; }
    loadQueues();
  };

  const handleToggleQueue = async (q: PostQueue) => {
    const { error } = await supabase.from('post_queues').update({ is_active: !q.is_active }).eq('id', q.id);
    if (error) { toast({ title: 'Could not update queue', description: error.message, variant: 'destructive' }); return; }
    loadQueues();
  };

  const handleDeleteQueue = async (id: string) => {
    if (!window.confirm('Delete this queue? Its scheduled posts will be cancelled.')) return;
    const postIds = (queueItems[id] ?? []).map((i) => i.post_id).filter(Boolean) as string[];
    if (postIds.length > 0) {
      const { error: cErr } = await supabase.from('publishing_posts').update({ status: 'cancelled' }).in('id', postIds).in('status', ['scheduled', 'draft']);
      if (cErr) { toast({ title: 'Could not cancel queued posts', description: cErr.message, variant: 'destructive' }); return; }
    }
    const { error } = await supabase.from('post_queues').delete().eq('id', id);
    if (error) { toast({ title: 'Could not delete queue', description: error.message, variant: 'destructive' }); return; }
    if (activeQueue === id) setActiveQueue(null);
    loadQueues();
  };

  const handleMoveItem = async (item: PostQueueItem, dir: 'up' | 'down') => {
    const items = [...(queueItems[item.queue_id] ?? [])];
    const idx = items.findIndex((i) => i.id === item.id);
    if (dir === 'up' && idx === 0) return;
    if (dir === 'down' && idx === items.length - 1) return;
    const swapIdx = dir === 'up' ? idx - 1 : idx + 1;
    const newPos = items[swapIdx].position;
    const swapPos = item.position;
    const results = await Promise.all([
      supabase.from('post_queue_items').update({ position: newPos }).eq('id', item.id),
      supabase.from('post_queue_items').update({ position: swapPos }).eq('id', items[swapIdx].id),
    ]);
    const moveErr = results.find((r) => r.error)?.error;
    if (moveErr) toast({ title: 'Could not reorder', description: moveErr.message, variant: 'destructive' });
    loadQueues();
  };

  const active = queues.find((q) => q.id === activeQueue);
  const activeItems = activeQueue ? (queueItems[activeQueue] ?? []) : [];

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Publishing queues"
        description="Manage auto-publishing queues and slot assignments"
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" />New Queue
          </Button>
        }
      />

      <RequeueCard />

      {loading ? (
        <PostListLoading />
      ) : loadError ? (
        <ErrorState title="Could not load queues" message={loadError} onRetry={loadQueues} />
      ) : queues.length === 0 ? (
        <EmptyState
          icon={AlignLeft}
          title="No queues yet"
          description="Create publishing queues to auto-schedule posts at optimal times."
          actionLabel="Create first queue"
          onAction={() => setCreateOpen(true)}
        />
      ) : (
        <div className="flex flex-col gap-6 lg:flex-row">
          {/* Queue list */}
          <div className="lg:w-60 lg:shrink-0">
            <h2 className="mb-2 text-sm font-semibold text-muted-foreground lg:sr-only">Queues</h2>
            <div className="grid grid-cols-1 gap-2 min-[480px]:grid-cols-2 lg:grid-cols-1">
              {queues.map((q) => (
                <button key={q.id} onClick={() => setActiveQueue(q.id)} aria-pressed={activeQueue === q.id}
                  className={`w-full rounded-xl border px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${activeQueue === q.id ? 'border-primary/40 bg-accent' : 'border-border/70 bg-card hover:bg-secondary'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-semibold text-foreground">{q.name}</p>
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${q.is_active ? 'bg-success' : 'bg-muted-foreground/40'}`} title={q.is_active ? 'Active' : 'Paused'} />
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {queueItems[q.id]?.length ?? 0} posts{q.platform ? <span className="capitalize"> · {q.platform}</span> : null}
                  </p>
                </button>
              ))}
            </div>
          </div>

          {/* Active queue detail */}
          {active && (
            <div className="min-w-0 flex-1 space-y-4">
              {/* Queue header */}
              <div className="flex flex-col gap-4 rounded-xl border border-border/70 bg-card p-4 shadow-card sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold text-foreground">{active.name}</h2>
                  {active.description && <p className="text-sm text-muted-foreground">{active.description}</p>}
                  {(active.schedule_times as any[]).length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {(active.schedule_times as any[]).slice(0, 4).map((t: any, i: number) => (
                        <span key={i} className="rounded-full bg-info-soft px-2.5 py-0.5 text-xs font-semibold text-info">
                          {DAY_LABELS[t.day] ?? t.day} {t.time}
                        </span>
                      ))}
                      {(active.schedule_times as any[]).length > 4 && (
                        <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">+{(active.schedule_times as any[]).length - 4} more</span>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button variant="outline" size="sm" className="h-10" onClick={() => handleToggleQueue(active)}>
                    {active.is_active ? <><Pause className="mr-1.5 h-4 w-4" />Pause</> : <><Play className="mr-1.5 h-4 w-4" />Resume</>}
                  </Button>
                  <Button size="sm" className="h-10" onClick={() => setAddItemOpen(true)}>
                    <Plus className="mr-1.5 h-4 w-4" />Add Post
                  </Button>
                  <RowIconButton label="Delete queue" danger onClick={() => handleDeleteQueue(active.id)}>
                    <Trash2 className="h-4 w-4" />
                  </RowIconButton>
                </div>
              </div>

              {/* Queue items */}
              {activeItems.length === 0 ? (
                <EmptyState
                  icon={AlignLeft}
                  title="Queue is empty"
                  description="Add a post and it takes the next free slot."
                  actionLabel="Add first post"
                  onAction={() => setAddItemOpen(true)}
                  className="rounded-xl bg-secondary/60"
                />
              ) : (
                <MotionList className="space-y-2">
                  {activeItems.map((item, idx) => {
                    const info = item.post_id ? postInfo[item.post_id] : undefined;
                    return (
                      <PostRow
                        key={item.id}
                        platform={item.platform}
                        title={item.content}
                        meta={
                          <>
                            #{idx + 1}
                            {item.scheduled_for && (
                              <>
                                {' · '}
                                <Clock className="mr-1 inline h-3 w-3 align-[-1px]" aria-hidden="true" />
                                {formatStamp(item.scheduled_for, loc)}
                              </>
                            )}
                          </>
                        }
                        status={info?.status ?? 'queued'}
                        leading={
                          <div className="flex shrink-0 flex-col">
                            <RowIconButton label="Move up" onClick={() => handleMoveItem(item, 'up')} disabled={idx === 0}>
                              <ChevronUp className="h-4 w-4" />
                            </RowIconButton>
                            <RowIconButton label="Move down" onClick={() => handleMoveItem(item, 'down')} disabled={idx === activeItems.length - 1}>
                              <ChevronDown className="h-4 w-4" />
                            </RowIconButton>
                          </div>
                        }
                        actions={
                          <RowIconButton label="Remove from queue" danger onClick={() => handleDeleteItem(item)}>
                            <Trash2 className="h-4 w-4" />
                          </RowIconButton>
                        }
                      >
                        {info?.error_message && <p className="mt-1 truncate text-xs text-destructive">{info.error_message}</p>}
                      </PostRow>
                    );
                  })}
                </MotionList>
              )}
            </div>
          )}
        </div>
      )}

      {/* Create Queue Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><AlignLeft className="h-4 w-4 text-primary" />Create queue</DialogTitle></DialogHeader>
          <div className="space-y-4">
            {/* Presets */}
            <div>
              <label className="text-sm font-semibold text-foreground mb-2 block">Quick presets</label>
              <div className="grid grid-cols-2 gap-2">
                {QUEUE_PRESETS.map((preset) => (
                  <button key={preset.name} onClick={() => handleApplyPreset(preset)}
                    className="rounded-xl border border-border p-3 text-left transition-colors hover:border-primary/40 hover:bg-accent">
                    <p className="text-sm font-semibold text-foreground">{preset.name}</p>
                    <p className="text-xs text-muted-foreground">{preset.description}</p>
                  </button>
                ))}
              </div>
            </div>
            <div className="border-t border-border pt-4">
              <label className="text-sm font-semibold text-foreground mb-1.5 block">Queue Name *</label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Morning Queue" className="h-10" />
            </div>
            <div>
              <label className="text-sm font-semibold text-foreground mb-1.5 block">Platform (optional)</label>
              <Select value={form.platform || 'all'} onValueChange={(v) => setForm({ ...form, platform: v === 'all' ? '' : v })}>
                <SelectTrigger className="h-10 text-sm"><SelectValue placeholder="All platforms" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All platforms</SelectItem>
                  {Object.entries(PLATFORM_PUBLISH_CONFIG).map(([p, m]) => <SelectItem key={p} value={p}>{m.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-sm font-semibold text-foreground mb-2 block">Schedule Times ({form.schedule_times.length} set)</label>
              <div className="space-y-2">
                {['09:00', '12:00', '15:00', '19:00', '21:00'].map((time) => (
                  <div key={time} className="flex items-center gap-2">
                    <span className="w-12 font-mono text-xs text-muted-foreground">{time}</span>
                    <div className="grid min-w-0 flex-1 grid-cols-7 gap-1">
                      {DAYS.map((day) => {
                        const active = form.schedule_times.some((t) => t.day === day && t.time === time);
                        return (
                          <button key={day} onClick={() => toggleTime(day, time)} aria-pressed={active} aria-label={`${DAY_LABELS[day]} ${time}`}
                            className={`h-10 w-full rounded-lg text-xs font-semibold transition-colors ${active ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-accent'}`}>
                            {DAY_LABELS[day].slice(0, 2)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="h-10 flex-1" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="h-10 flex-1" onClick={handleCreate} pending={saving} disabled={!form.name.trim()}>
                Create Queue
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Add Item Dialog */}
      <Dialog open={addItemOpen} onOpenChange={setAddItemOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader><DialogTitle>Add post to queue</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div>
              <p id="queue-account-label" className="text-sm font-semibold text-foreground mb-1.5 block">Account *</p>
              {accountsError ? (
                <div role="alert" className="flex flex-col items-start gap-2 rounded-lg bg-destructive-soft p-3 text-sm text-destructive">
                  <p className="break-words">Could not load your accounts. {accountsError}</p>
                  <Button variant="outline" size="sm" onClick={loadAccounts}>Retry</Button>
                </div>
              ) : accounts.length === 0 ? (
                <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">No connected accounts you can post to.</p>
              ) : (
                <AccountPicker single idPrefix="queue-accounts" accounts={accounts.map((a) => ({
                  id: a.id, platform: a.platform, name: a.account_display_name, handle: a.account_username, connection_status: a.connection_status,
                }))} selected={newItem.accountId ? [newItem.accountId] : []} onChange={(ids) => setNewItem({ ...newItem, accountId: ids[0] ?? '' })} />
              )}
            </div>
            <div>
              <label className="text-sm font-semibold text-foreground mb-1.5 block">Content *</label>
              <textarea value={newItem.content} onChange={(e) => setNewItem({ ...newItem, content: e.target.value })}
                placeholder="Write your post content…"
                className="w-full px-3 py-2 border border-input bg-background rounded-lg text-sm resize-none focus:outline-none focus:ring-2 focus:ring-ring min-h-[100px]" />
            </div>
            {approval.needs && <p role="status" className="rounded-lg bg-info-soft p-3 text-sm text-info">{APPROVAL_NOTICE}</p>}
            <div className="flex gap-2">
              <Button variant="outline" className="h-10 flex-1" onClick={() => setAddItemOpen(false)}>Cancel</Button>
              <Button className="h-10 flex-1" onClick={handleAddItem} pending={saving} disabled={!newItem.content.trim() || !newItem.accountId || !approval.ready}>
                {approval.needs ? 'Send for approval' : 'Add to Queue'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
