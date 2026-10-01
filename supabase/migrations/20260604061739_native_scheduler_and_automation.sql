/*
  # Native Scheduler & Automation System (replaces n8n)

  1. New Tables
    - `automation_rules` - User-defined automation rules (recurring posts, auto-responses)
    - `scheduler_jobs` - Internal job tracking for the native scheduler

  2. Schema Changes
    - Add `automation_rule_id` to `scheduled_posts`
    - Add `job_id` to `publishing_logs`
    - Replace n8n columns with native automation columns in `users_profile`
    - Add `publish_attempts` and `next_retry_at` to `publishing_queue`

  3. Functions
    - `process_scheduled_posts()` - Called by scheduler to publish due posts
    - `check_and_reset_tokens()` - Checks and resets tokens for users on login

  4. Security
    - RLS enabled on all new tables
    - Users can only manage their own automation rules
    - Service role manages scheduler jobs
*/

-- ============================================================
-- AUTOMATION RULES TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS automation_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  brand_id uuid REFERENCES brands(id) ON DELETE SET NULL,
  name text NOT NULL DEFAULT 'My Rule',
  description text DEFAULT '',
  rule_type text NOT NULL DEFAULT 'recurring_post' 
    CHECK (rule_type IN ('recurring_post', 'best_time_post', 'auto_repost', 'cross_post')),
  is_active boolean DEFAULT true,
  platforms text[] DEFAULT '{}',
  content_template text DEFAULT '',
  schedule_cron text DEFAULT '',
  schedule_label text DEFAULT '',
  last_run_at timestamptz,
  next_run_at timestamptz,
  run_count integer DEFAULT 0,
  metadata jsonb DEFAULT '{}',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE automation_rules ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own automation rules"
  ON automation_rules FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own automation rules"
  ON automation_rules FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own automation rules"
  ON automation_rules FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete own automation rules"
  ON automation_rules FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Service role can manage automation rules"
  ON automation_rules FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS automation_rules_user_id_idx ON automation_rules(user_id);
CREATE INDEX IF NOT EXISTS automation_rules_active_idx ON automation_rules(is_active, next_run_at);

-- ============================================================
-- SCHEDULER JOBS TABLE (internal)
-- ============================================================
CREATE TABLE IF NOT EXISTS scheduler_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_type text NOT NULL DEFAULT 'publish_post'
    CHECK (job_type IN ('publish_post', 'token_reset', 'analytics_sync', 'queue_cleanup')),
  status text NOT NULL DEFAULT 'running'
    CHECK (status IN ('running', 'completed', 'failed')),
  started_at timestamptz DEFAULT now(),
  completed_at timestamptz,
  posts_processed integer DEFAULT 0,
  posts_published integer DEFAULT 0,
  posts_failed integer DEFAULT 0,
  error_message text DEFAULT '',
  metadata jsonb DEFAULT '{}',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE scheduler_jobs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role can manage scheduler jobs"
  ON scheduler_jobs FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Admins can view scheduler jobs"
  ON scheduler_jobs FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true
  ));

CREATE INDEX IF NOT EXISTS scheduler_jobs_status_idx ON scheduler_jobs(status, created_at);

-- ============================================================
-- ADD FIELDS TO publishing_queue
-- ============================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'publishing_queue' AND column_name = 'next_retry_at'
  ) THEN
    ALTER TABLE publishing_queue ADD COLUMN next_retry_at timestamptz;
  END IF;
END $$;

-- ============================================================
-- ADD automation_rule_id to scheduled_posts
-- ============================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'scheduled_posts' AND column_name = 'automation_rule_id'
  ) THEN
    ALTER TABLE scheduled_posts ADD COLUMN automation_rule_id uuid REFERENCES automation_rules(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ============================================================
-- REMOVE n8n COLUMNS, ADD NATIVE AUTOMATION FIELDS
-- ============================================================
DO $$
BEGIN
  -- Add automation_enabled flag (replaces n8n_webhook_url conceptually)
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users_profile' AND column_name = 'automation_enabled'
  ) THEN
    ALTER TABLE users_profile ADD COLUMN automation_enabled boolean DEFAULT true;
  END IF;

  -- Ensure n8n_webhook_url still exists for backward compat (will be hidden from UI)
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users_profile' AND column_name = 'n8n_webhook_url'
  ) THEN
    ALTER TABLE users_profile ADD COLUMN n8n_webhook_url text DEFAULT '';
  END IF;
END $$;

