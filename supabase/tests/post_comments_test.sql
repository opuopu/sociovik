-- Tests for 20261223190000_post_comments.sql. Ends by raising an exception with the results: nothing is saved.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);
CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-0000000000' || p)::uuid $$;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
END $$;
CREATE FUNCTION pg_temp.check_(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, coalesce(p_ok, false), CASE WHEN p_ok THEN '' ELSE p_detail END) $$;

-- 0a owner, 0b manager (account d1 only), 0c content creator (account d2 only), 0d client, 0f outsider
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.u(x), 'c' || x || '@comments.example', now(), 'authenticated', 'authenticated' FROM unnest(ARRAY['0a','0b','0c','0d','0f']) x;
INSERT INTO public.workspaces (id, name, owner_id, timezone) VALUES (pg_temp.u('f1'), 'Comment WS', pg_temp.u('0a'), 'UTC');
INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
  (pg_temp.u('f1'), pg_temp.u('0a'), 'admin', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0b'), 'manager', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0c'), 'content_creator', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0d'), 'client', 'active', '{}');
INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, external_id, access_token, is_active, connection_status) VALUES
  (pg_temp.u('d1'), pg_temp.u('0a'), pg_temp.u('f1'), 'facebook', 'd1', 'x1', 'T', true, 'connected'),
  (pg_temp.u('d2'), pg_temp.u('0a'), pg_temp.u('f1'), 'facebook', 'd2', 'x2', 'T', true, 'connected');
INSERT INTO public.member_account_access (workspace_id, user_id, account_id) VALUES
  (pg_temp.u('f1'), pg_temp.u('0b'), pg_temp.u('d1')), (pg_temp.u('f1'), pg_temp.u('0c'), pg_temp.u('d2'));
INSERT INTO public.publishing_posts (id, user_id, workspace_id, social_account_id, platform, content, status) VALUES
  (pg_temp.u('b1'), pg_temp.u('0a'), pg_temp.u('f1'), pg_temp.u('d1'), 'facebook', 'one', 'draft');

DO $$
DECLARE r text; cid uuid; n int;
BEGIN
  PERFORM pg_temp.as_user('0b');
  cid := add_post_comment(pg_temp.u('b1'), '  Please check the link  ');
  RESET ROLE;
  PERFORM pg_temp.check_('manager with the account comments', cid IS NOT NULL);
  PERFORM pg_temp.check_('text is trimmed', (SELECT body = 'Please check the link' FROM post_comments WHERE id = cid));

  PERFORM pg_temp.as_user('0c');
  BEGIN PERFORM add_post_comment(pg_temp.u('b1'), 'hi'); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('member without the account cannot comment', r = 'Not allowed', r);

  PERFORM pg_temp.as_user('0d');
  BEGIN PERFORM add_post_comment(pg_temp.u('b1'), 'hi'); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('client cannot comment', r = 'Not allowed', r);

  PERFORM pg_temp.as_user('0f');
  BEGIN PERFORM list_post_comments(pg_temp.u('b1')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('outsider cannot read', r = 'Not allowed', r);

  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM add_post_comment(pg_temp.u('b1'), '   '); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('empty comment is refused', r = 'A comment needs 1 to 2000 characters', r);
  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM add_post_comment(pg_temp.u('b1'), repeat('a', 2001)); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('2001 characters are refused', r = 'A comment needs 1 to 2000 characters', r);

  PERFORM pg_temp.as_user('0a');
  SELECT count(*) INTO n FROM list_post_comments(pg_temp.u('b1'));
  RESET ROLE;
  PERFORM pg_temp.check_('owner of the post reads the thread', n = 1, n::text);
  PERFORM pg_temp.as_user('0a');
  SELECT count(*) INTO n FROM list_post_comments(pg_temp.u('b1')) WHERE can_delete AND NOT mine;
  RESET ROLE;
  PERFORM pg_temp.check_('admin may delete the comment of another', n = 1, n::text);

  PERFORM pg_temp.as_user('0b');
  BEGIN SELECT count(*) INTO n FROM post_comments; r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('no direct table read', r LIKE 'permission denied%', r);

  PERFORM pg_temp.as_user('0f');
  BEGIN PERFORM delete_post_comment(cid); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('outsider cannot delete', r = 'Not allowed', r);

  PERFORM pg_temp.as_user('0b');
  PERFORM delete_post_comment(cid);
  RESET ROLE;
  PERFORM pg_temp.check_('author deletes own comment', NOT EXISTS (SELECT 1 FROM post_comments WHERE id = cid));

  SET LOCAL ROLE anon;
  BEGIN PERFORM list_post_comments(pg_temp.u('b1')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('anon has no access', r LIKE 'permission denied%', r);

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', detail) ORDER BY ok, t_results.name) FROM t_results);
END $$;
