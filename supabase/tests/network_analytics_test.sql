-- Tests for 20261223180000_network_analytics.sql. Ends by raising an exception with the results: nothing is saved.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);
CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-0000000000' || p)::uuid $$;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
END $$;
CREATE FUNCTION pg_temp.check_(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, coalesce(p_ok, false), CASE WHEN p_ok THEN '' ELSE p_detail END) $$;

-- 0a owner/admin, 0b member without options, 0c member with analytics and no account access, 0f outsider
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.u(x), 'n' || x || '@netan.example', now(), 'authenticated', 'authenticated' FROM unnest(ARRAY['0a','0b','0c','0f']) x;
INSERT INTO public.workspaces (id, name, owner_id) VALUES (pg_temp.u('f1'), 'Net WS', pg_temp.u('0a'));
INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
  (pg_temp.u('f1'), pg_temp.u('0a'), 'admin', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0b'), 'content_creator', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0c'), 'content_creator', 'active', '{analytics}');
INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, external_id, access_token, is_active, connection_status) VALUES
  (pg_temp.u('d1'), pg_temp.u('0a'), pg_temp.u('f1'), 'facebook', 'd1', 'x1', 'T', true, 'connected');
INSERT INTO public.account_metrics (account_id, user_id, platform, followers) VALUES (pg_temp.u('d1'), pg_temp.u('0a'), 'facebook', 12);
INSERT INTO public.account_metrics_daily (account_id, day, followers) VALUES
  (pg_temp.u('d1'), '2026-12-01', 10), (pg_temp.u('d1'), '2026-12-02', 12), (pg_temp.u('d1'), '2026-11-01', 5);

DO $$
DECLARE r text; n int;
BEGIN
  PERFORM pg_temp.as_user('0a');
  SELECT count(*) INTO n FROM network_follower_series(pg_temp.u('f1'), pg_temp.u('d1'), '2026-12-01', '2026-12-31');
  RESET ROLE;
  PERFORM pg_temp.check_('admin reads days inside the range only', n = 2, n::text);

  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM network_follower_series(pg_temp.u('f1'), pg_temp.u('d1'), '2026-12-01', '2026-12-31'); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('member without analytics option is refused', r = 'Not allowed', r);

  PERFORM pg_temp.as_user('0c');
  BEGIN PERFORM network_follower_series(pg_temp.u('f1'), pg_temp.u('d1'), '2026-12-01', '2026-12-31'); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('member with analytics but no access to the account is refused', r = 'Not allowed', r);

  PERFORM pg_temp.as_user('0f');
  BEGIN PERFORM network_follower_series(pg_temp.u('f1'), pg_temp.u('d1'), '2026-12-01', '2026-12-31'); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('outsider is refused', r = 'Not allowed', r);

  SELECT count(*) INTO n FROM network_report_target(pg_temp.u('0a'), pg_temp.u('d1'));
  PERFORM pg_temp.check_('target found for the owner', n = 1, n::text);
  SELECT count(*) INTO n FROM network_report_target(pg_temp.u('0c'), pg_temp.u('d1'));
  PERFORM pg_temp.check_('no target without account access', n = 0, n::text);
  SELECT count(*) INTO n FROM network_report_target(pg_temp.u('0f'), pg_temp.u('d1'));
  PERFORM pg_temp.check_('no target for an outsider', n = 0, n::text);
  PERFORM pg_temp.as_user('0a');
  BEGIN PERFORM network_report_target(pg_temp.u('0a'), pg_temp.u('d1')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('signed-in users cannot call the target check', r = 'denied', r);

  PERFORM pg_temp.as_user('0a');
  INSERT INTO network_analytics_prefs (user_id, network, hidden_sections) VALUES (pg_temp.u('0a'), 'facebook', ARRAY['hashtags']);
  BEGIN INSERT INTO network_analytics_prefs (user_id, network, hidden_sections) VALUES (pg_temp.u('0c'), 'facebook', '{}'); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('cannot save preferences for someone else', r = 'denied', r);
  PERFORM pg_temp.as_user('0c');
  SELECT count(*) INTO n FROM network_analytics_prefs;
  RESET ROLE;
  PERFORM pg_temp.check_('preferences of others are not visible', n = 0, n::text);
  PERFORM pg_temp.as_user('0a');
  BEGIN INSERT INTO network_analytics_prefs (user_id, network) VALUES (pg_temp.u('0a'), 'tiktok'); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('only the three networks are accepted', r = 'denied', r);

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', detail) ORDER BY ok, t_results.name) FROM t_results);
END $$;
