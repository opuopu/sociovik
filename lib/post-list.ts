// Pure rules for the "All posts" page. No network, no React: tested with Deno.

export const POSTS_PER_PAGE = 50;

export type PostState = 'draft' | 'waiting' | 'scheduled' | 'published' | 'failed' | 'rejected' | 'cancelled';
export type PostTab = 'all' | Exclude<PostState, 'cancelled'>;

export const POST_TABS: { value: PostTab; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'draft', label: 'Draft' },
  { value: 'waiting', label: 'Waiting for approval' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'published', label: 'Published' },
  { value: 'failed', label: 'Failed' },
  { value: 'rejected', label: 'Rejected' },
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
}

export type PostCounts = Record<PostTab, number>;
export const NO_COUNTS: PostCounts = { all: 0, draft: 0, waiting: 0, scheduled: 0, published: 0, failed: 0, rejected: 0 };

export interface PostFilter {
  tab: PostTab;
  accountId: string; // '' = any, also below
  groupId: string;
  platform: string;
  authorId: string;
  from: string; // YYYY-MM-DD, both days included
  to: string;
  search: string;
}
export const NO_FILTER: PostFilter = { tab: 'all', accountId: '', groupId: '', platform: '', authorId: '', from: '', to: '', search: '' };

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
export function listArgs(workspaceId: string, f: PostFilter, page: number) {
  return {
    p_workspace_id: workspaceId,
    p_state: f.tab,
    p_account_ids: f.accountId ? [f.accountId] : [],
    p_group_ids: f.groupId ? [f.groupId] : [],
    p_platforms: f.platform ? [f.platform] : [],
    p_author_id: f.authorId || null,
    p_from: dayStart(f.from),
    p_to: dayStart(f.to, 1),
    p_search: f.search.trim() || null,
    p_limit: POSTS_PER_PAGE,
    p_offset: Math.max(0, page) * POSTS_PER_PAGE,
  };
}

/** Filters in use, not counting the tab. */
export function hasFilter(f: PostFilter): boolean {
  return !!(f.accountId || f.groupId || f.platform || f.authorId || f.from || f.to || f.search.trim());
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
export const canRetry = (p: ListedPost): boolean => p.is_mine && p.state === 'failed';

/** The existing page where a post is changed or reviewed, or null. */
export function editLink(p: ListedPost): { href: string; label: string } | null {
  if (!p.is_mine) return p.state === 'waiting' ? { href: '/dashboard/approvals', label: 'Review' } : null;
  if (p.state === 'draft' || p.state === 'waiting' || p.state === 'rejected') {
    return { href: `/dashboard/publish/compose?post=${encodeURIComponent(p.id)}`, label: 'Edit' };
  }
  if (p.state === 'failed') return { href: '/dashboard/publish/failed', label: 'Edit' };
  if (p.state === 'scheduled') return { href: '/dashboard/schedule', label: 'Calendar' };
  return null;
}

/** The post on the network. Anything but a web address is ignored. */
export function openLink(p: Pick<ListedPost, 'permalink'>): string | null {
  return p.permalink && /^https?:\/\//i.test(p.permalink) ? p.permalink : null;
}

export function whenText(p: ListedPost): string {
  const show = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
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
