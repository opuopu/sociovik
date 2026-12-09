// Scheduler (ADR-001 section 6, ADR-002 section 4).
// Called every minute by pg_cron + pg_net (public.invoke_scheduler) with the
// header x-cron-secret. Deployed with verify_jwt = false.
//
// Claims due publishing_queue rows atomically (claim_publishing_jobs, FOR UPDATE
// SKIP LOCKED), publishes each with the shared publisher and records the result
// through finish_publishing_job. AI credit resets are not run here (not M1).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { constantTimeEqual, decideAfterAttempt, publishPost, type PublishResult } from "../_shared/publisher.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";

const BATCH_SIZE = 10;
const CONCURRENCY = 3;

interface ClaimedJob {
  job_id: string;
  job_post_id: string;
  job_attempts: number;
  job_max_attempts: number;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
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

  const { data: claimed, error: claimErr } = await admin.rpc("claim_publishing_jobs", { p_limit: BATCH_SIZE });
  if (claimErr) {
    console.error("[scheduler] claim failed:", claimErr.message);
    return json({ success: false, error: "claim failed" }, 500);
  }
  const jobs = (claimed ?? []) as ClaimedJob[];
  if (jobs.length === 0) return json({ success: true, postsProcessed: 0 });

  const { data: jobRow } = await admin
    .from("scheduler_jobs")
    .insert({ job_type: "publish_post", status: "running" })
    .select("id")
    .single();

  let published = 0;
  let failed = 0;
  let retrying = 0;

  const processOne = async (job: ClaimedJob) => {
    let result: PublishResult;
    if (job.job_attempts > job.job_max_attempts) {
      // A stale 'processing' row was reclaimed after its last allowed attempt.
      result = { ok: false, error: "Publishing timed out. Use Retry to try again.", retryable: false };
    } else {
      try {
        result = await publishPost(admin, job.job_post_id);
      } catch (e) {
        result = { ok: false, error: e instanceof Error ? e.message : "Unexpected error", retryable: true };
      }
    }

    const outcome = decideAfterAttempt({
      ok: result.ok,
      retryable: result.retryable,
      attempts: job.job_attempts,
      maxAttempts: job.job_max_attempts,
    });

    const { error } = await admin.rpc("finish_publishing_job", {
      p_queue_id: job.job_id,
      p_ok: result.ok,
      p_external_id: result.externalId ?? "",
      p_permalink: result.permalink ?? "",
      p_response: result.ok ? { externalId: result.externalId ?? "", permalink: result.permalink ?? "" } : {},
      p_error: result.ok ? "" : (result.error ?? "Publish failed"),
      p_retry_at: outcome.retryAt ? outcome.retryAt.toISOString() : null,
    });
    if (error) console.error("[scheduler] finish failed for queue row", job.job_id, error.message);

    if (outcome.postStatus === "published") published++;
    else if (outcome.postStatus === "failed") failed++;
    else retrying++;
  };

  try {
    const pending = [...jobs];
    const workers = Array.from({ length: Math.min(CONCURRENCY, pending.length) }, async () => {
      while (pending.length) {
        const job = pending.shift()!;
        await processOne(job);
      }
    });
    await Promise.all(workers);

    if (jobRow) {
      await admin.from("scheduler_jobs").update({
        status: "completed",
        completed_at: new Date().toISOString(),
        posts_processed: jobs.length,
        posts_published: published,
        posts_failed: failed,
        metadata: { retrying },
      }).eq("id", jobRow.id);
    }

    console.log(`[scheduler] processed=${jobs.length} published=${published} failed=${failed} retrying=${retrying}`);
    return json({ success: true, postsProcessed: jobs.length, postsPublished: published, postsFailed: failed, retrying });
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
