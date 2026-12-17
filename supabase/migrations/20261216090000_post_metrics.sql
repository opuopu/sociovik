/*
  # Post and account metrics

  - post_metrics / account_metrics: the latest counts. NULL = the network did not give the count.
  - post_metrics_daily / account_metrics_daily: one snapshot per UTC day (the last sync of the day).
  - Read: post counts for the post's owner and active members of the post's workspace;
    follower counts for the account's owner. Only the server writes.
  - claim_metric_account / metric_posts_for_account: used by the sync-metrics function.
  - invoke_sync_metrics + pg_cron: hourly call with the secret from Vault, like invoke_scheduler.
    Needs one more Vault entry (cron_secret is already there):
      select vault.create_secret('https://<ref>.supabase.co/functions/v1/sync-metrics', 'sync_metrics_url');

  Idempotent. Existing tables only get one new index.
*/

-- ============================================================
-- TABLES
-- ============================================================
CREATE TABLE IF NOT EXISTS public.post_metrics (
  post_id uuid PRIMARY KEY REFERENCES public.publishing_posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform text NOT NULL,
  likes bigint CHECK (likes >= 0),
  comments bigint CHECK (comments >= 0),
  shares bigint CHECK (shares >= 0),
  views bigint CHECK (views >= 0),
  synced_at timestamptz,               -- last successful read
  attempted_at timestamptz NOT NULL DEFAULT now(),
  sync_error text                      -- short code of the last failed read
);
CREATE INDEX IF NOT EXISTS post_metrics_user_idx ON public.post_metrics (user_id, post_id);

CREATE TABLE IF NOT EXISTS public.post_metrics_daily (
  post_id uuid NOT NULL REFERENCES public.publishing_posts(id) ON DELETE CASCADE,
  day date NOT NULL,
  likes bigint CHECK (likes >= 0),
  comments bigint CHECK (comments >= 0),
  shares bigint CHECK (shares >= 0),
  views bigint CHECK (views >= 0),
  PRIMARY KEY (post_id, day)
);

CREATE TABLE IF NOT EXISTS public.account_metrics (
  account_id uuid PRIMARY KEY REFERENCES public.social_accounts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform text NOT NULL,
  followers bigint CHECK (followers >= 0),
  synced_at timestamptz,
  attempted_at timestamptz NOT NULL DEFAULT now(),
  next_sync_at timestamptz,            -- set while backing off
  rate_limit_hits integer NOT NULL DEFAULT 0,
  sync_error text
);
CREATE INDEX IF NOT EXISTS account_metrics_user_idx ON public.account_metrics (user_id);

CREATE TABLE IF NOT EXISTS public.account_metrics_daily (
  account_id uuid NOT NULL REFERENCES public.social_accounts(id) ON DELETE CASCADE,
  day date NOT NULL,
  followers bigint NOT NULL CHECK (followers >= 0),
  PRIMARY KEY (account_id, day)
);

CREATE INDEX IF NOT EXISTS publishing_posts_account_published_idx
  ON public.publishing_posts (social_account_id, published_at) WHERE status = 'published';

-- ============================================================
-- ACCESS
-- ============================================================
-- publishing_posts shows a user only their own rows, so the membership check runs as definer.
CREATE OR REPLACE FUNCTION public.can_read_post_metrics(p_post_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM publishing_posts p
    WHERE p.id = p_post_id AND (
      p.user_id = auth.uid()
      OR EXISTS (SELECT 1 FROM workspaces w WHERE w.id = p.workspace_id AND w.owner_id = auth.uid())
      OR EXISTS (SELECT 1 FROM workspace_members m
                 WHERE m.workspace_id = p.workspace_id AND m.user_id = auth.uid() AND m.status = 'active')
    )
  );
