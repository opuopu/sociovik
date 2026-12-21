// Pure helpers for the accounts screen (ADR-007). No network, no React: tested with Deno.

export const PAGE_SIZE = 50;
export const PART_SIZE = 200;
export const NEEDS_RECONNECT = ['expired', 'error'];

export interface ListedAccount {
  id: string;
  platform: string;
  name: string | null;
  username: string | null;
  profile_url?: string | null;
  connection_status: string | null;
  is_mine: boolean;
  is_shared: boolean;
  connected_by_name: string | null;
  last_connected_at: string | null;
  followers: number | null;
  group_ids: string[];
  member_count: number | null;
  can_manage: boolean;
}

export type BulkAction = 'group' | 'share' | 'private' | 'disconnect';

export function chunk<T>(items: readonly T[], size = PART_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** "1-50 of 1026", "0 accounts" when empty. */
export function rangeLabel(offset: number, shown: number, total: number): string {
  if (total <= 0 || shown <= 0) return '0 accounts';
  return `${offset + 1}-${offset + shown} of ${total}`;
}

export function pageCount(total: number, size = PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / size));
}

export function allows(
  action: BulkAction, a: ListedAccount, o: { canGroup: boolean } = { canGroup: true },
): boolean {
  switch (action) {
    case 'group': return o.canGroup && a.is_shared;
    case 'share': return a.is_mine && !a.is_shared;
    case 'private': return a.is_mine && a.is_shared;
    case 'disconnect': return a.can_manage;
  }
}

/** Accounts an action can be applied to, and how many of the selection are left out. */
export function splitByAction<T extends ListedAccount>(
  action: BulkAction, selected: readonly T[], o: { canGroup: boolean } = { canGroup: true },
): { allowed: T[]; leftOut: number } {
  const allowed = selected.filter((a) => allows(action, a, o));
  return { allowed, leftOut: selected.length - allowed.length };
}

export interface PartsResult { done: number; error: string | null }

/** Runs `fn` over parts of ids, one after another. Stops at the first error and says how many were done. */
export async function runInParts(
  ids: readonly string[],
  fn: (part: string[]) => Promise<string | null>,
  size = PART_SIZE,
  onProgress?: (done: number) => void,
): Promise<PartsResult> {
  let done = 0;
  for (const part of chunk(ids, size)) {
    let err: string | null;
    try { err = await fn(part); } catch (e) { err = (e as { message?: string })?.message ?? 'Request failed'; }
    if (err) return { done, error: err };
    done += part.length;
    onProgress?.(done);
  }
  return { done, error: null };
}

/** Lists for a "replace all" call that grows in parts: existing plus the first 200 new ones, and so on. */
export function growingLists(existing: readonly string[], add: readonly string[], size = PART_SIZE): string[][] {
  const have = new Set(existing);
  const fresh = add.filter((id, i) => !have.has(id) && add.indexOf(id) === i);
  const lists: string[][] = [];
  let current = [...existing];
  for (const part of chunk(fresh, size)) {
    current = [...current, ...part];
    lists.push(current);
  }
  return lists;
}

export const CSV_HEADER = [
  'Account', 'Username', 'Platform', 'Status', 'Sharing', 'Groups', 'Assigned people',
  'Last connected by', 'Last connected', 'Followers', 'Profile link',
];

/** Rows for toCsv. Only fields of the list function: never a token or key. */
export function csvRows(
  accounts: readonly ListedAccount[],
  o: { groupNames: ReadonlyMap<string, string>; platformLabel: (p: string) => string; showAssigned: boolean },
): (string | number | null)[][] {
  const header = o.showAssigned ? CSV_HEADER : CSV_HEADER.filter((h) => h !== 'Assigned people');
  const rows = accounts.map((a) => {
    const cells: (string | number | null)[] = [
      a.name ?? '',
      a.username ?? '',
      o.platformLabel(a.platform),
      a.connection_status ?? '',
      a.is_shared ? 'Shared' : 'Private',
      a.group_ids.map((g) => o.groupNames.get(g)).filter(Boolean).join('; '),
    ];
    if (o.showAssigned) cells.push(a.member_count ?? '');
    cells.push(a.connected_by_name ?? '', a.last_connected_at ?? '', a.followers ?? '', a.profile_url ?? '');
    return cells;
  });
  return [header, ...rows];
}

const OAUTH_ERRORS: Record<string, string> = {
  different_account: 'You signed in with a different account. Sign in with the account you want to reconnect.',
  not_allowed: 'You are not allowed to connect or reconnect this account. Ask an admin.',
  already_in_team: 'This account is already in your team. Ask an admin to assign it to you.',
  platform_mismatch: 'This is a different platform from the account you want to reconnect. Choose the same platform.',
  access_check_failed: 'Could not check your access. Try again.',
  save_failed: 'Connected, but saving the account failed. Please try again.',
};

export function oauthErrorText(code: string): string | null {
  return OAUTH_ERRORS[code] ?? null;
}

export function canConnectAccounts(role: string | null, permissions: readonly string[]): boolean {
  if (role === 'master_admin' || role === 'admin' || role === 'manager') return true;
  return role === 'client' && permissions.includes('connect_accounts');
}
