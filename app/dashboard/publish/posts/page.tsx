'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { useLocalisation } from '@/lib/use-localisation';
import { listAccountGroups, type AccountGroup } from '@/lib/account-groups';
import { loadActiveMembers, type MemberOption } from '@/lib/collaboration';
import { approvalLabel } from '@/lib/compose-plan';
import { listAllWorkspaceAccounts, type WorkspaceAccount } from '@/lib/team-access';
import { PLATFORM_PUBLISH_CONFIG } from '@/lib/publish';
import {
  bulkResult, canCancel, canDelete, canQueue, canRemove, canReschedule, canRetry, canSaveToLibrary, canSelect, canTag, countPosts, duplicateLink, editLink,
  hasFilter, lastPage, NO_COUNTS, NO_FILTER, onByText, openLink, pageLabel, POST_TABS, tabFrom, type ListedPost, type PostCounts, type PostFilter, type PostTab,
} from '@/lib/post-list';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { Segmented, segmentItem } from '@/components/ux/segmented';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { PostListLoading, PostRow } from '@/components/publish/post-row';
import { MediaThumb, RescheduleDialog, TagDialog } from '@/components/publish/manage-parts';
import { listTags, type PostTag } from '@/lib/setup-data';
import { ConfirmDelete, TagChip } from '@/components/publish/setup-parts';
import { supabase } from '@/lib/supabase';
import { PostCommentsPanel } from '@/components/publish/post-comments';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { BookmarkPlus, CalendarClock, Copy, ChevronLeft, ChevronRight, ExternalLink, FileText, ListPlus, MessageSquare, Plus, Search, Tag as TagIcon, Trash2 } from 'lucide-react';
import { AccountFilter } from './account-filter';
import { addToQueue, cancelScheduled, deletePost, deleteDrafts, listPosts, loadExtras, reschedulePost, retryPost, saveToLibrary, type PostExtras } from './data';

type Bulk = { kind: 'delete' | 'cancel'; ids: string[] };
const BULK = {
  delete: { run: deleteDrafts, verb: 'deleted', failed: 'Could not delete the drafts' },
  cancel: { run: cancelScheduled, verb: 'cancelled', failed: 'Could not cancel the posts' },
};
const ANY = 'any'; // a Select item cannot have an empty value

