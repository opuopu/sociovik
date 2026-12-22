import { supabase } from '@/lib/supabase';

// Internal team comments on a post (ADR-025). The database checks every right.

export interface PostComment {
  id: string;
  user_id: string;
  author_name: string;
  body: string;
  created_at: string;
  mine: boolean;
  can_delete: boolean;
}

export const COMMENT_MAX = 2000;

/** Trimmed text, or null when it is empty or too long. */
export function cleanComment(text: string): string | null {
  const t = (text ?? '').trim();
  return t.length === 0 || t.length > COMMENT_MAX ? null : t;
}

export async function listPostComments(postId: string): Promise<{ comments: PostComment[]; error: string | null }> {
  const { data, error } = await supabase.rpc('list_post_comments', { p_post_id: postId });
  if (error) return { comments: [], error: error.message };
  return { comments: (data ?? []) as PostComment[], error: null };
}

export async function addPostComment(postId: string, body: string): Promise<string | null> {
  const text = cleanComment(body);
  if (!text) return `A comment needs 1 to ${COMMENT_MAX} characters`;
  const { error } = await supabase.rpc('add_post_comment', { p_post_id: postId, p_body: text });
  return error?.message ?? null;
}

export async function deletePostComment(commentId: string): Promise<string | null> {
  const { error } = await supabase.rpc('delete_post_comment', { p_comment_id: commentId });
  return error?.message ?? null;
}
