import { supabase } from '@/lib/supabase';
import { parsePrefs, type NotificationPrefs } from '@/lib/notification-prefs';

export async function loadPrefs(workspaceId: string): Promise<{ prefs: NotificationPrefs; error: string | null }> {
  const { data, error } = await supabase.from('notification_prefs').select('prefs').eq('workspace_id', workspaceId).maybeSingle();
  return { prefs: parsePrefs(data?.prefs), error: error?.message ?? null };
}

export async function savePrefs(workspaceId: string, prefs: NotificationPrefs): Promise<string | null> {
  const { error } = await supabase.from('notification_prefs').upsert({ workspace_id: workspaceId, prefs }, { onConflict: 'user_id,workspace_id' });
  return error?.message ?? null;
}
