import type { ReactNode } from 'react';
import {
  AlertCircle, Bell, CheckCircle2, Clock, CreditCard, Link2, Tag, Unlink, Users, type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { notificationKind, type AppNotification, type NotificationKind } from '@/lib/notifications';

const LOOK: Record<NotificationKind, { icon: LucideIcon; tone: string }> = {
  approval:  { icon: Clock,        tone: 'bg-warning-soft text-warning' },
  good:      { icon: CheckCircle2, tone: 'bg-success-soft text-success' },
  problem:   { icon: AlertCircle,  tone: 'bg-destructive-soft text-destructive' },
  task:      { icon: Tag,          tone: 'bg-info-soft text-info' },
  account:   { icon: Link2,        tone: 'bg-success-soft text-success' },
  reconnect: { icon: Unlink,       tone: 'bg-warning-soft text-warning' },
  plan:      { icon: CreditCard,   tone: 'bg-info-soft text-info' },
  people:    { icon: Users,        tone: 'bg-secondary text-muted-foreground' },
  other:     { icon: Bell,         tone: 'bg-secondary text-muted-foreground' },
};

interface NotificationItemProps {
  item: AppNotification;
  onOpen: () => void;
  /** Buttons at the end of the row. */
  actions?: ReactNode;
  /** Less padding and at most three lines of text, for the panel. */
  compact?: boolean;
}

/** One notification, the same in the panel and on the page. */
export function NotificationItem({ item, onOpen, actions, compact }: NotificationItemProps) {
  const { icon: Icon, tone } = LOOK[notificationKind(item)];
  const unread = item.is_read === false;
  return (
    <div className={cn('flex items-start gap-3 px-4 transition-colors hover:bg-muted', compact ? 'py-3' : 'py-4 sm:px-5', unread && 'bg-accent/40')}>
      <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', tone)}>
        <Icon className="h-4 w-4" aria-hidden="true" />
      </span>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="flex items-start gap-2">
          <span className={cn('min-w-0 flex-1 break-words text-sm font-semibold', unread ? 'text-foreground' : 'text-muted-foreground')}>{item.title}</span>
          {unread && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary"><span className="sr-only">Unread</span></span>}
        </span>
        {item.message && (
          <span className={cn('mt-0.5 block max-w-[70ch] break-words text-sm text-muted-foreground', compact && 'line-clamp-3')}>{item.message}</span>
        )}
        <span className="mt-1 block text-xs text-muted-foreground">
          {new Date(item.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
        </span>
      </button>
      {actions && <div className="flex shrink-0 items-center">{actions}</div>}
    </div>
  );
}

export const itemButton =
  'flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
