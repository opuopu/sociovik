// Posts of the workspace for the Calendar and the Scheduled / Published / Failed lists.
// The database function list_calendar_posts decides which posts a member sees. Only the author can change a post.
import { supabase } from '@/lib/supabase';
import type { PublishingPost } from '@/lib/publish';

export type WorkspacePost = PublishingPost & {
  /** False for a post of a teammate: it can be read, not changed. */
  is_mine: boolean;
  author_name?: string | null;
  account_name?: string | null;
  tag_ids?: string[];
};

export interface WorkspacePostQuery {
  workspaceId: string | null | undefined;
  userId: string;
  /** Limits on scheduled_at: from included, to not. */
  from?: string;
  to?: string;
  statuses?: string[];
  /** 'scheduled': the earliest time first. 'newest': the newest published or created first. */
  sort: 'scheduled' | 'newest';
  /** Most posts to read. Without it every matching post is read, in pages. */
  max?: number;
}

const PAGE = 500;

/** The function is not in the database yet, or this person is no active member: only the own posts can be shown. */
function ownOnly(error: { code?: string; message?: string }): boolean {
  return error.code === 'PGRST202' || error.code === '42883' || error.message === 'Not allowed';
}

/** Whether the reader may change this post. The database allows it only for the author. */
export function canChangePost(p: Pick<WorkspacePost, 'is_mine'>): boolean {
  return p.is_mine;
}

/** "by Sam" for a post of a teammate, nothing for an own post. */
export function authorLabel(p: Pick<WorkspacePost, 'is_mine' | 'author_name'>): string {
  return p.is_mine ? '' : `by ${p.author_name || 'a teammate'}`;
}

async function ownPosts(q: WorkspacePostQuery, offset: number, limit: number) {
  let query = supabase.from('publishing_posts').select('*').eq('user_id', q.userId);
  if (q.workspaceId) query = query.eq('workspace_id', q.workspaceId);
  if (q.statuses?.length) query = query.in('status', q.statuses);
  if (q.from) query = query.gte('scheduled_at', q.from);
  if (q.to) query = query.lt('scheduled_at', q.to);
  query = q.sort === 'scheduled'
    ? query.order('scheduled_at', { ascending: true })
    : query.order('published_at', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false });
  const { data, error } = await query.order('id', { ascending: true }).range(offset, offset + limit - 1);
  return { rows: ((data ?? []) as PublishingPost[]).map((p) => ({ ...p, is_mine: true }) as WorkspacePost), error: error?.message ?? null };
}

export async function listWorkspacePosts(q: WorkspacePostQuery): Promise<{ posts: WorkspacePost[]; error: string | null }> {
  const posts: WorkspacePost[] = [];
  let useOwn = !q.workspaceId;
  while (true) {
    const limit = Math.min(PAGE, (q.max ?? Infinity) - posts.length);
    if (limit <= 0) break;
    let rows: WorkspacePost[];
    if (!useOwn) {
      const { data, error } = await supabase.rpc('list_calendar_posts', {
        p_workspace_id: q.workspaceId, p_from: q.from ?? null, p_to: q.to ?? null, p_statuses: q.statuses ?? [],
        p_sort: q.sort, p_limit: limit, p_offset: posts.length,
      });
      if (error) {
        if (posts.length === 0 && ownOnly(error)) { useOwn = true; continue; }
        return { posts: [], error: error.message };
      }
      rows = ((data ?? []) as WorkspacePost[]).map((p) => ({ ...p, is_mine: p.is_mine === true }));
    } else {
      const own = await ownPosts(q, posts.length, limit);
      if (own.error) return { posts: [], error: own.error };
      rows = own.rows;
    }
    posts.push(...rows);
    if (rows.length < limit) break;
  }
  return { posts, error: null };
}
