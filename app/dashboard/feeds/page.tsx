'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useWorkspace } from '@/lib/workspace-context';
import {
  composeHref, deleteFeed, feedStatus, getFeedQuota, ITEMS_PAGE, listFeeds, listItems, MODE_LABELS, quotaFull, quotaText,
  setFeedPaused, setItemsStatus, type FeedQuota, type ItemStatus, type RssFeed, type RssItem,
} from '@/lib/rss';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { Segmented, segmentItem } from '@/components/ux/segmented';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { SkeletonList } from '@/components/ux/skeleton';
import { FeedDialog } from '@/components/feeds/feed-dialog';
import { ExternalLink, Pause, Pencil, Play, Plus, RotateCcw, Rss, Search, SquarePen, Trash2, X } from 'lucide-react';

type Tab = 'content' | 'feeds';
const ALL = 'all';
const STATUS_TABS: { value: ItemStatus; label: string }[] = [
  { value: 'new', label: 'New' },
  { value: 'used', label: 'Used' },
  { value: 'queued', label: 'Queued' },
  { value: 'dismissed', label: 'Dismissed' },
];
const TONE: Record<string, string> = {
  ok: 'bg-success-soft text-success',
  paused: 'bg-muted text-muted-foreground',
  error: 'bg-destructive-soft text-destructive',
  waiting: 'bg-accent text-accent-foreground',
};

