// Pause and play posting per social account (ADR-015).
// A paused account's posts stay 'scheduled'. The database claim already skips them;
// these helpers cover a post claimed just before the pause and Publish Now.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export const PAUSED_MESSAGE = "Posting is paused for this account. Press Play on the accounts page first.";

/** True only when the post's account is clearly paused. A failed read is not a pause: the database gate still applies. */
export async function isPostAccountPaused(admin: SupabaseClient, postId: string): Promise<boolean> {
  try {
    const { data: post, error } = await admin.from("publishing_posts").select("social_account_id").eq("id", postId).maybeSingle();
    if (error || !post?.social_account_id) return false;
    const { data: account, error: accErr } = await admin
      .from("social_accounts").select("posting_paused").eq("id", post.social_account_id).maybeSingle();
    return !accErr && account?.posting_paused === true;
  } catch {
    return false;
  }
}

/** Put a claimed job back (no attempt used) when its account was paused after the claim. Returns true if it was released. */
export async function releaseIfPaused(admin: SupabaseClient, jobId: string, postId: string): Promise<boolean> {
  if (!(await isPostAccountPaused(admin, postId))) return false;
  try {
    const { data, error } = await admin.rpc("release_paused_job", { p_queue_id: jobId });
    return !error && data === true;
  } catch {
    return false;
  }
}
