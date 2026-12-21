// Pure helpers for notifications. No network, no React: tested with Deno.

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  message: string | null;
  is_read: boolean | null;
  action_url: string | null;
  metadata?: { event?: string } | null;
  created_at: string;
}

export const REFRESH_MS = 60_000;

/** Pages a notification may open. Any other link is ignored. */
const PAGES = new Set([
  '/billing',
  '/dashboard',
  '/dashboard/accounts',
  '/dashboard/approvals',
  '/dashboard/collaboration',
  '/dashboard/collaboration/approvals',
  '/dashboard/collaboration/tasks',
  '/dashboard/drafts',
  '/dashboard/inbox',
  '/dashboard/publish',
  '/dashboard/publish/failed',
  '/dashboard/publish/posts',
  '/dashboard/publish/published',
  '/dashboard/publish/scheduled',
  '/dashboard/reports',
  '/dashboard/reviews',
  '/dashboard/schedule',
  '/dashboard/team',
]);

/** The page a notification opens, or null when the link is missing, unknown or leaves this site. */
export function notificationPath(url: string | null | undefined): string | null {
  if (!url || !url.startsWith('/')) return null;
  const base = 'https://app.invalid';
  try {
    const parsed = new URL(url, base);
    if (parsed.origin !== base || !PAGES.has(parsed.pathname)) return null;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

export type NotificationKind = 'approval' | 'good' | 'problem' | 'task' | 'account' | 'reconnect' | 'plan' | 'people' | 'other';

/** Which icon and colour fit. News made by the database names its event, older rows only have a type. */
export function notificationKind(n: Pick<AppNotification, 'type' | 'metadata'>): NotificationKind {
  switch (n.metadata?.event) {
    case 'account_connected': return 'account';
    case 'account_reconnect':
    case 'account_disconnected': return 'reconnect';
  }
  switch (n.type) {
    case 'approval_request': return 'approval';
    case 'approval_approved':
    case 'publish_success': return 'good';
    case 'approval_rejected':
    case 'approval_changes':
    case 'publish_failed': return 'problem';
    case 'task_assigned':
    case 'mentioned': return 'task';
    case 'subscription_alert':
    case 'storage_alert':
    case 'ai_credit_alert': return 'plan';
    case 'member_joined':
    case 'member_removed': return 'people';
    default: return 'other';
  }
}

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** "Today", "Yesterday" or the date, in the reader's own time zone. */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (dayKey(d) === dayKey(now)) return 'Today';
  if (dayKey(d) === dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return 'Yesterday';
  return d.toLocaleDateString('en-IN', {
    day: 'numeric', month: 'long', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

/** Groups by day and keeps the order of the list. */
export function groupByDay<T extends { created_at: string }>(items: readonly T[], now: Date = new Date()): { label: string; items: T[] }[] {
  const groups: { label: string; items: T[] }[] = [];
  for (const item of items) {
    const label = dayLabel(item.created_at, now);
    const last = groups[groups.length - 1];
    if (last?.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}

/** Number on the bell. Empty when there is nothing new. */
export function badgeText(unread: number): string {
  return unread <= 0 ? '' : unread > 99 ? '99+' : String(unread);
}

export function bellLabel(unread: number): string {
  return unread > 0 ? `Notifications, ${unread} unread` : 'Notifications';
}
