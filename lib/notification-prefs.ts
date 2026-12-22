// Rules for notification settings (ADR-027). No network, no React: tested with Deno.
// The database has the same rules in notification_route(); keep the two in step.

export type Channel = 'in_app' | 'email' | 'both';
export type Frequency = 'immediately' | 'daily' | 'hourly';
export type GroupKey = 'posting_errors' | 'account_disconnected' | 'pending_review' | 'pending_approval' | 'inbox_messages';

export interface GroupPrefs {
  on: boolean;
  channel: Channel;
  frequency: Frequency;
  /** account_disconnected only: email a reminder when an account needs to be connected again. */
  reconnect_reminder?: 'email' | 'none';
  /** pending_review only. */
  seeking_approval?: boolean;
  sent_back?: boolean;
  mentions?: boolean;
}
export type NotificationPrefs = Record<GroupKey, GroupPrefs>;

export const DEFAULT_PREFS: NotificationPrefs = {
  posting_errors: { on: true, channel: 'in_app', frequency: 'immediately' },
  account_disconnected: { on: true, channel: 'in_app', frequency: 'immediately', reconnect_reminder: 'none' },
  pending_review: { on: true, channel: 'in_app', frequency: 'immediately', seeking_approval: true, sent_back: true, mentions: true },
  pending_approval: { on: false, channel: 'in_app', frequency: 'daily' },
  inbox_messages: { on: true, channel: 'in_app', frequency: 'hourly' },
};

export const GROUPS: {
  key: GroupKey; title: string; text: string; frequencies: { value: Frequency; label: string }[];
}[] = [
  { key: 'posting_errors', title: 'Posting errors', text: 'A post could not be published.', frequencies: [{ value: 'immediately', label: 'Immediately' }, { value: 'daily', label: 'Daily summary' }] },
  { key: 'account_disconnected', title: 'Social account disconnected', text: 'An account was disconnected or must be connected again.', frequencies: [{ value: 'immediately', label: 'Immediately' }, { value: 'daily', label: 'Daily summary' }] },
  { key: 'pending_review', title: 'Pending review', text: 'Posts that wait for you, or came back to you.', frequencies: [{ value: 'immediately', label: 'Immediately' }, { value: 'daily', label: 'Daily summary' }] },
  { key: 'pending_approval', title: 'Pending approval reminder', text: 'One reminder a day while posts wait for your approval.', frequencies: [{ value: 'daily', label: 'Daily summary' }] },
  { key: 'inbox_messages', title: 'Social inbox', text: 'New messages in the social inbox.', frequencies: [{ value: 'hourly', label: 'Hourly summary' }, { value: 'daily', label: 'Daily summary' }] },
];

export const CHANNELS: { value: Channel; label: string }[] = [
  { value: 'in_app', label: 'In app' }, { value: 'email', label: 'Email' }, { value: 'both', label: 'In app and email' },
];

/** The group an event belongs to, and the switch inside the group that must be on. */
const EVENTS: Record<string, { group: GroupKey; switch?: 'seeking_approval' | 'sent_back' | 'mentions' }> = {
  post_failed: { group: 'posting_errors' },
  account_disconnected: { group: 'account_disconnected' },
  account_reconnect: { group: 'account_disconnected' },
  post_waiting: { group: 'pending_review', switch: 'seeking_approval' },
  post_rejected: { group: 'pending_review', switch: 'sent_back' },
  mention: { group: 'pending_review', switch: 'mentions' },
  approval_reminder: { group: 'pending_approval' },
  inbox_message: { group: 'inbox_messages' },
};
export const groupOfEvent = (event: string): GroupKey | null => EVENTS[event]?.group ?? null;

const isChannel = (v: unknown): v is Channel => v === 'in_app' || v === 'email' || v === 'both';

/** Reads saved settings. Anything unknown falls back to the default. */
export function parsePrefs(raw: unknown): NotificationPrefs {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = {} as NotificationPrefs;
  for (const g of GROUPS) {
    const d = DEFAULT_PREFS[g.key];
    const v = (o[g.key] && typeof o[g.key] === 'object' ? o[g.key] : {}) as Record<string, unknown>;
    const next: GroupPrefs = {
      on: typeof v.on === 'boolean' ? v.on : d.on,
      channel: isChannel(v.channel) ? v.channel : d.channel,
      frequency: g.frequencies.some((f) => f.value === v.frequency) ? (v.frequency as Frequency) : d.frequency,
    };
    if (g.key === 'account_disconnected') next.reconnect_reminder = v.reconnect_reminder === 'email' ? 'email' : 'none';
    if (g.key === 'pending_review') {
      for (const k of ['seeking_approval', 'sent_back', 'mentions'] as const) next[k] = typeof v[k] === 'boolean' ? (v[k] as boolean) : true;
    }
    out[g.key] = next;
  }
  return out;
}

export interface Route {
  /** Write the in-app row. */
  inApp: boolean;
  /** null = no email; otherwise when it goes out. */
  email: null | 'instant' | 'hourly' | 'daily';
}
const NONE: Route = { inApp: false, email: null };

/** What happens to one event for one person. Events outside the five groups keep the old behaviour: an in-app row. */
export function routeFor(prefs: NotificationPrefs, event: string): Route {
  const e = EVENTS[event];
  if (!e) return { inApp: true, email: null };
  const g = prefs[e.group];
  if (!g.on) return NONE;
  if (e.switch && g[e.switch] === false) return NONE;
  let wantsEmail = g.channel === 'email' || g.channel === 'both';
  let inApp = g.channel === 'in_app' || g.channel === 'both';
  if (event === 'account_reconnect' && g.reconnect_reminder === 'email') wantsEmail = true;
  if (event === 'account_reconnect' && g.reconnect_reminder !== 'email' && g.channel === 'email') inApp = false;
  const email = !wantsEmail ? null : g.frequency === 'daily' ? 'daily' : g.frequency === 'hourly' ? 'hourly' : 'instant';
  return { inApp, email };
}

/** Should the daily summary go out now? One summary per person in 23 hours, and only when something waits. */
export function digestDue(queued: number, lastSentAt: string | null, now: Date): boolean {
  if (queued <= 0) return false;
  if (!lastSentAt) return true;
  return now.getTime() - new Date(lastSentAt).getTime() >= 23 * 3600_000;
}