function FilterSelect({ label, any, value, options, onChange }: {
  label: string; any: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void;
}) {
  return (
    <Select value={value || ANY} onValueChange={(v) => onChange(v === ANY ? '' : v)}>
      <SelectTrigger aria-label={label} className="h-10 w-full"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={ANY}>{any}</SelectItem>
        {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

export default function AllPostsPage() {
  const { user } = useAuth();
  const { workspace, role } = useWorkspace();
  const loc = useLocalisation();
  const { toast } = useToast();
  const userId = user?.id;
  const workspaceId = workspace?.id;

  // Null until the tab in the address has been read, so the list is not loaded twice.
  const [filter, setFilter] = useState<PostFilter | null>(null);
  const [searchText, setSearchText] = useState('');
  const [page, setPage] = useState(0);
  const [posts, setPosts] = useState<ListedPost[]>([]);
  const [counts, setCounts] = useState<PostCounts>(NO_COUNTS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<Bulk | null>(null);
  const [working, setWorking] = useState(false);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<WorkspaceAccount[]>([]);
  const [groups, setGroups] = useState<AccountGroup[]>([]);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [tags, setTags] = useState<PostTag[]>([]);
  const [extras, setExtras] = useState<Record<string, PostExtras>>({});
  const [tagFor, setTagFor] = useState<ListedPost | null>(null);
  const [moveFor, setMoveFor] = useState<ListedPost | null>(null);
  const [removeFor, setRemoveFor] = useState<ListedPost | null>(null);
  const [acting, setActing] = useState<string | null>(null);
  // The post whose comments are open, and the comment counts seen so far.
  const [commentsFor, setCommentsFor] = useState<string | null>(null);
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setFilter({ ...NO_FILTER, tab: tabFrom(params.get('status')) });
    const id = params.get('post');
    if (id && params.get('comments') === '1') setCommentsFor(id);
  }, []);

  const openComments = (id: string | null) => {
    setCommentsFor(id);
    const url = new URL(window.location.href);
    if (id) { url.searchParams.set('post', id); url.searchParams.set('comments', '1'); }
    else { url.searchParams.delete('post'); url.searchParams.delete('comments'); }
    window.history.replaceState(window.history.state, '', url);
  };
  const onCount = useCallback((n: number) => {
    if (commentsFor) setCommentCounts((c) => (c[commentsFor] === n ? c : { ...c, [commentsFor]: n }));
  }, [commentsFor]);

  // Another workspace has other accounts, groups and people.
  const lastWorkspace = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!workspaceId) return;
    if (lastWorkspace.current && lastWorkspace.current !== workspaceId) {
      setFilter((f) => ({ ...NO_FILTER, tab: f?.tab ?? 'all' }));
      setSearchText('');
      setPage(0);
    }
    lastWorkspace.current = workspaceId;
    let stale = false;
    setAccounts([]);
    setGroups([]);
    setMembers([]);
    setTags([]);
    listTags(workspaceId).then((r) => { if (!stale && r.data) setTags(r.data); });
    listAllWorkspaceAccounts(workspaceId).then((r) => { if (!stale) setAccounts(r.accounts); });
    loadActiveMembers(workspaceId).then((r) => { if (!stale) setMembers(r.members); });
    // Clients have no groups.
    if (role !== 'client') listAccountGroups(workspaceId).then((r) => { if (!stale) setGroups(r.groups); });
    return () => { stale = true; };
  }, [workspaceId, role]);

  const run = useRef(0);
  const load = useCallback(async () => {
    if (!workspaceId || !filter) return;
    const mine = ++run.current;
    setLoading(true);
    const result = await listPosts(workspaceId, filter, page, userId);
    if (mine !== run.current) return; // a newer load has started
    setError(result.error);
    setPosts(result.posts);
    setCounts(result.counts);
    setSelected(new Set());
    setLoading(false);
    loadExtras(result.posts.map((p) => p.id)).then((x) => { if (mine === run.current) setExtras(x); });
    const ids = result.posts.map((p) => p.id);
    if (ids.length) {
      supabase.rpc('post_comment_counts', { p_post_ids: ids }).then(({ data }) => {
        if (mine !== run.current || !Array.isArray(data)) return;
        const found: Record<string, number> = {};
        for (const row of data as { post_id: string; count: number }[]) found[row.post_id] = Number(row.count);
        setCommentCounts((c) => ({ ...c, ...found }));
      });
    }
    const last = lastPage(result.counts[filter.tab]);
    if (!result.error && page > last) setPage(last);
  }, [workspaceId, userId, filter, page]);
  useEffect(() => { load(); }, [load]);

  const change = useCallback((patch: Partial<PostFilter>) => {
    setPage(0);
    setFilter((f) => ({ ...(f ?? NO_FILTER), ...patch }));
  }, []);

  // The search waits until typing stops.
  useEffect(() => {
    if (!filter || searchText === filter.search) return;
    const timer = setTimeout(() => change({ search: searchText }), 350);
    return () => clearTimeout(timer);
  }, [searchText, filter, change]);

  const chooseTab = (tab: PostTab) => {
    change({ tab });
    const url = new URL(window.location.href);
    if (tab === 'all') url.searchParams.delete('status');
    else url.searchParams.set('status', tab);
    window.history.replaceState(window.history.state, '', url);
  };
  const clearFilters = () => { setSearchText(''); setPage(0); setFilter((f) => ({ ...NO_FILTER, tab: f?.tab ?? 'all' })); };

  const selectable = posts.filter(canSelect);
  const chosen = posts.filter((p) => selected.has(p.id));
  const drafts = chosen.filter(canDelete).map((p) => p.id);
  const scheduled = chosen.filter(canCancel).map((p) => p.id);
  const allSelected = selectable.length > 0 && selectable.every((p) => selected.has(p.id));

  const toggle = (id: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const applyBulk = async () => {
    if (!confirm || !userId) return;
    const action = BULK[confirm.kind];
    setWorking(true);
    const { done, error: err } = await action.run(userId, confirm.ids);
    setWorking(false);
    setConfirm(null);
    if (err) {
      toast({ title: action.failed, description: err, variant: 'destructive' });
    } else {
      const result = bulkResult(action.verb, confirm.ids.length, done);
      toast({
        title: result.title, variant: result.ok ? 'success' : 'destructive',
        description: result.ok ? undefined : 'The others were changed meanwhile. The list is up to date now.',
      });
    }
    load();
  };

  const retry = async (post: ListedPost) => {
    if (!userId || retrying) return;
    setRetrying(post.id);
    const err = await retryPost(userId, post.id);
    if (err) toast({ title: 'Retry failed', description: err, variant: 'destructive' });
    else toast({ title: 'Retry queued', description: 'The post will be published within a minute.', variant: 'success' });
    await load();
    setRetrying(null);
  };

  const act = async (key: string, post: ListedPost, work: () => Promise<string | null>, done: string, failTitle: string) => {
    if (acting) return;
    setActing(`${key}:${post.id}`);
    const err = await work();
    if (err) toast({ title: failTitle, description: err, variant: 'destructive' });
    else toast({ title: done, variant: 'success' });
    if (!err && key !== 'library') await load();
    setActing(null);
  };
  const queue = (post: ListedPost) => { if (userId && workspaceId) act('queue', post, () => addToQueue(userId, workspaceId, post), 'Added to the queue', 'Could not add to the queue'); };
  const toLibrary = (post: ListedPost) => { if (userId && workspaceId) act('library', post, () => saveToLibrary(userId, workspaceId, post), 'Saved to the library', 'Could not save to the library'); };
  const move = async (iso: string | null) => {
    const post = moveFor; setMoveFor(null);
    if (iso && post && userId) await act('move', post, () => reschedulePost(userId, post.id, iso), 'Post rescheduled', 'Could not reschedule');
  };

  const tab = filter?.tab ?? 'all';
  const total = counts[tab];
  const filtered = !!filter && hasFilter(filter);

  const renderPost = (post: ListedPost) => {
    const network = PLATFORM_PUBLISH_CONFIG[post.platform]?.label ?? post.platform;
    const name = post.content || post.title || 'Empty post';
    const approval = post.state === 'waiting' || post.state === 'rejected' ? approvalLabel(post) : null;
    const edit = editLink(post);
    const live = openLink(post);
    const ex = extras[post.id];
    const busyOn = (k: string) => acting === `${k}:${post.id}`;
    const checkbox = canSelect(post) ? (
      <label className="-m-1.5 flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center">
        <span className="sr-only">Select post: {name.slice(0, 60)}</span>
        <input type="checkbox" checked={selected.has(post.id)} onChange={() => toggle(post.id)} className="h-5 w-5 rounded border-input accent-primary" />
      </label>
    ) : (
      // Keeps the rows lined up on wide screens.
      <span className="-m-1.5 hidden h-10 w-10 shrink-0 sm:block" aria-hidden="true" />
    );
    return (
      <li key={post.id}>
        <PostRow
          platform={post.platform}
          title={name}
          thumb={<MediaThumb media={ex?.media ?? []} platform={post.platform} />}
          meta={`${network}${post.account_name ? ` · ${post.account_name}` : ''}`}
          status={approval ? undefined : post.status}
          tone={post.state === 'failed' ? 'danger' : 'default'}
          leading={selectable.length > 0 ? checkbox : undefined}
          actions={
            <>
              {live && (
                <Button asChild variant="outline" size="sm" className="h-10">
                  <a href={live} target="_blank" rel="noopener noreferrer">Open<ExternalLink className="ml-1.5 h-4 w-4" aria-hidden="true" /><span className="sr-only"> on {network}, new tab</span></a>
                </Button>
              )}
              {canRetry(post) && (
                <Button size="sm" variant="outline" className="h-10" onClick={() => retry(post)} pending={retrying === post.id} disabled={!!retrying}>Retry</Button>
              )}
              {edit && <Button asChild variant="outline" size="sm" className="h-10"><Link href={edit.href}>{edit.label}</Link></Button>}
              {canQueue(post) && (
                <Button size="sm" variant="outline" className="h-10" onClick={() => queue(post)} pending={busyOn('queue')} disabled={!!acting}>
                  <ListPlus className="mr-1.5 h-4 w-4" aria-hidden="true" />Add to queue
                </Button>
              )}
              {canReschedule(post) && (
                <Button size="sm" variant="outline" className="h-10" onClick={() => setMoveFor(post)} disabled={!!acting}>
                  <CalendarClock className="mr-1.5 h-4 w-4" aria-hidden="true" />Reschedule
                </Button>
              )}
              <Button size="sm" variant="outline" className="h-10" onClick={() => openComments(post.id)}>
                <MessageSquare className="mr-1.5 h-4 w-4" aria-hidden="true" />Comments{commentCounts[post.id] !== undefined ? ` (${commentCounts[post.id]})` : ''}
              </Button>
              {canTag(post) && (
                <Button size="icon" variant="ghost" className="h-10 w-10 text-muted-foreground" aria-label="Tags" title="Tags" onClick={() => setTagFor(post)} disabled={!!acting}>
                  <TagIcon className="h-4 w-4" aria-hidden="true" />
                </Button>
              )}
              <Button asChild size="icon" variant="ghost" className="h-10 w-10 text-muted-foreground" title="Duplicate post">
                <Link href={duplicateLink(post)} aria-label="Duplicate post"><Copy className="h-4 w-4" aria-hidden="true" /></Link>
              </Button>
              {canSaveToLibrary(post) && (
                <Button size="icon" variant="ghost" className="h-10 w-10 text-muted-foreground" aria-label="Save to library" title="Save to library" onClick={() => toLibrary(post)} pending={busyOn('library')} disabled={!!acting}>
                  <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
                </Button>
              )}
              {canRemove(post) && (
                <Button size="icon" variant="ghost" className="h-10 w-10 text-muted-foreground hover:bg-destructive-soft hover:text-destructive" aria-label="Delete post" title="Delete post" onClick={() => setRemoveFor(post)} disabled={!!acting}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              )}
            </>
          }
        >
          <p className="mt-1 text-xs text-muted-foreground">{onByText(post, loc)}</p>
          {(ex?.tags.length ? ex.tags : post.tag_ids ?? []).length > 0 && (
            <p className="mt-1.5 flex flex-wrap gap-1.5">
              {(ex?.tags.length ? ex.tags : post.tag_ids ?? []).map((id) => tags.find((t) => t.id === id)).filter((t): t is PostTag => !!t).map((t) => <TagChip key={t.id} tag={t} />)}
            </p>
          )}
          {approval && <Badge variant={approval.tone} className="mt-1.5 max-w-full whitespace-normal break-words text-left">{approval.text}</Badge>}
          {post.state === 'failed' && post.error_message && (
            <p className="mt-2 break-words rounded-lg bg-destructive-soft px-3 py-2 text-xs text-destructive">
              <span className="font-semibold">Error:</span> {post.error_message}
            </p>
          )}
        </PostRow>
      </li>
    );
  };

  const isDelete = confirm?.kind === 'delete';
  const n = confirm?.ids.length ?? 0;

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="All posts"
        description="Your posts, and the posts of your team on the accounts you can use."
        actions={
          <Button asChild>
            <Link href="/dashboard/publish/compose"><Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />New post</Link>
          </Button>
        }
      />

      <Segmented label="Status" className="mb-4">
        {POST_TABS.map((t) => (
          <button key={t.value} type="button" aria-pressed={tab === t.value} onClick={() => chooseTab(t.value)} className={segmentItem(tab === t.value)}>
            {t.label}<span className="ml-1.5 text-xs tabular-nums opacity-80">{counts[t.value]}</span>
          </button>
        ))}
      </Segmented>

      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" role="group" aria-label="Filters">
        <div className="relative sm:col-span-2 lg:col-span-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder="Search in the text" aria-label="Search posts" className="h-10 pl-9" />
        </div>
        <AccountFilter accounts={accounts} value={filter?.accountId ?? ''} onChange={(accountId) => change({ accountId })} className="w-full" />
        {groups.length > 0 && (
          <FilterSelect label="Group" any="All groups" value={filter?.groupId ?? ''} onChange={(groupId) => change({ groupId })}
            options={groups.map((g) => ({ value: g.id, label: g.name }))} />
        )}
        <FilterSelect label="Network" any="All networks" value={filter?.platform ?? ''} onChange={(platform) => change({ platform })}
          options={Object.entries(PLATFORM_PUBLISH_CONFIG).map(([value, c]) => ({ value, label: c.label }))} />
        {members.length > 1 && (
          <FilterSelect label="Author" any="All authors" value={filter?.authorId ?? ''} onChange={(authorId) => change({ authorId })}
            options={members.map((m) => ({ value: m.user_id, label: m.user_id === userId ? `${m.name} (you)` : m.name }))} />
        )}
        {tags.length > 0 && (
          <FilterSelect label="Tag" any="All tags" value={filter?.tagId ?? ''} onChange={(tagId) => change({ tagId })}
            options={tags.map((t) => ({ value: t.id, label: t.name }))} />
        )}
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="w-10 shrink-0">From</span>
          <Input type="date" value={filter?.from ?? ''} max={filter?.to || undefined} onChange={(e) => change({ from: e.target.value })} className="h-10" />
        </label>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="w-10 shrink-0">To</span>
          <Input type="date" value={filter?.to ?? ''} min={filter?.from || undefined} onChange={(e) => change({ to: e.target.value })} className="h-10" />
        </label>
        {filtered && <Button type="button" variant="ghost" className="h-10 justify-self-start" onClick={clearFilters}>Clear filters</Button>}
      </div>

      {!loading && !error && selectable.length > 0 && (
        <div className="mb-3 flex min-h-10 flex-wrap items-center gap-2">
          <label className="flex h-10 cursor-pointer items-center gap-2 pl-3 text-sm text-foreground sm:pl-4">
            <input type="checkbox" checked={allSelected} className="h-5 w-5 rounded border-input accent-primary"
              onChange={() => setSelected(allSelected ? new Set() : new Set(selectable.map((p) => p.id)))} />
            Select your drafts and scheduled posts on this page
          </label>
          {drafts.length > 0 && (
            <Button variant="outline" size="sm" className="h-10 text-destructive hover:text-destructive" onClick={() => setConfirm({ kind: 'delete', ids: drafts })}>
              Delete {drafts.length} draft{drafts.length !== 1 ? 's' : ''}
            </Button>
          )}
          {scheduled.length > 0 && (
            <Button variant="outline" size="sm" className="h-10" onClick={() => setConfirm({ kind: 'cancel', ids: scheduled })}>
              Cancel {scheduled.length} scheduled
            </Button>
          )}
        </div>
      )}

      {loading ? (
        <PostListLoading />
      ) : error ? (
        <ErrorState title="Could not load the posts" message={error} onRetry={load} />
      ) : posts.length === 0 ? (
        filtered || tab !== 'all' ? (
          <EmptyState icon={FileText} title="No posts found" description={filtered ? 'Change or clear the filters to see more.'
              : tab === 'draft' || tab === 'rejected' ? `You have no ${tab === 'draft' ? 'drafts' : 'rejected posts'}. Those of teammates are not shown.` : tab === 'unscheduled' ? 'Posts you take out of the schedule appear here.' : 'No post has this status.'}
            actionLabel={filtered ? 'Clear filters' : 'Show all posts'} onAction={filtered ? clearFilters : () => chooseTab('all')} />
        ) : (
          <EmptyState icon={FileText} title="No posts yet" description="Posts you write, schedule or publish appear here."
            actionLabel="Write a post" actionHref="/dashboard/publish/compose" />
        )
      ) : (
        <>
          <ul className="space-y-2">{posts.map(renderPost)}</ul>
          <nav aria-label="Pages" className="mt-4 flex items-center justify-between gap-3">
            <p className="text-sm tabular-nums text-muted-foreground" role="status">{pageLabel(page, posts.length, total)}</p>
            <div className="flex gap-2">
              <Button variant="outline" className="h-10" disabled={page === 0} onClick={() => setPage(page - 1)}>
                <ChevronLeft className="mr-1 h-4 w-4" aria-hidden="true" />Previous
              </Button>
              <Button variant="outline" className="h-10" disabled={page >= lastPage(total)} onClick={() => setPage(page + 1)}>
                Next<ChevronRight className="ml-1 h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </nav>
        </>
      )}

      {tagFor && workspaceId && (
        <TagDialog workspaceId={workspaceId} postId={tagFor.id} tags={tags} current={extras[tagFor.id]?.tags ?? tagFor.tag_ids ?? []}
          onClose={(saved) => {
            if (saved) { const id = tagFor.id; setExtras((x) => ({ ...x, [id]: { media: x[id]?.media ?? [], type: x[id]?.type ?? null, tags: saved } })); toast({ title: 'Tags saved', variant: 'success' }); }
            setTagFor(null);
          }} />
      )}
      <Sheet open={!!commentsFor} onOpenChange={(o) => { if (!o) openComments(null); }}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle>Comments</SheetTitle>
            <SheetDescription>Team notes on this post.</SheetDescription>
          </SheetHeader>
          <div className="mt-4">{commentsFor && <PostCommentsPanel postId={commentsFor} onCount={onCount} />}</div>
        </SheetContent>
      </Sheet>
      {moveFor && <RescheduleDialog initial={moveFor.scheduled_at} onClose={move} />}
      {removeFor && userId && (
        <ConfirmDelete title="Delete this post?" description="It will be removed for good. This cannot be undone."
          run={() => deletePost(userId, removeFor.id)} onClose={(deleted) => { setRemoveFor(null); if (deleted) { toast({ title: 'Post deleted', variant: 'success' }); load(); } }} />
      )}

      <AlertDialog open={!!confirm} onOpenChange={(open) => { if (!open && !working) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{isDelete ? `Delete ${n} draft${n !== 1 ? 's' : ''}?` : `Cancel ${countPosts(n)}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {isDelete ? 'This cannot be undone.' : 'They will not be published. You can still see them under All.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={working}>Keep</AlertDialogCancel>
            <AlertDialogAction disabled={working} onClick={(e) => { e.preventDefault(); applyBulk(); }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {working ? 'Working' : isDelete ? 'Delete' : 'Cancel posts'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageContainer>
  );
}
