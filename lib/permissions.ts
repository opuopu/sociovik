import type { WorkspaceRole, Permission } from './workspace-context';

export type { WorkspaceRole, Permission };

export const ROLE_LABELS: Record<WorkspaceRole, string> = {
  master_admin: 'Master Admin',
  admin: 'Admin',
  manager: 'Manager',
  content_creator: 'Content Creator',
  client: 'Client',
};

export const ROLE_COLORS: Record<WorkspaceRole, { bg: string; text: string; border: string }> = {
  master_admin: { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200' },
  admin: { bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200' },
  manager: { bg: 'bg-purple-50', text: 'text-purple-700', border: 'border-purple-200' },
  content_creator: { bg: 'bg-green-50', text: 'text-green-700', border: 'border-green-200' },
  client: { bg: 'bg-gray-50', text: 'text-gray-700', border: 'border-gray-200' },
};

const WORKSPACE_ROLES: WorkspaceRole[] = ['admin', 'manager', 'content_creator', 'client'];

/**
 * Roles that someone may give in an invitation. Mirrors can_manage_workspace in the database,
 * which makes the real decision: only a workspace admin or a master admin can invite.
 */
export function invitableRoles(role: WorkspaceRole | null): WorkspaceRole[] {
  return role === 'admin' || role === 'master_admin' ? WORKSPACE_ROLES : [];
}

export interface WorkspaceLoadState {
  userId: string | undefined;
  /** The user whose profile fetch has finished, with or without a profile. */
  profileSettledFor: string | null;
  /** The user whose workspaces and role were looked up, even if the result was no role or an error. */
  roleLoadedFor: string | null;
}

/** What the workspace provider still waits for. Guards may decide only when this is 'ready'. */
export function workspaceLoadStep(
  { userId, profileSettledFor, roleLoadedFor }: WorkspaceLoadState,
): 'user' | 'profile' | 'role' | 'ready' {
  if (!userId) return 'user';
  if (profileSettledFor !== userId) return 'profile';
  if (roleLoadedFor !== userId) return 'role';
  return 'ready';
}

export interface AdminAccessState {
  /** True until the session is known. */
  loading: boolean;
  userId: string | undefined;
  profileSettledFor: string | null;
  isAdmin: boolean;
}

/** Whether the admin area may render. A profile that could not be read is refused, not waited for. */
export function adminAccess(
  { loading, userId, profileSettledFor, isAdmin }: AdminAccessState,
): 'wait' | 'signed-out' | 'denied' | 'allowed' {
  if (loading) return 'wait';
  if (!userId) return 'signed-out';
  if (profileSettledFor !== userId) return 'wait';
  return isAdmin ? 'allowed' : 'denied';
}

export function roleCanApprove(role: WorkspaceRole | null): boolean {
  return role === 'admin' || role === 'manager' || role === 'master_admin';
}

export function roleCanPublish(role: WorkspaceRole | null): boolean {
  return role === 'admin' || role === 'manager' || role === 'master_admin';
}

export function roleIsClient(role: WorkspaceRole | null): boolean {
  return role === 'client';
}

export function roleIsCreatorOnly(role: WorkspaceRole | null): boolean {
  return role === 'content_creator';
}

/**
 * The workspace to open for a platform admin, who can see every customer's workspace.
 * Order: the open one, the last one chosen, their own, then any other.
 */
export function pickWorkspace<T extends { id: string; owner_id: string }>(
  list: T[],
  userId: string,
  openId?: string | null,
  savedId?: string | null,
): T | null {
  return list.find((w) => w.id === openId)
    ?? list.find((w) => w.id === savedId)
    ?? list.find((w) => w.owner_id === userId)
    ?? list[0]
    ?? null;
}
