/*
  # New pricing: plan limits, 14-day trial, lock after the trial, GST added on top (ADR-014)

  - plan_limits: one row per paid plan with the limits and pre-GST prices from the
    client's comparison table. NULL in a limit column means unlimited.
    Internal keys stay: essential = Essential, premium = Professional, ultimate = Agency.
    Enterprise is sold by the sales team and has no row.
  - users_profile.trial_ends_at / trial_plan: every new user gets a 14-day trial, no card.
    Existing users on the free plan get a 14-day trial from the moment this runs.
  - own_plan_state / plan_access_state / my_plan_access: paid, trial, member or locked.
    A locked user cannot publish (post_publish_refusal) or spend AI credits
    (deduct_tokens_atomic answers 'plan_required').
  - AI credits follow the new monthly amounts and the bank cap. Yearly subscribers get
    their monthly credits from a daily job, because they are charged once a year.
  - razorpay_plans: one active row per plan and interval (monthly, yearly). Rows with the
    old GST-inclusive prices are retired; run /setup-plans after this to create the six
    new provider plans.
  - subscriptions.billing_cycle: 'monthly' or 'yearly'.

  Apply this BEFORE deploying razorpay-payments and ai-generate.
*/

-- ── 1. Plan limits ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.plan_limits (
  plan_key text PRIMARY KEY CHECK (plan_key IN ('essential', 'premium', 'ultimate')),
  display_name text NOT NULL,
  sort_order integer NOT NULL,
  -- Before GST, in paise. Charging uses PLAN_BASE_PRICES in _shared/payments.ts; keep both equal.
  monthly_price_paise integer NOT NULL CHECK (monthly_price_paise > 0),
  yearly_price_paise integer NOT NULL CHECK (yearly_price_paise > 0),
  social_accounts integer,
  team_members integer,
  workspaces integer,
  reviewer_seats integer,
  monthly_ai_tokens integer NOT NULL CHECK (monthly_ai_tokens >= 0),
  ai_token_bank_cap integer NOT NULL CHECK (ai_token_bank_cap >= monthly_ai_tokens),
  storage_gb integer,
  brand_kits integer,
  rss_feeds integer,
  bulk_schedule_batch integer,
  analytics_retention_months integer,
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.plan_limits IS 'Limits per paid plan (ADR-014). NULL in a limit column means unlimited.';

INSERT INTO public.plan_limits (plan_key, display_name, sort_order, monthly_price_paise, yearly_price_paise,
  social_accounts, team_members, workspaces, reviewer_seats, monthly_ai_tokens, ai_token_bank_cap,
  storage_gb, brand_kits, rss_feeds, bulk_schedule_batch, analytics_retention_months) VALUES
 ('essential', 'Essential',    1, 159900, 1534800,  10,  1,    2,    0, 10000,  30000,  20,    2,  10,  100,  6),
 ('premium',   'Professional', 2, 399900, 3838800,  30,  5,   10,   10, 30000,  90000, 100,   10,  25,  500, 12),
 ('ultimate',  'Agency',       3, 859900, 8254800, 100, 10, NULL, NULL, 90000, 270000, 300, NULL, 100, 2000, 24)
ON CONFLICT (plan_key) DO UPDATE SET
  display_name = EXCLUDED.display_name, sort_order = EXCLUDED.sort_order,
  monthly_price_paise = EXCLUDED.monthly_price_paise, yearly_price_paise = EXCLUDED.yearly_price_paise,
  social_accounts = EXCLUDED.social_accounts, team_members = EXCLUDED.team_members, workspaces = EXCLUDED.workspaces,
  reviewer_seats = EXCLUDED.reviewer_seats, monthly_ai_tokens = EXCLUDED.monthly_ai_tokens,
  ai_token_bank_cap = EXCLUDED.ai_token_bank_cap, storage_gb = EXCLUDED.storage_gb, brand_kits = EXCLUDED.brand_kits,
  rss_feeds = EXCLUDED.rss_feeds, bulk_schedule_batch = EXCLUDED.bulk_schedule_batch,
  analytics_retention_months = EXCLUDED.analytics_retention_months, updated_at = now();

ALTER TABLE public.plan_limits ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS plan_limits_read ON public.plan_limits;
-- The pricing page is public.
CREATE POLICY plan_limits_read ON public.plan_limits FOR SELECT TO anon, authenticated USING (true);
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.plan_limits FROM anon, authenticated;
GRANT SELECT ON public.plan_limits TO anon, authenticated;

-- ── 2. Trial on the profile ──────────────────────────────────────────
ALTER TABLE public.users_profile
  ADD COLUMN IF NOT EXISTS trial_ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS trial_plan text NOT NULL DEFAULT 'essential';
ALTER TABLE public.users_profile DROP CONSTRAINT IF EXISTS users_profile_trial_plan_check;
ALTER TABLE public.users_profile ADD CONSTRAINT users_profile_trial_plan_check
  CHECK (trial_plan IN ('essential', 'premium', 'ultimate'));
-- Users cannot write these columns: authenticated only has column grants on name, avatar and automation fields.

-- Credits given with a trial. Kept small on purpose: AI calls cost real money.
CREATE OR REPLACE FUNCTION public.trial_ai_tokens() RETURNS integer LANGUAGE sql IMMUTABLE AS $$ SELECT 1000 $$;

-- Existing users on the free plan get a 14-day trial from now.
WITH old AS (
  SELECT id, COALESCE(token_bank, 0) AS bank FROM public.users_profile
  WHERE COALESCE(plan, 'free') = 'free' AND NOT COALESCE(is_admin, false) AND trial_ends_at IS NULL
  FOR UPDATE
), started AS (
  UPDATE public.users_profile p
  SET trial_ends_at = now() + interval '14 days',
      token_bank = GREATEST(old.bank, public.trial_ai_tokens()),
      updated_at = now()
  FROM old WHERE p.id = old.id
  RETURNING p.id, old.bank, p.token_bank
)
INSERT INTO public.token_ledger (user_id, tokens_delta, balance_after, source, plan, description)
SELECT id, token_bank - bank, token_bank, 'admin_adjustment', 'free', 'Free trial started (new pricing)'
FROM started WHERE token_bank > bank;

-- New users: trial for 14 days on the plan chosen on the pricing page (Essential when none).
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.users_profile (id, email, full_name, avatar_url, plan, token_bank, trial_ends_at, trial_plan)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', ''),
    COALESCE(NEW.raw_user_meta_data->>'avatar_url', NEW.raw_user_meta_data->>'picture', ''),
    'free',
    public.trial_ai_tokens(),
    now() + interval '14 days',
    CASE WHEN NEW.raw_user_meta_data->>'trial_plan' IN ('essential', 'premium', 'ultimate')
      THEN NEW.raw_user_meta_data->>'trial_plan' ELSE 'essential' END
  )
  ON CONFLICT (id) DO UPDATE
    SET
      email = EXCLUDED.email,
      full_name = CASE WHEN public.users_profile.full_name = '' THEN EXCLUDED.full_name ELSE public.users_profile.full_name END,
      avatar_url = CASE WHEN public.users_profile.avatar_url = '' THEN EXCLUDED.avatar_url ELSE public.users_profile.avatar_url END,
      updated_at = now();
  RETURN NEW;
