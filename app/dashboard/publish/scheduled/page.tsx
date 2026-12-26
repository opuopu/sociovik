'use client';

import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { PLATFORM_PUBLISH_CONFIG, type PublishingPost } from '@/lib/publish';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { MotionList } from '@/components/ux/motion-list';
import { PostRow, PostListLoading, RowIconButton } from '@/components/publish/post-row';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { canBulkEdit, duplicateRow, isFutureTime, shiftIso } from '@/lib/post-tools';
import { localInputToUtcIso } from '@/lib/publish';
import { Badge } from '@/components/ui/badge';
import { getAccountPauseInfo } from '@/lib/team-access';
import { Clock, Calendar, Trash2, Search, Send, Copy } from 'lucide-react';
import Link from 'next/link';
import { authorLabel, canChangePost, listWorkspacePosts, type WorkspacePost } from '@/lib/workspace-posts';
import { useLocalisation } from '@/lib/use-localisation';
import { formatClockTime } from '@/lib/localisation';

export default function ScheduledPage() {
  const loc = useLocalisation();
  const { user } = useAuth();
  const { workspace, loading: workspaceLoading } = useWorkspace();
  const { toast } = useToast();
  const [posts, setPosts] = useState<WorkspacePost[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filterPlatform, setFilterPlatform] = useState('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pausedIds, setPausedIds] = useState<Set<string>>(new Set());

  const latestLoad = useRef(0);
  const load = async () => {
    if (!user || workspaceLoading) return;
    // Posts of the workspace: the database decides which posts of teammates this person sees.
    const loadId = ++latestLoad.current;
    const { posts: data, error } = await listWorkspacePosts({ workspaceId: workspace?.id, userId: user.id, statuses: ['scheduled'], sort: 'scheduled' });
    if (loadId !== latestLoad.current) return;
    if (error) {
      setLoadError(error);
      toast({ title: 'Could not load scheduled posts', description: error, variant: 'destructive' });
    } else {
      setLoadError(null);
      setPosts(data);
      // A post that left the list, or one of a teammate, cannot stay selected.
      setSelected((prev) => new Set(data.filter((p) => prev.has(p.id) && canChangePost(p)).map((p) => p.id)));
      getAccountPauseInfo(data.map((p) => p.social_account_id).filter((id): id is string => !!id))
        .then((m) => setPausedIds(new Set(Array.from(m.values()).filter((i) => i.posting_paused).map((i) => i.account_id))))
        .catch(() => {});
    }
    setLoading(false);
  };

  useEffect(() => { load(); }, [user, workspace?.id, workspaceLoading]);

  // Only the author can remove or change a post: the same rule as the database.
  const handleDelete = async (id: string) => {
    if (!user) return;
    const { data, error } = await supabase.from('publishing_posts').delete().eq('id', id).eq('user_id', user.id).select('id');
    if (error || !data || data.length === 0) {
      toast({ title: 'Could not remove post', description: error?.message ?? 'No post was removed.', variant: 'destructive' });
      return;
    }
    setPosts((prev) => prev.filter((p) => p.id !== id));
    toast({ title: 'Post removed from schedule' });
  };

  const handleBulkDelete = async () => {
    if (selected.size === 0 || !user) return;
    const ids = posts.filter((p) => selected.has(p.id) && canChangePost(p)).map((p) => p.id);
    if (ids.length === 0) return;
    const { data, error } = await supabase.from('publishing_posts').delete().in('id', ids).eq('user_id', user.id).select('id');
    if (error || !data || data.length === 0) {
      toast({ title: 'Could not delete posts', description: error?.message ?? 'No posts were removed.', variant: 'destructive' });
      return;
    }
    const removed = new Set(data.map((r: { id: string }) => r.id));
    setPosts((prev) => prev.filter((p) => !removed.has(p.id)));
    setSelected(new Set(ids.filter((i) => !removed.has(i))));
    if (removed.size < ids.length) {
      toast({ title: `${removed.size} of ${ids.length} posts deleted`, variant: 'destructive' });
    } else {
      toast({ title: `${removed.size} posts deleted` });
    }
  };

  const [dupPost, setDupPost] = useState<WorkspacePost | null>(null);
  const [dupMode, setDupMode] = useState<'draft' | 'scheduled'>('draft');
  const [working, setWorking] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const [timeMode, setTimeMode] = useState<'shift' | 'set'>('shift');
  const [shiftAmount, setShiftAmount] = useState('1');
  const [shiftUnit, setShiftUnit] = useState<'60' | '1440'>('60');
  const [shiftDir, setShiftDir] = useState<'1' | '-1'>('1');
  const [setAt, setSetAt] = useState('');

  const handleDuplicate = async () => {
    if (!dupPost || !canChangePost(dupPost)) return;
    const row = duplicateRow(dupPost, dupMode);
    if (!row) { toast({ title: 'This post has no time to copy', variant: 'destructive' }); return; }
    setWorking(true);
    const { data, error } = await supabase.from('publishing_posts').insert(row).select('id');
    setWorking(false);
    if (error || !data?.length) {
      toast({ title: 'Could not duplicate post', description: error?.message ?? 'No post was created.', variant: 'destructive' });
      return;
    }
    toast({ title: dupMode === 'draft' ? 'Copy saved as a draft' : 'Copy scheduled one day later', variant: 'success' });
    setDupPost(null);
    await load();
  };

  // Only the user's own scheduled posts can be changed in bulk.
  const handleBulkTime = async () => {
    const targets = posts.filter((p) => selected.has(p.id) && canBulkEdit(p, user?.id));
    if (targets.length === 0) { toast({ title: 'No selected post can be changed', variant: 'destructive' }); return; }
    const plan = targets.map((p) => {
      if (timeMode === 'set') return { id: p.id, at: setAt ? localInputToUtcIso(setAt) : null };
      const minutes = Number(shiftAmount) * Number(shiftUnit) * Number(shiftDir);
      return { id: p.id, at: shiftIso(p.scheduled_at, minutes) };
    });
    if (plan.some((x) => !isFutureTime(x.at))) {
      toast({ title: 'Pick a time in the future', description: 'Every new time must be at least a minute ahead.', variant: 'destructive' });
      return;
    }
    setWorking(true);
    let done = 0;
    let firstError = '';
    for (const x of plan) {
      const { data, error } = await supabase.from('publishing_posts').update({ scheduled_at: x.at }).eq('id', x.id).eq('status', 'scheduled').select('id');
      if (error) firstError ||= error.message;
      else if (data?.length) done += 1;
    }
    setWorking(false);
    toast({
      title: done === plan.length ? `${done} post${done === 1 ? '' : 's'} rescheduled` : `${done} of ${plan.length} posts rescheduled`,
      description: done === plan.length ? undefined : firstError || 'Some posts changed meanwhile and were left as they were.',
      variant: done === plan.length ? 'success' : 'destructive',
    });
    setTimeOpen(false);
    setSelected(new Set());
    await load();
  };

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const n = new Set(prev);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  };

  const filtered = posts.filter((p) => {
    const matchSearch = !search || (p.title ?? p.content ?? '').toLowerCase().includes(search.toLowerCase());
    const matchPlatform = filterPlatform === 'all' || p.platform === filterPlatform;
    return matchSearch && matchPlatform;
  });

  // Group by date
  const grouped = filtered.reduce((acc, post) => {
    const date = post.scheduled_at ? new Date(post.scheduled_at).toDateString() : 'No date';
    if (!acc[date]) acc[date] = [];
    acc[date].push(post);
    return acc;
  }, {} as Record<string, WorkspacePost[]>);

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Scheduled posts"
        description={`${posts.length} post${posts.length !== 1 ? 's' : ''} scheduled`}
        actions={
          <>
            {selected.size > 0 && (
              <Button variant="outline" onClick={() => setTimeOpen(true)}>
                <Clock className="mr-1.5 h-4 w-4" />Change time ({selected.size})
              </Button>
            )}
            {selected.size > 0 && (
              <Button variant="destructive" onClick={handleBulkDelete}>
                <Trash2 className="mr-1.5 h-4 w-4" />Delete {selected.size}
              </Button>
            )}
            <Button asChild>
              <Link href="/dashboard/publish/compose"><Send className="mr-1.5 h-4 w-4" />Schedule new</Link>
            </Button>
          </>
        }
      />

      <div className="mb-6 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search posts…" aria-label="Search posts" className="h-10 pl-9" />
        </div>
        <Select value={filterPlatform} onValueChange={setFilterPlatform}>
          <SelectTrigger className="h-10 w-full sm:w-48"><SelectValue placeholder="All platforms" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All platforms</SelectItem>
            {Object.entries(PLATFORM_PUBLISH_CONFIG).map(([p, m]) => <SelectItem key={p} value={p}>{m.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <PostListLoading />
      ) : loadError ? (
        <ErrorState title="Could not load scheduled posts" message={loadError} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Clock}
          title={posts.length === 0 ? 'No scheduled posts' : 'No posts match your search'}
          description="Posts you schedule will wait here until their time."
          actionLabel="Schedule a post"
          actionHref="/dashboard/publish/compose"
        />
      ) : (
        <div className="space-y-6">
          {Object.entries(grouped).map(([dateStr, datePosts]) => (
            <section key={dateStr}>
              <div className="mb-2 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Calendar className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  {dateStr === new Date().toDateString() ? 'Today' :
                   dateStr === new Date(Date.now() + 86400000).toDateString() ? 'Tomorrow' : dateStr}
                </h2>
                <span className="text-xs text-muted-foreground">{datePosts.length} post{datePosts.length !== 1 ? 's' : ''}</span>
              </div>
              <MotionList className="space-y-2">
                {datePosts.map((post) => {
                  const pc = PLATFORM_PUBLISH_CONFIG[post.platform];
                  const mine = canChangePost(post);
                  return (
                    <PostRow
                      key={post.id}
                      platform={post.platform}
                      title={post.title || post.content}
                      meta={
                        <>
                          {pc?.label} · {post.scheduled_at ? formatClockTime(post.scheduled_at, loc) : '—'}
                          {!mine && ` · ${authorLabel(post)}`}
                          {post.social_account_id && pausedIds.has(post.social_account_id) && (
                            <Badge variant="warning" className="ml-2">Paused</Badge>
                          )}
                        </>
                      }
                      leading={mine ? (
                        <label className="-m-1.5 flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center">
                          <span className="sr-only">Select post</span>
                          <input type="checkbox" checked={selected.has(post.id)} onChange={() => toggleSelect(post.id)}
                            className="h-5 w-5 rounded border-input accent-primary" />
                        </label>
                      ) : <span className="w-7 shrink-0" aria-hidden="true" />}
                      actions={mine && (
                        <>
                        <RowIconButton label="Duplicate post" onClick={() => { setDupMode('draft'); setDupPost(post); }}>
                          <Copy className="h-4 w-4" />
                        </RowIconButton>
                        <RowIconButton label="Remove from schedule" danger onClick={() => handleDelete(post.id)}>
                          <Trash2 className="h-4 w-4" />
                        </RowIconButton>
                        </>
                      )}
                    />
                  );
                })}
              </MotionList>
            </section>
          ))}
        </div>
      )}
      <Dialog open={!!dupPost} onOpenChange={(o) => { if (!o && !working) setDupPost(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Duplicate this post?</DialogTitle>
            <DialogDescription>The text, media and account are copied. Choose what the copy becomes.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2" role="radiogroup" aria-label="Copy as">
            {([['draft', 'New draft'], ['scheduled', 'Scheduled one day later']] as const).map(([v, label]) => (
              <label key={v} className="flex min-h-10 cursor-pointer items-center gap-2 text-sm">
                <input type="radio" name="dup-mode" checked={dupMode === v} onChange={() => setDupMode(v)} className="h-4 w-4 accent-primary" />{label}
              </label>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={working} onClick={() => setDupPost(null)}>Cancel</Button>
            <Button pending={working} onClick={handleDuplicate}>Duplicate</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={timeOpen} onOpenChange={(o) => { if (!working) setTimeOpen(o); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change time for {selected.size} post{selected.size === 1 ? '' : 's'}</DialogTitle>
            <DialogDescription>Only your own scheduled posts are changed. Published posts cannot be edited.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex gap-4 text-sm" role="radiogroup" aria-label="Change type">
              {([['shift', 'Shift by'], ['set', 'Set to one time']] as const).map(([v, label]) => (
                <label key={v} className="flex min-h-10 cursor-pointer items-center gap-2">
                  <input type="radio" name="time-mode" checked={timeMode === v} onChange={() => setTimeMode(v)} className="h-4 w-4 accent-primary" />{label}
                </label>
              ))}
            </div>
            {timeMode === 'shift' ? (
              <div className="flex flex-wrap gap-2">
                <Select value={shiftDir} onValueChange={(v) => setShiftDir(v as '1' | '-1')}>
                  <SelectTrigger className="h-10 w-28" aria-label="Direction"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="1">Later</SelectItem><SelectItem value="-1">Earlier</SelectItem></SelectContent>
                </Select>
                <Input type="number" min={1} value={shiftAmount} onChange={(e) => setShiftAmount(e.target.value)} aria-label="Amount" className="h-10 w-24" />
                <Select value={shiftUnit} onValueChange={(v) => setShiftUnit(v as '60' | '1440')}>
                  <SelectTrigger className="h-10 w-28" aria-label="Unit"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="60">hours</SelectItem><SelectItem value="1440">days</SelectItem></SelectContent>
                </Select>
              </div>
            ) : (
              <input type="datetime-local" value={setAt} onChange={(e) => setSetAt(e.target.value)} aria-label="New time"
                className="h-11 w-full rounded-lg border border-input bg-background px-3 text-base sm:text-sm" />
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={working} onClick={() => setTimeOpen(false)}>Cancel</Button>
            <Button pending={working} onClick={handleBulkTime}>Apply</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
