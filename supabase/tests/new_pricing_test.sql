-- Tests for 20261222170000_new_pricing.sql. Ends by raising an exception with the results: nothing is saved.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);
CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-0000000007' || p)::uuid $$;
CREATE FUNCTION pg_temp.eq(p_name text, p_got text, p_want text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, p_got IS NOT DISTINCT FROM p_want, 'got ' || COALESCE(p_got, 'null'));
$$;
CREATE FUNCTION pg_temp.st(p_user uuid) RETURNS text LANGUAGE sql AS $$ SELECT public.plan_access_state(p_user)->>'state' $$;
-- Calls a function as a database role; returns 'ok' or the error code.
CREATE FUNCTION pg_temp.call_as(p_role text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text := 'ok';
BEGIN
  BEGIN
    EXECUTE format('SET LOCAL ROLE %I', p_role);
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN r := SQLSTATE; END;
  RESET ROLE;
  RETURN r;
END $$;

-- a1 new user (trial, chose Agency), a2 new user with a bad trial plan, a3 paid, a4 trial over,
-- a5 trial over but member of a3's team, a6 trial over and member of a4's (locked) team.
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role, raw_user_meta_data)
SELECT pg_temp.u(x), 'p' || x || '@pricing.example', now(), 'authenticated', 'authenticated',
  CASE x WHEN 'a1' THEN '{"trial_plan":"ultimate"}'::jsonb WHEN 'a2' THEN '{"trial_plan":"enterprise"}'::jsonb ELSE '{}'::jsonb END
FROM unnest(ARRAY['a1', 'a2', 'a3', 'a4', 'a5', 'a6']) x;
UPDATE public.users_profile SET plan = 'premium' WHERE id = pg_temp.u('a3');
UPDATE public.users_profile SET trial_ends_at = now() - interval '1 minute' WHERE id IN (pg_temp.u('a4'), pg_temp.u('a5'), pg_temp.u('a6'));
INSERT INTO public.workspaces (id, name, owner_id) VALUES
  (pg_temp.u('f3'), 'Paid WS', pg_temp.u('a3')),
  (pg_temp.u('f4'), 'Locked WS', pg_temp.u('a4'));
INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES
  (pg_temp.u('f3'), pg_temp.u('a5'), 'content_creator', 'active'),
  (pg_temp.u('f4'), pg_temp.u('a6'), 'content_creator', 'active')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.publishing_posts (id, user_id, workspace_id, social_account_id, platform, content, status, scheduled_at) VALUES
  (pg_temp.u('b3'), pg_temp.u('a3'), pg_temp.u('f3'), NULL, 'facebook', 'x', 'scheduled', now()),
  (pg_temp.u('b4'), pg_temp.u('a4'), pg_temp.u('f4'), NULL, 'facebook', 'x', 'scheduled', now()),
  (pg_temp.u('b5'), pg_temp.u('a6'), pg_temp.u('f4'), NULL, 'facebook', 'x', 'scheduled', now()),
  (pg_temp.u('b6'), pg_temp.u('a4'), NULL, NULL, 'facebook', 'x', 'scheduled', now());

DO $$
DECLARE
  a1 uuid := pg_temp.u('a1'); a2 uuid := pg_temp.u('a2'); a3 uuid := pg_temp.u('a3');
  a4 uuid := pg_temp.u('a4'); a5 uuid := pg_temp.u('a5'); a6 uuid := pg_temp.u('a6');
  j jsonb;
  locked_msg text := 'The free trial of this workspace has ended. Choose a plan to publish again.';
