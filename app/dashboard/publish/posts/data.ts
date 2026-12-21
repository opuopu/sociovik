import { supabase } from '@/lib/supabase';
import { textLimitProblem } from '@/lib/publish';
import { listArgs, NO_COUNTS, type ListedPost, type PostCounts, type PostFilter } from '@/lib/post-list';

export async function listPosts(workspaceId: string, filter: PostFilter, page: number): Promise<{ posts: ListedPost[]; counts: PostCounts; error: string | null }> {
  const { data, error } = await supabase.rpc('list_workspace_posts', listArgs(workspaceId, filter, page));
  if (error) return { posts: [], counts: NO_COUNTS, error: error.message };
  const result = (data ?? {}) as { posts?: ListedPost[]; counts?: PostCounts };
  return { posts: result.posts ?? [], counts: { ...NO_COUNTS, ...result.counts }, error: null };
}

// The changes below are the same direct writes as on the Drafts, Calendar and Failed pages: the access rules and the
// guard of the database decide. The status in the condition leaves out a post that has changed since it was read.

export async function deleteDrafts(userId: string, ids: string[]): Promise<{ done: number; error: string | null }> {
  const { data, error } = await supabase.from('publishing_posts').delete()
    .in('id', ids).eq('user_id', userId).eq('status', 'draft').in('approval_status', ['none', 'approved']).select('id');
  return { done: data?.length ?? 0, error: error?.message ?? null };
}

export async function cancelScheduled(userId: string, ids: string[]): Promise<{ done: number; error: string | null }> {
  const { data, error } = await supabase.from('publishing_posts').update({ status: 'cancelled' })
    .in('id', ids).eq('user_id', userId).eq('status', 'scheduled').select('id');
  return { done: data?.length ?? 0, error: error?.message ?? null };
}

/** ADR-001: retry = back to 'scheduled' with the time of now. The full text is read first, because the list holds only its start. */
export async function retryPost(userId: string, id: string): Promise<string | null> {
  const { data: post, error } = await supabase.from('publishing_posts').select('content, platform, media_urls, retry_count')
    .eq('id', id).eq('user_id', userId).eq('status', 'failed').maybeSingle();
  if (error) return error.message;
  if (!post) return 'This post is no longer in the failed list.';
  const problem = textLimitProblem(post.platform, post.content ?? '', (post.media_urls?.length ?? 0) > 0);
  if (problem) return `${problem} Edit the post, then retry.`;
  const now = new Date().toISOString();
  const { data, error: failed } = await supabase.from('publishing_posts')
    .update({ status: 'scheduled', scheduled_at: now, error_message: '', retry_count: (post.retry_count ?? 0) + 1, last_retry_at: now })
    .eq('id', id).eq('user_id', userId).eq('status', 'failed').select('id');
  if (failed) return failed.message;
  return data?.length ? null : 'This post was already changed. Refresh the list.';
}
