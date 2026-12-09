/*
  # M1 publishing pipeline (ADR-001, ADR-002 sections 4-6)

  - publishing_posts is the single source of truth; publishing_queue is backend-only.
  - Trigger sync_publishing_queue keeps one active (pending/processing) queue row per post.
  - claim_publishing_jobs: atomic claim with FOR UPDATE SKIP LOCKED.
  - finish_publishing_job: records success / retry (backoff chosen by the caller) / final failure.
  - begin_publish_now: atomic claim for Publish Now (social-publish).
  - invoke_scheduler + pg_cron: calls the scheduler function every minute with the
    secret from Vault (cron_secret, scheduler_url). No secret values are stored here.
  - Lock-down of SECURITY DEFINER functions (REVOKE from public/anon/authenticated,
    GRANT to service_role, SET search_path).

  Idempotent: safe to run more than once. No tables are dropped.
  Status values are the existing check constraints (20260601172312):
    publishing_posts.status: draft, scheduled, queued (legacy, treated as scheduled),
                             publishing, published, failed, cancelled
    publishing_queue.status: pending, processing, done, failed
*/

-- ============================================================
-- EXTENSIONS
-- ============================================================
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

-- ============================================================
-- POSTS: workspace scoping (used by compose, queue and calendar screens)
-- ============================================================
ALTER TABLE publishing_posts
  ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES workspaces(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS publishing_posts_workspace_sched_idx
  ON publishing_posts (workspace_id, scheduled_at);

-- ============================================================
-- QUEUE: one active row per post
-- ============================================================
-- Remove duplicate active rows (keep the newest) so the unique index can be built.
DELETE FROM publishing_queue q
USING publishing_queue q2
WHERE q.post_id = q2.post_id
  AND q.status IN ('pending', 'processing')
  AND q2.status IN ('pending', 'processing')
  AND (q.created_at, q.id) < (q2.created_at, q2.id);

CREATE UNIQUE INDEX IF NOT EXISTS publishing_queue_one_active_per_post
  ON publishing_queue (post_id)
  WHERE status IN ('pending', 'processing');

CREATE INDEX IF NOT EXISTS publishing_queue_post_id_idx ON publishing_queue (post_id);

-- The frontend never writes publishing_queue (ADR-001 section 2). Users keep read access.
DROP POLICY IF EXISTS "Users can insert own queue" ON publishing_queue;
DROP POLICY IF EXISTS "Users can update own queue" ON publishing_queue;

-- ============================================================
-- TRIGGER: publishing_posts -> publishing_queue
-- Backend RPCs set sociovik.queue_sync_off = 'on' (transaction-local) to skip it.
-- ============================================================
CREATE OR REPLACE FUNCTION public.sync_publishing_queue()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF coalesce(current_setting('sociovik.queue_sync_off', true), '') = 'on' THEN
    RETURN NEW;
  END IF;

  IF NEW.status IN ('scheduled', 'queued') THEN
    IF TG_OP = 'INSERT'
       OR OLD.status IS DISTINCT FROM NEW.status
       OR OLD.scheduled_at IS DISTINCT FROM NEW.scheduled_at
       OR OLD.social_account_id IS DISTINCT FROM NEW.social_account_id
       OR OLD.platform IS DISTINCT FROM NEW.platform THEN
      INSERT INTO publishing_queue
        (post_id, user_id, social_account_id, platform, process_after, status, attempts, error_message)
      VALUES
        (NEW.id, NEW.user_id, NEW.social_account_id, NEW.platform,
         coalesce(NEW.scheduled_at, now()), 'pending', 0, '')
      ON CONFLICT (post_id) WHERE status IN ('pending', 'processing')
      DO UPDATE SET
        process_after     = EXCLUDED.process_after,
        social_account_id = EXCLUDED.social_account_id,
        platform          = EXCLUDED.platform,
        attempts          = 0,
        error_message     = '',
        next_retry_at     = NULL
      WHERE publishing_queue.status = 'pending';
    END IF;
  ELSE
    -- draft, cancelled, or any other non-scheduled state: drop the pending row.
    DELETE FROM publishing_queue WHERE post_id = NEW.id AND status = 'pending';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sync_publishing_queue_trg ON publishing_posts;
CREATE TRIGGER sync_publishing_queue_trg
  AFTER INSERT OR UPDATE OF status, scheduled_at, social_account_id, platform
  ON publishing_posts
  FOR EACH ROW EXECUTE FUNCTION public.sync_publishing_queue();

-- ============================================================
-- CLAIM: due pending rows, plus 'processing' rows whose run died (stale lease)
-- ============================================================
CREATE OR REPLACE FUNCTION public.claim_publishing_jobs(
  p_limit integer DEFAULT 10,
  p_stale_after interval DEFAULT interval '10 minutes'
)
RETURNS TABLE (job_id uuid, job_post_id uuid, job_attempts integer, job_max_attempts integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM set_config('sociovik.queue_sync_off', 'on', true);

  RETURN QUERY
  WITH due AS (
    SELECT q.id
    FROM publishing_queue q
    JOIN publishing_posts p ON p.id = q.post_id
    WHERE (
            (q.status = 'pending' AND q.process_after <= now())
         OR (q.status = 'processing' AND q.updated_at < now() - p_stale_after)
          )
      AND p.status IN ('scheduled', 'queued', 'publishing')
    ORDER BY q.priority DESC, q.process_after ASC
    LIMIT greatest(1, least(coalesce(p_limit, 10), 50))
    FOR UPDATE OF q SKIP LOCKED
  ),
  claimed AS (
    UPDATE publishing_queue q
    SET status = 'processing',
        attempts = coalesce(q.attempts, 0) + 1
    FROM due
    WHERE q.id = due.id
    RETURNING q.id, q.post_id, q.attempts, coalesce(q.max_attempts, 3) AS max_attempts
  ),
  marked AS (
    UPDATE publishing_posts p
    SET status = 'publishing'
    FROM claimed
    WHERE p.id = claimed.post_id
    RETURNING p.id
  )
  SELECT c.id, c.post_id, c.attempts, c.max_attempts FROM claimed c;
END;
$$;

-- ============================================================
-- FINISH: record one attempt. p_retry_at NULL + not ok = final failure.
-- Returns the new post status, or NULL if the row was not 'processing'.
-- ============================================================
CREATE OR REPLACE FUNCTION public.finish_publishing_job(
  p_queue_id uuid,
  p_ok boolean,
  p_external_id text DEFAULT '',
  p_permalink text DEFAULT '',
  p_response jsonb DEFAULT '{}'::jsonb,
  p_error text DEFAULT '',
  p_retry_at timestamptz DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_post_id uuid;
  v_attempts integer;
  v_error text := left(coalesce(p_error, ''), 2000);
BEGIN
  PERFORM set_config('sociovik.queue_sync_off', 'on', true);

  SELECT q.post_id, q.attempts INTO v_post_id, v_attempts
  FROM publishing_queue q
  WHERE q.id = p_queue_id AND q.status = 'processing'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF p_ok THEN
    UPDATE publishing_queue SET status = 'done', error_message = '', next_retry_at = NULL
    WHERE id = p_queue_id;
    UPDATE publishing_posts SET
      status = 'published',
      published_at = now(),
      external_post_id = coalesce(p_external_id, ''),
      external_permalink = coalesce(p_permalink, ''),
      platform_response = coalesce(p_response, '{}'::jsonb),
      error_message = ''
    WHERE id = v_post_id;
    RETURN 'published';
  ELSIF p_retry_at IS NOT NULL THEN
    UPDATE publishing_queue SET
      status = 'pending',
      process_after = p_retry_at,
      next_retry_at = p_retry_at,
      error_message = v_error
    WHERE id = p_queue_id;
    UPDATE publishing_posts SET
      status = 'scheduled',
      error_message = v_error,
      retry_count = v_attempts,
      last_retry_at = now()
    WHERE id = v_post_id;
    RETURN 'scheduled';
  ELSE
    UPDATE publishing_queue SET status = 'failed', error_message = v_error, next_retry_at = NULL
    WHERE id = p_queue_id;
    UPDATE publishing_posts SET
      status = 'failed',
      error_message = v_error,
      retry_count = v_attempts,
      last_retry_at = now()
    WHERE id = v_post_id;
    RETURN 'failed';
  END IF;
END;
$$;

-- ============================================================
-- PUBLISH NOW: atomic claim (blocks double publish). A claim older than
-- 10 minutes is treated as dead and can be taken again.
-- ============================================================
CREATE OR REPLACE FUNCTION public.begin_publish_now(p_post_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  UPDATE publishing_posts p
  SET status = 'publishing',
      metadata = coalesce(p.metadata, '{}'::jsonb) || jsonb_build_object('publish_now_at', now())
  WHERE p.id = p_post_id
    AND p.user_id = p_user_id
    AND p.status IN ('draft', 'publishing')
    AND NOT EXISTS (
      SELECT 1 FROM publishing_queue q
      WHERE q.post_id = p.id AND q.status = 'processing'
    )
    AND (
      NOT (coalesce(p.metadata, '{}'::jsonb) ? 'publish_now_at')
      OR (p.metadata->>'publish_now_at')::timestamptz < now() - interval '10 minutes'
    )
  RETURNING p.id INTO v_id;

  RETURN v_id IS NOT NULL;
END;
$$;

-- ============================================================
-- CRON: pg_net call to the scheduler function. Secrets come from Vault:
--   select vault.create_secret('<random>', 'cron_secret');
--   select vault.create_secret('https://<ref>.supabase.co/functions/v1/scheduler', 'scheduler_url');
-- Skips the HTTP call when nothing is due.
-- ============================================================
CREATE OR REPLACE FUNCTION public.invoke_scheduler()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text;
  v_secret text;
  v_request_id bigint;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM publishing_queue
    WHERE (status = 'pending' AND process_after <= now())
       OR (status = 'processing' AND updated_at < now() - interval '10 minutes')
  ) THEN
    RETURN NULL;
  END IF;

  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'scheduler_url' LIMIT 1;
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;

  IF v_url IS NULL OR v_secret IS NULL OR v_url = '' OR v_secret = '' THEN
    RAISE WARNING 'invoke_scheduler: Vault secrets scheduler_url and cron_secret must be set';
    RETURN NULL;
  END IF;

  SELECT net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    timeout_milliseconds := 300000
  ) INTO v_request_id;

  RETURN v_request_id;
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'sociovik-scheduler') THEN
    PERFORM cron.unschedule('sociovik-scheduler');
  END IF;
  PERFORM cron.schedule('sociovik-scheduler', '* * * * *', 'SELECT public.invoke_scheduler();');

  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'sociovik-cleanup') THEN
    PERFORM cron.unschedule('sociovik-cleanup');
  END IF;
  PERFORM cron.schedule(
    'sociovik-cleanup',
    '17 * * * *',
    'SELECT public.cleanup_old_queue_entries(); SELECT public.cleanup_expired_oauth_states();'
  );
END $$;

-- ============================================================
-- LOCK-DOWN: SECURITY DEFINER functions are service_role only
-- ============================================================
ALTER FUNCTION public.get_due_scheduled_posts() SET search_path = public;
ALTER FUNCTION public.cleanup_old_queue_entries() SET search_path = public;
ALTER FUNCTION public.cleanup_expired_oauth_states() SET search_path = public;

REVOKE EXECUTE ON FUNCTION public.get_due_scheduled_posts() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.cleanup_old_queue_entries() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.cleanup_expired_oauth_states() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_publishing_queue() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.claim_publishing_jobs(integer, interval) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.finish_publishing_job(uuid, boolean, text, text, jsonb, text, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.begin_publish_now(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.invoke_scheduler() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.get_due_scheduled_posts() TO service_role;
GRANT EXECUTE ON FUNCTION public.cleanup_old_queue_entries() TO service_role;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_oauth_states() TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_publishing_jobs(integer, interval) TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_publishing_job(uuid, boolean, text, text, jsonb, text, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.begin_publish_now(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.invoke_scheduler() TO service_role;
