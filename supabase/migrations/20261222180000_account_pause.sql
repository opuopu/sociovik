/*
  Pause and play posting per social account (ADR-015, task T-435).

  - social_accounts.posting_paused / paused_at / paused_by.
  - set_account_paused: the only way members change it. Needs the 'manage' right
    (the person who connected the account, or an owner/admin of its workspace).
    Shared accounts cannot be edited directly (guard_social_account), so this is a function.
  - account_pause_info: pause state and the number of overdue scheduled posts for the accounts
    the caller may view. Used for the badge and the Play confirmation.
  - claim_publishing_jobs: posts of a paused account are not claimed. They stay 'scheduled'
    (not failed) and go out at the first run after Play, because process_after is already due.
  - release_paused_job: a post claimed just before the pause is put back without using an attempt.
  Not applied by this task.
*/

ALTER TABLE public.social_accounts
  ADD COLUMN IF NOT EXISTS posting_paused boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS paused_at timestamptz,
  ADD COLUMN IF NOT EXISTS paused_by uuid;

-- ============================================================
-- Members change the flag only through this function
-- ============================================================
CREATE OR REPLACE FUNCTION public.set_account_paused(p_account_id uuid, p_paused boolean)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR p_account_id IS NULL OR p_paused IS NULL
     OR NOT public.can_use_account(v_uid, p_account_id, 'manage') THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  UPDATE social_accounts a
  SET posting_paused = p_paused,
      paused_at = CASE WHEN p_paused THEN now() ELSE NULL END,
      paused_by = CASE WHEN p_paused THEN v_uid ELSE NULL END
  WHERE a.id = p_account_id;
  RETURN p_paused;
END;
$$;

-- ============================================================
-- Pause state of the accounts the caller may see
-- ============================================================
CREATE OR REPLACE FUNCTION public.account_pause_info(p_account_ids uuid[])
RETURNS TABLE (account_id uuid, posting_paused boolean, paused_at timestamptz, overdue_count bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT a.id, a.posting_paused, a.paused_at,
         (SELECT count(*) FROM publishing_posts p
          WHERE p.social_account_id = a.id AND p.status = 'scheduled' AND p.scheduled_at <= now())
  FROM social_accounts a
  WHERE auth.uid() IS NOT NULL
    AND a.id = ANY (p_account_ids[1:1000])
    AND public.can_use_account(auth.uid(), a.id, 'view');
$$;

-- ============================================================
-- Claim: skip paused accounts (same body as 20261209120000, one extra condition)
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
      AND NOT EXISTS (
        SELECT 1 FROM social_accounts a WHERE a.id = p.social_account_id AND a.posting_paused
      )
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
-- A job claimed just before the pause goes back, nothing was sent
-- ============================================================
CREATE OR REPLACE FUNCTION public.release_paused_job(p_queue_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_post uuid;
BEGIN
  PERFORM set_config('sociovik.queue_sync_off', 'on', true);
  UPDATE publishing_queue q
  SET status = 'pending', attempts = greatest(coalesce(q.attempts, 1) - 1, 0), final_call_at = NULL
  WHERE q.id = p_queue_id AND q.status = 'processing' AND q.final_call_at IS NULL
  RETURNING q.post_id INTO v_post;
  IF v_post IS NULL THEN RETURN false; END IF;
  UPDATE publishing_posts SET status = 'scheduled' WHERE id = v_post AND status = 'publishing';
  RETURN true;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_account_paused(uuid, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.account_pause_info(uuid[]) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.release_paused_job(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.claim_publishing_jobs(integer, interval) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_account_paused(uuid, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.account_pause_info(uuid[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.release_paused_job(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_publishing_jobs(integer, interval) TO service_role;
