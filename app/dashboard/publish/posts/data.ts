import { supabase } from '@/lib/supabase';
import { textLimitProblem } from '@/lib/publish';
import { listArgs, NO_COUNTS, POSTS_PER_PAGE, dayStart, type ListedPost, type PostCounts, type PostFilter } from '@/lib/post-list';

export async function listPosts(workspaceId: string, filter: PostFilter, page: number, userId?: string): Promise<{ posts: ListedPost[]; counts: PostCounts; error: string | null }> {
  const unscheduled = filter.tab === 'unscheduled';
  // The list function has no "unscheduled" state: for that tab it is asked for the counts only.
  const { data, error } = await supabase.rpc('list_workspace_posts', listArgs(workspaceId, filter, unscheduled ? 0 : page, unscheduled ? 1 : undefined));
  if (error) return { posts: [], counts: NO_COUNTS, error: error.message };
  const result = (data ?? {}) as { posts?: ListedPost[]; counts?: PostCounts };
  const counts = { ...NO_COUNTS, ...result.counts };
  if (!unscheduled) return { posts: result.posts ?? [], counts: await withUnscheduledCount(workspaceId, userId, counts), error: null };
  const own = await listUnscheduled(workspaceId, userId, filter, page);
  return { posts: own.posts, counts: { ...counts, unscheduled: own.total }, error: own.error };
}

async function withUnscheduledCount(workspaceId: string, userId: string | undefined, counts: PostCounts): Promise<PostCounts> {
  if (!userId) return counts;
  const { count } = await supabase.from('publishing_posts').select('id', { count: 'exact', head: true })
    .eq('workspace_id', workspaceId).eq('user_id', userId).eq('status', 'cancelled');
  return { ...counts, unscheduled: count ?? 0 };
}

/** Unscheduled: your own posts that were taken out of the schedule (cancelled). They can be queued again. */
async function listUnscheduled(workspaceId: string, userId: string | undefined, f: PostFilter, page: number): Promise<{ posts: ListedPost[]; total: number; error: string | null }> {
  if (!userId) return { posts: [], total: 0, error: null };
  let q = supabase.from('publishing_posts')
    .select('id, status, platform, title, content, scheduled_at, published_at, created_at, error_message, social_account_id, approval_status, approval_note, external_permalink', { count: 'exact' })
    .eq('workspace_id', workspaceId).eq('user_id', userId).eq('status', 'cancelled');
  if (f.accountId) q = q.eq('social_account_id', f.accountId);
  if (f.platform) q = q.eq('platform', f.platform);
  const from = dayStart(f.from); const to = dayStart(f.to, 1);
  if (from) q = q.gte('created_at', from);
  if (to) q = q.lt('created_at', to);
  const text = f.search.trim().replace(/[%,()]/g, ' ');
  if (text) q = q.or(`content.ilike.%${text}%,title.ilike.%${text}%`);
  const start = Math.max(0, page) * POSTS_PER_PAGE;
  const { data, count, error } = await q.order('created_at', { ascending: false }).range(start, start + POSTS_PER_PAGE - 1);
  if (error) return { posts: [], total: 0, error: error.message };
  const rows = (data ?? []) as any[];
  const ids = Array.from(new Set(rows.map((r) => r.social_account_id).filter(Boolean)));
  const names: Record<string, string> = {};
  if (ids.length) {
    const { data: accs } = await supabase.from('social_accounts').select('id, account_display_name, account_username').in('id', ids);
    for (const a of accs ?? []) names[a.id] = a.account_display_name || (a.account_username ? `@${String(a.account_username).replace(/^@+/, '')}` : '');
  }
  const posts: ListedPost[] = rows.map((r) => ({
    id: r.id, state: 'cancelled', status: r.status, is_mine: true, author_id: userId, author_name: null,
    account_id: r.social_account_id, account_name: r.social_account_id ? names[r.social_account_id] || null : null,
    platform: r.platform, title: r.title, content: (r.content ?? '').slice(0, 300), approval_status: r.approval_status ?? 'none',
    approval_note: r.approval_note ?? null, scheduled_at: r.scheduled_at, published_at: r.published_at, created_at: r.created_at,
    permalink: r.external_permalink, error_message: r.error_message,
  }));
  return { posts, total: count ?? posts.length, error: null };
}

export interface PostExtras { media: string[]; type: string | null; tags: string[] }
/** Media and tags of the posts on the page. The list function does not return them. */
export async function loadExtras(ids: string[]): Promise<Record<string, PostExtras>> {
  const out: Record<string, PostExtras> = {};
  if (!ids.length) return out;
  const [media, links] = await Promise.all([
    supabase.from('publishing_posts').select('id, media_urls, content_type').in('id', ids),
    supabase.from('post_tag_links').select('post_id, tag_id').in('post_id', ids),
  ]);
  for (const r of media.data ?? []) out[r.id] = { media: r.media_urls ?? [], type: r.content_type ?? null, tags: [] };
  for (const l of links.data ?? []) (out[l.post_id] ??= { media: [], type: null, tags: [] }).tags.push(l.tag_id);
  return out;
}

export async function deletePost(userId: string, id: string): Promise<string | null> {
  const { data, error } = await supabase.from('publishing_posts').delete().eq('id', id).eq('user_id', userId)
    .in('status', ['draft', 'scheduled', 'queued', 'failed', 'cancelled']).select('id');
  if (error) return error.message;
  return data?.length ? null : 'This post could not be deleted. It may have been sent or changed meanwhile.';
}

/** Puts the post at the next free time of its account (queue template, ADR-018). */
export async function addToQueue(userId: string, workspaceId: string, post: Pick<ListedPost, 'id' | 'account_id'>): Promise<string | null> {
  if (!post.account_id) return 'This post has no account.';
  const { data: slots, error } = await supabase.rpc('next_queue_slots', { p_account_id: post.account_id, p_workspace_id: workspaceId, p_count: 1 });
  if (error) return error.message;
  const slot = (slots as string[] | null)?.[0];
  if (!slot) return 'This account has no queue times. Add a queue template under Setup first.';
  const { data, error: failed } = await supabase.from('publishing_posts')
    .update({ status: 'scheduled', scheduled_at: slot, error_message: '' })
    .eq('id', post.id).eq('user_id', userId).in('status', ['draft', 'cancelled', 'failed']).select('id');
  if (failed) return failed.message;
  if (!data?.length) return 'This post was already changed. Refresh the list.';
  await supabase.rpc('mark_posts_queued', { p_post_ids: [post.id] });
  return null;
}

export async function reschedulePost(userId: string, id: string, iso: string): Promise<string | null> {
  const { data, error } = await supabase.from('publishing_posts').update({ scheduled_at: iso, status: 'scheduled' })
    .eq('id', id).eq('user_id', userId).in('status', ['scheduled', 'queued']).select('id');
  if (error) return error.message;
  return data?.length ? null : 'This post was already changed. Refresh the list.';
}

/** Saves the full text of a post as a caption in the library. */
export async function saveToLibrary(userId: string, workspaceId: string, post: Pick<ListedPost, 'id' | 'platform'>): Promise<string | null> {
  const { data: full, error } = await supabase.from('publishing_posts').select('content, title').eq('id', post.id).maybeSingle();
  if (error) return error.message;
  const text = (full?.content ?? '').trim();
  if (!text) return 'This post has no text to save.';
  const { error: failed } = await supabase.from('ai_content_library').insert({
    user_id: userId, workspace_id: workspaceId, title: (full?.title || text).slice(0, 80), content: text, platform: 'general', content_type: 'post',
  });
  return failed?.message ?? null;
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