BEGIN
  -- Plan limits from the client's table.
  PERFORM pg_temp.eq('three plans', (SELECT string_agg(plan_key || ':' || display_name, ',' ORDER BY sort_order) FROM public.plan_limits),
    'essential:Essential,premium:Professional,ultimate:Agency');
  PERFORM pg_temp.eq('essential limits', (SELECT concat_ws('/', social_accounts, team_members, workspaces, reviewer_seats, monthly_ai_tokens,
    ai_token_bank_cap, storage_gb, brand_kits, rss_feeds, bulk_schedule_batch, analytics_retention_months) FROM public.plan_limits WHERE plan_key = 'essential'),
    '10/1/2/0/10000/30000/20/2/10/100/6');
  PERFORM pg_temp.eq('agency unlimited columns are null', (SELECT (workspaces IS NULL AND reviewer_seats IS NULL AND brand_kits IS NULL)::text
    FROM public.plan_limits WHERE plan_key = 'ultimate'), 'true');
  PERFORM pg_temp.eq('prices including GST', (SELECT string_agg(monthly_price_paise || '/' || yearly_price_paise, ',' ORDER BY sort_order) FROM public.plan_limits),
    '159900/1534800,399900/3838800,859900/8254800');
  PERFORM pg_temp.eq('limits readable signed out', pg_temp.call_as('anon', 'SELECT count(*) FROM public.plan_limits'), 'ok');
  PERFORM pg_temp.eq('limits not writable', pg_temp.call_as('authenticated', 'UPDATE public.plan_limits SET monthly_ai_tokens = 1'), '42501');

  -- Signup starts a 14-day trial.
  PERFORM pg_temp.eq('new user trial', (SELECT plan || '/' || token_bank || '/' || trial_plan || '/'
    || (trial_ends_at BETWEEN now() + interval '14 days' - interval '1 minute' AND now() + interval '14 days') FROM public.users_profile WHERE id = a1),
    'free/1000/ultimate/true');
  PERFORM pg_temp.eq('unknown trial plan falls back to essential', (SELECT trial_plan FROM public.users_profile WHERE id = a2), 'essential');
  j := public.plan_access_state(a1);
  PERFORM pg_temp.eq('trial state', concat_ws('/', j->>'state', j->>'plan', j->>'trial_days_left', j->>'can_publish', j->>'can_use_ai'),
    'trial/ultimate/14/true/true');
  PERFORM pg_temp.eq('users cannot extend their trial', pg_temp.call_as('authenticated',
    format('UPDATE public.users_profile SET trial_ends_at = now() + interval ''1 year'' WHERE id = %L', a1)), '42501');

  -- States.
  PERFORM pg_temp.eq('paid state', public.plan_access_state(a3)->>'state' || '/' || (public.plan_access_state(a3)->>'plan'), 'paid/premium');
  j := public.plan_access_state(a4);
  PERFORM pg_temp.eq('trial over is locked', concat_ws('/', j->>'state', j->>'can_publish', j->>'can_use_ai'), 'locked/false/false');
  PERFORM pg_temp.eq('member of a paid team works', pg_temp.st(a5), 'member');
  PERFORM pg_temp.eq('member of a locked team is locked', pg_temp.st(a6), 'locked');
  PERFORM pg_temp.eq('unknown user is locked', pg_temp.st(pg_temp.u('ff')), 'locked');
  UPDATE public.workspace_members SET status = 'suspended' WHERE workspace_id = pg_temp.u('f3') AND user_id = a5;
  PERFORM pg_temp.eq('suspended member is locked', pg_temp.st(a5), 'locked');
  UPDATE public.workspace_members SET status = 'active' WHERE workspace_id = pg_temp.u('f3') AND user_id = a5;
  UPDATE public.users_profile SET is_admin = true WHERE id = a4;
  PERFORM pg_temp.eq('admin is never locked', pg_temp.st(a4), 'paid');
  UPDATE public.users_profile SET is_admin = false WHERE id = a4;

  -- AI credits: nothing is spent while locked.
  UPDATE public.users_profile SET token_bank = 500 WHERE id = a4;
  PERFORM pg_temp.eq('locked user cannot spend credits', public.deduct_tokens_atomic(a4, 10)->>'error', 'plan_required');
  PERFORM pg_temp.eq('locked bank unchanged', (SELECT token_bank::text FROM public.users_profile WHERE id = a4), '500');
  PERFORM pg_temp.eq('trial user can spend credits', public.deduct_tokens_atomic(a1, 10)->>'token_bank', '990');
  PERFORM pg_temp.eq('paid user still limited by the bank', public.deduct_tokens_atomic(a3, 999999)->>'error', 'Insufficient tokens');

  -- Publishing: the workspace owner's plan decides.
  PERFORM pg_temp.eq('paid workspace passes the plan check', public.post_publish_refusal(pg_temp.u('b3')), 'You cannot post to this account');
  PERFORM pg_temp.eq('locked workspace cannot publish', public.post_publish_refusal(pg_temp.u('b4')), locked_msg);
  PERFORM pg_temp.eq('member post in locked workspace refused', public.post_publish_refusal(pg_temp.u('b5')), locked_msg);
  PERFORM pg_temp.eq('post without workspace uses the author', public.post_publish_refusal(pg_temp.u('b6')), locked_msg);

  -- Credits on payment: monthly amount up to the cap; a bank above the cap is kept.
  UPDATE public.users_profile SET token_bank = 25000 WHERE id = a2;
  PERFORM pg_temp.eq('activate adds up to the cap', public.allocate_tokens_on_payment(a2, 'essential', NULL)->>'token_bank', '30000');
  PERFORM pg_temp.eq('activate sets the plan', (SELECT plan FROM public.users_profile WHERE id = a2), 'essential');
  PERFORM pg_temp.eq('paid after trial', pg_temp.st(a2), 'paid');
  UPDATE public.users_profile SET token_bank = 40000 WHERE id = a2;
  PERFORM pg_temp.eq('bank above cap is kept', public.monthly_token_reset(a2)->>'token_bank', '40000');
  UPDATE public.users_profile SET token_bank = 0 WHERE id = a2;
  PERFORM pg_temp.eq('renewal adds the monthly credits', public.monthly_token_reset(a2)->>'tokens_added', '10000');
  PERFORM pg_temp.eq('unknown plan refused', public.allocate_tokens_on_payment(a2, 'enterprise', NULL)->>'success', 'false');
  PERFORM pg_temp.eq('free user renewal adds nothing', public.monthly_token_reset(a1)->>'tokens_added', '0');

  -- Yearly plans get monthly credits from the daily job, once a month.
  INSERT INTO public.subscriptions (user_id, plan, status, amount, currency, billing_cycle, current_period_start, current_period_end)
  VALUES (a3, 'premium', 'active', 3838800, 'INR', 'yearly', now() - interval '40 days', now() + interval '325 days');
  UPDATE public.users_profile SET token_bank = 0, last_monthly_reset = now() - interval '40 days' WHERE id = a3;
  PERFORM public.grant_yearly_plan_tokens();
  PERFORM pg_temp.eq('yearly plan gets the month', (SELECT token_bank::text FROM public.users_profile WHERE id = a3), '30000');
  PERFORM public.grant_yearly_plan_tokens();
  PERFORM pg_temp.eq('second run the same month adds nothing', (SELECT token_bank::text FROM public.users_profile WHERE id = a3), '30000');

  -- Billing interval and provider plans.
  PERFORM pg_temp.eq('unknown interval refused', pg_temp.call_as('service_role', format(
    'INSERT INTO public.subscriptions (user_id, plan, status, amount, currency, billing_cycle) VALUES (%L, ''essential'', ''pending'', 1, ''INR'', ''weekly'')', a1)), '23514');
  PERFORM pg_temp.eq('no old price stays on sale', (SELECT count(*)::text FROM public.razorpay_plans WHERE is_active AND amount IN (99900, 249900, 499900)), '0');
  PERFORM public.register_razorpay_plan('premium', 'yearly', 'plan_pricingtest_1', NULL, 3838800, 'INR');
  PERFORM public.register_razorpay_plan('premium', 'yearly', 'plan_pricingtest_2', NULL, 3838800, 'INR');
  PERFORM pg_temp.eq('one active row per plan and interval', (SELECT string_agg(razorpay_plan_id || ':' || is_active, ',' ORDER BY razorpay_plan_id)
    FROM public.razorpay_plans WHERE razorpay_plan_id LIKE 'plan_pricingtest_%'), 'plan_pricingtest_1:false,plan_pricingtest_2:true');
  PERFORM pg_temp.eq('register refuses an unknown interval', pg_temp.call_as('service_role',
    'SELECT public.register_razorpay_plan(''premium'', ''weekly'', ''plan_x'', NULL, 1, ''INR'')'), 'P0001');

  -- Who may call what.
  PERFORM pg_temp.eq('users cannot read another state', pg_temp.call_as('authenticated', format('SELECT public.plan_access_state(%L)', a3)), '42501');
  PERFORM pg_temp.eq('users cannot register plans', pg_temp.call_as('authenticated',
    'SELECT public.register_razorpay_plan(''premium'', ''yearly'', ''plan_x'', NULL, 1, ''INR'')'), '42501');
  PERFORM pg_temp.eq('users cannot run the yearly job', pg_temp.call_as('authenticated', 'SELECT public.grant_yearly_plan_tokens()'), '42501');
  PERFORM set_config('request.jwt.claims', json_build_object('sub', a1, 'role', 'authenticated')::text, true);
  PERFORM pg_temp.eq('users read their own state', pg_temp.call_as('authenticated', 'SELECT public.my_plan_access()'), 'ok');
  PERFORM pg_temp.eq('my_plan_access answers for the caller', public.my_plan_access()->>'plan', 'ultimate');
  PERFORM pg_temp.eq('signed out cannot read state', pg_temp.call_as('anon', 'SELECT public.my_plan_access()'), '42501');

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(detail, 90)) ORDER BY ok, n) FROM t_results);
END $$;
