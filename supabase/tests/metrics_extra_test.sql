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
SELECT pg_temp.u(x), 'm' || x || '@metx.example', now(), 'authenticated', 'authenticated' FROM unnest(ARRAY['0a','0b','0c','0f']) x;
INSERT INTO public.workspaces (id, name, owner_id) VALUES (pg_temp.u('f1'), 'Metx WS', pg_temp.u('0a'));
INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
  (pg_temp.u('f1'), pg_temp.u('0a'), 'admin', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0b'), 'content_creator', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0c'), 'content_creator', 'active', '{analytics}');
INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, external_id, access_token, is_active, connection_status) VALUES
  (pg_temp.u('d1'), pg_temp.u('0a'), pg_temp.u('f1'), 'facebook', 'd1', 'x1', 'T', true, 'connected');
INSERT INTO public.account_metrics (account_id, user_id, platform, followers) VALUES (pg_temp.u('d1'), pg_temp.u('0a'), 'facebook', 12);
INSERT INTO public.account_metrics_daily (account_id, day, followers) VALUES
  (pg_temp.u('d1'), '2026-12-01', 10), (pg_temp.u('d1'), '2026-12-02', 12), (pg_temp.u('d1'), '2026-11-01', 5);

INSERT INTO public.account_insights_daily (account_id, day, reach, impressions, page_likes) VALUES
  (pg_temp.u('d1'), '2026-12-01', 100, 150, 40), (pg_temp.u('d1'), '2026-11-01', 5, NULL, NULL);
INSERT INTO public.account_audience (account_id, kind, name, value) VALUES (pg_temp.u('d1'), 'country', 'IN', 7);
INSERT INTO public.account_fans (account_id, role, fan_key, fan_name, interactions) VALUES (pg_temp.u('d1'), 'commenter', 'f1', 'Asha', 3);
INSERT INTO public.account_insight_gaps (account_id, metric, reason) VALUES (pg_temp.u('d1'), 'sharers', 'not_offered');

DO $$
DECLARE r text; j jsonb; n int;
BEGIN
  PERFORM pg_temp.as_user('0a');
  j := network_insights(pg_temp.u('f1'), pg_temp.u('d1'), '2026-12-01', '2026-12-31');
  RESET ROLE;
  PERFORM pg_temp.check_('admin reads days inside the range only', jsonb_array_length(j->'daily') = 1 AND (j->'daily'->0->>'reach') = '100', j::text);
  PERFORM pg_temp.check_('audience, fans and gaps are returned',
    jsonb_array_length(j->'audience') = 1 AND jsonb_array_length(j->'fans') = 1 AND j->'gaps'->>'sharers' = 'not_offered', j::text);
  PERFORM pg_temp.check_('missing figures stay null, not 0', (j->'daily'->0->>'page_views') IS NULL, j::text);

  FOREACH r IN ARRAY ARRAY['0b','0c','0f'] LOOP
    PERFORM pg_temp.as_user(r);
    BEGIN PERFORM network_insights(pg_temp.u('f1'), pg_temp.u('d1'), '2026-12-01', '2026-12-31'); n := 1; EXCEPTION WHEN OTHERS THEN n := 0; END;
    RESET ROLE;
    PERFORM pg_temp.check_('refused for ' || r, n = 0, r);
  END LOOP;

  PERFORM pg_temp.as_user('0a');
  BEGIN PERFORM 1 FROM account_fans; n := 1; EXCEPTION WHEN OTHERS THEN n := 0; END;
  RESET ROLE;
  PERFORM pg_temp.check_('users cannot read the fan table directly', n = 0, n::text);
  PERFORM pg_temp.as_user('0a');
  BEGIN INSERT INTO account_insight_gaps (account_id, metric, reason) VALUES (pg_temp.u('d1'), 'x', 'permission'); n := 1; EXCEPTION WHEN OTHERS THEN n := 0; END;
  RESET ROLE;
  PERFORM pg_temp.check_('users cannot write gaps', n = 0, n::text);
  BEGIN INSERT INTO account_insight_gaps (account_id, metric, reason) VALUES (pg_temp.u('d1'), 'y', 'bogus'); n := 1; EXCEPTION WHEN OTHERS THEN n := 0; END;
  PERFORM pg_temp.check_('unknown reason is rejected', n = 0, n::text);

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', detail) ORDER BY ok, t_results.name) FROM t_results);
END $$;
