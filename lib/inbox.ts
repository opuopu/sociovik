// Pure logic of the social inbox (ADR-008). No imports, so it runs under Deno tests.

export type InboxKind = 'message' | 'comment' | 'mention';
export type SendStatus = 'queued' | 'sending' | 'sent' | 'failed' | 'unknown';

export interface InboxAccount {
  account_id: string;
  name: string | null;
  username: string | null;
  platform: string;
  is_enabled: boolean;
  reason: string | null;
  last_event_at: string | null;
  unread_count: number;
}

export interface InboxConversation {
  id: string;
  account_id: string;
  account_name: string | null;
  platform: string;
  kind: InboxKind;
  contact_name: string | null;
  contact_handle: string | null;
  contact_avatar: string | null;
  last_message: string | null;
  last_message_at: string;
  is_read: boolean;
  is_starred: boolean;
  status: 'open' | 'done';
  assigned_to: string | null;
  tags: string[] | null;
  reply_until: string | null;
  can_reply: boolean;
  reply_block_reason: string | null;
  permalink: string | null;
  post_permalink: string | null;
  /** WhatsApp: an approved template can be sent, also after the 24 hours. */
  can_send_template?: boolean;
}

export interface InboxMessage {
  id: string;
  direction: 'inbound' | 'outbound';
  is_internal_note: boolean;
  content: string | null;
  attachments: unknown;
  author_name: string | null;
  sent_by: string | null;
  sent_by_name: string | null;
  created_at: string;
  send_status: SendStatus | null;
  send_error: string | null;
  is_hidden: boolean;
  /** WhatsApp: what Meta reported after sending. */
  delivery_status?: 'sent' | 'delivered' | 'read' | 'failed' | null;
  is_template?: boolean;
}

export interface InboxFilters {
  accountIds: string[];
  platform: string; // '' = all
  kind: '' | InboxKind;
  /** The type checkboxes. Empty = all three. One entry is sent to the server as `kind`; two are cut in the browser. */
  kinds: InboxKind[];
  /** '' = open and done (the Starred tab). */
  status: 'open' | 'done' | '';
  unread: boolean;
  starred: boolean;
  assignedTo: string; // '' = anyone, otherwise a user id
  tag: string;
  search: string;
  from: string; // yyyy-mm-dd
  to: string;
  sort: 'newest' | 'oldest';
  /** The chosen inbox (view). Its accounts are in accountIds. */
  viewId: string;
}

export const EMPTY_FILTERS: InboxFilters = {
  accountIds: [], platform: '', kind: '', kinds: [], status: 'open', unread: false, starred: false,
  assignedTo: '', tag: '', search: '', from: '', to: '', sort: 'newest', viewId: '',
};

export const LIST_PAGE = 30;
export const MESSAGE_PAGE = 40;
export const REFRESH_MS = 15000;

/** The p_filters object of list_inbox_conversations. Empty values are left out. */
export function filtersToJson(f: InboxFilters): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (f.status) out.status = f.status;
  if (f.accountIds.length) out.account_ids = f.accountIds;
  if (f.platform) out.platform = f.platform;
  if (f.kind) out.kind = f.kind;
  if (f.unread) out.unread = true;
  if (f.starred) out.starred = true;
  if (f.assignedTo) out.assigned_to = f.assignedTo;
  if (f.tag.trim()) out.tag = f.tag.trim();
  if (f.search.trim()) out.search = f.search.trim();
  const from = dayStart(f.from);
  const to = dayEnd(f.to);
  if (from) out.from = from;
  if (to) out.to = to;
  return out;
}

