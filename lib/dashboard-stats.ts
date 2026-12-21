// The dashboard: figures of rpc('dashboard_figures') and the parts a person has hidden. Pure, so it can be tested.

export const DASHBOARD_PERIODS = [7, 30, 90] as const;
export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];

export interface DayFigures { day: string; delivered: number; failed: number }
export interface AccountFigures { id: string; platform: string; name: string | null; delivered: number; failed: number }
export interface GroupFigures { id: string; name: string; color: string | null; delivered: number; failed: number }
export interface ReconnectAccount { id: string; platform: string; name: string | null }

export interface DashboardFigures {
  days: DashboardPeriod;
  waiting: number;
  reconnect_total: number;
  reconnect: ReconnectAccount[];
  /** null: the member does not have the analytics option, so the database sends no figures of posts. */
  posts: {
    delivered: number;
    failed: number;
    scheduled: number;
    by_day: DayFigures[];
    account_total: number;
    by_account: AccountFigures[];
    group_total: number;
    by_group: GroupFigures[];
  } | null;
}

type Raw = Omit<DashboardFigures, 'posts'> & { analytics: boolean } & Partial<NonNullable<DashboardFigures['posts']>>;

export function readFigures(raw: Raw): DashboardFigures {
  const { days, waiting, reconnect_total, reconnect } = raw;
  return {
    days, waiting, reconnect_total, reconnect,
    posts: raw.analytics ? {
      delivered: raw.delivered!, failed: raw.failed!, scheduled: raw.scheduled!,
      by_day: raw.by_day!,
      account_total: raw.account_total!, by_account: raw.by_account!,
      group_total: raw.group_total!, by_group: raw.by_group!,
    } : null,
  };
}

/** 'YYYY-MM-DD' as a short label. The day is already in the time zone of the viewer, so it must not shift. */
export function dayLabel(day: string, period: DashboardPeriod): string {
  const date = new Date(`${day}T00:00:00Z`);
  return date.toLocaleDateString('en-IN', period === 7
    ? { weekday: 'short', day: 'numeric', timeZone: 'UTC' }
    : { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export function viewerTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

// ---- parts of the dashboard -------------------------------------------------

export const DASHBOARD_PARTS = [
  { key: 'counts', label: 'Post counts' },
  { key: 'chart', label: 'Posts per day' },
  { key: 'accounts', label: 'Posts per account' },
  { key: 'groups', label: 'Posts per group' },
  { key: 'reconnect', label: 'Accounts that need reconnecting' },
  { key: 'links', label: 'Quick links' },
  { key: 'tokens', label: 'Token bank and totals' },
  { key: 'generations', label: 'Recent generations' },
  { key: 'workspace', label: 'Workspace' },
] as const;
export type DashboardPart = (typeof DASHBOARD_PARTS)[number]['key'];

/** The parts drawn from rpc('dashboard_figures'). */
export const FIGURE_PARTS: DashboardPart[] = ['counts', 'chart', 'accounts', 'groups', 'reconnect'];

export const hiddenPartsKey = (userId: string) => `sv_dashboard_hidden_${userId}`;

/** Reads the saved list. Anything that is not a known part is ignored, so a new part is shown. */
export function parseHiddenParts(saved: string | null): DashboardPart[] {
  if (!saved) return [];
  try {
    const list: unknown = JSON.parse(saved);
    return Array.isArray(list) ? DASHBOARD_PARTS.map((p) => p.key).filter((key) => list.includes(key)) : [];
  } catch {
    return [];
  }
}

export function togglePart(hidden: DashboardPart[], part: DashboardPart): DashboardPart[] {
  return hidden.includes(part) ? hidden.filter((p) => p !== part) : [...hidden, part];
}
