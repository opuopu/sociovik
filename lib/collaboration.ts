import { supabase } from './supabase';

/** Every column of collab_approvals except the secret link token, which the database does not let the app read. */
export const APPROVAL_COLUMNS =
  'id, workspace_id, entity_type, entity_id, entity_title, status, requested_by, reviewed_by, notes, reviewer_notes, due_date, version, created_at, updated_at';

export interface MemberOption {
  user_id: string;
  role: string;
  name: string;
}

const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  manager: 'Manager',
  content_creator: 'Content creator',
  client: 'Client',
};

/**
 * Active members of a workspace with a display name. Profiles of other people
 * may be hidden by row level security; then the invite email is used, and last
 * a role label with a short id so entries stay distinguishable.
 */
export async function loadActiveMembers(workspaceId: string): Promise<{ members: MemberOption[]; error: string | null }> {
  const { data, error } = await supabase
    .from('workspace_members')
    .select('user_id, role, invite_email')
    .eq('workspace_id', workspaceId)
    .eq('status', 'active');
  if (error) return { members: [], error: error.message };

  const rows = data ?? [];
  const profiles = await loadProfileNames(rows.map((r) => r.user_id));
  return {
    members: rows.map((r) => ({
      user_id: r.user_id,
      role: r.role,
      name: profiles.names[r.user_id] || r.invite_email || `${ROLE_LABELS[r.role] ?? 'Member'} (${String(r.user_id).slice(0, 6)})`,
    })),
    error: profiles.error,
  };
}

/** Names for the given users. Profiles the caller may not read are left out. */
export async function loadProfileNames(userIds: string[]): Promise<{ names: Record<string, string>; error: string | null }> {
  const names: Record<string, string> = {};
  if (userIds.length === 0) return { names, error: null };
  const { data, error } = await supabase.rpc('get_teammate_profiles', { p_user_ids: userIds });
  if (error) return { names, error: error.message };
  (data ?? []).forEach((p: { id: string; full_name: string | null; email: string | null }) => {
    const name = p.full_name || p.email;
    if (name) names[p.id] = name;
  });
  return { names, error: null };
}

/**
 * Adds a notification for another member. The row is not read back, because
 * only its recipient may select it. Returns the error message, or null.
 */
export async function notifyMember(input: {
  userId: string;
  workspaceId: string;
  type: 'task_assigned' | 'approval_request';
  title: string;
  message: string;
  actionUrl: string;
}): Promise<string | null> {
  const { error } = await supabase.from('notifications').insert({
    user_id: input.userId,
    workspace_id: input.workspaceId,
    type: input.type,
    title: input.title,
    message: input.message,
    action_url: input.actionUrl,
  });
  return error?.message ?? null;
}

/** Returns an in-app path, or null when the URL would leave this site. */
export function toSameOriginPath(url: string | null): string | null {
  if (!url || !url.startsWith('/')) return null;
  try {
    const parsed = new URL(url, window.location.origin);
    if (parsed.origin !== window.location.origin) return null;
    const path = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    return path.startsWith('//') ? null : path;
  } catch {
    return null;
  }
}
