'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { groupByDay, notificationPath, type AppNotification } from '@/lib/notifications';
import { useToast } from '@/hooks/use-toast';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { NotificationItem, itemButton } from '@/components/notifications/notification-item';
import {
  announceChange, countUnread, markAllRead, markRead, onNotificationsChanged, readNotifications, removeNotification,
} from '@/components/notifications/notification-data';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { startRouteProgress } from '@/components/ux/route-progress';
import { Segmented, segmentItem } from '@/components/ux/segmented';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { SkeletonList } from '@/components/ux/skeleton';
import { Bell, Check, CheckCheck, RefreshCw, Trash2 } from 'lucide-react';

const PAGE = 50;

export default function NotificationsPage() {
  const { user } = useAuth();
  const userId = user?.id;
  const router = useRouter();
  const { toast } = useToast();
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const shown = useRef(PAGE); // how many rows a refresh reads again
  const run = useRef(0);

  const load = useCallback(async () => {
    if (!userId) return;
    const mine = ++run.current;
    const [count, list] = await Promise.all([
      countUnread(userId),
      readNotifications(userId, { limit: shown.current, unreadOnly: filter === 'unread' }),
    ]);
    if (mine !== run.current) return; // a newer load has started
    if (count !== null) setUnread(count);
    setError(list.error);
    if (!list.error) {
      setItems(list.items);
      setHasMore(list.items.length === shown.current);
    }
    setLoading(false);
  }, [userId, filter]);

  useEffect(() => {
    shown.current = PAGE;
    setLoading(true);
    load();
    return onNotificationsChanged(load);
  }, [load]);

  const loadMore = async () => {
    setLoadingMore(true);
    shown.current += PAGE;
    await load();
    setLoadingMore(false);
  };

  const change = async (work: Promise<string | null>, failed: string) => {
    const err = await work;
    if (err) toast({ title: failed, description: err, variant: 'destructive' });
    announceChange(); // this page and the bell read again
  };
  const read = (id: string) => change(markRead(id), 'Could not mark as read');

  const open = (item: AppNotification) => {
    if (item.is_read === false) read(item.id);
    const path = notificationPath(item.action_url);
    if (!path) return;
    startRouteProgress();
    router.push(path);
  };

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Notifications"
        description={unread > 0 ? `${unread} unread notification${unread !== 1 ? 's' : ''}` : 'All caught up'}
        actions={
          <>
            {unread > 0 && userId && (
              <Button variant="outline" onClick={() => change(markAllRead(userId, items[0]?.created_at), 'Could not mark all as read')}>
                <CheckCheck className="mr-1.5 h-4 w-4" aria-hidden="true" /> Mark all read
              </Button>
            )}
            <Button variant="outline" size="icon" onClick={announceChange} aria-label="Refresh notifications">
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            </Button>
          </>
        }
      />

      <Segmented label="Filter notifications" className="mb-6">
        {(['all', 'unread'] as const).map((f) => (
          <button key={f} type="button" onClick={() => setFilter(f)} aria-pressed={filter === f} className={segmentItem(filter === f, 'capitalize')}>
            {f} {f === 'unread' && unread > 0 && <span className="ml-1.5 rounded-full bg-primary px-1.5 py-0.5 text-xs text-primary-foreground">{unread}</span>}
          </button>
        ))}
      </Segmented>

      <LoadingSwap loading={loading} skeleton={<Card><CardContent className="p-0"><div role="status" aria-label="Loading notifications"><SkeletonList /></div></CardContent></Card>}>
        {error ? (
          <ErrorState title="Could not load notifications" message={error} onRetry={load} />
        ) : items.length === 0 ? (
          <Card>
            <CardContent className="p-0">
              <EmptyState icon={Bell} title={filter === 'unread' ? 'No unread notifications' : 'No notifications yet'}
                description="News about your posts, approvals, accounts and tasks appears here." />
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-6">
            {groupByDay(items).map((group) => (
              <section key={group.label} aria-label={group.label}>
                <h2 className="mb-2 text-sm font-semibold text-foreground">{group.label}</h2>
                <Card className="overflow-hidden">
                  <CardContent className="divide-y divide-border/70 p-0">
                    {group.items.map((item) => (
                      <NotificationItem key={item.id} item={item} onOpen={() => open(item)}
                        actions={
                          <>
                            {item.is_read === false && (
                              <button type="button" onClick={() => read(item.id)} className={itemButton} title="Mark as read" aria-label={`Mark as read: ${item.title}`}>
                                <Check className="h-4 w-4" aria-hidden="true" />
                              </button>
                            )}
                            <button type="button" onClick={() => change(removeNotification(item.id), 'Could not delete the notification')}
                              className={`${itemButton} hover:bg-destructive-soft hover:text-destructive`} title="Delete" aria-label={`Delete: ${item.title}`}>
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </>
                        }
                      />
                    ))}
                  </CardContent>
                </Card>
              </section>
            ))}
            {hasMore && <Button variant="outline" onClick={loadMore} pending={loadingMore}>Load more</Button>}
          </div>
        )}
      </LoadingSwap>
    </PageContainer>
  );
}
