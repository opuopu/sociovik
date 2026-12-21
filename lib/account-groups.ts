import { supabase } from '@/lib/supabase';

// Groups are read and changed only through database functions (ADR-005).

export interface GroupAccount {
  id: string;
  platform: string;
  name: string | null;
  username: string | null;
  avatar_url: string | null;
  connection_status: string | null;
  is_active: boolean | null;
  is_mine: boolean;
}

export interface AccountGroup {
  id: string;
  name: string;
  description: string | null;
  color: string;
  created_at: string;
  accounts: GroupAccount[];
}

export interface AccountGroupInput {
  id: string | null; // null creates a group
  name: string;
  description: string;
  color: string;
  accountIds: string[];
}

export async function listAccountGroups(workspaceId: string): Promise<{ groups: AccountGroup[]; error: string | null }> {
  const { data, error } = await supabase.rpc('list_account_groups', { p_workspace_id: workspaceId });
  if (error) return { groups: [], error: error.message };
  const rows = (data ?? []) as AccountGroup[];
  return { groups: rows.map((g) => ({ ...g, accounts: g.accounts ?? [] })), error: null };
}

export async function saveAccountGroup(workspaceId: string, input: AccountGroupInput): Promise<string | null> {
  const { error } = await supabase.rpc('save_account_group', {
    p_workspace_id: workspaceId,
    p_group_id: input.id,
    p_name: input.name.trim(),
    p_description: input.description.trim(),
    p_color: input.color,
    p_account_ids: input.accountIds,
  });
  return error?.message ?? null;
}

// Replaces only the caller's own accounts in the group.
export async function setMyGroupAccounts(groupId: string, accountIds: string[]): Promise<string | null> {
  const { error } = await supabase.rpc('set_my_group_accounts', { p_group_id: groupId, p_account_ids: accountIds });
  return error?.message ?? null;
}

export async function deleteAccountGroup(groupId: string): Promise<string | null> {
  const { error } = await supabase.rpc('delete_account_group', { p_group_id: groupId });
  return error?.message ?? null;
}