function dateText(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export default function FeedsPage() {
  const { workspace } = useWorkspace();
  const workspaceId = workspace?.id;
  const { toast } = useToast();

  const [tab, setTab] = useState<Tab>('content');
  const [feeds, setFeeds] = useState<RssFeed[]>([]);
  const [quota, setQuota] = useState<FeedQuota | null>(null);
  const [feedsLoading, setFeedsLoading] = useState(true);
  const [feedsError, setFeedsError] = useState<string | null>(null);

  const [feedFilter, setFeedFilter] = useState<string>(ALL);
  const [status, setStatus] = useState<ItemStatus>('new');
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<RssItem[]>([]);
  const [total, setTotal] = useState(0);
  const [itemsLoading, setItemsLoading] = useState(true);
  const [itemsError, setItemsError] = useState<string | null>(null);
  const [moreLoading, setMoreLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<RssFeed | null>(null);
  const requestNo = useRef(0);

  const canManage = quota?.can_manage ?? false;

  const loadFeeds = useCallback(async () => {
    if (!workspaceId) return;
    setFeedsLoading(true);
    const [f, q] = await Promise.all([listFeeds(workspaceId), getFeedQuota(workspaceId)]);
    setFeeds(f.feeds);
    setQuota(q.quota);
    setFeedsError(f.error || q.error);
    setFeedsLoading(false);
  }, [workspaceId]);

  const loadItems = useCallback(async (offset = 0) => {
    if (!workspaceId) return;
    const no = ++requestNo.current;
    if (offset === 0) setItemsLoading(true); else setMoreLoading(true);
    const r = await listItems(workspaceId, { feedId: feedFilter === ALL ? null : feedFilter, status, search, offset });
    if (no !== requestNo.current) return;
    setItemsError(r.error);
    setItems((prev) => (offset === 0 ? r.items : [...prev, ...r.items]));
    setTotal(r.total);
    setItemsLoading(false);
    setMoreLoading(false);
  }, [workspaceId, feedFilter, status, search]);

  useEffect(() => { loadFeeds(); }, [loadFeeds]);
  useEffect(() => { loadItems(0); }, [loadItems]);
  useEffect(() => {
    const t = window.setTimeout(() => setSearch(searchText.trim()), 350);
    return () => window.clearTimeout(t);
  }, [searchText]);

  const changeItem = async (item: RssItem, next: 'new' | 'used' | 'dismissed', quiet = false) => {
    setBusy(item.id);
    const error = await setItemsStatus([item.id], next);
    setBusy(null);
    if (error) {
      if (!quiet) toast({ title: 'Could not change the item', description: error, variant: 'destructive' });
      return;
    }
    if (next !== status) {
      setItems((prev) => prev.filter((i) => i.id !== item.id));
      setTotal((t) => Math.max(0, t - 1));
    }
    if (!quiet) toast({ title: next === 'dismissed' ? 'Item dismissed' : 'Item moved back to New', variant: 'success' });
    loadFeeds();
  };

  const togglePause = async (feed: RssFeed) => {
    setBusy(feed.id);
    const error = await setFeedPaused(feed.id, !feed.is_paused);
    setBusy(null);
    if (error) { toast({ title: 'Could not change the feed', description: error, variant: 'destructive' }); return; }
    toast({ title: feed.is_paused ? 'Feed resumed' : 'Feed paused', variant: 'success' });
    loadFeeds();
  };

  const remove = async (feed: RssFeed) => {
    if (!window.confirm(`Delete the feed "${feed.name}"? Its items in Feed Content are deleted too. Posts already made stay.`)) return;
    setBusy(feed.id);
    const error = await deleteFeed(feed.id);
    setBusy(null);
    if (error) { toast({ title: 'Could not delete the feed', description: error, variant: 'destructive' }); return; }
    toast({ title: 'Feed deleted', variant: 'success' });
    if (feedFilter === feed.id) setFeedFilter(ALL);
    loadFeeds();
    loadItems(0);
  };

  const openAdd = () => { setEditing(null); setDialogOpen(true); };
  const full = quotaFull(quota);
  const addButton = canManage && (
    <Button onClick={openAdd} disabled={full} title={full ? quotaText(quota) : undefined}>
      <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" /> Add feed
    </Button>
  );

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="RSS feeds"
        description="Bring in new articles from websites and blogs, then post them or add them to a queue."
        actions={addButton}
      >
        <Segmented label="RSS feed views">
          <button type="button" className={segmentItem(tab === 'content')} aria-pressed={tab === 'content'} onClick={() => setTab('content')}>Feed content</button>
          <button type="button" className={segmentItem(tab === 'feeds')} aria-pressed={tab === 'feeds'} onClick={() => setTab('feeds')}>
            Feeds {feeds.length > 0 && <span className="ml-1.5 text-xs text-muted-foreground">{feeds.length}</span>}
          </button>
        </Segmented>
      </PageHeader>

      {tab === 'content' ? (
        <section aria-label="Feed content">
          <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <Segmented label="Item status">
              {STATUS_TABS.map((s) => (
                <button key={s.value} type="button" className={segmentItem(status === s.value)} aria-pressed={status === s.value} onClick={() => setStatus(s.value)}>
                  {s.label}
                </button>
              ))}
            </Segmented>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Select value={feedFilter} onValueChange={setFeedFilter}>
                <SelectTrigger className="sm:w-56" aria-label="Filter by feed"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All feeds</SelectItem>
                  {feeds.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <div className="relative sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input type="search" value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder="Search items" aria-label="Search items" className="pl-9" />
              </div>
            </div>
          </div>

          <LoadingSwap loading={itemsLoading} skeleton={<Card><CardContent className="p-0"><div role="status" aria-label="Loading items"><SkeletonList /></div></CardContent></Card>}>
            {itemsError ? (
              <ErrorState message={itemsError} onRetry={() => loadItems(0)} />
            ) : items.length === 0 ? (
              <Card>
                <EmptyState
                  icon={Rss}
                  title={feeds.length === 0 ? 'No feeds yet' : search ? 'No items match your search' : 'Nothing here'}
                  description={feeds.length === 0
                    ? 'Add the RSS feed of a website or blog. New articles show up here every 30 minutes.'
                    : status === 'new' ? 'New articles show up here when your feeds publish them.' : undefined}
                  actionLabel={feeds.length === 0 && canManage && !full ? 'Add feed' : undefined}
                  onAction={openAdd}
                />
              </Card>
            ) : (
              <>
                <p className="mb-2 text-sm text-muted-foreground" aria-live="polite">{total} {total === 1 ? 'item' : 'items'}</p>
                <ul className="space-y-3">
                  {items.map((item) => (
                    <li key={item.id}>
                      <Card className="overflow-hidden">
                        <CardContent className="flex flex-col gap-4 p-4 sm:flex-row">
                          {item.image_url && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={item.image_url} alt="" loading="lazy" referrerPolicy="no-referrer"
                              className="h-40 w-full shrink-0 rounded-md bg-muted object-cover sm:h-24 sm:w-36"
                              onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="mb-1 text-xs text-muted-foreground">
                              {item.feed_name}{(item.published_at || item.fetched_at) && <> · {dateText(item.published_at ?? item.fetched_at)}</>}
                            </p>
                            <h2 className="break-words text-base font-semibold text-foreground">
                              {item.link ? (
                                <a href={item.link} target="_blank" rel="noopener noreferrer nofollow" className="hover:underline focus-visible:underline focus-visible:outline-none">
                                  {item.title}<ExternalLink className="ml-1 inline h-3.5 w-3.5 align-baseline text-muted-foreground" aria-label="(opens in a new tab)" />
                                </a>
                              ) : item.title}
                            </h2>
                            {item.summary && <p className="mt-1 line-clamp-2 break-words text-sm text-muted-foreground">{item.summary}</p>}
                            {item.note && <p className="mt-1 text-xs font-medium text-warning">{item.status === 'new' ? `Not queued: ${item.note}` : item.note}</p>}
                            {canManage && (
                              <div className="mt-3 flex flex-wrap gap-2">
                                <Button asChild size="sm">
                                  <Link href={composeHref(item)} onClick={() => { if (item.status === 'new') changeItem(item, 'used', true); }}>
                                    <SquarePen className="mr-1.5 h-4 w-4" aria-hidden="true" /> Create post
                                  </Link>
                                </Button>
                                {item.status === 'new' ? (
                                  <Button size="sm" variant="outline" pending={busy === item.id} onClick={() => changeItem(item, 'dismissed')}>
                                    <X className="mr-1.5 h-4 w-4" aria-hidden="true" /> Dismiss
                                  </Button>
                                ) : item.status !== 'queued' && (
                                  <Button size="sm" variant="outline" pending={busy === item.id} onClick={() => changeItem(item, 'new')}>
                                    <RotateCcw className="mr-1.5 h-4 w-4" aria-hidden="true" /> Move to New
                                  </Button>
                                )}
                              </div>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    </li>
                  ))}
                </ul>
                {items.length < total && (
                  <div className="mt-4 flex justify-center">
                    <Button variant="outline" pending={moreLoading} onClick={() => loadItems(items.length)}>
                      Show {Math.min(ITEMS_PAGE, total - items.length)} more
                    </Button>
                  </div>
                )}
              </>
            )}
          </LoadingSwap>
        </section>
      ) : (
        <section aria-label="Feeds">
          {quota && <p className={`mb-3 text-sm ${full ? 'font-medium text-destructive' : 'text-muted-foreground'}`}>{quotaText(quota)}</p>}
          <LoadingSwap loading={feedsLoading && feeds.length === 0} skeleton={<Card><CardContent className="p-0"><div role="status" aria-label="Loading feeds"><SkeletonList /></div></CardContent></Card>}>
            {feedsError ? (
              <ErrorState message={feedsError} onRetry={loadFeeds} />
            ) : feeds.length === 0 ? (
              <Card>
                <EmptyState icon={Rss} title="No feeds yet" description="Add the RSS or Atom feed of a website or blog you want to share."
                  actionLabel={canManage && !full ? 'Add feed' : undefined} onAction={openAdd} />
              </Card>
            ) : (
              <Card className="overflow-hidden">
                <CardContent className="divide-y divide-border/70 p-0">
                  {feeds.map((feed) => {
                    const st = feedStatus(feed);
                    return (
                      <div key={feed.id} className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="break-words text-base font-semibold text-foreground">{feed.name}</h2>
                            <span className={`max-w-full truncate rounded-full px-2 py-0.5 text-xs font-semibold ${TONE[st.tone]}`} title={st.label}>{st.label}</span>
                          </div>
                          <p className="truncate text-sm text-muted-foreground" title={feed.url}>{feed.url}</p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {MODE_LABELS[feed.mode]}
                            {' · '}{feed.account_ids.length} {feed.account_ids.length === 1 ? 'account' : 'accounts'}{feed.group_id ? ' and a group' : ''}
                            {feed.last_fetched_at && <> · Checked {dateText(feed.last_fetched_at)}</>}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button size="sm" variant="outline" onClick={() => { setFeedFilter(feed.id); setStatus('new'); setTab('content'); }}>
                            {feed.new_items} new
                          </Button>
                          {feed.can_manage && (
                            <>
                              <Button size="icon" variant="ghost" aria-label={`Edit ${feed.name}`} title="Edit" onClick={() => { setEditing(feed); setDialogOpen(true); }}>
                                <Pencil className="h-4 w-4" aria-hidden="true" />
                              </Button>
                              <Button size="icon" variant="ghost" pending={busy === feed.id} aria-label={`${feed.is_paused ? 'Resume' : 'Pause'} ${feed.name}`}
                                title={feed.is_paused ? 'Resume' : 'Pause'} onClick={() => togglePause(feed)}>
                                {feed.is_paused ? <Play className="h-4 w-4" aria-hidden="true" /> : <Pause className="h-4 w-4" aria-hidden="true" />}
                              </Button>
                              <Button size="icon" variant="ghost" className="hover:bg-destructive-soft hover:text-destructive" aria-label={`Delete ${feed.name}`} title="Delete"
                                onClick={() => remove(feed)} disabled={busy === feed.id}>
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            )}
          </LoadingSwap>
        </section>
      )}

      {workspaceId && (
        <FeedDialog open={dialogOpen} onOpenChange={setDialogOpen} workspaceId={workspaceId} feed={editing}
          onSaved={() => { toast({ title: editing ? 'Feed saved' : 'Feed added', variant: 'success' }); loadFeeds(); loadItems(0); }} />
      )}
    </PageContainer>
  );
}
