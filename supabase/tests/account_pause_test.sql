-- Tests for 20261222180000_account_pause.sql. Ends by raising an exception with the results: nothing is saved.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);
CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-0000000000' || p)::uuid $$;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
END $$;
CREATE FUNCTION pg_temp.check_(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, coalesce(p_ok, false), CASE WHEN p_ok THEN '' ELSE p_detail END) $$;

-- 0a owner/admin, 0b connected d2, 0c creator (no manage), 0f outsider
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.u(x), 'p' || x || '@pause.example', now(), 'authenticated', 'authenticated' FROM unnest(ARRAY['0a','0b','0c','0f']) x;
INSERT INTO public.workspaces (id, name, owner_id) VALUES (pg_temp.u('f1'), 'Pause WS', pg_temp.u('0a'));
INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
  (pg_temp.u('f1'), pg_temp.u('0a'), 'admin', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0b'), 'manager', 'active', '{analytics,inbox,library}'),
  (pg_temp.u('f1'), pg_temp.u('0c'), 'content_creator', 'active', '{}');
INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, external_id, access_token, is_active, connection_status) VALUES
  (pg_temp.u('d1'), pg_temp.u('0a'), pg_temp.u('f1'), 'facebook', 'd1', 'x1', 'T', true, 'connected'),
  (pg_temp.u('d2'), pg_temp.u('0b'), pg_temp.u('f1'), 'facebook', 'd2', 'x2', 'T', true, 'connected');
INSERT INTO public.member_account_access (workspace_id, user_id, account_id) VALUES (pg_temp.u('f1'), pg_temp.u('0c'), pg_temp.u('d1'));
INSERT INTO public.publishing_posts (id, user_id, workspace_id, social_account_id, platform, content, status, scheduled_at) VALUES
  (pg_temp.u('b1'), pg_temp.u('0a'), pg_temp.u('f1'), pg_temp.u('d1'), 'facebook', 'x', 'scheduled', now() - interval '1 hour'),
  (pg_temp.u('b2'), pg_temp.u('0a'), pg_temp.u('f1'), pg_temp.u('d2'), 'facebook', 'x', 'scheduled', now() - interval '1 hour');

DO $$
DECLARE r text; n int; st text;
BEGIN
  -- default
  PERFORM pg_temp.check_('default is not paused', (SELECT NOT posting_paused AND paused_at IS NULL FROM social_accounts WHERE id = pg_temp.u('d1')));

  -- rights
  PERFORM pg_temp.as_user('0c');
  BEGIN PERFORM set_account_paused(pg_temp.u('d1'), true); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('member without manage right cannot pause', r = 'Not allowed', r);

  PERFORM pg_temp.as_user('0f');
  BEGIN PERFORM set_account_paused(pg_temp.u('d1'), true); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('outsider cannot pause', r = 'Not allowed', r);

  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM set_account_paused(pg_temp.u('d1'), true); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('manager cannot pause an account of the owner', r = 'Not allowed', r);

  PERFORM pg_temp.as_user('0b');
  PERFORM set_account_paused(pg_temp.u('d2'), true);
  RESET ROLE;
  PERFORM pg_temp.check_('connector pauses own shared account', (SELECT posting_paused AND paused_at IS NOT NULL AND paused_by = pg_temp.u('0b') FROM social_accounts WHERE id = pg_temp.u('d2')));

  PERFORM pg_temp.as_user('0a');
  PERFORM set_account_paused(pg_temp.u('d1'), true);
  SELECT overdue_count INTO n FROM account_pause_info(ARRAY[pg_temp.u('d1')]);
  RESET ROLE;
  PERFORM pg_temp.check_('admin pauses and sees the overdue count', n = 1, coalesce(n::text, 'null'));

  -- claim skips both paused accounts, posts stay scheduled
  SET LOCAL ROLE service_role;
  SELECT count(*) INTO n FROM claim_publishing_jobs(10);
  RESET ROLE;
  SELECT string_agg(status, ',') INTO st FROM publishing_posts WHERE id IN (pg_temp.u('b1'), pg_temp.u('b2'));
  PERFORM pg_temp.check_('paused accounts: nothing claimed, posts stay scheduled', n = 0 AND st = 'scheduled,scheduled', n || ' ' || coalesce(st, ''));

  -- play: only that account's post is claimed
  PERFORM pg_temp.as_user('0a');
  PERFORM set_account_paused(pg_temp.u('d1'), false);
  RESET ROLE;
  PERFORM pg_temp.check_('play clears paused_at', (SELECT NOT posting_paused AND paused_at IS NULL FROM social_accounts WHERE id = pg_temp.u('d1')));
  SET LOCAL ROLE service_role;
  SELECT count(*) INTO n FROM claim_publishing_jobs(10);
  RESET ROLE;
  PERFORM pg_temp.check_('after play only the unpaused account post is claimed', n = 1 AND (SELECT status FROM publishing_posts WHERE id = pg_temp.u('b2')) = 'scheduled', n::text);

  -- release a job claimed before the pause
  SET LOCAL ROLE service_role;
  PERFORM release_paused_job((SELECT id FROM publishing_queue WHERE post_id = pg_temp.u('b1')));
  RESET ROLE;
  PERFORM pg_temp.check_('released job is pending and the post scheduled again',
    (SELECT q.status = 'pending' AND q.attempts = 0 AND p.status = 'scheduled' FROM publishing_queue q JOIN publishing_posts p ON p.id = q.post_id WHERE p.id = pg_temp.u('b1')));

  -- members cannot call the release function
  PERFORM pg_temp.as_user('0a');
  BEGIN PERFORM release_paused_job(pg_temp.u('b1')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('release_paused_job is server only', r = 'denied', r);

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', detail) ORDER BY ok, t_results.name) FROM t_results);
END $$;
