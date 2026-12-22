// Accounts table, users list and organization profile (ADR-022). The database checks every rule again.
import { supabase } from '@/lib/supabase';
import type { WorkspaceAccount, AccountFilter } from '@/lib/team-access';
import { parseUsage, type AccountSort, type AccountUsage, type PeopleKind, type SortState, type UserSort } from '@/lib/org-users-rules';

export * from '@/lib/org-users-rules';

// ── Database calls ───────────────────────────────────────────────────────────

export interface TableAccount extends WorkspaceAccount {
  team_count: number | null; // owner and admins only
  client_count: number | null;
}

export interface AccountTableFilter extends AccountFilter {
  clientId?: string | null; // owner and admins only
}

export async function listAccountsTable(
  workspaceId: string, filter: AccountTableFilter, sort: SortState<AccountSort>, limit: number, offset: number,
): Promise<{ accounts: TableAccount[]; total: number; error: string | null }> {
  const { data, error } = await supabase.rpc('list_accounts_table', {
    p_workspace_id: workspaceId,
    p_search: filter.search?.trim() || null,
    p_platforms: filter.platforms ?? [],
    p_group_ids: filter.groupIds ?? [],
    p_statuses: filter.statuses ?? [],
    p_member_id: filter.memberId ?? null,
    p_client_id: filter.clientId ?? null,
    p_sort: sort.key,
    p_desc: sort.desc,
    p_limit: limit,
    p_offset: offset,
  });
  if (error) return { accounts: [], total: 0, error: error.message };
  const accounts = (data ?? []) as TableAccount[];
  return { accounts, total: Number(accounts[0]?.total_count ?? 0), error: null };
}

export interface AccountPerson {
  user_id: string;
  name: string | null;
  email: string | null;
  avatar_url: string | null;
  role: string;
  direct: boolean;
  via_group: boolean;
  is_connector: boolean;
  total_count: number;
}

const PAGE = 1000;

/** Every person of one kind for an account, page by page. */
export async function listAccountPeople(
  workspaceId: string, accountId: string, kind: PeopleKind,
): Promise<{ people: AccountPerson[]; error: string | null }> {
  const all: AccountPerson[] = [];
  for (;;) {
    const { data, error } = await supabase.rpc('account_people', {
      p_workspace_id: workspaceId, p_account_id: accountId, p_kind: kind, p_limit: PAGE, p_offset: all.length,
    });
    if (error) return { people: [], error: error.message };
    const rows = (data ?? []) as AccountPerson[];
    all.push(...rows);
    if (rows.length < PAGE) return { people: all, error: null };
  }
}

export async function setAccountPeople(workspaceId: string, accountId: string, kind: PeopleKind, userIds: string[]): Promise<string | null> {
  const { error } = await supabase.rpc('set_account_people', {
    p_workspace_id: workspaceId, p_account_id: accountId, p_kind: kind, p_user_ids: userIds,
  });
  return error?.message ?? null;
}

export interface WorkspaceUser {
  member_id: string | null; // null for an owner without a member row
  user_id: string | null;
  name: string | null;
  email: string | null;
  avatar_url: string | null;
  role: 'owner' | 'admin' | 'manager' | 'content_creator' | 'client';
  permissions: string[];
  status: 'active' | 'suspended' | 'pending';
  joined_at: string;
  is_owner: boolean;
  account_count: number;
  total_count: number;
}

export interface UserFilter { search?: string; roles?: string[] }

export async function listWorkspaceUsers(
  workspaceId: string, filter: UserFilter, sort: SortState<UserSort>, limit: number, offset: number,
): Promise<{ users: WorkspaceUser[]; total: number; error: string | null }> {
  const { data, error } = await supabase.rpc('list_workspace_users', {
    p_workspace_id: workspaceId,
    p_search: filter.search?.trim() || null,
    p_roles: filter.roles ?? [],
    p_sort: sort.key,
    p_desc: sort.desc,
    p_limit: limit,
    p_offset: offset,
  });
  if (error) return { users: [], total: 0, error: error.message };
  const users = (data ?? []) as WorkspaceUser[];
  return { users, total: Number(users[0]?.total_count ?? 0), error: null };
}

/** Every active person of the given roles, for filter menus. */
export async function listAllWorkspaceUsers(workspaceId: string, roles: string[]): Promise<{ users: WorkspaceUser[]; error: string | null }> {
  const all: WorkspaceUser[] = [];
  for (;;) {
    const page = await listWorkspaceUsers(workspaceId, { roles }, { key: 'name', desc: false }, PAGE, all.length);
    if (page.error) return { users: [], error: page.error };
    all.push(...page.users);
    if (page.users.length < PAGE) return { users: all.filter((u) => u.status === 'active' && u.user_id), error: null };
  }
}

export async function getAccountUsage(workspaceId: string): Promise<AccountUsage | null> {
  const { data, error } = await supabase.rpc('workspace_account_usage', { p_workspace_id: workspaceId });
  return error ? null : parseUsage(data);
}