$$;
REVOKE ALL ON FUNCTION public.can_read_post_metrics(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_read_post_metrics(uuid) TO authenticated, service_role;

ALTER TABLE public.post_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_metrics_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_metrics_daily ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.post_metrics, public.post_metrics_daily, public.account_metrics, public.account_metrics_daily
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.post_metrics, public.post_metrics_daily, public.account_metrics, public.account_metrics_daily
  TO authenticated;
GRANT ALL ON public.post_metrics, public.post_metrics_daily, public.account_metrics, public.account_metrics_daily
  TO service_role;

DROP POLICY IF EXISTS post_metrics_select ON public.post_metrics;
CREATE POLICY post_metrics_select ON public.post_metrics FOR SELECT TO authenticated
  USING (public.can_read_post_metrics(post_id));
DROP POLICY IF EXISTS post_metrics_daily_select ON public.post_metrics_daily;
CREATE POLICY post_metrics_daily_select ON public.post_metrics_daily FOR SELECT TO authenticated
  USING (public.can_read_post_metrics(post_id));
DROP POLICY IF EXISTS account_metrics_select ON public.account_metrics;
CREATE POLICY account_metrics_select ON public.account_metrics FOR SELECT TO authenticated
  USING (user_id = auth.uid());
DROP POLICY IF EXISTS account_metrics_daily_select ON public.account_metrics_daily;
CREATE POLICY account_metrics_daily_select ON public.account_metrics_daily FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.account_metrics a
                 WHERE a.account_id = account_metrics_daily.account_id AND a.user_id = auth.uid()));

-- ============================================================
-- CLAIM: the connected account that has waited longest. The 50 minute rule stops
-- a second run from reading the same account again in the same hour.
-- ============================================================
CREATE OR REPLACE FUNCTION public.claim_metric_account(p_platforms text[])
RETURNS TABLE (account_id uuid, rate_limit_hits integer)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH due AS (
    SELECT a.id, a.user_id, a.platform
    FROM social_accounts a
    LEFT JOIN account_metrics m ON m.account_id = a.id
    WHERE a.platform = ANY (p_platforms)
      AND a.platform IN ('facebook', 'instagram', 'youtube')
      AND a.is_active AND a.connection_status = 'connected'
      AND (m.account_id IS NULL OR (
            m.attempted_at < now() - interval '50 minutes'
            AND (m.next_sync_at IS NULL OR m.next_sync_at <= now())))
    ORDER BY m.attempted_at ASC NULLS FIRST, a.id
    LIMIT 1
    FOR UPDATE OF a SKIP LOCKED
  )
  INSERT INTO account_metrics AS am (account_id, user_id, platform, attempted_at)
  SELECT due.id, due.user_id, due.platform, now() FROM due
  ON CONFLICT ON CONSTRAINT account_metrics_pkey DO UPDATE
    SET attempted_at = now(), user_id = EXCLUDED.user_id, platform = EXCLUDED.platform
    WHERE am.attempted_at < now() - interval '50 minutes'
  RETURNING am.account_id, am.rate_limit_hits;
$$;

-- Users can edit their own posts, so a post counts only when it and the account have the same
-- owner and network. Without this an account could be read through somebody else's post.
CREATE OR REPLACE FUNCTION public.metric_posts_for_account(p_account_id uuid, p_limit integer DEFAULT 50)
RETURNS TABLE (post_id uuid, external_id text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.id, p.external_post_id
  FROM publishing_posts p
  JOIN social_accounts a ON a.id = p.social_account_id AND a.user_id = p.user_id AND a.platform = p.platform
  LEFT JOIN post_metrics m ON m.post_id = p.id
  WHERE a.id = p_account_id
    AND p.status = 'published'
    AND p.published_at >= now() - interval '30 days'
    AND coalesce(p.external_post_id, '') <> ''
  ORDER BY m.attempted_at ASC NULLS FIRST, p.published_at DESC
  LIMIT greatest(1, least(coalesce(p_limit, 50), 50));
$$;

-- ============================================================
-- CRON
-- ============================================================
CREATE OR REPLACE FUNCTION public.invoke_sync_metrics()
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
    SELECT 1 FROM social_accounts
    WHERE platform IN ('facebook', 'instagram', 'youtube') AND is_active AND connection_status = 'connected'
  ) THEN
    RETURN NULL;
  END IF;

  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'sync_metrics_url' LIMIT 1;
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;

  IF v_url IS NULL OR v_secret IS NULL OR v_url = '' OR v_secret = '' THEN
    RAISE WARNING 'invoke_sync_metrics: Vault secrets sync_metrics_url and cron_secret must be set';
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

REVOKE ALL ON FUNCTION public.claim_metric_account(text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.metric_posts_for_account(uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.invoke_sync_metrics() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_metric_account(text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.metric_posts_for_account(uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.invoke_sync_metrics() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'sociovik-sync-metrics') THEN
    PERFORM cron.unschedule('sociovik-sync-metrics');
  END IF;
  PERFORM cron.schedule('sociovik-sync-metrics', '37 * * * *', 'SELECT public.invoke_sync_metrics();');
END $$;
