'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bell, Check, CheckCheck } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { badgeText, bellLabel, groupByDay, notificationPath, REFRESH_MS, type AppNotification } from '@/lib/notifications';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { SkeletonList } from '@/components/ux/skeleton';
import { NotificationItem, itemButton } from './notification-item';
import { announceChange, countUnread, markAllRead, markRead, onNotificationsChanged, readNotifications } from './notification-data';

const SHOWN = 20;

/** The bell of the top bar: the number of unread notifications, and the newest ones in a panel. */
export function NotificationBell({ userId, active, className }: { userId: string; active: boolean; className?: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const openRef = useRef(false);
  const run = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++run.current;
    const [count, list] = await Promise.all([
      countUnread(userId),
      openRef.current ? readNotifications(userId, { limit: SHOWN }) : null,
    ]);
    if (mine !== run.current) return; // a newer refresh has started
    if (count !== null) setUnread(count);
    if (list) {
      setError(list.error);
      if (!list.error) setItems(list.items);
    }
  }, [userId]);

  // Every minute while the page is on screen, and at once when it comes back.
  useEffect(() => {
    const whenVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    whenVisible();
    const timer = setInterval(whenVisible, REFRESH_MS);
    document.addEventListener('visibilitychange', whenVisible);
    const stop = onNotificationsChanged(refresh);
    return () => {
      run.current++;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', whenVisible);
      stop();
    };
  }, [refresh]);

  const changeOpen = (next: boolean) => {
    openRef.current = next;
    setOpen(next);
    if (next) refresh();
  };

  const read = async (item: AppNotification) => {
    if (item.is_read !== false) return;
    const err = await markRead(item.id);
    if (err) toast({ title: 'Could not mark as read', description: err, variant: 'destructive' });
    announceChange();
  };

  const openItem = (item: AppNotification) => {
    read(item);
    const path = notificationPath(item.action_url);
    if (!path) return;
    changeOpen(false);
    router.push(path);
  };

  const readAll = async () => {
    setBusy(true);
    const err = await markAllRead(userId, items?.[0]?.created_at);
    setBusy(false);
    if (err) toast({ title: 'Could not mark all as read', description: err, variant: 'destructive' });
    announceChange();
  };

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={bellLabel(unread)} title="Notifications"
          className={cn(
            'relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-[color,background-color,transform] duration-150 active:scale-95',
            active || open ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            className
          )}
        >
          <Bell className="h-5 w-5" aria-hidden="true" />
          {unread > 0 && (
            <span aria-hidden="true" className="absolute right-0 top-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-background bg-destructive px-1 text-[10px] font-bold leading-none tabular-nums text-destructive-foreground">
              {badgeText(unread)}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} collisionPadding={8} aria-label="Notifications"
        className="flex max-h-[min(34rem,var(--radix-popover-content-available-height))] w-[25rem] max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-xl p-0"
      >
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border pl-4 pr-2">
          <h2 className="text-sm font-semibold text-foreground">Notifications</h2>
          {unread > 0 && (
            <Button variant="ghost" size="sm" className="h-10" onClick={readAll} disabled={busy || !items}>
              <CheckCheck className="mr-1.5 h-4 w-4" aria-hidden="true" />Mark all read
            </Button>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin" aria-busy={!items && !error}>
          {error ? (
            <div className="px-4 py-8 text-center" role="alert">
              <p className="text-sm text-muted-foreground">Could not load notifications. {error}</p>
              <Button variant="outline" size="sm" className="mt-3" onClick={refresh}>Try again</Button>
            </div>
          ) : !items ? (
            <div role="status" aria-label="Loading notifications"><SkeletonList /></div>
          ) : items.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">No notifications yet. News about your posts, approvals and accounts appears here.</p>
          ) : (
            groupByDay(items).map((group) => (
              <section key={group.label} aria-label={group.label}>
                <h3 className="sticky top-0 z-10 border-b border-border/70 bg-secondary px-4 py-1.5 text-xs font-semibold text-muted-foreground">{group.label}</h3>
                <div className="divide-y divide-border/70">
                  {group.items.map((item) => (
                    <NotificationItem key={item.id} item={item} compact onOpen={() => openItem(item)}
                      actions={item.is_read === false && (
                        <button type="button" onClick={() => read(item)} className={itemButton} aria-label={`Mark as read: ${item.title}`} title="Mark as read">
                          <Check className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    />
                  ))}
                </div>
              </section>
            ))
          )}
        </div>
        <div className="shrink-0 border-t border-border p-2">
          <Button variant="ghost" className="w-full" asChild>
            <Link href="/dashboard/notifications" onClick={() => changeOpen(false)}>View all</Link>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