function dayStart(day: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const d = new Date(`${day}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
function dayEnd(day: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const d = new Date(`${day}T23:59:59.999`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** How many filters besides the tab are set. */
export function activeFilterCount(f: InboxFilters): number {
  return [
    f.accountIds.length > 0, !!f.platform, !!f.kind || f.kinds.length === 2,
    !!f.assignedTo, !!f.tag.trim(), !!f.search.trim(), !!f.from, !!f.to,
  ].filter(Boolean).length;
}

// ── Tabs, type checkboxes, sort ───────────────────────────────────────────────

export type InboxTab = 'inbox' | 'unread' | 'starred' | 'done';
export const INBOX_TABS: { id: InboxTab; label: string }[] = [
  { id: 'inbox', label: 'Inbox' }, { id: 'unread', label: 'Unread' }, { id: 'starred', label: 'Starred' }, { id: 'done', label: 'Done' },
];
export const ALL_KINDS: InboxKind[] = ['comment', 'mention', 'message'];

export function tabOf(f: Pick<InboxFilters, 'status' | 'unread' | 'starred'>): InboxTab {
  if (f.status === 'done') return 'done';
  if (f.starred) return 'starred';
  if (f.unread) return 'unread';
  return 'inbox';
}

/** Inbox and Unread show open conversations, Starred shows open and done, Done shows done. */
export function applyTab<T extends InboxFilters>(f: T, tab: InboxTab): T {
  return {
    ...f,
    status: tab === 'done' ? 'done' : tab === 'starred' ? '' : 'open',
    unread: tab === 'unread',
    starred: tab === 'starred',
  };
}

/** Checking or unchecking one type. The last checked box cannot be cleared; all three checked is the same as none (all). */
export function toggleKind(kinds: InboxKind[], kind: InboxKind): InboxKind[] {
  const current = kinds.length ? kinds : ALL_KINDS;
  const next = current.includes(kind) ? current.filter((k) => k !== kind) : [...current, kind];
  if (next.length === 0) return kinds;
  return next.length === ALL_KINDS.length ? [] : ALL_KINDS.filter((k) => next.includes(k));
}

export function withKinds<T extends InboxFilters>(f: T, kinds: InboxKind[]): T {
  return { ...f, kinds, kind: kinds.length === 1 ? kinds[0] : '' };
}

/** What the browser still does after the server answered: the two-type case and the oldest-first order. */
export function visibleRows<T extends { id: string; kind: InboxKind; last_message_at: string }>(rows: T[], f: Pick<InboxFilters, 'kinds' | 'sort'>): T[] {
  let out = f.kinds.length === 2 ? rows.filter((r) => f.kinds.includes(r.kind)) : rows;
  if (f.sort === 'oldest') {
    out = [...out].sort((a, b) => (a.last_message_at < b.last_message_at ? -1 : a.last_message_at > b.last_message_at ? 1 : a.id < b.id ? -1 : 1));
  }
  return out;
}

/** After a change, may the row stay in the list of the current tab? (Unread rows stay so an opened one does not vanish.) */
export function staysInTab(c: { status: string; is_starred: boolean }, f: Pick<InboxFilters, 'status' | 'starred'>): boolean {
  return (!f.status || c.status === f.status) && (!f.starred || c.is_starred);
}

// ── Inboxes (views, ADR-023) ──────────────────────────────────────────────────

export interface InboxView { id: string; name: string; account_ids: string[]; unread_count: number; can_manage: boolean }
export interface InboxTag { tag: string; conversation_count: number }

/** A filter value that matches no account, for an inbox whose accounts are gone or not usable by this person. */
export const NO_ACCOUNT = '00000000-0000-0000-0000-000000000000';
export const viewAccountIds = (v: Pick<InboxView, 'account_ids'>): string[] => (v.account_ids.length ? v.account_ids : [NO_ACCOUNT]);

/** The line above the name: what kind of item it is and on which account. */
export function typeLine(c: { kind: InboxKind; account_name: string | null }, fallback = 'your account'): string {
  const a = c.account_name || fallback;
  return c.kind === 'message' ? `DM ${a}` : c.kind === 'comment' ? `Commented on ${a}'s post` : `Mentioned ${a}`;
}

export function networkName(platform: string): string {
  return platform === 'facebook' ? 'Facebook' : platform === 'instagram' ? 'Instagram' : platform === 'whatsapp' ? 'WhatsApp'
    : platform ? platform.charAt(0).toUpperCase() + platform.slice(1) : 'the network';
}

/** Why the reply box is closed, or null. Also covers a window that ended since the list was loaded. */
export function replyBlockNotice(
  c: { can_reply: boolean; reply_block_reason: string | null; kind: InboxKind; reply_until: string | null; platform: string },
  now = Date.now(),
): string | null {
  const net = networkName(c.platform);
  if (!c.can_reply) return c.reply_block_reason || 'You cannot reply to this conversation here.';
  if (c.kind === 'message' && c.reply_until && Date.parse(c.reply_until) <= now) {
    return `The ${c.platform === 'whatsapp' ? '24-hour' : '7-day'} reply window has closed. Reply in ${net} instead.`;
  }
  return null;
}

// ── Paging and merging ────────────────────────────────────────────────────────

export interface Cursor { before: string | null; before_id: string | null }

/** Position after the last row of a list that is sorted newest first. */
export function cursorOf(rows: { id: string; last_message_at?: string; created_at?: string }[]): Cursor {
  const last = rows[rows.length - 1];
  if (!last) return { before: null, before_id: null };
  return { before: last.last_message_at ?? last.created_at ?? null, before_id: last.id };
}

const stamp = (row: { last_message_at?: string; created_at?: string }) =>
  Date.parse(row.last_message_at ?? row.created_at ?? '') || 0;

/** Newest first; the id breaks ties the same way the database does. */
function newestFirst<T extends { id: string; last_message_at?: string; created_at?: string }>(a: T, b: T): number {
  const d = stamp(b) - stamp(a);
  if (d !== 0) return d;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/**
 * Joins a fresh first page into what is on screen.
 * - Rows of the fresh page replace rows with the same id.
 * - Rows that are newer than the end of the fresh page and not in it are gone (done, unassigned, filtered out).
 * - Rows older than the end of the fresh page stay: the person already paged down to them.
 * If the fresh page is not full, it is the whole list.
 */
export function mergeFirstPage<T extends { id: string; last_message_at?: string; created_at?: string }>(
  current: T[], freshRows: T[], pageSize: number,
): T[] {
  const fresh = [...freshRows].sort(newestFirst);
  if (fresh.length < pageSize) return [...fresh].sort(newestFirst);
  const edge = fresh[fresh.length - 1];
  const keep = current.filter((row) => newestFirst(row, edge) > 0 && !fresh.some((f) => f.id === row.id));
  return [...fresh, ...keep].sort(newestFirst);
}

/** Adds an older page at the end. Rows already on screen win; no id appears twice. */
export function appendPage<T extends { id: string }>(current: T[], older: T[]): T[] {
  const seen = new Set(current.map((r) => r.id));
  return [...current, ...older.filter((r) => !seen.has(r.id))];
}

/** Messages are shown oldest first. */
export function sortMessages(rows: InboxMessage[]): InboxMessage[] {
  return [...rows].sort((a, b) => {
    const d = Date.parse(a.created_at) - Date.parse(b.created_at);
    if (d !== 0) return d;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/** A refreshed newest page of messages joined into the thread. Older loaded pages stay. */
export function mergeMessages(current: InboxMessage[], fresh: InboxMessage[], pageSize: number): InboxMessage[] {
  const merged = mergeFirstPage(current, fresh, pageSize);
  return sortMessages(merged);
}

export function prependOlderMessages(current: InboxMessage[], older: InboxMessage[]): InboxMessage[] {
  return sortMessages(appendPage(current, older));
}

/** Cursor for older messages: the oldest one on screen. */
export function olderMessagesCursor(messages: InboxMessage[]): Cursor {
  const first = sortMessages(messages)[0];
  return first ? { before: first.created_at, before_id: first.id } : { before: null, before_id: null };
}

// ── Sending ───────────────────────────────────────────────────────────────────

/** Per conversation: the text, and the id of the reply that is being written. */
export interface ReplyDraft { text: string; requestId: string | null; sentText: string | null }

export const EMPTY_DRAFT: ReplyDraft = { text: '', requestId: null, sentText: null };

/**
 * One request id per written reply. After a network error the same text is sent with
 * the same id, so the server cannot make two messages. Changed text is a new reply.
 */
export function requestIdFor(draft: ReplyDraft, text: string, make: () => string): string {
  if (draft.requestId && draft.sentText === text) return draft.requestId;
  return make();
}

export function afterAttempt(draft: ReplyDraft, text: string, requestId: string): ReplyDraft {
  return { ...draft, requestId, sentText: text };
}

/** The reply is done (queued on the server): text and id are cleared, but only if the text did not change meanwhile. */
export function afterQueued(draft: ReplyDraft, text: string): ReplyDraft {
  return draft.text.trim() === text.trim() ? EMPTY_DRAFT : { ...draft, requestId: null, sentText: null };
}

export interface SendLabel { text: string; tone: 'neutral' | 'info' | 'success' | 'danger' | 'warning'; actions: ('retry' | 'mark_sent' | 'send_again')[] }

export function sendLabel(status: SendStatus | null | undefined): SendLabel | null {
  switch (status) {
    case 'queued': return { text: 'Queued', tone: 'neutral', actions: [] };
    case 'sending': return { text: 'Sending…', tone: 'info', actions: [] };
    case 'sent': return { text: 'Sent', tone: 'success', actions: [] };
    case 'failed': return { text: 'Not sent', tone: 'danger', actions: ['retry'] };
    case 'unknown': return { text: 'Check on the network first', tone: 'warning', actions: ['mark_sent', 'send_again'] };
    default: return null;
  }
}

/** Maps the button to the p_action of resolve_inbox_reply. */
export function resolveAction(action: 'retry' | 'mark_sent' | 'send_again'): 'retry' | 'mark_sent' {
  return action === 'mark_sent' ? 'mark_sent' : 'retry';
}

/** A message that the server may still change: keep refreshing the thread soon. */
export function isInFlight(m: Pick<InboxMessage, 'send_status'>): boolean {
  return m.send_status === 'queued' || m.send_status === 'sending';
}

// Limits of the networks. Notes are not sent, so they get a roomy limit.
export const NOTE_LIMIT = 5000;
const REPLY_LIMITS: Record<string, Record<InboxKind, number>> = {
  facebook: { message: 2000, comment: 8000, mention: 8000 },
  instagram: { message: 1000, comment: 2200, mention: 2200 },
  whatsapp: { message: 4096, comment: 4096, mention: 4096 },
};
export function charLimit(platform: string, kind: InboxKind, isNote: boolean): number {
  if (isNote) return NOTE_LIMIT;
  return REPLY_LIMITS[platform]?.[kind] ?? 1000;
}
/** Characters as the network counts them (code points, not UTF-16 units). */
export function textLength(text: string): number {
  return Array.from(text).length;
}
/** Instagram limits direct messages in bytes, so Bangla text and emoji reach the limit sooner. */
export function countsBytes(platform: string, kind: InboxKind, isNote: boolean): boolean {
  return !isNote && platform === 'instagram' && kind === 'message';
}
export function usedLength(text: string, bytes: boolean): number {
  return bytes ? new TextEncoder().encode(text).length : textLength(text);
}
export function canSubmit(text: string, limit: number, busy: boolean, bytes = false): boolean {
  const t = text.trim();
  return !busy && t.length > 0 && usedLength(t, bytes) <= limit;
}

// ── WhatsApp (ADR-013) ────────────────────────────────────────────────────────

/** Time left to send free text, like "23h 5m left". Null when the 24 hours are over or unknown. */
export function windowLeft(replyUntil: string | null | undefined, now = Date.now()): string | null {
  const left = Date.parse(replyUntil ?? '') - now;
  if (!Number.isFinite(left) || left <= 0) return null;
  const minutes = Math.max(1, Math.floor(left / 60000));
  const h = Math.floor(minutes / 60);
  return h > 0 ? `${h}h ${minutes % 60}m left` : `${minutes}m left`;
}

export function deliveryLabel(status: InboxMessage['delivery_status']): string | null {
  switch (status) {
    case 'delivered': return 'Delivered';
    case 'read': return 'Read';
    case 'failed': return 'Not delivered';
    default: return null;
  }
}

/** An approved template as the server lists it. */
export interface WaTemplate {
  name: string;
  language: string;
  category: string;
  header: string | null;
  body: string;
  footer: string | null;
  params: string[];
  named: boolean;
}

/** The body with the values in place; an empty value stays as {{name}}. */
export function fillTemplate(body: string, values: Record<string, string>): string {
  return body.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (all, name: string) => values[name]?.trim() || all);
}

/** Meta refuses empty values, line breaks, tabs and more than 4 spaces in a row. Null = fine. */
export function templateValueProblem(value: string): string | null {
  if (!value.trim()) return 'Fill in this value';
  if (/[\n\r\t]/.test(value) || / {5,}/.test(value)) return 'No line breaks, tabs or long runs of spaces';
  if (value.length > 1024) return 'Up to 1024 characters';
  return null;
}

/** What queue_inbox_template stores and the server sends. */
export function templateChoice(t: WaTemplate, values: Record<string, string>) {
  return { name: t.name, language: t.language, named: t.named, params: t.params.map((name) => ({ name, text: (values[name] ?? '').trim() })) };
}

/** The text the team sees in the thread. */
export function templatePreview(t: WaTemplate, values: Record<string, string>): string {
  return [t.header, fillTemplate(t.body, values), t.footer].filter(Boolean).join('\n\n');
}

// ── Safety and errors ─────────────────────────────────────────────────────────

/** Only http(s) links of customers are made clickable. */
export function safeHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const u = new URL(value.trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch { return null; }
}

export interface Attachment { url: string; label: string }

/** Links out of the attachments column. Tolerates strings, objects and nonsense. */
export function attachmentLinks(raw: unknown): Attachment[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: Attachment[] = [];
  for (const item of list) {
    const url = safeHttpUrl(typeof item === 'string' ? item : (item as { url?: unknown })?.url);
    if (!url) continue;
    const type = typeof item === 'object' && item && typeof (item as { type?: unknown }).type === 'string'
      ? String((item as { type: string }).type) : '';
    // The host is in the label so a link does not look like a file that is already here.
    const host = new URL(url).hostname.slice(0, 60);
    out.push({ url, label: `Link to ${host}${type ? ` (${type.replace(/[^\w .-]/g, '').slice(0, 20)})` : ''}` });
    if (out.length >= 10) break;
  }
  return out;
}

/** The database functions are not there yet (PostgREST code PGRST202). */
export function isMissingFunction(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === 'PGRST202' || /Could not find the function/i.test(error.message ?? '');
}

/** An error that comes from the network, not from the server's answer. */
export function isNetworkError(error: { name?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return /failed to fetch|network|load failed|fetch failed|timeout|timed out|FunctionsFetchError/i.test(`${error.name ?? ''} ${error.message ?? ''}`);
}

// ── Refresh and late answers ──────────────────────────────────────────────────

/** Refresh only while the page is visible and nothing else is loading. */
export function shouldRefresh(visibility: string, busy: boolean): boolean {
  return visibility === 'visible' && !busy;
}

/**
 * Hands out numbers; an answer is used only if it still has the latest number of its kind.
 * Start one per conversation switch or filter change.
 */
export function makeGuard() {
  let current = 0;
  return {
    next: () => ++current,
    peek: () => current,
    isCurrent: (n: number) => n === current,
  };
}

// ── Display ───────────────────────────────────────────────────────────────────

export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '';
  const diff = now - Date.parse(iso);
  if (!Number.isFinite(diff)) return '';
  if (diff < 60000) return 'just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h`;
  return `${Math.floor(diff / 86400000)}d`;
}

export const KIND_LABELS: Record<InboxKind, string> = { message: 'Message', comment: 'Comment', mention: 'Mention' };

/** Tags typed as "a, b" become a clean list: trimmed, no empties, no duplicates, at most 20. */
export function parseTags(text: string): string[] {
  const seen = new Set<string>();
  for (const part of text.split(',')) {
    const t = part.trim().slice(0, 40);
    if (t) seen.add(t);
  }
  return Array.from(seen).slice(0, 20);
}

// ── Reply or note: the mode is chosen by the person and never by a refresh ────

export type ReplyMode = 'reply' | 'note';

/** What a submit does. A note stays a note even if can_reply turns true; a reply is never sent while blocked. */
export function submitMode(mode: ReplyMode, canReply: boolean): 'reply' | 'note' | 'blocked' {
  if (mode === 'note') return 'note';
  return canReply ? 'reply' : 'blocked';
}

/** Notes and replies are separate drafts. */
export const draftKey = (conversationId: string, mode: ReplyMode) => `${conversationId}:${mode}`;

/** The ?type= of the address is the kind filter. Anything else is "all". */
export function kindFromParam(value: string | null | undefined): '' | InboxKind {
  return value === 'message' || value === 'comment' || value === 'mention' ? value : '';
}
export function inboxHref(kind: '' | InboxKind): string {
  return kind ? `/dashboard/inbox?type=${kind}` : '/dashboard/inbox';
}

// ── Drafts kept in the browser session ────────────────────────────────────────

export interface TextStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
  readonly length: number;
  key(i: number): string | null;
}

const PREFIX = 'inbox-draft';
export const storageKey = (userId: string, workspaceId: string, conversationId: string, what: ReplyMode | 'mode') =>
  `${PREFIX}:${userId}:${workspaceId}:${conversationId}:${what}`;

/** Empty text removes the entry. Storage that is full or blocked is ignored: the draft stays in memory. */
export function saveStored(store: TextStore | null, key: string, value: string): void {
  if (!store) return;
  try { if (value) store.setItem(key, value); else store.removeItem(key); } catch { /* ignore */ }
}
export function loadStored(store: TextStore | null, key: string): string {
  if (!store) return '';
  try { return store.getItem(key) ?? ''; } catch { return ''; }
}
/** On sign-out (or another user): all drafts of that user. */
export function clearStoredDrafts(store: TextStore | null, userId: string): void {
  if (!store) return;
  try {
    const mine: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k && k.startsWith(`${PREFIX}:${userId}:`)) mine.push(k);
    }
    mine.forEach((k) => store.removeItem(k));
  } catch { /* ignore */ }
}
