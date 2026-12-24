-- Tests for 20261224150000_account_nickname.sql. Ends by raising an exception with the results: nothing is saved.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);
CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-0000000000' || p)::uuid $$;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
END $$;
CREATE FUNCTION pg_temp.check_(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, coalesce(p_ok, false), CASE WHEN p_ok THEN '' ELSE p_detail END) $$;

-- 0a owner, 0b manager (connected d2), 0c creator, 0f outsider
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.u(x), 'p' || x || '@nick.example', now(), 'authenticated', 'authenticated' FROM unnest(ARRAY['0a','0b','0c','0f']) x;
INSERT INTO public.workspaces (id, name, owner_id) VALUES (pg_temp.u('f1'), 'Nick WS', pg_temp.u('0a'));
INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
  (pg_temp.u('f1'), pg_temp.u('0a'), 'admin', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0b'), 'manager', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0c'), 'content_creator', 'active', '{}');
INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, account_display_name, external_id, access_token, is_active, connection_status) VALUES
  (pg_temp.u('d1'), pg_temp.u('0a'), pg_temp.u('f1'), 'facebook', 'd1', 'Page One', 'n1', 'T', true, 'connected'),
  (pg_temp.u('d2'), pg_temp.u('0b'), pg_temp.u('f1'), 'facebook', 'd2', 'Page Two', 'n2', 'T', true, 'connected');
INSERT INTO public.member_account_access (workspace_id, user_id, account_id) VALUES (pg_temp.u('f1'), pg_temp.u('0c'), pg_temp.u('d1'));
INSERT INTO public.publishing_posts (user_id, workspace_id, social_account_id, platform, content, status, scheduled_at) VALUES
  (pg_temp.u('0a'), pg_temp.u('f1'), pg_temp.u('d1'), 'facebook', 'x', 'scheduled', now() + interval '1 day'),
  (pg_temp.u('0a'), pg_temp.u('f1'), pg_temp.u('d1'), 'facebook', 'x', 'draft', NULL);

DO $$
DECLARE r text; n int; who text;
BEGIN
  FOREACH who IN ARRAY ARRAY['0b', '0c', '0f'] LOOP
    PERFORM pg_temp.as_user(who);
    BEGIN PERFORM rename_account(pg_temp.u('f1'), pg_temp.u('d1'), 'Hacked'); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
    RESET ROLE;
    PERFORM pg_temp.check_(who || ' cannot rename the owner account', r = 'Not allowed', r);
    PERFORM pg_temp.as_user(who);
    BEGIN PERFORM account_pending_posts(pg_temp.u('f1'), ARRAY[pg_temp.u('d1')]); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
    RESET ROLE;
    PERFORM pg_temp.check_(who || ' cannot count posts of the owner account', r = 'Not allowed', r);
  END LOOP;

  PERFORM pg_temp.as_user('0b');
  PERFORM rename_account(pg_temp.u('f1'), pg_temp.u('d2'), '  Mine  ');
  RESET ROLE;
  PERFORM pg_temp.check_('connector renames own account',
    (SELECT account_display_name = 'Mine' AND network_name = 'Page Two' FROM social_accounts WHERE id = pg_temp.u('d2')));

  PERFORM pg_temp.as_user('0a');
  PERFORM rename_account(pg_temp.u('f1'), pg_temp.u('d1'), 'Client page');
  SELECT account_pending_posts(pg_temp.u('f1'), ARRAY[pg_temp.u('d1')]) INTO n;
  RESET ROLE;
  PERFORM pg_temp.check_('only the scheduled post is counted', n = 1, n::text);

  -- a reconnect writes the network name again
  UPDATE social_accounts SET account_display_name = 'Page One New' WHERE id = pg_temp.u('d1');
  PERFORM pg_temp.check_('reconnect keeps the nickname',
    (SELECT account_display_name = 'Client page' AND network_name = 'Page One New' FROM social_accounts WHERE id = pg_temp.u('d1')));

  PERFORM pg_temp.as_user('0a');
  PERFORM rename_account(pg_temp.u('f1'), pg_temp.u('d1'), '');
  RESET ROLE;
  PERFORM pg_temp.check_('empty name restores the network name',
    (SELECT account_display_name = 'Page One New' AND nickname IS NULL FROM social_accounts WHERE id = pg_temp.u('d1')));

  PERFORM pg_temp.as_user('0a');
  BEGIN PERFORM rename_account(pg_temp.u('f1'), pg_temp.u('d1'), repeat('x', 81)); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('long name is refused', r <> 'allowed', r);

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', detail) ORDER BY ok, t_results.name) FROM t_results);
END $$;
