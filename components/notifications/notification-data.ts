import { supabase } from '@/lib/supabase';
import type { AppNotification } from '@/lib/notifications';

const COLUMNS = 'id, type, title, message, is_read, action_url, metadata, created_at';
const CHANGED = 'notifications:changed';

/** The bell and the page both show notifications. A change in one tells the other. */
export function announceChange() {
  window.dispatchEvent(new Event(CHANGED));
}
export function onNotificationsChanged(fn: () => void): () => void {
  window.addEventListener(CHANGED, fn);
  return () => window.removeEventListener(CHANGED, fn);
}

export async function countUnread(userId: string): Promise<number | null> {
  const { count, error } = await supabase.from('notifications')
    .select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('is_read', false);
  return error ? null : count ?? 0;
}

export async function readNotifications(
  userId: string, options: { limit: number; offset?: number; unreadOnly?: boolean },
): Promise<{ items: AppNotification[]; error: string | null }> {
  const offset = options.offset ?? 0;
  let query = supabase.from('notifications').select(COLUMNS).eq('user_id', userId);
  if (options.unreadOnly) query = query.eq('is_read', false);
  const { data, error } = await query
    .order('created_at', { ascending: false }).order('id', { ascending: true })
    .range(offset, offset + options.limit - 1);
  return error ? { items: [], error: error.message } : { items: (data ?? []) as AppNotification[], error: null };
}

export async function markRead(id: string): Promise<string | null> {
  const { error } = await supabase.from('notifications').update({ is_read: true }).eq('id', id);
  return error?.message ?? null;
}

/** Marks everything up to the newest one on screen, so news that arrived meanwhile stays unread. */
export async function markAllRead(userId: string, newest: string | undefined): Promise<string | null> {
  let query = supabase.from('notifications').update({ is_read: true }).eq('user_id', userId).eq('is_read', false);
  if (newest) query = query.lte('created_at', newest);
  const { error } = await query;
  return error?.message ?? null;
}

export async function removeNotification(id: string): Promise<string | null> {
  const { error } = await supabase.from('notifications').delete().eq('id', id);
  return error?.message ?? null;
}
