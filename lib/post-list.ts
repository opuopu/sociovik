// Pure rules for the "All posts" page. No network, no React: tested with Deno.
// @ts-ignore -- the Deno tests need the .ts ending
import { formatStamp, type Localisation } from './localisation.ts';

export const POSTS_PER_PAGE = 100;

export type PostState = 'draft' | 'waiting' | 'scheduled' | 'published' | 'failed' | 'rejected' | 'cancelled';
export type PostTab = 'all' | 'unscheduled' | Exclude<PostState, 'cancelled'>;

export const POST_TABS: { value: PostTab; label: string }[] = [
  { value: 'draft', label: 'Drafts' },
  { value: 'scheduled', label: 'Queued' },
  { value: 'unscheduled', label: 'Unscheduled' },
  { value: 'failed', label: 'Error' },
  { value: 'published', label: 'Delivered' },
  { value: 'waiting', label: 'Pending Review' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'all', label: 'All' },
];

export interface ListedPost {
  id: string;
  state: PostState;
  status: string;
  is_mine: boolean;
  author_id: string;
  author_name: string | null;
  account_id: string | null; // null: no account, or one the reader may not use
  account_name: string | null;
  platform: string;
  title: string | null;
  content: string | null; // the first 300 characters
  approval_status: string;
  approval_note: string | null;
  scheduled_at: string | null;
  published_at: string | null;
  created_at: string;
  permalink: string | null;
  error_message: string | null;
  tag_ids?: string[]; // only from the list version that knows tags (ADR-016)
}

export type PostCounts = Record<PostTab, number>;
export const NO_COUNTS: PostCounts = { all: 0, unscheduled: 0, draft: 0, waiting: 0, scheduled: 0, published: 0, failed: 0, rejected: 0 };

export interface PostFilter {
  tab: PostTab;
  accountId: string; // '' = any, also below
  groupId: string;
  platform: string;
  authorId: string;
  from: string; // YYYY-MM-DD, both days included
  to: string;
  search: string;
  tagId: string; // '' = any tag
}
export const NO_FILTER: PostFilter = { tab: 'all', accountId: '', groupId: '', platform: '', authorId: '', from: '', to: '', search: '', tagId: '' };

/** The tab from the address, so a link can open one. */
export function tabFrom(value: string | null | undefined): PostTab {
  return POST_TABS.some((t) => t.value === value) ? (value as PostTab) : 'all';
}

/** Start of a day in the reader's time zone, `addDays` later. Null when the text is no date. */
export function dayStart(day: string, addDays = 0): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + addDays);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

/** Arguments of the database function list_workspace_posts. `page` starts at 0. */
export function listArgs(workspaceId: string, f: PostFilter, page: number, limit = POSTS_PER_PAGE) {
  return {
    p_workspace_id: workspaceId,
    p_state: f.tab === 'unscheduled' ? 'all' : f.tab, // Unscheduled is read by the page itself
    p_account_ids: f.accountId ? [f.accountId] : [],
    p_group_ids: f.groupId ? [f.groupId] : [],
    p_platforms: f.platform ? [f.platform] : [],
    p_author_id: f.authorId || null,
    p_from: dayStart(f.from),
    p_to: dayStart(f.to, 1),
    p_search: f.search.trim() || null,
    p_limit: limit,
    p_offset: Math.max(0, page) * limit,
    // Sent only with a tag, so the list works before the tag version exists in the database.
    ...(f.tagId ? { p_tag_ids: [f.tagId] } : {}),
  };
}

/** Filters in use, not counting the tab. */
export function hasFilter(f: PostFilter): boolean {
  return !!(f.accountId || f.groupId || f.platform || f.authorId || f.from || f.to || f.search.trim() || f.tagId);
}

export function pageLabel(page: number, shown: number, total: number): string {
  if (total <= 0 || shown <= 0) return '0 posts';
  const start = page * POSTS_PER_PAGE;
  return `${start + 1}-${start + shown} of ${total}`;
}

/** The last page that exists, so a page emptied by a delete moves back. */
export function lastPage(total: number): number {
  return Math.max(0, Math.ceil(total / POSTS_PER_PAGE) - 1);
}

