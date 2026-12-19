'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { toSameOriginPath } from '@/lib/collaboration';
import { useToast } from '@/hooks/use-toast';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { MotionList } from '@/components/ux/motion-list';
import { startRouteProgress } from '@/components/ux/route-progress';
import { SlidingIndicator } from '@/components/ux/sliding-indicator';
import { EmptyState } from '@/components/ux/states';
import { SkeletonList } from '@/components/ux/skeleton';
import {
  Bell, Check, CheckCheck, Trash2, RefreshCw,
  ThumbsUp, AlertCircle, Send, Users, Zap, Database, CreditCard, Tag
} from 'lucide-react';

type NotificationType =
  | 'approval_request' | 'approval_approved' | 'approval_rejected' | 'approval_changes'
  | 'publish_success' | 'publish_failed' | 'task_assigned' | 'mentioned'
  | 'subscription_alert' | 'storage_alert' | 'ai_credit_alert'
  | 'member_joined' | 'member_removed' | 'general';

interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  message: string | null;
  is_read: boolean;
  action_url: string | null;
  created_at: string;
}

const TYPE_ICONS: Partial<Record<NotificationType, any>> = {
  approval_request: ThumbsUp,
  approval_approved: ThumbsUp,
  approval_rejected: AlertCircle,
  publish_success: Send,
  publish_failed: AlertCircle,
  task_assigned: Tag,
  mentioned: Tag,
  member_joined: Users,
  member_removed: Users,
  ai_credit_alert: Zap,
  storage_alert: Database,
  subscription_alert: CreditCard,
  general: Bell,
};

const TYPE_COLORS: Partial<Record<NotificationType, { bg: string; text: string; icon: string }>> = {
  approval_request:  { bg: 'bg-warning-soft',     text: 'text-warning',     icon: 'text-warning' },
  approval_approved: { bg: 'bg-success-soft',     text: 'text-success',     icon: 'text-success' },
  approval_rejected: { bg: 'bg-destructive-soft', text: 'text-destructive', icon: 'text-destructive' },
  publish_success:   { bg: 'bg-info-soft',        text: 'text-info',        icon: 'text-info' },
  publish_failed:    { bg: 'bg-destructive-soft', text: 'text-destructive', icon: 'text-destructive' },
  ai_credit_alert:   { bg: 'bg-warning-soft',     text: 'text-warning',     icon: 'text-warning' },
  general:           { bg: 'bg-secondary',        text: 'text-muted-foreground', icon: 'text-muted-foreground' },
};