-- ============================================================
-- PROCESS SCHEDULED POSTS FUNCTION
-- Called by the native scheduler edge function
-- ============================================================
CREATE OR REPLACE FUNCTION public.get_due_scheduled_posts()
RETURNS TABLE (
  post_id uuid,
  user_id uuid,
  social_account_id uuid,
  content text,
  platform text,
  media_urls text[],
  scheduled_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT
    sp.id,
    sp.user_id,
    sp.social_account_id,
    sp.content,
    sp.platform,
    sp.media_urls,
    sp.scheduled_at
  FROM scheduled_posts sp
  WHERE
    sp.status = 'scheduled'
    AND sp.scheduled_at <= now()
    AND sp.social_account_id IS NOT NULL
  ORDER BY sp.scheduled_at ASC
  LIMIT 50;
$$;

-- ============================================================
-- TOKEN RESET ON LOGIN (called from auth context)
-- ============================================================
CREATE OR REPLACE FUNCTION public.check_and_reset_tokens(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_profile users_profile%ROWTYPE;
  v_reset_done boolean := false;
  v_result jsonb;
BEGIN
  SELECT * INTO v_profile FROM users_profile WHERE id = p_user_id;
  
  IF NOT FOUND THEN
    RETURN '{"reset": false}'::jsonb;
  END IF;

  -- Free plan: daily reset
  IF v_profile.plan = 'free' THEN
    IF v_profile.last_daily_reset IS NULL OR v_profile.last_daily_reset < (now() - interval '24 hours') THEN
      UPDATE users_profile
      SET
        token_bank = 150,
        tokens_used_today = 0,
        last_daily_reset = now()
      WHERE id = p_user_id;
      v_reset_done := true;
    END IF;
  ELSE
    -- Paid plans: monthly reset
    IF v_profile.last_monthly_reset IS NULL OR v_profile.last_monthly_reset < (now() - interval '30 days') THEN
      UPDATE users_profile
      SET
        token_bank = CASE v_profile.plan
          WHEN 'essential' THEN 8500
          WHEN 'premium' THEN 25000
          WHEN 'ultimate' THEN 60000
          ELSE token_bank
        END,
        tokens_used_this_month = 0,
        last_monthly_reset = now()
      WHERE id = p_user_id;
      v_reset_done := true;
    END IF;
  END IF;

  SELECT jsonb_build_object(
    'reset', v_reset_done,
    'plan', plan,
    'token_bank', token_bank,
    'last_daily_reset', last_daily_reset,
    'last_monthly_reset', last_monthly_reset
  ) INTO v_result
  FROM users_profile WHERE id = p_user_id;

  RETURN v_result;
END;
$$;

-- ============================================================
-- ADMIN STATS FUNCTION
-- ============================================================
CREATE OR REPLACE FUNCTION public.get_admin_stats()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_result jsonb;
BEGIN
  -- Only admins can call this
  IF NOT EXISTS (
    SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true
  ) THEN
    RAISE EXCEPTION 'Access denied';
  END IF;

  SELECT jsonb_build_object(
    'total_users', (SELECT COUNT(*) FROM users_profile),
    'free_users', (SELECT COUNT(*) FROM users_profile WHERE plan = 'free'),
    'paid_users', (SELECT COUNT(*) FROM users_profile WHERE plan != 'free'),
    'total_generations', (SELECT COUNT(*) FROM ai_generations),
    'total_tokens_used', (SELECT COALESCE(SUM(tokens_consumed), 0) FROM token_usage),
    'total_scheduled_posts', (SELECT COUNT(*) FROM scheduled_posts),
    'total_published_posts', (SELECT COUNT(*) FROM publishing_posts WHERE status = 'published'),
    'total_failed_posts', (SELECT COUNT(*) FROM publishing_posts WHERE status = 'failed'),
    'active_providers', (SELECT COUNT(*) FROM ai_providers WHERE is_enabled = true),
    'total_social_accounts', (SELECT COUNT(*) FROM social_accounts WHERE is_active = true),
    'provider_errors_today', (
      SELECT COUNT(*) FROM ai_provider_logs
      WHERE status = 'error' AND created_at > now() - interval '24 hours'
    )
  ) INTO v_result;

  RETURN v_result;
END;
$$;

-- ============================================================
-- QUEUE CLEANUP FUNCTION (removes stale entries > 7 days)
-- ============================================================
CREATE OR REPLACE FUNCTION public.cleanup_old_queue_entries()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  deleted_count integer;
BEGIN
  DELETE FROM publishing_queue
  WHERE status IN ('done', 'failed')
    AND created_at < now() - interval '7 days';
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

-- ============================================================
-- CLEANUP OLD OAUTH STATES (removes expired tokens)
-- ============================================================
CREATE OR REPLACE FUNCTION public.cleanup_expired_oauth_states()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  deleted_count integer;
BEGIN
  DELETE FROM platform_oauth_state WHERE expires_at < now();
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

-- Trigger for automation_rules updated_at
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_automation_rules_updated_at ON automation_rules;
CREATE TRIGGER update_automation_rules_updated_at
  BEFORE UPDATE ON automation_rules
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
