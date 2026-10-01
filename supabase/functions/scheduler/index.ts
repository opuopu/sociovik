import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const PUBLISH_FN_URL = `${SUPABASE_URL}/functions/v1/social-publish`;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  try {
    // ── Authentication: require valid JWT ─────────────────────
    // The scheduler must only be callable by an authenticated admin user.
    // External cron jobs must pass a valid user JWT in the Authorization header.
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized — Authorization header required" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Verify the JWT by calling getUser with the anon key + user's token
    const anonClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authErr } = await anonClient.auth.getUser();
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized — invalid or expired session" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Verify the caller is an admin
    const db = createClient(SUPABASE_URL, SERVICE_KEY);
    const { data: profile, error: profileErr } = await db
      .from("users_profile")
      .select("is_admin")
      .eq("id", user.id)
      .maybeSingle();

    if (profileErr || !profile) {
      return new Response(JSON.stringify({ error: "Unauthorized — profile not found" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!profile.is_admin) {
      return new Response(JSON.stringify({ error: "Forbidden — admin access required" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Create a scheduler job record
    const { data: job } = await db.from("scheduler_jobs").insert({
      job_type: "publish_post",
      status: "running",
    }).select().single();

    console.log("[Scheduler] Job started:", job?.id, "by user:", user.id);

    let postsProcessed = 0;
    let postsPublished = 0;
    let postsFailed = 0;

    // ── 1. Process token resets ───────────────────────────────
    let dailyResetErr = null;
    try { const r = await db.rpc("reset_daily_tokens").maybeSingle(); dailyResetErr = r.error; } catch (_) {}
    if (dailyResetErr) console.error("[Scheduler] Daily reset error:", dailyResetErr);

    let monthlyResetErr = null;
    try { const r = await db.rpc("reset_monthly_tokens").maybeSingle(); monthlyResetErr = r.error; } catch (_) {}
    if (monthlyResetErr) console.error("[Scheduler] Monthly reset error:", monthlyResetErr);

    // ── 2. Process due scheduled posts ───────────────────────
    const { data: duePosts, error: fetchErr } = await db.rpc("get_due_scheduled_posts");
    if (fetchErr) {
      console.error("[Scheduler] Failed to fetch due posts:", fetchErr.message);
    }

    const posts = duePosts ?? [];
    console.log("[Scheduler] Found", posts.length, "due posts");

    for (const post of posts) {
      postsProcessed++;

      const { data: account } = await db
        .from("social_accounts")
        .select("*")
        .eq("id", post.social_account_id)
        .eq("is_active", true)
        .maybeSingle();

      if (!account) {
        console.error("[Scheduler] Account not found for post:", post.post_id);
        await db.from("scheduled_posts").update({
          status: "failed",
          error_message: "Connected account not found or disconnected",
        }).eq("id", post.post_id);
        postsFailed++;
        continue;
      }

      if (!account.access_token) {
        await db.from("scheduled_posts").update({
          status: "failed",
          error_message: "Account access token missing. Please reconnect.",
        }).eq("id", post.post_id);
        postsFailed++;
        continue;
      }

      // Mark as publishing
      await db.from("scheduled_posts").update({ status: "published" }).eq("id", post.post_id);

      // Create a publishing_posts record for tracking
      const { data: pubPost } = await db.from("publishing_posts").insert({
        user_id: post.user_id,
        social_account_id: post.social_account_id,
        content: post.content,
        platform: post.platform,
        media_urls: post.media_urls ?? [],
        status: "queued",
        scheduled_at: post.scheduled_at,
      }).select().single();

      if (!pubPost) {
        postsFailed++;
        continue;
      }

      // Call social-publish edge function
      try {
        const publishRes = await fetch(PUBLISH_FN_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${SERVICE_KEY}`,
          },
          body: JSON.stringify({
            postId: pubPost.id,
            accountId: post.social_account_id,
            content: post.content,
            mediaUrls: post.media_urls ?? [],
            linkUrl: "",
            platform: post.platform,
            userId: post.user_id,
          }),
        });

        const result = await publishRes.json();

        if (result.success) {
          postsPublished++;
          await db.from("scheduled_posts").update({
            status: "published",
            published_at: new Date().toISOString(),
          }).eq("id", post.post_id);
          console.log("[Scheduler] Published post:", post.post_id, "permalink:", result.permalink);
        } else {
          postsFailed++;
          await db.from("scheduled_posts").update({
            status: "failed",
            error_message: result.error ?? "Publish failed",
          }).eq("id", post.post_id);
          console.error("[Scheduler] Publish failed for:", post.post_id, result.error);
        }
      } catch (publishErr: any) {
        postsFailed++;
        await db.from("scheduled_posts").update({
          status: "failed",
          error_message: publishErr.message,
        }).eq("id", post.post_id);
        console.error("[Scheduler] Publish error:", publishErr.message);
      }
    }

    // ── 3. Process publishing_queue (queued posts from Publish Hub) ─
    const { data: queueItems } = await db
      .from("publishing_queue")
      .select("*, publishing_posts(*), social_accounts(*)")
      .eq("status", "pending")
      .lte("process_after", new Date().toISOString())
      .lt("attempts", 3)
      .order("priority", { ascending: false })
      .order("process_after", { ascending: true })
      .limit(20);

    for (const item of (queueItems ?? [])) {
      const post = (item as any).publishing_posts;
      const account = (item as any).social_accounts;

      if (!post || !account?.access_token) {
        await db.from("publishing_queue").update({
          status: "failed",
          error_message: "Post or account not found",
        }).eq("id", item.id);
        continue;
      }

      // Mark as processing
      await db.from("publishing_queue").update({
        status: "processing",
        attempts: (item.attempts ?? 0) + 1,
      }).eq("id", item.id);

      try {
        const publishRes = await fetch(PUBLISH_FN_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${SERVICE_KEY}`,
          },
          body: JSON.stringify({
            postId: post.id,
            accountId: item.social_account_id,
            content: post.content,
            mediaUrls: post.media_urls ?? [],
            linkUrl: post.link_url ?? "",
            platform: item.platform,
            userId: item.user_id,
          }),
        });

        const result = await publishRes.json();

        if (result.success) {
          await db.from("publishing_queue").update({ status: "done" }).eq("id", item.id);
          postsPublished++;
        } else {
          const newAttempts = (item.attempts ?? 0) + 1;
          const isFinal = newAttempts >= 3;
          await db.from("publishing_queue").update({
            status: isFinal ? "failed" : "pending",
            error_message: result.error,
            next_retry_at: isFinal ? null : new Date(Date.now() + 5 * 60 * 1000).toISOString(),
          }).eq("id", item.id);
          if (isFinal) postsFailed++;
        }
      } catch (err: any) {
        await db.from("publishing_queue").update({
          status: "pending",
          error_message: err.message,
          next_retry_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        }).eq("id", item.id);
      }
    }

    // ── 4. Cleanup stale queue entries ────────────────────────
    try { await db.rpc("cleanup_old_queue_entries").maybeSingle(); } catch (_) {}
    try { await db.rpc("cleanup_expired_oauth_states").maybeSingle(); } catch (_) {}

    // ── Update job record ──────────────────────────────────────
    if (job) {
      await db.from("scheduler_jobs").update({
        status: "completed",
        completed_at: new Date().toISOString(),
        posts_processed: postsProcessed,
        posts_published: postsPublished,
        posts_failed: postsFailed,
      }).eq("id", job.id);
    }

    console.log(`[Scheduler] Done. Processed: ${postsProcessed}, Published: ${postsPublished}, Failed: ${postsFailed}`);

    return new Response(
      JSON.stringify({
        success: true,
        postsProcessed,
        postsPublished,
        postsFailed,
        jobId: job?.id,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("[Scheduler] Fatal error:", err.message);
    return new Response(
      JSON.stringify({ success: false, error: err.message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
