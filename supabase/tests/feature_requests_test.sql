-- Tests for 20261223240000_feature_requests.sql. Ends by raising an exception with the results: nothing is saved.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);
CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-0000000000' || p)::uuid $$;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
END $$;
CREATE FUNCTION pg_temp.check_(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, coalesce(p_ok, false), CASE WHEN p_ok THEN '' ELSE coalesce(p_detail, 'null') END) $$;

-- 0a member, 0b platform admin, 0c outsider
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.u(x), 'a' || x || '@feat.example', now(), 'authenticated', 'authenticated' FROM unnest(ARRAY['0a','0b','0c']) x;
INSERT INTO public.workspaces (id, name, owner_id) VALUES (pg_temp.u('f1'), 'Feat WS', pg_temp.u('0a'));
INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions)
VALUES (pg_temp.u('f1'), pg_temp.u('0a'), 'admin', 'active', '{}');
UPDATE public.users_profile SET is_admin = true WHERE id = pg_temp.u('0b');

DO $$
DECLARE r text; n bigint; rid uuid; i int;
BEGIN
  PERFORM pg_temp.as_user('0a');
  rid := public.submit_feature_request('Dark mode', 'Please', 'compose', pg_temp.u('f1'));
  RESET ROLE;
  PERFORM pg_temp.check_('member submits a request', (SELECT status = 'new' AND workspace_id = pg_temp.u('f1') AND user_id = pg_temp.u('0a') FROM feature_requests WHERE id = rid));

  PERFORM pg_temp.as_user('0c');
  rid := public.submit_feature_request('Idea', '', 'other', pg_temp.u('f1'));
  RESET ROLE;
  PERFORM pg_temp.check_('foreign workspace is dropped', (SELECT workspace_id IS NULL FROM feature_requests WHERE id = rid));

  PERFORM pg_temp.as_user('0a');
  BEGIN PERFORM public.submit_feature_request('ab', '', 'other'); r := 'allowed'; EXCEPTION WHEN check_violation THEN r := 'denied'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('short title refused', r = 'denied', r);

  PERFORM pg_temp.as_user('0a');
  BEGIN PERFORM public.submit_feature_request('Valid title', '', 'bogus'); r := 'allowed'; EXCEPTION WHEN check_violation THEN r := 'denied'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('unknown area refused', r = 'denied', r);

  PERFORM pg_temp.as_user('0a');
  BEGIN SELECT count(*) INTO n FROM feature_requests; r := 'allowed'; EXCEPTION WHEN insufficient_privilege THEN r := 'denied'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('no direct table read', r = 'denied', r);

  PERFORM pg_temp.as_user('0a');
  BEGIN PERFORM * FROM public.list_feature_requests(); r := 'allowed'; EXCEPTION WHEN insufficient_privilege THEN r := 'denied'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('member cannot list', r = 'denied', r);

  PERFORM pg_temp.as_user('0a');
  BEGIN PERFORM public.set_feature_request_status(rid, 'done'); r := 'allowed'; EXCEPTION WHEN insufficient_privilege THEN r := 'denied'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('member cannot change status', r = 'denied', r);

  PERFORM pg_temp.as_user('0b');
  SELECT count(*) INTO n FROM public.list_feature_requests();
  PERFORM public.set_feature_request_status(rid, 'planned');
  RESET ROLE;
  PERFORM pg_temp.check_('admin lists requests', n >= 2, n::text);
  PERFORM pg_temp.check_('admin sets status', (SELECT status = 'planned' FROM feature_requests WHERE id = rid));

  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM public.set_feature_request_status(rid, 'weird'); r := 'allowed'; EXCEPTION WHEN check_violation THEN r := 'denied'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('bad status refused', r = 'denied', r);

  PERFORM pg_temp.as_user('0c');
  FOR i IN 1..9 LOOP PERFORM public.submit_feature_request('Request ' || i, '', 'other'); END LOOP;
  BEGIN PERFORM public.submit_feature_request('One too many', '', 'other'); r := 'allowed'; EXCEPTION WHEN program_limit_exceeded THEN r := 'denied'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('daily limit of 10', r = 'denied', r);

  BEGIN SET LOCAL ROLE anon; PERFORM public.submit_feature_request('Anon try', '', 'other'); r := 'allowed';
  EXCEPTION WHEN insufficient_privilege THEN r := 'denied'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('anon cannot submit', r = 'denied', r);

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', detail) ORDER BY ok, t_results.name) FROM t_results);
END $$;
