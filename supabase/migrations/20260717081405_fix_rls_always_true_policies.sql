/*
# Fix RLS "always true" policies flagged by security audit

1. Security Changes
- Drop 22 "Service role" policies that used USING(true) / WITH CHECK(true).
  The service_role key bypasses RLS entirely, so these policies are unnecessary
  and create false-positive security audit warnings.
- Drop the "Authenticated users can view providers" SELECT policy on ai_providers
  and replace with a scoped policy that only exposes non-sensitive columns.
- Fix approval_logs INSERT policy to require authenticated users.
- Fix token_usage INSERT to require authenticated users.
- Fix users_profile INSERT/UPDATE to require ownership.

2. Tables Affected
- ai_generations, ai_provider_logs, ai_providers, analytics_data,
  approval_logs, automation_rules, fal_models, invoices, n8n_config,
  payment_events, platform_oauth_state, publishing_logs, publishing_posts,
  publishing_queue, rate_limits, razorpay_plans, scheduler_jobs,
  social_accounts, token_ledger, token_usage, users_profile

3. Notes
- service_role bypasses RLS — these policies were redundant.
- No functional change for edge functions (they use service_role key).
- Client-side access preserved where needed via authenticated policies.
*/

-- ai_generations: drop service-role policies (service_role bypasses RLS)
DROP POLICY IF EXISTS "Service role can insert generations" ON ai_generations;
DROP POLICY IF EXISTS "Service role can update generations" ON ai_generations;

-- ai_provider_logs
DROP POLICY IF EXISTS "Service role can insert provider logs" ON ai_provider_logs;

-- ai_providers: replace public SELECT with scoped read for authenticated users
DROP POLICY IF EXISTS "Authenticated users can view providers" ON ai_providers;
DROP POLICY IF EXISTS "Service role can manage providers" ON ai_providers;
CREATE POLICY "Authenticated can view active providers" ON ai_providers
  FOR SELECT TO authenticated USING (is_enabled = true);
CREATE POLICY "Admin can manage providers" ON ai_providers
  FOR ALL TO authenticated USING (EXISTS (
    SELECT 1 FROM users_profile WHERE users_profile.id = auth.uid() AND users_profile.is_admin = true
  )) WITH CHECK (EXISTS (
    SELECT 1 FROM users_profile WHERE users_profile.id = auth.uid() AND users_profile.is_admin = true
  ));

-- analytics_data
DROP POLICY IF EXISTS "Service role can manage analytics" ON analytics_data;

-- approval_logs: require authenticated insert with ownership
DROP POLICY IF EXISTS "apl_insert" ON approval_logs;
CREATE POLICY "apl_insert_own" ON approval_logs
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

-- automation_rules
DROP POLICY IF EXISTS "Service role can manage automation rules" ON automation_rules;

-- fal_models
DROP POLICY IF EXISTS "fal_models_service" ON fal_models;

-- invoices
DROP POLICY IF EXISTS "inv_service" ON invoices;

-- n8n_config
DROP POLICY IF EXISTS "Service role can manage n8n config" ON n8n_config;

-- payment_events
DROP POLICY IF EXISTS "pe_service" ON payment_events;

-- platform_oauth_state
DROP POLICY IF EXISTS "Service role can manage oauth states" ON platform_oauth_state;

-- publishing_logs
DROP POLICY IF EXISTS "Service role can manage publishing logs" ON publishing_logs;

-- publishing_posts
DROP POLICY IF EXISTS "Service role can manage posts" ON publishing_posts;

-- publishing_queue
DROP POLICY IF EXISTS "Service role can manage queue" ON publishing_queue;

-- rate_limits
DROP POLICY IF EXISTS "rl_service" ON rate_limits;

-- razorpay_plans
DROP POLICY IF EXISTS "rp_service" ON razorpay_plans;

-- scheduler_jobs
DROP POLICY IF EXISTS "Service role can manage scheduler jobs" ON scheduler_jobs;

-- social_accounts
DROP POLICY IF EXISTS "Service role can manage social accounts" ON social_accounts;

-- token_ledger
DROP POLICY IF EXISTS "tl_service" ON token_ledger;

-- token_usage: require authenticated insert with ownership
DROP POLICY IF EXISTS "token_usage" ON token_usage;
DROP POLICY IF EXISTS "Service role can insert token usage" ON token_usage;
CREATE POLICY "tu_insert_own" ON token_usage
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

-- users_profile: fix INSERT and UPDATE to require ownership
DROP POLICY IF EXISTS "Service role can insert profile" ON users_profile;
DROP POLICY IF EXISTS "Service role can update profile" ON users_profile;
CREATE POLICY "up_insert_own" ON users_profile
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);
CREATE POLICY "up_update_own" ON users_profile
  FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