/** Only the author may change a post. A post that is being sent can no longer be cancelled. */
export const canDelete = (p: ListedPost): boolean => p.is_mine && p.state === 'draft';
export const canCancel = (p: ListedPost): boolean => p.is_mine && p.status === 'scheduled';
export const canSelect = (p: ListedPost): boolean => canDelete(p) || canCancel(p);
/** Own posts that have not gone out can be deleted one by one. */
export const canRemove = (p: ListedPost): boolean => p.is_mine && ['draft', 'scheduled', 'queued', 'failed', 'cancelled'].includes(p.status);
/** Own posts without a time can be put in the queue; a post with a time can be moved. */
export const canQueue = (p: ListedPost): boolean => p.is_mine && !!p.account_id && ['draft', 'cancelled', 'failed'].includes(p.status);
export const canReschedule = (p: ListedPost): boolean => p.is_mine && ['scheduled', 'queued'].includes(p.status);
export const canTag = (p: ListedPost): boolean => p.is_mine;
export const canSaveToLibrary = (p: ListedPost): boolean => !!(p.content ?? p.title);
export const canRetry = (p: ListedPost): boolean => p.is_mine && p.state === 'failed';

/** The existing page where a post is changed or reviewed, or null. */
export function editLink(p: ListedPost): { href: string; label: string } | null {
  if (!p.is_mine) return p.state === 'waiting' ? { href: '/dashboard/approvals', label: 'Review' } : null;
  if (p.state === 'draft' || p.state === 'waiting' || p.state === 'rejected') {
    return { href: `/dashboard/publish/compose?post=${encodeURIComponent(p.id)}`, label: 'Edit' };
  }
  if (p.state === 'failed') return { href: '/dashboard/publish/failed', label: 'Edit' };
  // A post that waits for its time opens in Compose. One that is being sent can only be seen in the calendar.
  if (p.status === 'scheduled' || p.status === 'queued') {
    return { href: `/dashboard/publish/compose?post=${encodeURIComponent(p.id)}`, label: 'Edit' };
  }
  if (p.state === 'scheduled') return { href: '/dashboard/schedule', label: 'Calendar' };
  return null;
}

/** Compose opened with a copy of the post. Every listed post can be copied; nothing is saved until the person saves. */
export function duplicateLink(p: Pick<ListedPost, 'id'>): string {
  return `/dashboard/publish/compose?copy=${encodeURIComponent(p.id)}`;
}

/** The post on the network. Anything but a web address is ignored. */
export function openLink(p: Pick<ListedPost, 'permalink'>): string | null {
  return p.permalink && /^https?:\/\//i.test(p.permalink) ? p.permalink : null;
}

/** "on 5 Jan 2027, 09:00 by Sam" for the row. */
export function onByText(p: ListedPost, loc?: Localisation): string {
  const show = (iso: string) => loc ? formatStamp(iso, loc) : new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const who = p.is_mine ? 'you' : p.author_name ?? 'a teammate';
  const iso = p.state === 'published' ? p.published_at ?? p.created_at : p.scheduled_at ?? p.created_at;
  return `on ${show(iso)} by ${who}`;
}

export function whenText(p: ListedPost, loc?: Localisation): string {
  const show = (iso: string) => loc ? formatStamp(iso, loc) : new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  if (p.state === 'published') return `Published ${show(p.published_at ?? p.created_at)}`;
  if (p.scheduled_at) return `${p.state === 'scheduled' ? 'Goes out' : 'Time wanted:'} ${show(p.scheduled_at)}`;
  return `Created ${show(p.created_at)}`;
}

export const countPosts = (n: number): string => `${n} post${n === 1 ? '' : 's'}`;

/** Result of a bulk change. Posts that changed meanwhile are left out by the database. */
export function bulkResult(verb: string, asked: number, done: number): { title: string; ok: boolean } {
  return done === asked
    ? { title: `${countPosts(done)} ${verb}`, ok: true }
    : { title: `${done} of ${countPosts(asked)} ${verb}`, ok: false };
}
