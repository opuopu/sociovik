import { supabase } from '@/lib/supabase';

// Shared accounts, member options and post approval (ADR-007). The database checks every rule again.

export type MemberPermission =
  | 'analytics' | 'inbox' | 'library' | 'publish' | 'connect_accounts' | 'approve_posts' | 'auto_approve';

export const PERMISSION_LABELS: Record<MemberPermission, string> = {
  publish: 'Publish posts',
  analytics: 'Analytics',
  inbox: 'Social inbox',
  library: 'Library access',
  connect_accounts: 'Connect accounts',
  approve_posts: 'Approve posts',
  auto_approve: 'Auto approve: posts go out without waiting',
};

// The options an admin can tick for each role. Admins have everything.
export const ROLE_OPTIONS: Record<string, MemberPermission[]> = {
  manager: ['analytics', 'inbox', 'library'],
  content_creator: ['analytics', 'inbox', 'library', 'auto_approve'],
  client: ['publish', 'analytics', 'inbox', 'connect_accounts', 'library', 'approve_posts', 'auto_approve'],
};

export interface WorkspaceAccount {
  id: string;
  platform: string;
  name: string | null;
  username: string | null;
  avatar_url: string | null;
  profile_url: string | null;
  connection_status: string | null;
  is_active: boolean | null;
  is_mine: boolean;
  is_shared: boolean;
  connected_by: string | null;
  connected_by_name: string | null;
  last_connected_at: string | null;
  followers: number | null;
  group_ids: string[];
  member_count: number | null; // admins only
  board_name: string | null;
  can_post: boolean;
  can_manage: boolean; // may disconnect it
  created_at: string;
  total_count: number;
}

export interface AccountFilter {
  search?: string;
  platforms?: string[];
  groupIds?: string[];
  statuses?: string[];
  memberId?: string | null; // admins only
}

const PAGE = 1000; // the most rows the API returns at once

export async function listWorkspaceAccounts(
  workspaceId: string, filter: AccountFilter, limit: number, offset: number,
): Promise<{ accounts: WorkspaceAccount[]; total: number; error: string | null }> {
  const { data, error } = await supabase.rpc('list_workspace_accounts', {
    p_workspace_id: workspaceId,
    p_search: filter.search?.trim() || null,
    p_platforms: filter.platforms ?? [],
    p_group_ids: filter.groupIds ?? [],
    p_statuses: filter.statuses ?? [],
    p_member_id: filter.memberId ?? null,
    p_limit: limit,
    p_offset: offset,
  });
  if (error) return { accounts: [], total: 0, error: error.message };
  const accounts = (data ?? []) as WorkspaceAccount[];
  return { accounts, total: Number(accounts[0]?.total_count ?? 0), error: null };
}

// Every account that matches. If one page fails there is an error and no partial list.
export async function listAllWorkspaceAccounts(
  workspaceId: string, filter: AccountFilter = {},
): Promise<{ accounts: WorkspaceAccount[]; error: string | null }> {
  const all: WorkspaceAccount[] = [];
  for (;;) {
    const page = await listWorkspaceAccounts(workspaceId, filter, PAGE, all.length);
    if (page.error) return { accounts: [], error: page.error };
    all.push(...page.accounts);
    if (page.accounts.length < PAGE) return { accounts: all, error: null };
  }
}

async function call(fn: string, args: Record<string, unknown>): Promise<string | null> {
  const { error } = await supabase.rpc(fn, args);
  return error?.message ?? null;
}

export const shareAccounts = (workspaceId: string, ids: string[]) =>
  call('share_accounts', { p_workspace_id: workspaceId, p_account_ids: ids });
export const unshareAccounts = (workspaceId: string, ids: string[]) =>
  call('unshare_accounts', { p_workspace_id: workspaceId, p_account_ids: ids });
export const removeAccounts = (workspaceId: string, ids: string[]) =>
  call('remove_accounts', { p_workspace_id: workspaceId, p_account_ids: ids });

/** An empty name goes back to the name from the network. */
export async function renameAccount(workspaceId: string, accountId: string, name: string): Promise<string | null> {
  const { error } = await supabase.rpc('rename_account', { p_workspace_id: workspaceId, p_account_id: accountId, p_name: name });
  return error?.message ?? null;
}