export default function NotificationsPage() {
  const { user } = useAuth();
  const router = useRouter();
  const { toast } = useToast();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const loadNotifications = async () => {
    if (!user) return;
    const query = supabase
      .from('notifications')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(50);
    const { data, error } = await query;
    if (error) toast({ title: 'Failed to load notifications', description: error.message, variant: 'destructive' });
    else setNotifications(data ?? []);
    setLoading(false);
  };

  useEffect(() => { loadNotifications(); }, [user]);

  const markRead = async (id: string) => {
    const { error } = await supabase.from('notifications').update({ is_read: true }).eq('id', id);
    if (error) {
      toast({ title: 'Failed to mark as read', description: error.message, variant: 'destructive' });
      return;
    }
    setNotifications((prev) => prev.map((n) => n.id === id ? { ...n, is_read: true } : n));
  };

  const openNotification = (notif: Notification) => {
    if (!notif.is_read) markRead(notif.id);
    const path = toSameOriginPath(notif.action_url);
    if (path && !path.startsWith('/dashboard/notifications')) startRouteProgress();
    if (path) router.push(path);
  };

  const markAllRead = async () => {
    if (!user) return;
    const { error } = await supabase.from('notifications').update({ is_read: true }).eq('user_id', user.id).eq('is_read', false);
    if (error) {
      toast({ title: 'Failed to mark all as read', description: error.message, variant: 'destructive' });
      return;
    }
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  const deleteNotification = async (id: string) => {
    const { error } = await supabase.from('notifications').delete().eq('id', id);
    if (error) {
      toast({ title: 'Failed to delete notification', description: error.message, variant: 'destructive' });
      return;
    }
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  };

  const displayed = filter === 'unread' ? notifications.filter((n) => !n.is_read) : notifications;
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <PageContainer size="narrow" className="animate-fade-up">
      <PageHeader
        title="Notifications"
        icon={Bell}
        description={unreadCount > 0 ? `${unreadCount} unread notification${unreadCount !== 1 ? 's' : ''}` : 'All caught up!'}
        actions={
          <>
            {unreadCount > 0 && (
              <Button variant="outline" size="sm" onClick={markAllRead}>
                <CheckCheck className="w-4 h-4 mr-1.5" /> Mark all read
              </Button>
            )}
            <Button variant="outline" size="icon" onClick={loadNotifications} aria-label="Refresh notifications">
              <RefreshCw className="w-4 h-4" />
            </Button>
          </>
        }
      />

      {/* Filter tabs */}
      <div className="group/slide relative isolate flex items-center gap-1 mb-5 bg-secondary rounded-xl p-1 w-fit" role="group" aria-label="Filter notifications">
        {(['all', 'unread'] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            aria-pressed={filter === f}
            className={`min-h-10 px-4 rounded-lg text-sm font-medium transition-colors capitalize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${filter === f ? 'bg-background text-foreground shadow-card group-data-[slide=ready]/slide:bg-transparent group-data-[slide=ready]/slide:shadow-none' : 'text-muted-foreground hover:text-foreground'}`}
          >
            {f} {f === 'unread' && unreadCount > 0 && <span className="ml-1 bg-primary text-primary-foreground text-xs px-1.5 py-0.5 rounded-full">{unreadCount}</span>}
          </button>
        ))}
        <SlidingIndicator className="rounded-lg bg-background shadow-card" />
      </div>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          <LoadingSwap loading={loading} skeleton={<div role="status" aria-label="Loading notifications"><SkeletonList /></div>}>
          {displayed.length === 0 ? (
            <EmptyState
              icon={Bell}
              title={filter === 'unread' ? 'No unread notifications' : 'No notifications yet'}
              description="Notifications for approvals, publishing, and team activity appear here."
            />
          ) : (
            <MotionList className="divide-y divide-border/70">
              {displayed.map((notif) => {
                const TypeIcon = TYPE_ICONS[notif.type] ?? Bell;
                const colors = TYPE_COLORS[notif.type] ?? TYPE_COLORS.general!;
                return (
                  <div
                    key={notif.id}
                    className={`flex items-start gap-3 sm:gap-4 px-4 sm:px-5 py-4 transition-colors hover:bg-muted ${!notif.is_read ? 'bg-accent/40' : ''}`}
                  >
                    <div className={`w-10 h-10 ${colors.bg} rounded-lg flex items-center justify-center flex-shrink-0`}>
                      <TypeIcon className={`w-5 h-5 ${colors.icon}`} aria-hidden="true" />
                    </div>
                    <button type="button" onClick={() => openNotification(notif)} className="flex-1 min-w-0 text-left rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <div className="flex items-start gap-2">
                        <p className={`text-sm font-semibold ${notif.is_read ? 'text-muted-foreground' : 'text-foreground'} min-w-0 flex-1 break-words`}>{notif.title}</p>
                        {!notif.is_read && <div className="w-2.5 h-2.5 bg-primary rounded-full flex-shrink-0 mt-1.5" aria-label="Unread" />}
                      </div>
                      {notif.message && <p className="max-w-[70ch] break-words text-sm text-muted-foreground mt-0.5">{notif.message}</p>}
                      <p className="text-xs text-muted-foreground mt-1">
                        {new Date(notif.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </button>
                    <div className="flex items-center flex-shrink-0">
                      {!notif.is_read && (
                        <button onClick={() => markRead(notif.id)} className="flex h-10 w-10 items-center justify-center text-muted-foreground hover:text-primary hover:bg-accent rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" title="Mark read" aria-label="Mark read">
                          <Check className="w-4 h-4" />
                        </button>
                      )}
                      <button onClick={() => deleteNotification(notif.id)} className="flex h-10 w-10 items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive-soft rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" title="Delete" aria-label="Delete notification">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </MotionList>
          )}
          </LoadingSwap>
        </CardContent>
      </Card>
    </PageContainer>
  );
}
