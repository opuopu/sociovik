'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { listAccountGroups, type AccountGroup } from '@/lib/account-groups';
import { loadActiveMembers, type MemberOption } from '@/lib/collaboration';
import { approvalLabel } from '@/lib/compose-plan';
import { listAllWorkspaceAccounts, type WorkspaceAccount } from '@/lib/team-access';
import { PLATFORM_PUBLISH_CONFIG } from '@/lib/publish';
import {
  bulkResult, canCancel, canDelete, canRetry, canSelect, countPosts, editLink, hasFilter, lastPage, NO_COUNTS, NO_FILTER,
  openLink, pageLabel, POST_TABS, tabFrom, whenText, type ListedPost, type PostCounts, type PostFilter, type PostTab,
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
import { ChevronLeft, ChevronRight, ExternalLink, FileText, Plus, Search } from 'lucide-react';
import { AccountFilter } from './account-filter';
import { cancelScheduled, deleteDrafts, listPosts, retryPost } from './data';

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

  useEffect(() => {
    setFilter({ ...NO_FILTER, tab: tabFrom(new URLSearchParams(window.location.search).get('status')) });
  }, []);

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
    const result = await listPosts(workspaceId, filter, page);
    if (mine !== run.current) return; // a newer load has started
    setError(result.error);
    setPosts(result.posts);
    setCounts(result.counts);
    setSelected(new Set());
    setLoading(false);
    const last = lastPage(result.counts[filter.tab]);
    if (!result.error && page > last) setPage(last);
  }, [workspaceId, filter, page]);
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

  const tab = filter?.tab ?? 'all';
  const total = counts[tab];
  const filtered = !!filter && hasFilter(filter);

  const renderPost = (post: ListedPost) => {
    const network = PLATFORM_PUBLISH_CONFIG[post.platform]?.label ?? post.platform;
    const name = post.content || post.title || 'Empty post';
    const approval = post.state === 'waiting' || post.state === 'rejected' ? approvalLabel(post) : null;
    const edit = editLink(post);
    const live = openLink(post);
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
          meta={`${post.account_name ? `${post.account_name} · ` : ''}${network} · ${whenText(post)}`}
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
            </>
          }
        >
          <p className="mt-1 text-xs text-muted-foreground">By {post.is_mine ? 'you' : post.author_name ?? 'a teammate'}</p>
          {approval && <Badge variant={approval.tone} className="mt-1.5 max-w-full whitespace-normal break-words text-left">{approval.text}</Badge>}
          {post.state === 'failed' && post.error_message && (
            <p className="mt-2 break-words rounded-lg bg-destructive-soft px-3 py-2 text-xs text-foreground">
              <span className="font-semibold text-destructive">Error:</span> {post.error_message}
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
              : tab === 'draft' || tab === 'rejected' ? `You have no ${tab === 'draft' ? 'drafts' : 'rejected posts'}. Those of teammates are not shown.` : 'No post has this status.'}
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