/** Posts still waiting to go out on these accounts, or null when they could not be counted. */
export async function countPendingPosts(workspaceId: string, ids: string[]): Promise<number | null> {
  const { data, error } = await supabase.rpc('account_pending_posts', { p_workspace_id: workspaceId, p_account_ids: ids });
  return error || typeof data !== 'number' ? null : data;
}

export interface MemberAccess { account_ids: string[]; group_ids: string[] }

export async function getMemberAccess(workspaceId: string, userId: string): Promise<{ access: MemberAccess | null; error: string | null }> {
  const { data, error } = await supabase.rpc('get_member_access', { p_workspace_id: workspaceId, p_user_id: userId });
  return error ? { access: null, error: error.message } : { access: data as MemberAccess, error: null };
}
export const setMemberAccess = (workspaceId: string, userId: string, access: MemberAccess) =>
  call('set_member_access', {
    p_workspace_id: workspaceId, p_user_id: userId, p_account_ids: access.account_ids, p_group_ids: access.group_ids,
  });
export const setMemberRole = (workspaceId: string, userId: string, role: string, permissions: MemberPermission[]) =>
  call('set_member_role', { p_workspace_id: workspaceId, p_user_id: userId, p_role: role, p_permissions: permissions });

export interface ReviewPost {
  id: string;
  author_id: string;
  author_name: string | null;
  account_id: string | null;
  account_name: string | null;
  platform: string;
  title: string | null;
  content: string | null;
  media_urls: string[] | null;
  link_url: string | null;
  metadata: Record<string, unknown> | null;
  scheduled_at: string | null;
  approval_status: 'pending' | 'rejected';
  approval_note: string | null;
  approval_requested_at: string | null;
  is_mine: boolean;
  can_review: boolean;
  total_count: number;
}

export async function listPostsToReview(workspaceId: string, limit = 50, offset = 0): Promise<{ posts: ReviewPost[]; total: number; error: string | null }> {
  const { data, error } = await supabase.rpc('list_posts_to_review', { p_workspace_id: workspaceId, p_limit: limit, p_offset: offset });
  if (error) return { posts: [], total: 0, error: error.message };
  const posts = (data ?? []) as ReviewPost[];
  return { posts, total: Number(posts[0]?.total_count ?? 0), error: null };
}
export const submitPostsForApproval = (postIds: string[]) => call('submit_posts_for_approval', { p_post_ids: postIds });

// `requestedAt` is approval_requested_at of the post on screen: a version the approver has not seen cannot be approved.
export async function reviewPost(postId: string, requestedAt: string | null, decision: 'approved' | 'rejected', note: string): Promise<{ status: string | null; error: string | null }> {
  const { data, error } = await supabase.rpc('review_post', { p_post_id: postId, p_decision: decision, p_note: note.trim() || null, p_requested_at: requestedAt });
  return error ? { status: null, error: error.message } : { status: data as string, error: null };
}

// Same rule as the database: does a post of this member wait for an approver?
export function needsApproval(role: string | null, permissions: readonly string[]): boolean {
  return (role === 'content_creator' || role === 'client') && !permissions.includes('auto_approve');
}

// ── Pause and play posting per account (ADR-015) ──────────────────────────
export interface AccountPauseInfo { account_id: string; posting_paused: boolean; paused_at: string | null; overdue_count: number }

/** Pause state of the accounts the caller may see. A failed read gives an empty map: nothing is shown as paused. */
export async function getAccountPauseInfo(accountIds: string[]): Promise<Map<string, AccountPauseInfo>> {
  const ids = Array.from(new Set(accountIds.filter(Boolean)));
  if (ids.length === 0) return new Map();
  const { data, error } = await supabase.rpc('account_pause_info', { p_account_ids: ids.slice(0, 1000) });
  if (error) return new Map();
  return new Map(((data ?? []) as AccountPauseInfo[]).map((r) => [r.account_id, { ...r, overdue_count: Number(r.overdue_count) }]));
}

export async function setAccountPaused(accountId: string, paused: boolean): Promise<string | null> {
  const { error } = await supabase.rpc('set_account_paused', { p_account_id: accountId, p_paused: paused });
  return error ? error.message : null;
}
