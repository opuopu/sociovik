// Scheduler (ADR-001 section 6, ADR-002 section 4).
// Called every minute by pg_cron + pg_net (public.invoke_scheduler) with the
// header x-cron-secret. Deployed with verify_jwt = false.
//
// Claims due publishing_queue rows atomically (claim_publishing_jobs, FOR UPDATE
// SKIP LOCKED), publishes each with the shared publisher and records the result
// through finish_publishing_job. publishing_queue.final_call_at is saved right before
// the request that makes a post public: a reclaimed row that has it is never sent again.
// AI credit resets are not run here (not M1).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  blockUnsafeRetry,
  constantTimeEqual,
  decideAfterAttempt,
  MAY_BE_LIVE,
  MEDIA_BUDGET_MS,
  publishPost,
  type PublishResult,
} from "../_shared/publisher.ts";
import { afterPublish } from "../_shared/after_publish.ts";
import { releaseIfPaused } from "../_shared/account_pause.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";

// An edge function is stopped after 150 s. New posts are claimed only in the first
// 20 s, uploads must be done at 110 s, and the final request may take 30 s more.
// That leaves 10 s to record the result.
const MAX_POSTS_PER_RUN = 10;
const CONCURRENCY = 2;
const CLAIM_WINDOW_MS = 20_000;
const MEDIA_DEADLINE_MS = 110_000;
// No first comment or thumbnail request starts after this point of the run.
const AFTER_PUBLISH_DEADLINE_MS = 140_000;

