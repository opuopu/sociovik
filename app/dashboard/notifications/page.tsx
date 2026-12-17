'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { toSameOriginPath } from '@/lib/collaboration';
import { useToast } from '@/hooks/use-toast';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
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
  approval_request:  { bg: 'bg-yellow-50', text: 'text-yellow-700', icon: 'text-yellow-600' },
  approval_approved: { bg: 'bg-green-50',  text: 'text-green-700',  icon: 'text-green-600' },
  approval_rejected: { bg: 'bg-red-50',    text: 'text-red-700',    icon: 'text-red-600' },
  publish_success:   { bg: 'bg-blue-50',   text: 'text-blue-700',   icon: 'text-blue-600' },
  publish_failed:    { bg: 'bg-red-50',    text: 'text-red-700',    icon: 'text-red-600' },
  ai_credit_alert:   { bg: 'bg-amber-50',  text: 'text-amber-700',  icon: 'text-amber-600' },
  general:           { bg: 'bg-gray-50',   text: 'text-gray-700',   icon: 'text-gray-500' },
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
    <div className="p-6 lg:p-8 max-w-4xl animate-fade-in">
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Bell className="w-6 h-6 text-blue-600" /> Inbox
          </h1>
          <p className="text-gray-500 mt-1 text-sm">
            {unreadCount > 0 ? `${unreadCount} unread notification${unreadCount !== 1 ? 's' : ''}` : 'All caught up!'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {unreadCount > 0 && (
            <Button variant="outline" size="sm" className="h-9 border-gray-200 text-xs" onClick={markAllRead}>
              <CheckCheck className="w-3.5 h-3.5 mr-1.5" /> Mark all read
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={loadNotifications} className="h-9 border-gray-200">
            <RefreshCw className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>

      {/* Filter tabs */}
      <div className="flex items-center gap-1 mb-5 bg-gray-100 rounded-xl p-1 w-fit">
        {(['all', 'unread'] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors capitalize ${filter === f ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
          >
            {f} {f === 'unread' && unreadCount > 0 && <span className="ml-1 bg-blue-600 text-white text-[10px] px-1.5 py-0.5 rounded-full">{unreadCount}</span>}
          </button>
        ))}
      </div>

      <Card className="border-gray-100 shadow-none">
        <CardContent className="p-0">
          {loading ? (
            <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
          ) : displayed.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="w-14 h-14 bg-gray-50 rounded-2xl flex items-center justify-center mb-3">
                <Bell className="w-7 h-7 text-gray-300" />
              </div>
              <p className="text-sm font-medium text-gray-700 mb-1">{filter === 'unread' ? 'No unread notifications' : 'No notifications yet'}</p>
              <p className="text-xs text-gray-400">Notifications for approvals, publishing, and team activity appear here.</p>
            </div>
          ) : (
            <div className="divide-y divide-gray-50">
              {displayed.map((notif) => {
                const TypeIcon = TYPE_ICONS[notif.type] ?? Bell;
                const colors = TYPE_COLORS[notif.type] ?? TYPE_COLORS.general!;
                return (
                  <div
                    key={notif.id}
                    className={`flex items-start gap-4 px-5 py-4 transition-colors hover:bg-gray-50 ${!notif.is_read ? 'bg-blue-50/30' : ''}`}
                  >
                    <div className={`w-9 h-9 ${colors.bg} rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5`}>
                      <TypeIcon className={`w-4 h-4 ${colors.icon}`} />
                    </div>
                    <button type="button" onClick={() => openNotification(notif)} className="flex-1 min-w-0 text-left">
                      <div className="flex items-start gap-2">
                        <p className={`text-sm font-semibold ${notif.is_read ? 'text-gray-700' : 'text-gray-900'} flex-1`}>{notif.title}</p>
                        {!notif.is_read && <div className="w-2 h-2 bg-blue-500 rounded-full flex-shrink-0 mt-1.5" />}
                      </div>
                      {notif.message && <p className="text-xs text-gray-500 mt-0.5">{notif.message}</p>}
                      <p className="text-xs text-gray-400 mt-1">
                        {new Date(notif.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </button>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      {!notif.is_read && (
                        <button onClick={() => markRead(notif.id)} className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors" title="Mark read">
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button onClick={() => deleteNotification(notif.id)} className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-md transition-colors" title="Delete">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
