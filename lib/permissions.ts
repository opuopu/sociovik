import type { WorkspaceRole, Permission } from './workspace-context';

export type { WorkspaceRole, Permission };

export const ROLE_LABELS: Record<WorkspaceRole, string> = {
  master_admin: 'Master Admin',
  admin: 'Admin',
  manager: 'Manager',
  content_creator: 'Content scheduler',
  client: 'Client',
};

/** The owner bought the subscription, so they are shown as the admin with billing. */
export function roleLabel(role: WorkspaceRole | null, isOwner = false): string {
  if (!role) return '';
  if (isOwner && (role === 'admin' || role === 'master_admin')) return 'Admin with billing';
  return ROLE_LABELS[role];
}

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

const ADMIN_PERMISSIONS: Permission[] = [
  'manage_billing', 'manage_subscription', 'manage_workspace', 'manage_members',
  'manage_clients', 'manage_projects', 'manage_campaigns', 'manage_calendar',
  'manage_approval', 'manage_brand_kits', 'manage_collections', 'manage_analytics',
  'manage_reports', 'manage_ai_studio', 'publish_posts', 'schedule_posts',
  'approve_content', 'create_content', 'upload_media', 'submit_approval',
  'review_content', 'view_dashboard', 'view_analytics', 'view_calendar',
  'view_reports', 'download_reports', 'upload_references',
  'connect_accounts', 'view_inbox', 'view_library',
];

// What each role has before the options of the member are added (ADR-007).
const ROLE_PERMISSIONS: Record<WorkspaceRole, Permission[]> = {
  master_admin: [...ADMIN_PERMISSIONS, 'manage_platform'],
  admin: ADMIN_PERMISSIONS,
  manager: [
    'manage_clients', 'manage_projects', 'manage_campaigns', 'manage_calendar',
    'manage_approval', 'manage_collections', 'manage_analytics', 'manage_reports',
    'manage_ai_studio', 'publish_posts', 'schedule_posts', 'approve_content',
    'create_content', 'upload_media', 'submit_approval', 'review_content',
    'view_dashboard', 'view_analytics', 'view_calendar', 'view_reports',
    'download_reports', 'upload_references', 'connect_accounts', 'view_inbox', 'view_library',
  ],
  content_creator: [
    'manage_ai_studio', 'create_content', 'upload_media', 'manage_collections',
    'submit_approval', 'view_dashboard', 'view_calendar', 'view_analytics', 'view_reports',
    'upload_references', 'view_inbox', 'view_library',
  ],
  client: [
    'view_dashboard', 'view_analytics', 'view_calendar', 'view_reports',
    'download_reports', 'review_content', 'upload_references',
    'view_inbox', 'view_library',
  ],
};

// These need the matching option of a manager, content scheduler or client.
const NEEDS_ANALYTICS: Permission[] = ['view_analytics', 'manage_analytics', 'view_reports', 'manage_reports', 'download_reports'];
const NEEDS_OPTION: Partial<Record<Permission, string>> = { view_inbox: 'inbox', view_library: 'library' };

export interface MemberAccessState {
  /** The options of the member (workspace_members.permissions). */
  permissions: readonly string[];
  /** The person who bought the subscription. */
  isOwner: boolean;
}

/** Whether a member may do something. Pure, so it can be tested. The database decides again. */
export function memberCan(role: WorkspaceRole | null, access: MemberAccessState, action: Permission): boolean {
  if (!role) return false;
  if (action === 'manage_billing' || action === 'manage_subscription') return access.isOwner;
  const base = ROLE_PERMISSIONS[role] ?? [];
  if (role === 'admin' || role === 'master_admin') return base.includes(action);

  const has = (option: string) => access.permissions.includes(option);
  if (NEEDS_ANALYTICS.includes(action)) return base.includes(action) && has('analytics');
  const option = NEEDS_OPTION[action];
  if (option) return base.includes(action) && has(option);
  if (role === 'client') {
    if (action === 'connect_accounts') return has('connect_accounts');
    if (action === 'approve_content') return has('approve_posts');
    if (['create_content', 'publish_posts', 'schedule_posts', 'upload_media'].includes(action)) return has('publish');
  }
  return base.includes(action);
}

/**
 * Role only: admins and every manager approve, as in the database (has_workspace_permission gives a manager
 * approve_posts without an option). A client approves only with the approve_posts option, so pages ask
 * canDo('approve_content') instead of this.
 */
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