END;
$$;

-- ── 3. Access state ──────────────────────────────────────────────────
-- Answer shape: {state, plan, trial_ends_at, trial_days_left, can_publish, can_use_ai}.
-- Read by plan_access.ts; keep the shape in step.
CREATE OR REPLACE FUNCTION public.own_plan_state(p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE p record;
BEGIN
  SELECT plan, trial_ends_at, trial_plan, COALESCE(is_admin, false) AS is_admin INTO p
  FROM users_profile WHERE id = p_user_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('state', 'locked', 'plan', NULL, 'trial_ends_at', NULL, 'trial_days_left', 0,
      'can_publish', false, 'can_use_ai', false);
  END IF;
  IF p.is_admin OR p.plan IN ('essential', 'premium', 'ultimate') THEN
    RETURN jsonb_build_object('state', 'paid', 'plan', CASE WHEN p.plan IN ('essential', 'premium', 'ultimate') THEN p.plan ELSE 'ultimate' END,
      'trial_ends_at', p.trial_ends_at, 'trial_days_left', 0, 'can_publish', true, 'can_use_ai', true);
  END IF;
  IF p.trial_ends_at > now() THEN
    RETURN jsonb_build_object('state', 'trial', 'plan', p.trial_plan, 'trial_ends_at', p.trial_ends_at,
      'trial_days_left', ceil(extract(epoch FROM p.trial_ends_at - now()) / 86400)::integer,
      'can_publish', true, 'can_use_ai', true);
  END IF;
  RETURN jsonb_build_object('state', 'locked', 'plan', NULL, 'trial_ends_at', p.trial_ends_at, 'trial_days_left', 0,
    'can_publish', false, 'can_use_ai', false);
END $$;

-- A locked user who is an active member of a team whose owner is paid or in trial works
-- under that owner's plan. Each post is checked again against its own workspace owner.
CREATE OR REPLACE FUNCTION public.plan_access_state(p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_own jsonb := public.own_plan_state(p_user_id);
BEGIN
  IF v_own->>'state' <> 'locked' THEN RETURN v_own; END IF;
  IF EXISTS (
    SELECT 1 FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id
    WHERE m.user_id = p_user_id AND m.status = 'active' AND w.owner_id <> p_user_id
      AND public.own_plan_state(w.owner_id)->>'state' <> 'locked'
  ) THEN
    RETURN v_own || jsonb_build_object('state', 'member', 'plan', NULL, 'can_publish', true, 'can_use_ai', true);
  END IF;
  RETURN v_own;
END $$;

CREATE OR REPLACE FUNCTION public.my_plan_access()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN NULL ELSE public.plan_access_state(auth.uid()) END;
$$;

-- ── 4. Gates: publishing and AI credits ──────────────────────────────
-- Same as in 20261221140000_roles_and_shared_accounts.sql, plus the plan check of the
-- workspace owner (or of the author when the post has no workspace).
CREATE OR REPLACE FUNCTION public.post_publish_refusal(p_post_id uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_post record; v_refusal text; v_payer uuid;
BEGIN
  SELECT p.user_id, p.workspace_id, p.social_account_id, p.approval_status INTO v_post
  FROM publishing_posts p WHERE p.id = p_post_id;
  IF NOT FOUND THEN RETURN 'Post not found'; END IF;
  v_payer := COALESCE((SELECT owner_id FROM workspaces WHERE id = v_post.workspace_id), v_post.user_id);
  IF public.own_plan_state(v_payer)->>'state' = 'locked' THEN
    RETURN 'The free trial of this workspace has ended. Choose a plan to publish again.';
  END IF;
  IF v_post.social_account_id IS NULL THEN RETURN 'You cannot post to this account'; END IF;
  v_refusal := public.post_target_refusal(v_post.user_id, v_post.workspace_id, v_post.social_account_id);
  IF v_refusal IS NOT NULL THEN RETURN v_refusal; END IF;
  IF v_post.approval_status <> 'approved' AND public.needs_post_approval(v_post.workspace_id, v_post.user_id) THEN
    RETURN 'This post needs approval first';
  END IF;
  RETURN NULL;
END;
$$;

-- Same as in 20261215180000_security_lockdown.sql, plus: no credits are spent while locked.
CREATE OR REPLACE FUNCTION public.deduct_tokens_atomic(p_user_id uuid, p_token_cost integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_bank integer; v_month integer;
BEGIN
  IF p_token_cost IS NULL OR p_token_cost < 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid token cost');
  END IF;
  SELECT token_bank INTO v_bank FROM users_profile WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'error', 'User profile not found'); END IF;
  IF (public.plan_access_state(p_user_id)->>'can_use_ai')::boolean IS NOT TRUE THEN
    RETURN jsonb_build_object('success', false, 'error', 'plan_required');
  END IF;
  IF COALESCE(v_bank, 0) < p_token_cost THEN
    RETURN jsonb_build_object('success', false, 'error', 'Insufficient tokens', 'token_bank', COALESCE(v_bank, 0), 'required', p_token_cost);
  END IF;
  UPDATE users_profile
  SET token_bank = COALESCE(token_bank, 0) - p_token_cost,
      tokens_used_today = COALESCE(tokens_used_today, 0) + p_token_cost,
      tokens_used_this_month = COALESCE(tokens_used_this_month, 0) + p_token_cost,
      updated_at = now()
  WHERE id = p_user_id
  RETURNING token_bank, tokens_used_this_month INTO v_bank, v_month;
  RETURN jsonb_build_object('success', true, 'token_bank', v_bank, 'tokens_used_this_month', v_month);
END $$;

-- ── 5. Credits from plan_limits ──────────────────────────────────────
-- A payment adds the plan's monthly credits, up to the bank cap. A bank already above
-- the cap (from the old plans) is kept, never cut.
CREATE OR REPLACE FUNCTION public.allocate_tokens_on_payment(p_user_id uuid, p_plan text, p_subscription_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_bank integer; v_monthly integer; v_cap integer; v_new integer;
BEGIN
  SELECT monthly_ai_tokens, ai_token_bank_cap INTO v_monthly, v_cap FROM plan_limits WHERE plan_key = p_plan;
  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'error', 'Unknown plan'); END IF;
  SELECT COALESCE(token_bank, 0) INTO v_bank FROM users_profile WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'error', 'User profile not found'); END IF;
  v_new := GREATEST(v_bank, LEAST(v_bank + v_monthly, v_cap));

  UPDATE users_profile
  SET token_bank = v_new, plan = p_plan, tokens_used_this_month = 0, last_monthly_reset = now(), updated_at = now()
  WHERE id = p_user_id;
  INSERT INTO token_ledger (user_id, tokens_delta, balance_after, source, plan, subscription_id, description)
  VALUES (p_user_id, v_new - v_bank, v_new, 'payment', p_plan, p_subscription_id, 'Token allocation on payment');
  RETURN jsonb_build_object('success', true, 'token_bank', v_new, 'tokens_added', v_new - v_bank, 'plan', p_plan);
END $$;

-- Every paid renewal (and each month of a yearly plan) adds the monthly credits up to the cap.
-- A user without a paid plan gets nothing here, but the call still succeeds.
CREATE OR REPLACE FUNCTION public.monthly_token_reset(p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_plan text; v_bank integer; v_monthly integer := 0; v_cap integer := 0; v_new integer;
BEGIN
  SELECT plan, COALESCE(token_bank, 0) INTO v_plan, v_bank FROM users_profile WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'error', 'User profile not found'); END IF;
  SELECT monthly_ai_tokens, ai_token_bank_cap INTO v_monthly, v_cap FROM plan_limits WHERE plan_key = v_plan;
  v_new := GREATEST(v_bank, LEAST(v_bank + COALESCE(v_monthly, 0), COALESCE(v_cap, 0)));

  UPDATE users_profile
  SET token_bank = v_new, tokens_used_this_month = 0, last_monthly_reset = now(), updated_at = now()
  WHERE id = p_user_id;
  INSERT INTO token_ledger (user_id, tokens_delta, balance_after, source, plan, description)
  VALUES (p_user_id, v_new - v_bank, v_new, 'monthly_reset', v_plan, 'Monthly token reset');
  RETURN jsonb_build_object('success', true, 'reset', true, 'token_bank', v_new, 'tokens_added', v_new - v_bank);
END $$;

-- Yearly plans are charged once a year; this adds their monthly credits. Safe to run at
-- the same time twice: each user is locked and checked again before credits are added.
CREATE OR REPLACE FUNCTION public.grant_yearly_plan_tokens()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r record; n integer := 0;
BEGIN
  FOR r IN
    SELECT DISTINCT s.user_id FROM subscriptions s JOIN users_profile p ON p.id = s.user_id
    WHERE s.status = 'active' AND s.billing_cycle = 'yearly' AND s.plan = p.plan AND s.current_period_end > now()
      AND (p.last_monthly_reset IS NULL OR p.last_monthly_reset <= now() - interval '1 month')
  LOOP
    PERFORM 1 FROM users_profile WHERE id = r.user_id
      AND (last_monthly_reset IS NULL OR last_monthly_reset <= now() - interval '1 month') FOR UPDATE;
    IF FOUND THEN
      PERFORM public.monthly_token_reset(r.user_id);
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'sociovik-yearly-tokens') THEN PERFORM cron.unschedule('sociovik-yearly-tokens'); END IF;
    PERFORM cron.schedule('sociovik-yearly-tokens', '17 3 * * *', 'SELECT public.grant_yearly_plan_tokens();');
  END IF;
END $$;

-- ── 6. Billing interval ──────────────────────────────────────────────
UPDATE public.subscriptions SET billing_cycle = 'monthly' WHERE billing_cycle IS NULL;
ALTER TABLE public.subscriptions DROP CONSTRAINT IF EXISTS subscriptions_billing_cycle_check;
ALTER TABLE public.subscriptions ADD CONSTRAINT subscriptions_billing_cycle_check
  CHECK (billing_cycle IN ('monthly', 'yearly')) NOT VALID;

-- ── 7. Provider plan registry: one active row per plan and interval ──
UPDATE public.razorpay_plans SET "interval" = 'monthly' WHERE "interval" IS NULL;
ALTER TABLE public.razorpay_plans DROP CONSTRAINT IF EXISTS razorpay_plans_interval_check;
ALTER TABLE public.razorpay_plans ADD CONSTRAINT razorpay_plans_interval_check
  CHECK ("interval" IN ('monthly', 'yearly')) NOT VALID;
-- Old prices included GST; none of them is sold again. Rows stay so renewals of older
-- subscriptions are still matched to their plan.
UPDATE public.razorpay_plans SET is_active = false, updated_at = now() WHERE is_active;
DROP INDEX IF EXISTS public.idx_razorpay_plans_key;
CREATE UNIQUE INDEX IF NOT EXISTS razorpay_plans_active_key ON public.razorpay_plans (plan_key, "interval") WHERE is_active;
CREATE INDEX IF NOT EXISTS razorpay_plans_provider_plan_idx ON public.razorpay_plans (razorpay_plan_id);

-- Saves a newly created provider plan and retires the older one in one step.
CREATE OR REPLACE FUNCTION public.register_razorpay_plan(
  p_plan_key text, p_interval text, p_razorpay_plan_id text, p_razorpay_item_id text, p_amount integer, p_currency text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_id uuid;
BEGIN
  IF p_interval NOT IN ('monthly', 'yearly') OR p_amount IS NULL OR p_amount <= 0
     OR COALESCE(p_razorpay_plan_id, '') = '' OR NOT EXISTS (SELECT 1 FROM plan_limits WHERE plan_key = p_plan_key) THEN
    RAISE EXCEPTION 'Invalid plan';
  END IF;
  UPDATE razorpay_plans SET is_active = false, updated_at = now()
  WHERE plan_key = p_plan_key AND "interval" = p_interval AND is_active;
  INSERT INTO razorpay_plans (plan_key, razorpay_plan_id, razorpay_item_id, amount, currency, "interval", period, is_active)
  VALUES (p_plan_key, p_razorpay_plan_id, p_razorpay_item_id, p_amount, COALESCE(p_currency, 'INR'), p_interval, 1, true)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- ── 8. Who may call what ─────────────────────────────────────────────
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'trial_ai_tokens()', 'own_plan_state(uuid)', 'plan_access_state(uuid)', 'post_publish_refusal(uuid)',
    'deduct_tokens_atomic(uuid, integer)', 'allocate_tokens_on_payment(uuid, text, uuid)', 'monthly_token_reset(uuid)',
    'grant_yearly_plan_tokens()', 'register_razorpay_plan(text, text, text, text, integer, text)', 'handle_new_user()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.my_plan_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_plan_access() TO authenticated, service_role;
