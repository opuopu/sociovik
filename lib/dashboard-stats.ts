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

// The list is also the default order.
export const DASHBOARD_PARTS = [
  { key: 'checklist', label: 'Explore SocioVik' },
  { key: 'summary', label: 'Publishing summary' },
  { key: 'trends', label: 'Publishing trends' },
  { key: 'counts', label: 'Post counts' },
  { key: 'chart', label: 'Posts per day' },
  { key: 'by_account', label: 'Publishing by accounts' },
  { key: 'by_client', label: 'Publishing by clients' },
  { key: 'accounts', label: 'Posts per account' },
  { key: 'groups', label: 'Posts per group' },
  { key: 'reconnect', label: 'Tasks' },
  { key: 'inbox', label: 'Inbox' },
  { key: 'links', label: 'Quick links' },
  { key: 'tokens', label: 'Token bank and totals' },
  { key: 'generations', label: 'Recent generations' },
  { key: 'workspace', label: 'Workspace' },
] as const;
export type DashboardPart = (typeof DASHBOARD_PARTS)[number]['key'];

export const ALL_PART_KEYS: DashboardPart[] = DASHBOARD_PARTS.map((p) => p.key);

/** The parts drawn from rpc('dashboard_figures'). */
export const FIGURE_PARTS: DashboardPart[] = ['counts', 'chart', 'accounts', 'groups', 'reconnect'];

export const hiddenPartsKey = (userId: string) => `sv_dashboard_hidden_${userId}`;
export const layoutKey = (userId: string) => `sv_dashboard_layout_${userId}`;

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

// ---- order and visibility, saved per user ------------------------------------

export interface DashboardLayout { order: DashboardPart[]; hidden: DashboardPart[] }
export interface SavedWidget { key: string; hidden: boolean }

export const DEFAULT_LAYOUT: DashboardLayout = { order: [...ALL_PART_KEYS], hidden: [] };

/**
 * Reads the saved widgets. Unknown keys and repeated keys are dropped. A part that is not saved yet (a new one)
 * is added at its default place and is shown.
 */
export function parseLayout(saved: unknown): DashboardLayout {
  const known = new Set<string>(ALL_PART_KEYS);
  const order: DashboardPart[] = [];
  const hidden: DashboardPart[] = [];
  if (Array.isArray(saved)) {
    for (const item of saved) {
      const key = item && typeof item === 'object' ? (item as SavedWidget).key : null;
      if (typeof key !== 'string' || !known.has(key) || order.includes(key as DashboardPart)) continue;
      order.push(key as DashboardPart);
      if ((item as SavedWidget).hidden === true) hidden.push(key as DashboardPart);
    }
  }
  // New parts go after the part that comes before them in the default list.
  ALL_PART_KEYS.forEach((key, i) => {
    if (order.includes(key)) return;
    const before = ALL_PART_KEYS.slice(0, i).reverse().find((k) => order.includes(k));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, key);
  });
  return { order, hidden };
}

export function layoutToSaved(layout: DashboardLayout): SavedWidget[] {
  return layout.order.map((key) => ({ key, hidden: layout.hidden.includes(key) }));
}

/** Moves a part one place up or down among the given visible parts, so one click always changes what the user sees. */
export function movePart(order: DashboardPart[], part: DashboardPart, direction: -1 | 1, among: readonly DashboardPart[]): DashboardPart[] {
  const visible = order.filter((k) => among.includes(k));
  const at = visible.indexOf(part);
  const target = visible[at + direction];
  if (at < 0 || !target) return order;
  const next = [...order];
  const i = next.indexOf(part);
  const j = next.indexOf(target);
  next[i] = target;
  next[j] = part;
  return next;
}

// ---- publishing summary, trends and tables ------------------------------------

export interface PublishingSummary { queued: number; delivered: number; drafts: number; errors: number }

