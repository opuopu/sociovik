import { supabase } from '@/lib/supabase';

// Client approval links for real posts (migration 20261224130000_approval_links_posts.sql).
// The token is shown once, when the link is made or renewed: only its hash is stored.

export type LinkDecision = 'approved' | 'rejected' | 'changes_requested';

export interface LinkPost {
  id: string;
  platform: string;
  account_name: string | null;
  title: string | null;
  content: string | null;
  media_urls: string[];
  link_url: string | null;
  scheduled_at: string | null;
  /** The version the reviewer reads. Sent back with the answer. */
  requested_at: string | null;
  /** waiting: can be answered here. answered: answered through this link. closed: decided or changed elsewhere. */
  state: 'waiting' | 'answered' | 'closed';
  decision: LinkDecision | null;
  note: string | null;
  decided_at: string | null;
}

export interface PostsLink {
  kind: 'posts';
  expired: boolean;
  title?: string | null;
  notes?: string | null;
  status?: 'pending' | LinkDecision;
  due_date?: string | null;
  expires_at?: string | null;
  created_at?: string;
  workspace_name?: string | null;
  posts?: LinkPost[];
}

/** An old link: a typed title and notes, no post behind it. Read only. */
export interface TextLink {
  kind: 'text';
  entity_type: string;
  entity_title: string | null;
  status: 'pending' | LinkDecision;
  notes: string | null;
  reviewer_notes: string | null;
  due_date: string | null;
  created_at: string;
}

export type SharedLink = PostsLink | TextLink;

/** The link behind a token, or null when the token is not valid. */
export async function getApprovalLink(token: string): Promise<{ link: SharedLink | null; error: string | null }> {
  const { data, error } = await supabase.rpc('get_approval_link', { p_token: token });
  if (!error) return { link: (data as SharedLink | null) ?? null, error: null };
  // Before the migration is applied only the old call exists.
  if (error.code !== 'PGRST202') return { link: null, error: error.message || 'Please try again.' };
  const old = await supabase.rpc('get_shared_approval', { p_token: token });
  if (old.error) return { link: null, error: old.error.message || 'Please try again.' };
  return { link: old.data ? ({ ...(old.data as Omit<TextLink, 'kind'>), kind: 'text' }) : null, error: null };
}

/** Answers one post of a link. `requestedAt` is the post's requested_at as it was read. */
export async function respondApprovalLink(token: string, postId: string, decision: LinkDecision, note: string, requestedAt: string | null):
  Promise<{ postStatus: string | null; error: string | null }> {
  const { data, error } = await supabase.rpc('respond_approval_link', {
    p_token: token, p_post_id: postId, p_decision: decision, p_note: note.trim() || null, p_requested_at: requestedAt,
  });
  if (error) return { postStatus: null, error: error.message || 'Please try again.' };
  const res = (data ?? {}) as { post_status?: string; error?: string };
  return res.error ? { postStatus: null, error: res.error } : { postStatus: res.post_status ?? null, error: null };
}

export interface NewLink { id: string; token: string; expires_at: string }

const asNewLink = (data: unknown, error: { message: string } | null): { link: NewLink | null; error: string | null } =>
  error || !data ? { link: null, error: error?.message ?? 'Please try again.' } : { link: data as NewLink, error: null };

export async function createPostApprovalLink(input: { workspaceId: string; postIds: string[]; title: string; notes: string; dueDate: string; expiresDays: number }) {
  const { data, error } = await supabase.rpc('create_post_approval_link', {
    p_workspace_id: input.workspaceId,
    p_post_ids: input.postIds,
    p_title: input.title.trim() || null,
    p_notes: input.notes.trim() || null,
    p_due_date: input.dueDate ? new Date(input.dueDate).toISOString() : null,
    p_expires_days: input.expiresDays,
  });
  return asNewLink(data, error);
}

/** A new address for the same posts. The old address stops working. Only the person who made the link. */
export async function renewPostApprovalLink(approvalId: string, expiresDays = 14) {
  const { data, error } = await supabase.rpc('renew_post_approval_link', { p_approval_id: approvalId, p_expires_days: expiresDays });
  return asNewLink(data, error);
}

export async function revokePostApprovalLink(approvalId: string): Promise<string | null> {
  const { error } = await supabase.rpc('revoke_post_approval_link', { p_approval_id: approvalId });
  return error?.message ?? null;
}

export interface LinkPostRow { approval_id: string; post_id: string; decision: LinkDecision | null; note: string | null }

/** Expiry and answers of the post links of a workspace. Empty before the migration is applied. */
export async function loadLinkDetails(workspaceId: string): Promise<{ expires: Map<string, string | null>; posts: Map<string, LinkPostRow[]> }> {
  const [exp, rows] = await Promise.all([
    supabase.from('collab_approvals').select('id, expires_at').eq('workspace_id', workspaceId).eq('entity_type', 'posts'),
    supabase.from('approval_link_posts').select('approval_id, post_id, decision, note').eq('workspace_id', workspaceId),
  ]);
  const expires = new Map<string, string | null>(((exp.data ?? []) as { id: string; expires_at: string | null }[]).map((r) => [r.id, r.expires_at]));
  const posts = new Map<string, LinkPostRow[]>();
  for (const r of (rows.data ?? []) as LinkPostRow[]) posts.set(r.approval_id, [...(posts.get(r.approval_id) ?? []), r]);
  return { expires, posts };
}

export const linkUrl = (origin: string, token: string) => `${origin}/approve/${encodeURIComponent(token)}`;
