'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { PLATFORM_PUBLISH_CONFIG, QUEUE_PRESETS, STATUS_CONFIG, nextFreeSlot, type PostQueue, type PostQueueItem, type PostStatus, type SocialAccount } from '@/lib/publish';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  AlignLeft, Plus, Trash2, ChevronUp, ChevronDown, Clock,
  Edit3, Play, Pause, RefreshCw, CheckCircle, Sparkles, X,
  GripVertical, ArrowRight, Settings,
} from 'lucide-react';

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_LABELS: Record<string, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };

export default function QueuePage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const { toast } = useToast();

  const [queues, setQueues] = useState<PostQueue[]>([]);
  const [queueItems, setQueueItems] = useState<Record<string, PostQueueItem[]>>({});
  const [loading, setLoading] = useState(true);
  const [activeQueue, setActiveQueue] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [addItemOpen, setAddItemOpen] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', platform: '', schedule_times: [] as { day: string; time: string }[] });
  const [newItem, setNewItem] = useState({ content: '', accountId: '' });
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [postInfo, setPostInfo] = useState<Record<string, { status: PostStatus; error_message: string | null }>>({});
  const [saving, setSaving] = useState(false);

  const loadQueues = async () => {
    if (!workspace) return;
    const { data, error } = await supabase.from('post_queues').select('*').eq('workspace_id', workspace.id).order('created_at');
    if (error) {
      toast({ title: 'Could not load queues', description: error.message, variant: 'destructive' });
      setLoading(false);
      return;
    }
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

  useEffect(() => {
    if (!user) return;
    supabase.from('social_accounts').select('*').eq('user_id', user.id).eq('is_active', true).eq('connection_status', 'connected')
      .then(({ data }) => setAccounts(((data ?? []) as SocialAccount[]).filter((a) => a.platform !== 'whatsapp')));
  }, [user]);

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
        status: 'scheduled',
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
      await loadQueues();
      toast({ title: 'Post added to queue', description: `Scheduled for ${slot.toLocaleString('en-IN')}` });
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
    <div className="p-6 lg:p-8 max-w-7xl animate-fade-in">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Publishing Queues</h1>
          <p className="text-xs text-gray-500 mt-0.5">Manage auto-publishing queues and slot assignments</p>
        </div>
        <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white" onClick={() => setCreateOpen(true)}>
          <Plus className="w-4 h-4 mr-1.5" />New Queue
        </Button>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
      ) : queues.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <div className="w-16 h-16 bg-blue-50 rounded-2xl flex items-center justify-center mb-4">
            <AlignLeft className="w-8 h-8 text-blue-300" />
          </div>
          <h3 className="text-sm font-semibold text-gray-900 mb-2">No queues yet</h3>
          <p className="text-xs text-gray-400 mb-4 max-w-xs">Create publishing queues to auto-schedule posts at optimal times.</p>
          <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4 mr-1.5" />Create First Queue
          </Button>
        </div>
      ) : (
        <div className="flex gap-5">
          {/* Queue list */}
          <div className="w-56 flex-shrink-0 space-y-2">
            <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider px-1 mb-2">Queues</p>
            {queues.map((q) => (
              <button key={q.id} onClick={() => setActiveQueue(q.id)}
                className={`w-full text-left px-3 py-3 rounded-xl transition-colors ${activeQueue === q.id ? 'bg-blue-50 border border-blue-100' : 'bg-white border border-gray-100 hover:border-gray-200'}`}>
                <div className="flex items-center justify-between mb-1">
                  <p className="text-sm font-semibold text-gray-900 truncate">{q.name}</p>
                  <div className={`w-2 h-2 rounded-full flex-shrink-0 ml-2 ${q.is_active ? 'bg-green-400' : 'bg-gray-300'}`} />
                </div>
                <p className="text-xs text-gray-400">{queueItems[q.id]?.length ?? 0} posts</p>
                {q.platform && (
                  <Badge className="text-[10px] bg-gray-100 text-gray-600 border-0 capitalize mt-1">{q.platform}</Badge>
                )}
              </button>
            ))}
          </div>

          {/* Active queue detail */}
          {active && (
            <div className="flex-1 min-w-0 space-y-4">
              {/* Queue header */}
              <div className="flex items-center justify-between bg-white border border-gray-100 rounded-xl p-4">
                <div>
                  <h2 className="text-base font-bold text-gray-900">{active.name}</h2>
                  {active.description && <p className="text-xs text-gray-400">{active.description}</p>}
                  {(active.schedule_times as any[]).length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {(active.schedule_times as any[]).slice(0, 4).map((t: any, i: number) => (
                        <Badge key={i} className="text-[10px] bg-blue-50 text-blue-700 border-0">
                          {DAY_LABELS[t.day] ?? t.day} {t.time}
                        </Badge>
                      ))}
                      {(active.schedule_times as any[]).length > 4 && (
                        <Badge className="text-[10px] bg-gray-100 text-gray-500 border-0">+{(active.schedule_times as any[]).length - 4} more</Badge>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" className={`h-8 border-gray-200 text-xs ${active.is_active ? 'text-amber-600' : 'text-green-600'}`} onClick={() => handleToggleQueue(active)}>
                    {active.is_active ? <><Pause className="w-3.5 h-3.5 mr-1" />Pause</> : <><Play className="w-3.5 h-3.5 mr-1" />Resume</>}
                  </Button>
                  <Button size="sm" className="h-8 bg-blue-600 hover:bg-blue-700 text-white text-xs" onClick={() => setAddItemOpen(true)}>
                    <Plus className="w-3.5 h-3.5 mr-1" />Add Post
                  </Button>
                  <Button variant="outline" size="sm" className="h-8 border-red-200 text-red-500 hover:bg-red-50 text-xs" onClick={() => handleDeleteQueue(active.id)}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>

              {/* Queue items */}
              {activeItems.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 bg-white border border-dashed border-gray-200 rounded-xl text-center">
                  <AlignLeft className="w-10 h-10 text-gray-200 mb-3" />
                  <p className="text-sm text-gray-400 mb-2">Queue is empty</p>
                  <Button size="sm" className="bg-blue-600 hover:bg-blue-700 text-white h-8 text-xs" onClick={() => setAddItemOpen(true)}>
                    <Plus className="w-3.5 h-3.5 mr-1" />Add First Post
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  {activeItems.map((item, idx) => {
                    const pc = item.platform ? PLATFORM_PUBLISH_CONFIG[item.platform] : null;
                    return (
                      <div key={item.id} className="flex items-start gap-3 p-4 bg-white border border-gray-100 rounded-xl hover:shadow-sm transition-all group">
                        <div className="flex flex-col gap-0.5 mt-1 flex-shrink-0">
                          <button onClick={() => handleMoveItem(item, 'up')} disabled={idx === 0}
                            className="p-0.5 text-gray-300 hover:text-gray-600 disabled:opacity-20"><ChevronUp className="w-3.5 h-3.5" /></button>
                          <GripVertical className="w-3.5 h-3.5 text-gray-200" />
                          <button onClick={() => handleMoveItem(item, 'down')} disabled={idx === activeItems.length - 1}
                            className="p-0.5 text-gray-300 hover:text-gray-600 disabled:opacity-20"><ChevronDown className="w-3.5 h-3.5" /></button>
                        </div>
                        <span className="text-xs font-bold text-gray-300 w-6 pt-1 flex-shrink-0">#{idx + 1}</span>
                        {pc && (
                          <div className="w-8 h-8 rounded-lg flex-shrink-0 flex items-center justify-center font-bold text-white text-xs"
                            style={{ backgroundColor: pc.color }}>{item.platform![0].toUpperCase()}</div>
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-gray-800 line-clamp-2">{item.content}</p>
                          <div className="flex items-center gap-2 mt-1.5">
                            {item.scheduled_for && (
                              <span className="flex items-center gap-1 text-xs text-gray-400">
                                <Clock className="w-3 h-3" />
                                {new Date(item.scheduled_for).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                              </span>
                            )}
                            {(() => {
                              const info = item.post_id ? postInfo[item.post_id] : undefined;
                              const sc = STATUS_CONFIG[(info?.status ?? 'queued') as PostStatus] ?? STATUS_CONFIG.queued;
                              return (
                                <>
                                  <Badge className={`text-[10px] border-0 ${sc.bg} ${sc.text}`}>{sc.label}</Badge>
                                  {info?.error_message && <span className="text-xs text-red-600 truncate">{info.error_message}</span>}
                                </>
                              );
                            })()}
                          </div>
                        </div>
                        <button onClick={() => handleDeleteItem(item)}
                          className="p-1.5 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-md transition-colors opacity-0 group-hover:opacity-100 flex-shrink-0">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Create Queue Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><AlignLeft className="w-4 h-4 text-blue-600" />Create Queue</DialogTitle></DialogHeader>
          <div className="space-y-4">
            {/* Presets */}
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-2 block">Quick Presets</label>
              <div className="grid grid-cols-2 gap-2">
                {QUEUE_PRESETS.map((preset) => (
                  <button key={preset.name} onClick={() => handleApplyPreset(preset)}
                    className="p-2.5 border border-gray-200 rounded-xl text-left hover:border-blue-200 hover:bg-blue-50 transition-all">
                    <p className="text-xs font-semibold text-gray-800">{preset.name}</p>
                    <p className="text-[10px] text-gray-400">{preset.description}</p>
                  </button>
                ))}
              </div>
            </div>
            <div className="border-t border-gray-100 pt-4">
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Queue Name *</label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Morning Queue" className="h-10 border-gray-200" />
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Platform (optional)</label>
              <Select value={form.platform || 'all'} onValueChange={(v) => setForm({ ...form, platform: v === 'all' ? '' : v })}>
                <SelectTrigger className="h-10 border-gray-200 text-sm"><SelectValue placeholder="All platforms" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All platforms</SelectItem>
                  {Object.entries(PLATFORM_PUBLISH_CONFIG).map(([p, m]) => <SelectItem key={p} value={p}>{m.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-2 block">Schedule Times ({form.schedule_times.length} set)</label>
              <div className="space-y-2">
                {['09:00', '12:00', '15:00', '19:00', '21:00'].map((time) => (
                  <div key={time} className="flex items-center gap-2">
                    <span className="text-xs font-mono text-gray-600 w-12">{time}</span>
                    <div className="flex gap-1">
                      {DAYS.map((day) => {
                        const active = form.schedule_times.some((t) => t.day === day && t.time === time);
                        return (
                          <button key={day} onClick={() => toggleTime(day, time)}
                            className={`w-7 h-7 rounded-lg text-[10px] font-semibold transition-colors ${active ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}>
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
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleCreate} disabled={saving || !form.name.trim()}>
                {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Create Queue'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Add Item Dialog */}
      <Dialog open={addItemOpen} onOpenChange={setAddItemOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Add Post to Queue</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Account *</label>
              <Select value={newItem.accountId} onValueChange={(v) => setNewItem({ ...newItem, accountId: v })}>
                <SelectTrigger className="h-10 border-gray-200 text-sm"><SelectValue placeholder="Select connected account" /></SelectTrigger>
                <SelectContent>{accounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.account_display_name || a.account_username} ({PLATFORM_PUBLISH_CONFIG[a.platform]?.label ?? a.platform})</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Content *</label>
              <textarea value={newItem.content} onChange={(e) => setNewItem({ ...newItem, content: e.target.value })}
                placeholder="Write your post content…"
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-[100px]" />
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setAddItemOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleAddItem} disabled={saving || !newItem.content.trim() || !newItem.accountId}>
                Add to Queue
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