/** null: the member does not have the analytics option. */
export function readSummary(raw: { analytics?: boolean } & Partial<PublishingSummary> | null): PublishingSummary | null {
  if (!raw || !raw.analytics) return null;
  return { queued: raw.queued ?? 0, delivered: raw.delivered ?? 0, drafts: raw.drafts ?? 0, errors: raw.errors ?? 0 };
}

export interface TrendFigures {
  networks: string[];
  current: DayFigures[];
  previous: DayFigures[];
  current_total: number;
  previous_total: number;
}

export function readTrends(raw: { analytics?: boolean } & Partial<TrendFigures> | null): TrendFigures | null {
  if (!raw || !raw.analytics) return null;
  return {
    networks: raw.networks ?? [], current: raw.current ?? [], previous: raw.previous ?? [],
    current_total: raw.current_total ?? 0, previous_total: raw.previous_total ?? 0,
  };
}

/** One point per day with both periods side by side. The previous period is shifted onto the current days. */
export function trendSeries(t: TrendFigures, compare: boolean) {
  return t.current.map((d, i) => ({
    day: d.day,
    delivered: d.delivered,
    failed: d.failed,
    total: d.delivered + d.failed,
    before: compare ? (t.previous[i] ? t.previous[i].delivered + t.previous[i].failed : 0) : null,
  }));
}

export interface PublishingRow { id: string; name: string; platform: string | null; planned: number; errors: number; idle: number | null; planned_until: string | null }
export const PUBLISHING_PAGE = 10;

export function readPublishingRows(raw: { analytics?: boolean; total?: number; rows?: PublishingRow[] } | null): { total: number; rows: PublishingRow[] } | null {
  if (!raw || !raw.analytics) return null;
  return { total: raw.total ?? 0, rows: raw.rows ?? [] };
}

/** "Planned until": the last day something is planned, in the time zone of the viewer. */
export function plannedUntilLabel(value: string | null, timeZone: string = viewerTimeZone()): string {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone });
}

// ---- checklist ----------------------------------------------------------------

export type ChecklistKey = 'account' | 'post' | 'scheduled' | 'group' | 'queue' | 'team' | 'inbox';
export type ChecklistState = Record<ChecklistKey, boolean>;

export const CHECKLIST_STEPS: { key: ChecklistKey; label: string; hint: string; href: string; needs?: 'connect' | 'inbox' | 'team' }[] = [
  { key: 'account', label: 'Connect a social account', hint: 'Facebook, Instagram, LinkedIn and more.', href: '/dashboard/accounts', needs: 'connect' },
  { key: 'post', label: 'Create your first post', hint: 'Write it once, send it to many accounts.', href: '/dashboard/publish/compose' },
  { key: 'scheduled', label: 'Schedule a post', hint: 'Pick a time or add it to a queue.', href: '/dashboard/publish/compose' },
  { key: 'group', label: 'Group accounts by client', hint: 'Keep each client\'s accounts together.', href: '/dashboard/accounts', needs: 'connect' },
  { key: 'queue', label: 'Set up a posting queue', hint: 'Save weekly times for each account.', href: '/dashboard/setup/queue-templates' },
  { key: 'team', label: 'Invite a teammate', hint: 'Share the work and set what they can do.', href: '/dashboard/team', needs: 'team' },
  { key: 'inbox', label: 'Turn on the inbox', hint: 'Reply to messages and comments in one place.', href: '/dashboard/inbox', needs: 'inbox' },
];

export function readChecklist(raw: Partial<ChecklistState> | null): ChecklistState | null {
  if (!raw) return null;
  return {
    account: !!raw.account, post: !!raw.post, scheduled: !!raw.scheduled, group: !!raw.group,
    queue: !!raw.queue, team: !!raw.team, inbox: !!raw.inbox,
  };
}

export function checklistProgress(state: ChecklistState, steps: readonly { key: ChecklistKey }[]) {
  const done = steps.filter((s) => state[s.key]).length;
  return { done, total: steps.length, percent: steps.length ? Math.round((done / steps.length) * 100) : 0 };
}