interface ClaimedJob {
  job_id: string;
  job_post_id: string;
  job_attempts: number;
  job_max_attempts: number;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const PLATFORM_NAMES: Record<string, string> = {
  twitter: "X",
  x: "X",
  facebook: "Facebook",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  threads: "Threads",
  pinterest: "Pinterest",
  tiktok: "TikTok",
  telegram: "Telegram",
  youtube: "YouTube",
};

/** Tell the owner that a post failed for good. Never throws: the result is already recorded. */
async function notifyOwner(admin: SupabaseClient, postId: string, reason: string): Promise<void> {
  try {
    const { data: post, error: postErr } = await admin
      .from("publishing_posts").select("user_id, workspace_id, platform").eq("id", postId).maybeSingle();
    if (postErr || !post) throw new Error(postErr?.message ?? "post not found");
    const name = PLATFORM_NAMES[post.platform] ?? post.platform;
    const { error } = await admin.from("notifications").insert({
      user_id: post.user_id,
      workspace_id: post.workspace_id,
      type: "publish_failed",
      title: reason.includes(MAY_BE_LIVE) ? `Check your ${name} post` : `Your ${name} post was not published`,
      message: `${name}: ${reason}`,
      metadata: { post_id: postId, platform: post.platform },
    });
    if (error) throw new Error(error.message);
  } catch (e) {
    console.error("[scheduler] notification failed for post", postId, e instanceof Error ? e.message : String(e));
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!CRON_SECRET) {
    console.error("[scheduler] CRON_SECRET is not configured");
    return json({ error: "Scheduler not configured" }, 500);
  }
  if (!(await constantTimeEqual(req.headers.get("x-cron-secret") ?? "", CRON_SECRET))) {
    return json({ error: "Unauthorized" }, 401);
  }

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  const startedAt = Date.now();

  // Without this column a killed run could post twice, so do not claim anything.
  const { error: columnErr } = await admin.from("publishing_queue").select("final_call_at").limit(1);
  if (columnErr) {
    console.error("[scheduler] publishing_queue.final_call_at is not readable:", columnErr.message);
    return json({ success: false, error: "Scheduler not ready" }, 500);
  }

  let claims = 0;
  let claimFailed = false;
  /** Posts are claimed one at a time, so a killed run never holds posts it did not start. */
  const claimNext = async (): Promise<ClaimedJob | null> => {
    if (claimFailed || claims >= MAX_POSTS_PER_RUN || Date.now() - startedAt >= CLAIM_WINDOW_MS) return null;
    claims++;
    const { data, error } = await admin.rpc("claim_publishing_jobs", { p_limit: 1 });
    if (error) {
      claimFailed = true;
      console.error("[scheduler] claim failed:", error.message);
      return null;
    }
    return ((data ?? []) as ClaimedJob[])[0] ?? null;
  };

  const first = await claimNext();
  if (claimFailed) return json({ success: false, error: "claim failed" }, 500);
  if (!first) return json({ success: true, postsProcessed: 0 });

  const { data: jobRow } = await admin
    .from("scheduler_jobs")
    .insert({ job_type: "publish_post", status: "running" })
    .select("id")
    .single();

  let processed = 0;
  let published = 0;
  let failed = 0;
  let retrying = 0;

  const processOne = async (job: ClaimedJob) => {
    let result: PublishResult;
    let marked = false;
    // The account was paused after this post was claimed: nothing is sent, the post stays scheduled.
    if (await releaseIfPaused(admin, job.job_id, job.job_post_id)) return;
    const { data: row, error: rowErr } = await admin
      .from("publishing_queue").select("final_call_at").eq("id", job.job_id).maybeSingle();
    if (rowErr || !row) {
      result = { ok: false, error: "Could not check the last attempt. Nothing was sent in this one.", retryable: true };
    } else if (row.final_call_at) {
      // The run that had this post stopped after it started the final request.
      result = { ok: false, error: `Publishing was interrupted. ${MAY_BE_LIVE}`, retryable: false };
    } else if (job.job_attempts > job.job_max_attempts) {
      // A stale 'processing' row was reclaimed after its last allowed attempt.
      result = { ok: false, error: "Publishing timed out. Use Retry to try again.", retryable: false };
    } else {
      result = blockUnsafeRetry(
        await publishPost(admin, job.job_post_id, {
          deadline: Math.min(Date.now() + MEDIA_BUDGET_MS, startedAt + MEDIA_DEADLINE_MS),
          beforeFinalCall: async () => {
            // Matches only while this run still owns the attempt.
            const { data, error } = await admin.from("publishing_queue")
              .update({ final_call_at: new Date().toISOString() })
              .eq("id", job.job_id).eq("status", "processing").eq("attempts", job.job_attempts)
              .select("id").maybeSingle();
            if (error || !data) throw new Error("progress not saved");
            marked = true;
          },
        }),
      );
    }

    const outcome = decideAfterAttempt({
      ok: result.ok,
      retryable: result.retryable,
      attempts: job.job_attempts,
      maxAttempts: job.job_max_attempts,
    });

    // A retry is only planned when the network clearly refused the post, so the mark can go.
    if (marked && outcome.retryAt) {
      const { error } = await admin.from("publishing_queue").update({ final_call_at: null }).eq("id", job.job_id);
      if (error) console.error("[scheduler] could not clear the mark of queue row", job.job_id, error.message);
    }

    const finish = () =>
      admin.rpc("finish_publishing_job", {
        p_queue_id: job.job_id,
        p_ok: result.ok,
        p_external_id: result.externalId ?? "",
        p_permalink: result.permalink ?? "",
        p_response: result.ok ? { externalId: result.externalId ?? "", permalink: result.permalink ?? "" } : {},
        p_error: result.ok ? "" : (result.error ?? "Publish failed"),
        p_retry_at: outcome.retryAt ? outcome.retryAt.toISOString() : null,
      });
    let { data: state, error } = await finish();
    if (error) ({ data: state, error } = await finish());
    if (error) console.error("[scheduler] finish failed for queue row", job.job_id, error.message);

    processed++;
    if (outcome.postStatus === "published") published++;
    else if (outcome.postStatus === "failed") failed++;
    else retrying++;

    // 'failed' comes back only from the call that recorded it, so the owner is told once.
    if (state === "failed") await notifyOwner(admin, job.job_post_id, result.error ?? "Publish failed");
    // 'published' also comes back only once. The next occurrence, the first comment and the thumbnail never change it.
    if (state === "published") {
      await afterPublish(admin, job.job_post_id, { deadline: startedAt + AFTER_PUBLISH_DEADLINE_MS });
    }
  };

  try {
    const work = async (job: ClaimedJob | null) => {
      for (; job; job = await claimNext()) await processOne(job);
    };
    await Promise.all([
      work(first),
      ...Array.from({ length: CONCURRENCY - 1 }, async () => await work(await claimNext())),
    ]);

    if (jobRow) {
      await admin.from("scheduler_jobs").update({
        status: "completed",
        completed_at: new Date().toISOString(),
        posts_processed: processed,
        posts_published: published,
        posts_failed: failed,
        metadata: { retrying },
      }).eq("id", jobRow.id);
    }

    console.log(`[scheduler] processed=${processed} published=${published} failed=${failed} retrying=${retrying}`);
    return json({ success: true, postsProcessed: processed, postsPublished: published, postsFailed: failed, retrying });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[scheduler] fatal:", message);
    if (jobRow) {
      await admin.from("scheduler_jobs").update({
        status: "failed",
        completed_at: new Date().toISOString(),
        error_message: message.slice(0, 1000),
      }).eq("id", jobRow.id);
    }
    return json({ success: false, error: "Scheduler run failed" }, 500);
  }
});
