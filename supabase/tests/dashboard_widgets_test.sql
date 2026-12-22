-- Tests for 20261223140000_dashboard_widgets.sql. Ends by raising an exception with the results: nothing is saved.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);
CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-0000000000' || p)::uuid $$;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
END $$;
CREATE FUNCTION pg_temp.check_(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, coalesce(p_ok, false), CASE WHEN p_ok THEN '' ELSE p_detail END) $$;

-- 0a admin, 0b manager with analytics, 0c content creator without options, 0f outsider
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.u(x), 'w' || x || '@widgets.example', now(), 'authenticated', 'authenticated' FROM unnest(ARRAY['0a','0b','0c','0d','0f']) x;
INSERT INTO public.workspaces (id, name, owner_id, timezone) VALUES (pg_temp.u('f1'), 'Widgets WS', pg_temp.u('0a'), 'UTC');
INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
  (pg_temp.u('f1'), pg_temp.u('0a'), 'admin', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0b'), 'manager', 'active', '{analytics}'),
  (pg_temp.u('f1'), pg_temp.u('0c'), 'content_creator', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0d'), 'client', 'active', '{}');
-- d1 and d2 are shared with the workspace, d3 is private to 0a
INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, external_id, access_token, is_active, connection_status) VALUES
  (pg_temp.u('d1'), pg_temp.u('0a'), pg_temp.u('f1'), 'facebook', 'd1', 'x1', 'T', true, 'connected'),
  (pg_temp.u('d2'), pg_temp.u('0a'), pg_temp.u('f1'), 'facebook', 'd2', 'x2', 'T', true, 'connected'),
  (pg_temp.u('d3'), pg_temp.u('0a'), NULL, 'facebook', 'd3', 'x3', 'T', true, 'connected');
INSERT INTO public.member_account_access (workspace_id, user_id, account_id) VALUES
  (pg_temp.u('f1'), pg_temp.u('0b'), pg_temp.u('d1')), (pg_temp.u('f1'), pg_temp.u('0b'), pg_temp.u('d2')),
  (pg_temp.u('f1'), pg_temp.u('0d'), pg_temp.u('d1')), (pg_temp.u('f1'), pg_temp.u('0d'), pg_temp.u('d2'));
INSERT INTO public.publishing_posts (id, user_id, workspace_id, social_account_id, platform, content, status, scheduled_at, published_at) VALUES
  (pg_temp.u('b1'), pg_temp.u('0a'), pg_temp.u('f1'), pg_temp.u('d1'), 'facebook', 'x', 'scheduled', now() + interval '1 day', NULL),
  (pg_temp.u('b2'), pg_temp.u('0a'), pg_temp.u('f1'), pg_temp.u('d1'), 'facebook', 'x', 'scheduled', now() + interval '3 days', NULL),
  (pg_temp.u('b3'), pg_temp.u('0a'), pg_temp.u('f1'), pg_temp.u('d1'), 'facebook', 'x', 'failed', now() - interval '2 days', NULL),
  (pg_temp.u('b4'), pg_temp.u('0a'), pg_temp.u('f1'), pg_temp.u('d1'), 'facebook', 'x', 'published', now() - interval '1 day', now() - interval '1 day'),
  (pg_temp.u('b5'), pg_temp.u('0a'), pg_temp.u('f1'), pg_temp.u('d2'), 'facebook', 'x', 'published', now() - interval '1 day', now() - interval '1 day'),
  (pg_temp.u('b6'), pg_temp.u('0a'), pg_temp.u('f1'), pg_temp.u('d3'), 'facebook', 'x', 'scheduled', now() + interval '2 days', NULL),
  (pg_temp.u('b7'), pg_temp.u('0a'), pg_temp.u('f1'), pg_temp.u('d1'), 'facebook', 'x', 'draft', NULL, NULL),
  (pg_temp.u('b8'), pg_temp.u('0b'), pg_temp.u('f1'), pg_temp.u('d1'), 'facebook', 'x', 'draft', NULL, NULL);
INSERT INTO public.account_groups (id, workspace_id, name, created_by) VALUES (pg_temp.u('e1'), pg_temp.u('f1'), 'Client A', pg_temp.u('0a'));
INSERT INTO public.account_group_members (group_id, account_id, added_by) VALUES
  (pg_temp.u('e1'), pg_temp.u('d1'), pg_temp.u('0a')), (pg_temp.u('e1'), pg_temp.u('d3'), pg_temp.u('0a'));

DO $$
DECLARE r text; j jsonb;
BEGIN
  -- summary
  PERFORM pg_temp.as_user('0a'); j := dashboard_summary(pg_temp.u('f1')); RESET ROLE;
  PERFORM pg_temp.check_('summary counts for the admin',
    (j->>'queued')::int = 3 AND (j->>'delivered')::int = 2 AND (j->>'drafts')::int = 1 AND (j->>'errors')::int = 1, j::text);
  PERFORM pg_temp.as_user('0b'); j := dashboard_summary(pg_temp.u('f1')); RESET ROLE;
  PERFORM pg_temp.check_('private account posts are not counted for a manager',
    (j->>'queued')::int = 2 AND (j->>'drafts')::int = 1, j::text);
  PERFORM pg_temp.as_user('0c'); j := dashboard_summary(pg_temp.u('f1')); RESET ROLE;
  PERFORM pg_temp.check_('no analytics option, no post figures', (j->>'analytics') = 'false' AND NOT j ? 'queued', j::text);
  PERFORM pg_temp.as_user('0f');
  BEGIN PERFORM dashboard_summary(pg_temp.u('f1')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('outsider cannot read the summary', r = 'Not allowed', r);

  -- trends
  PERFORM pg_temp.as_user('0a'); j := dashboard_trends(pg_temp.u('f1'), 7, 'UTC', NULL); RESET ROLE;
  PERFORM pg_temp.check_('trend has one entry per day and the right total',
    jsonb_array_length(j->'current') = 7 AND jsonb_array_length(j->'previous') = 7 AND (j->>'current_total')::int = 3 AND (j->>'previous_total')::int = 0, j::text);
  PERFORM pg_temp.as_user('0a'); j := dashboard_trends(pg_temp.u('f1'), 30, 'UTC', 'instagram'); RESET ROLE;
  PERFORM pg_temp.check_('network filter narrows the trend', (j->>'current_total')::int = 0, j::text);
  PERFORM pg_temp.as_user('0a');
  BEGIN PERFORM dashboard_trends(pg_temp.u('f1'), 7, 'UTC', 'x;drop'); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('bad network is refused', r = 'Unknown network', r);
  PERFORM pg_temp.as_user('0a');
  BEGIN PERFORM dashboard_trends(pg_temp.u('f1'), 5, 'UTC', NULL); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('only 7, 30 or 90 days', r = 'Choose 7, 30 or 90 days', r);

  -- tables
  PERFORM pg_temp.as_user('0a'); j := dashboard_publishing_table(pg_temp.u('f1'), 'account', 10, 0); RESET ROLE;
  PERFORM pg_temp.check_('admin sees three accounts', (j->>'total')::int = 3 AND jsonb_array_length(j->'rows') = 3, j::text);
  PERFORM pg_temp.check_('planned and errors of account d1',
    (SELECT (x->>'planned')::int = 2 AND (x->>'errors')::int = 1 AND x->>'planned_until' IS NOT NULL
     FROM jsonb_array_elements(j->'rows') x WHERE x->>'name' = 'd1'), j::text);
  PERFORM pg_temp.as_user('0b'); j := dashboard_publishing_table(pg_temp.u('f1'), 'account', 1, 0); RESET ROLE;
  PERFORM pg_temp.check_('manager sees only shared accounts, paged', (j->>'total')::int = 2 AND jsonb_array_length(j->'rows') = 1, j::text);
  PERFORM pg_temp.as_user('0a'); j := dashboard_publishing_table(pg_temp.u('f1'), 'client', 10, 0); RESET ROLE;
  PERFORM pg_temp.check_('client row: planned, idle accounts and planned until',
    (j->>'total')::int = 1 AND ((j->'rows'->0)->>'planned')::int = 2 AND ((j->'rows'->0)->>'idle')::int = 1
    AND (j->'rows'->0)->>'planned_until' IS NOT NULL, j::text);
  PERFORM pg_temp.as_user('0b'); j := dashboard_publishing_table(pg_temp.u('f1'), 'client', 10, 0); RESET ROLE;
  PERFORM pg_temp.check_('manager sees the client with the accounts the manager may see', (j->>'total')::int = 1, j::text);
  PERFORM pg_temp.as_user('0d'); j := dashboard_publishing_table(pg_temp.u('f1'), 'client', 10, 0); RESET ROLE;
  PERFORM pg_temp.check_('a client sees no client list', (j->>'total')::int = 0 OR (j->>'analytics') = 'false', j::text);
  PERFORM pg_temp.as_user('0a');
  BEGIN PERFORM dashboard_publishing_table(pg_temp.u('f1'), 'team', 10, 0); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('unknown kind is refused', r = 'Choose account or client', r);

  -- checklist
  PERFORM pg_temp.as_user('0a'); j := dashboard_onboarding(pg_temp.u('f1')); RESET ROLE;
  PERFORM pg_temp.check_('checklist reads real data',
    (j->>'account') = 'true' AND (j->>'team') = 'true' AND (j->>'group') = 'true' AND (j->>'scheduled') = 'true' AND (j->>'queue') = 'false', j::text);
  PERFORM pg_temp.as_user('0f');
  BEGIN PERFORM dashboard_onboarding(pg_temp.u('f1')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('outsider cannot read the checklist', r = 'Not allowed', r);

  -- layout rows belong to their user
  PERFORM pg_temp.as_user('0a');
  INSERT INTO dashboard_layouts (user_id, widgets) VALUES (pg_temp.u('0a'), '[{"key":"summary","hidden":false}]');
  BEGIN INSERT INTO dashboard_layouts (user_id, widgets) VALUES (pg_temp.u('0b'), '[]'); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'refused'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('cannot write the layout of another user', r = 'refused', r);
  PERFORM pg_temp.as_user('0b');
  SELECT count(*)::text INTO r FROM dashboard_layouts;
  RESET ROLE;
  PERFORM pg_temp.check_('cannot read the layout of another user', r = '0', r);
  PERFORM pg_temp.as_user('0a');
  BEGIN UPDATE dashboard_layouts SET widgets = '{"a":1}' WHERE user_id = pg_temp.u('0a'); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'refused'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('layout must be a list', r = 'refused', r);

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', detail) ORDER BY ok, t_results.name) FROM t_results);
END $$;
