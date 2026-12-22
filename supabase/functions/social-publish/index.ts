// Publish Now (ADR-001 section 3). User JWT only (verify_jwt = true).
// Body: { postId }. The frontend first inserts a publishing_posts row with
// status 'publishing' (or 'draft'); everything else is read from that row.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { publishRefusal } from "../_shared/account_access.ts";
import { MFA_REQUIRED, mfaBlocked, tokenAal } from "../_shared/workspace_security.ts";
import { isPostAccountPaused, PAUSED_MESSAGE } from "../_shared/account_pause.ts";
import { blockUnsafeRetry, MAY_BE_LIVE, publishPost, type PublishResult } from "../_shared/publisher.ts";
import { afterPublish } from "../_shared/after_publish.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Unauthorized" }, 401);

    const { data: { user } } = await createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    }).auth.getUser();
    if (!user) return json({ error: "Unauthorized" }, 401);

    const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

    const { data: rl } = await admin.rpc("check_rate_limit", {
      p_identifier: `user:${user.id}`,
      p_function_name: "social-publish",
      p_max_requests: 15,
      p_window_seconds: 60,
    });
    if (rl && !rl.allowed) return json({ error: "Rate limit exceeded" }, 429);

    let body: { postId?: unknown };
    try {
      body = await req.json();
    } catch {
      return json({ error: "Invalid JSON body" }, 400);
    }
    const postId = typeof body.postId === "string" ? body.postId : "";
    if (!UUID_RE.test(postId)) return json({ error: "postId is required" }, 400);

    // Ownership check: the post must belong to the caller.
    const { data: post } = await admin
      .from("publishing_posts")
      .select("id, user_id, workspace_id, status, retry_count, metadata")
      .eq("id", postId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!post) return json({ error: "Post not found" }, 404);
    // A workspace that asks for two-factor publishes only from a session that passed the code step (ADR-029).
    if (await mfaBlocked(admin, post.workspace_id, tokenAal(authHeader))) return json({ error: MFA_REQUIRED, code: "mfa_required" }, 403);
    if (post.status === "published") return json({ error: "Post is already published" }, 409);

    if (await isPostAccountPaused(admin, postId)) return json({ error: PAUSED_MESSAGE }, 409);

    // Atomic claim: blocks double clicks and posts the scheduler owns.
    const { data: claimed, error: claimErr } = await admin.rpc("begin_publish_now", {
      p_post_id: postId,
      p_user_id: user.id,
    });
    if (claimErr) {
      // The database refuses posts that may not be published: tell the author why.
      const refusal = await publishRefusal(admin, postId);
      if (refusal && !refusal.retryable) return json({ error: refusal.error }, 403);
      return json({ error: "Could not start publishing" }, 500);
    }
    if (!claimed) {
      return json({ error: "Post is already being published or is not in draft/publishing status" }, 409);
    }

    const metadata = { ...(post.metadata ?? {}) } as Record<string, unknown>;
    let result: PublishResult;
    if (post.status === "publishing" && metadata.publish_now_final_at) {
      // An earlier run stopped after it started the final request: do not send it again.
      result = { ok: false, error: `Publishing was interrupted. ${MAY_BE_LIVE}`, retryable: false };
    } else {
      result = blockUnsafeRetry(
        await publishPost(admin, postId, {
          beforeFinalCall: async () => {
            const at = new Date().toISOString();
            const { data, error } = await admin.from("publishing_posts")
              .update({ metadata: { ...metadata, publish_now_at: at, publish_now_final_at: at } })
              .eq("id", postId).eq("status", "publishing").select("id").maybeSingle();
            if (error || !data) throw new Error("progress not saved");
          },
        }),
      );
    }
    delete metadata.publish_now_at;
    delete metadata.publish_now_final_at;
    const now = new Date().toISOString();

    const update = result.ok
      ? {
        status: "published",
        published_at: now,
        external_post_id: result.externalId ?? "",
        external_permalink: result.permalink ?? "",
        platform_response: { externalId: result.externalId ?? "", permalink: result.permalink ?? "" },
        error_message: "",
        metadata,
      }
      : {
        status: "failed",
        error_message: result.error ?? "Publish failed",
        retry_count: (post.retry_count ?? 0) + 1,
        last_retry_at: now,
        metadata,
      };
    const { data: recorded } = await admin.from("publishing_posts").update(update)
      .eq("id", postId).eq("status", "publishing").select("id").maybeSingle();

    if (result.ok) {
      if (recorded) await afterPublish(admin, postId, { deadline: Date.now() + 60_000 });
      return json({
        success: true,
        postId,
        status: "published",
        externalId: result.externalId ?? "",
        permalink: result.permalink ?? "",
      });
    }
    return json({
      success: false,
      postId,
      status: "failed",
      error: result.error,
      retryable: result.retryable ?? false,
      reconnectRequired: result.reconnectRequired ?? false,
    });
  } catch (err) {
    console.error("[social-publish] error:", err instanceof Error ? err.message : String(err));
    return json({ error: "Internal error" }, 500);
  }
});
