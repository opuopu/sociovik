-- Tests for 20261224020000_comment_mentions.sql. Ends by raising an exception with the results: nothing is saved.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);
CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-0000000000' || p)::uuid $$;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
END $$;
CREATE FUNCTION pg_temp.check_(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, coalesce(p_ok, false), CASE WHEN p_ok THEN '' ELSE p_detail END) $$;

-- 0a owner, 0b manager (account d1 only), 0c content creator (account d2 only), 0d client, 0e suspended member, 0f outsider
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.u(x), 'm' || x || '@counts.example', now(), 'authenticated', 'authenticated' FROM unnest(ARRAY['0a','0b','0c','0d','0e','0f']) x;
INSERT INTO public.workspaces (id, name, owner_id, timezone) VALUES (pg_temp.u('f1'), 'Counts WS', pg_temp.u('0a'), 'UTC');
INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
  (pg_temp.u('f1'), pg_temp.u('0a'), 'admin', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0b'), 'manager', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0c'), 'content_creator', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0d'), 'client', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0e'), 'manager', 'suspended', '{}');
INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, external_id, access_token, is_active, connection_status) VALUES
  (pg_temp.u('d1'), pg_temp.u('0a'), pg_temp.u('f1'), 'facebook', 'd1', 'x1', 'T', true, 'connected'),
  (pg_temp.u('d2'), pg_temp.u('0a'), pg_temp.u('f1'), 'facebook', 'd2', 'x2', 'T', true, 'connected');
INSERT INTO public.member_account_access (workspace_id, user_id, account_id) VALUES
  (pg_temp.u('f1'), pg_temp.u('0b'), pg_temp.u('d1')), (pg_temp.u('f1'), pg_temp.u('0c'), pg_temp.u('d2')),
  (pg_temp.u('f1'), pg_temp.u('0e'), pg_temp.u('d1'));
INSERT INTO public.publishing_posts (id, user_id, workspace_id, social_account_id, platform, content, status, metadata) VALUES
  (pg_temp.u('b1'), pg_temp.u('0a'), pg_temp.u('f1'), pg_temp.u('d1'), 'facebook', 'one', 'draft', '{}'),
  (pg_temp.u('b2'), pg_temp.u('0a'), pg_temp.u('f1'), pg_temp.u('d1'), 'linkedin', 'doc draft', 'draft',
    jsonb_build_object('linkedin', jsonb_build_object('document', jsonb_build_object('url',
      'https://p.example/storage/v1/object/public/post-media/' || pg_temp.u('0a') || '/draft.pdf')))),
  (pg_temp.u('b3'), pg_temp.u('0a'), pg_temp.u('f1'), pg_temp.u('d1'), 'linkedin', 'doc scheduled', 'scheduled',
    jsonb_build_object('linkedin', jsonb_build_object('document', jsonb_build_object('url',
      ' https://p.example/storage/v1/object/public/post-media/' || pg_temp.u('0a') || '/a/../live%20file.pdf?x=1'))));

DO $$
DECLARE n int; r text; c bigint; lk text; x text; ids uuid[];
BEGIN
  PERFORM pg_temp.as_user('0a');
  PERFORM add_post_comment(pg_temp.u('b1'), 'one');
  PERFORM add_post_comment(pg_temp.u('b1'), 'two');
  PERFORM add_post_comment(pg_temp.u('b2'), 'three');
  RESET ROLE;

  PERFORM pg_temp.as_user('0a');
  SELECT count INTO c FROM post_comment_counts(ARRAY[pg_temp.u('b1'), pg_temp.u('b2'), pg_temp.u('b3')]) WHERE post_id = pg_temp.u('b1');
  SELECT count(*) INTO n FROM post_comment_counts(ARRAY[pg_temp.u('b1'), pg_temp.u('b2'), pg_temp.u('b3'), pg_temp.u('b1')]);
  RESET ROLE;
  PERFORM pg_temp.check_('owner: b1 has 2', c = 2, c::text);
  PERFORM pg_temp.check_('owner: one row per post, duplicates dropped', n = 3, n::text);

  PERFORM pg_temp.as_user('0a');
  SELECT count INTO c FROM post_comment_counts(ARRAY[pg_temp.u('b3')]);
  RESET ROLE;
  PERFORM pg_temp.check_('post without comments shows 0', c = 0, c::text);

  FOREACH x IN ARRAY ARRAY['0c','0d','0e','0f'] LOOP
    PERFORM pg_temp.as_user(x);
    SELECT count(*) INTO n FROM post_comment_counts(ARRAY[pg_temp.u('b1'), pg_temp.u('b2')]);
    RESET ROLE;
    PERFORM pg_temp.check_('no counts of posts ' || x || ' cannot open', n = 0, n::text);
  END LOOP;

  PERFORM pg_temp.as_user('0b');
  SELECT count(*) INTO n FROM post_comment_counts(ARRAY[pg_temp.u('b1')]);
  RESET ROLE;
  PERFORM pg_temp.check_('manager with the account sees counts', n = 1, n::text);

  PERFORM pg_temp.as_user('0a');
  SELECT array_agg(gen_random_uuid()) INTO ids FROM generate_series(1, 201);
  BEGIN PERFORM post_comment_counts(ids); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('201 ids refused', r LIKE 'Ask for at most 200%', r);
  PERFORM pg_temp.as_user('0a');
  SELECT array_agg(gen_random_uuid()) INTO ids FROM generate_series(1, 200);
  SELECT count(*) INTO n FROM post_comment_counts(ids);
  RESET ROLE;
  PERFORM pg_temp.check_('200 unknown ids give nothing', n = 0, n::text);

  BEGIN SET LOCAL ROLE anon; PERFORM post_comment_counts(ARRAY[pg_temp.u('b1')]); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('anon cannot ask', r <> 'allowed', r);

  -- The mention notice opens the comments of the post.
  PERFORM pg_temp.as_user('0a');
  PERFORM add_post_comment_mentions(pg_temp.u('b1'), 'hi', ARRAY[pg_temp.u('0b')]);
  RESET ROLE;
  SELECT n.action_url INTO lk FROM public.notifications n WHERE n.user_id = pg_temp.u('0b') ORDER BY n.created_at DESC LIMIT 1;
  PERFORM pg_temp.check_('notice link opens the comments', lk = '/dashboard/publish/posts?post=' || pg_temp.u('b1') || '&comments=1', coalesce(lk, 'null'));

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', detail) ORDER BY ok, t_results.name) FROM t_results);
END $$;
