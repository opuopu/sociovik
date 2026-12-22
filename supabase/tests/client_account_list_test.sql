-- Tests for 20261223200000_client_account_list.sql. Ends by raising an exception with the results: nothing is saved.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);
CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-0000000000' || p)::uuid $$;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
END $$;
CREATE FUNCTION pg_temp.check_(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, coalesce(p_ok, false), CASE WHEN p_ok THEN '' ELSE p_detail END) $$;

-- 0a owner, 0b content creator (account d1 only), 0d client (d1 and d2), 0f outsider
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.u(x), 'k' || x || '@clients.example', now(), 'authenticated', 'authenticated' FROM unnest(ARRAY['0a','0b','0d','0f']) x;
INSERT INTO public.users_profile (id, email, full_name) SELECT pg_temp.u(x), 'k' || x || '@clients.example', 'User ' || x FROM unnest(ARRAY['0a','0b','0d','0f']) x
  ON CONFLICT (id) DO NOTHING;
INSERT INTO public.workspaces (id, name, owner_id, timezone) VALUES (pg_temp.u('f1'), 'Client WS', pg_temp.u('0a'), 'UTC');
INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
  (pg_temp.u('f1'), pg_temp.u('0a'), 'admin', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0b'), 'content_creator', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0d'), 'client', 'active', '{}');
INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, external_id, access_token, is_active, connection_status) VALUES
  (pg_temp.u('d1'), pg_temp.u('0a'), pg_temp.u('f1'), 'facebook', 'd1', 'x1', 'T', true, 'connected'),
  (pg_temp.u('d2'), pg_temp.u('0a'), pg_temp.u('f1'), 'facebook', 'd2', 'x2', 'T', true, 'connected');
INSERT INTO public.member_account_access (workspace_id, user_id, account_id) VALUES
  (pg_temp.u('f1'), pg_temp.u('0b'), pg_temp.u('d1')),
  (pg_temp.u('f1'), pg_temp.u('0d'), pg_temp.u('d1')), (pg_temp.u('f1'), pg_temp.u('0d'), pg_temp.u('d2'));

DO $$
DECLARE n int; r text;
BEGIN
  PERFORM pg_temp.as_user('0a');
  SELECT count(*) INTO n FROM list_client_accounts(pg_temp.u('f1'));
  RESET ROLE;
  PERFORM pg_temp.check_('admin sees both accounts of the client', n = 2, n::text);

  PERFORM pg_temp.as_user('0b');
  SELECT count(*) INTO n FROM list_client_accounts(pg_temp.u('f1'));
  RESET ROLE;
  PERFORM pg_temp.check_('member sees only accounts they may use', n = 1, n::text);

  PERFORM pg_temp.as_user('0d');
  BEGIN PERFORM list_client_accounts(pg_temp.u('f1')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('client cannot list', r = 'Not allowed', r);

  PERFORM pg_temp.as_user('0f');
  BEGIN PERFORM list_client_accounts(pg_temp.u('f1')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('outsider cannot list', r = 'Not allowed', r);

  SET LOCAL ROLE anon;
  BEGIN PERFORM list_client_accounts(pg_temp.u('f1')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('anon has no access', r LIKE 'permission denied%', r);

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', detail) ORDER BY ok, t_results.name) FROM t_results);
END $$;
