// Pure rules for the accounts table, users list and organization profile (ADR-022). No network: tested with Deno.

export type AccountSort = 'name' | 'platform' | 'status' | 'team' | 'clients' | 'connected_by' | 'last_connected' | 'created';
export type UserSort = 'name' | 'email' | 'role' | 'accounts' | 'joined' | 'status';
export type PeopleKind = 'team' | 'client';
export interface SortState<T extends string> { key: T; desc: boolean }

/** Click on a column head: same column flips the order, a new one starts A to Z (numbers and dates: high first). */
export function nextSort<T extends string>(current: SortState<T>, key: T, startDesc: readonly T[] = []): SortState<T> {
  if (current.key === key) return { key, desc: !current.desc };
  return { key, desc: startDesc.includes(key) };
}

/** aria-sort value of a column head. */
export function ariaSort<T extends string>(current: SortState<T>, key: T): 'ascending' | 'descending' | 'none' {
  if (current.key !== key) return 'none';
  return current.desc ? 'descending' : 'ascending';
}

export const ACCOUNT_SORTS_FOR_ADMINS_ONLY: AccountSort[] = ['team', 'clients'];

/** Sorts a person may ask for. Others fall back to name: the database does the same. */
export function allowedAccountSort(sort: AccountSort, isAdmin: boolean): AccountSort {
  return !isAdmin && ACCOUNT_SORTS_FOR_ADMINS_ONLY.includes(sort) ? 'name' : sort;
}

/** Short ID shown in the table, from the account id. */
export function shortId(id: string): string {
  return id.replace(/-/g, '').slice(0, 8).toUpperCase();
}

export interface AccountUsage { used: number; limit: number | null; locked: boolean }

export function parseUsage(data: unknown): AccountUsage | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Record<string, unknown>;
  const used = Number(d.used);
  if (!Number.isFinite(used)) return null;
  const limit = d.limit === null || d.limit === undefined ? null : Number(d.limit);
  return { used, limit: limit !== null && Number.isFinite(limit) ? limit : null, locked: d.locked === true };
}

/** "1,045 / 1,050 accounts", "12 accounts, no limit". Tone: warning at 90 %, full when no room is left. */
export function usageText(u: AccountUsage): { text: string; tone: 'neutral' | 'warning' | 'destructive' } {
  const fmt = (n: number) => n.toLocaleString('en-IN');
  if (u.limit === null) return { text: `${fmt(u.used)} accounts, no limit`, tone: 'neutral' };
  const text = `${fmt(u.used)} / ${fmt(u.limit)} accounts`;
  if (u.used >= u.limit) return { text, tone: 'destructive' };
  if (u.limit > 0 && u.used / u.limit >= 0.9) return { text, tone: 'warning' };
  return { text, tone: 'neutral' };
}

export const BUSINESS_TYPES: { value: string; label: string }[] = [
  { value: 'agency', label: 'Agency' },
  { value: 'small_business', label: 'Small business' },
  { value: 'enterprise', label: 'Enterprise' },
  { value: 'freelancer', label: 'Freelancer' },
  { value: 'creator', label: 'Creator' },
  { value: 'nonprofit', label: 'Non-profit' },
  { value: 'other', label: 'Other' },
];

export const COMPANY_SIZES: { value: string; label: string }[] = [
  { value: '1', label: 'Just me' },
  { value: '2-10', label: '2 to 10 people' },
  { value: '11-50', label: '11 to 50 people' },
  { value: '51-200', label: '51 to 200 people' },
  { value: '201-500', label: '201 to 500 people' },
  { value: '501-1000', label: '501 to 1,000 people' },
  { value: '1000+', label: 'More than 1,000 people' },
];

/** Empty is fine. Otherwise an http(s) address with a dot in the host; "example.com" gets https:// added. */
export function normalizeWebsite(input: string): { value: string | null; error: string | null } {
  const raw = input.trim();
  if (!raw) return { value: null, error: null };
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.hostname.includes('.') || raw.length > 300) {
      return { value: null, error: 'Enter a website address, like https://example.com' };
    }
    return { value: url.toString().replace(/\/$/, ''), error: null };
  } catch {
    return { value: null, error: 'Enter a website address, like https://example.com' };
  }
}

/** Kind of people a role belongs to on the accounts screen. Owner and admins reach every account: null. */
export function peopleKind(role: string): PeopleKind | null {
  if (role === 'client') return 'client';
  if (role === 'manager' || role === 'content_creator') return 'team';
  return null;
}

/** Ids to save for one account: the ticked people of this kind. Group and connector access is not stored here. */
export function directIds(rows: readonly { user_id: string; direct: boolean }[], ticked: ReadonlySet<string>): string[] {
  return rows.filter((r) => ticked.has(r.user_id)).map((r) => r.user_id);
}

