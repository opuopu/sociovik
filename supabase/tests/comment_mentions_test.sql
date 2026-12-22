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
SELECT pg_temp.u(x), 'm' || x || '@mentions.example', now(), 'authenticated', 'authenticated' FROM unnest(ARRAY['0a','0b','0c','0d','0e','0f']) x;
INSERT INTO public.workspaces (id, name, owner_id, timezone) VALUES (pg_temp.u('f1'), 'Mention WS', pg_temp.u('0a'), 'UTC');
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
UPDATE public.publishing_posts SET media_urls = ARRAY['https://p.example/storage/v1/object/public/post-media/' || pg_temp.u('0a') || '/pic.jpg']
  WHERE id = pg_temp.u('b3');

DO $$
DECLARE r text; cid uuid; n int; ids uuid[]; v_ok boolean; x text;
BEGIN
  -- Same answer as can_comment_on_post() for every person.
  FOREACH x IN ARRAY ARRAY['0a','0b','0c','0d','0e','0f'] LOOP
    PERFORM pg_temp.as_user(x);
    v_ok := can_comment_on_post(pg_temp.u('b1'));
    RESET ROLE;
    PERFORM pg_temp.check_('access rule agrees for ' || x, v_ok = user_can_comment_on_post(pg_temp.u(x), pg_temp.u('b1')), v_ok::text);
  END LOOP;

  PERFORM pg_temp.as_user('0b');
  SELECT array_agg(user_id ORDER BY user_id) INTO ids FROM list_post_mentionable(pg_temp.u('b1'));
  SELECT count(*) INTO n FROM list_post_mentionable(pg_temp.u('b1')) WHERE mine;
  RESET ROLE;
  PERFORM pg_temp.check_('list has only the owner and the manager with the account', ids = ARRAY[pg_temp.u('0a'), pg_temp.u('0b')], ids::text);
  PERFORM pg_temp.check_('list marks the reader', n = 1, n::text);

  PERFORM pg_temp.as_user('0c');
  BEGIN PERFORM list_post_mentionable(pg_temp.u('b1')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('member without the account cannot list', r = 'Not allowed', r);
  PERFORM pg_temp.as_user('0c');
  BEGIN PERFORM add_post_comment_mentions(pg_temp.u('b1'), 'hi', ARRAY[pg_temp.u('0a')]); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('member without the account cannot comment', r = 'Not allowed', r);
  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM user_can_comment_on_post(pg_temp.u('0a'), pg_temp.u('b1')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('the rule for any person is not callable by users', r LIKE 'permission denied%', r);

  -- The manager mentions everyone: only the owner has access and is not the writer.
  PERFORM pg_temp.as_user('0b');
  cid := add_post_comment_mentions(pg_temp.u('b1'), '  @Owner please check  ',
    ARRAY[pg_temp.u('0a'), pg_temp.u('0a'), pg_temp.u('0b'), pg_temp.u('0c'), pg_temp.u('0d'), pg_temp.u('0e'), pg_temp.u('0f'), NULL]);
  RESET ROLE;
  PERFORM pg_temp.check_('only people with access are stored', (SELECT mentioned_user_ids = ARRAY[pg_temp.u('0a')] FROM post_comments WHERE id = cid),
    (SELECT mentioned_user_ids::text FROM post_comments WHERE id = cid));
  PERFORM pg_temp.check_('text is trimmed', (SELECT body = '@Owner please check' FROM post_comments WHERE id = cid));
  SELECT count(*) INTO n FROM notifications WHERE user_id = pg_temp.u('0a') AND metadata->>'event' = 'mention' AND type = 'mentioned'
    AND workspace_id = pg_temp.u('f1') AND message = '@Owner please check';
  PERFORM pg_temp.check_('the mentioned owner is told once', n = 1, n::text);
  SELECT count(*) INTO n FROM notifications WHERE user_id IN (pg_temp.u('0b'), pg_temp.u('0c'), pg_temp.u('0d'), pg_temp.u('0e'), pg_temp.u('0f'));
  PERFORM pg_temp.check_('nobody without access, and not the writer, is told', n = 0, n::text);

  -- The person turned mentions off.
  INSERT INTO notification_prefs (user_id, workspace_id, prefs) VALUES (pg_temp.u('0b'), pg_temp.u('f1'),
    '{"pending_review": {"on": false, "mentions": false}}');
  PERFORM pg_temp.as_user('0a');
  cid := add_post_comment_mentions(pg_temp.u('b1'), 'thanks', ARRAY[pg_temp.u('0b')]);
  RESET ROLE;
  PERFORM pg_temp.check_('mention is stored when the person muted it', (SELECT mentioned_user_ids = ARRAY[pg_temp.u('0b')] FROM post_comments WHERE id = cid));
  SELECT count(*) INTO n FROM notifications WHERE user_id = pg_temp.u('0b');
  PERFORM pg_temp.check_('muted mentions write no notification', n = 0, n::text);

  PERFORM pg_temp.as_user('0a');
  cid := add_post_comment_mentions(pg_temp.u('b1'), 'no one', NULL);
  RESET ROLE;
  PERFORM pg_temp.check_('no mentions is fine', (SELECT mentioned_user_ids = '{}' FROM post_comments WHERE id = cid));
  PERFORM pg_temp.as_user('0a');
  BEGIN PERFORM add_post_comment_mentions(pg_temp.u('b1'), '  ', NULL); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('empty comment is refused', r = 'A comment needs 1 to 2000 characters', r);
  PERFORM pg_temp.as_user('0a');
  BEGIN PERFORM add_post_comment_mentions(pg_temp.u('b1'), 'x', (SELECT array_agg(gen_random_uuid()) FROM generate_series(1, 21))); r := 'allowed';
  EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('21 mentions are refused', r = 'A comment can mention at most 20 people', r);
  PERFORM pg_temp.as_user('0a');
  SELECT count(*) INTO n FROM list_post_comments(pg_temp.u('b1'));
  PERFORM add_post_comment(pg_temp.u('b1'), 'old way');
  RESET ROLE;
  PERFORM pg_temp.check_('old functions still work', n = 3, n::text);

  SET LOCAL ROLE anon;
  BEGIN PERFORM add_post_comment_mentions(pg_temp.u('b1'), 'x', NULL); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('anon cannot comment', r LIKE 'permission denied%', r);
  SET LOCAL ROLE anon;
  BEGIN PERFORM list_post_mentionable(pg_temp.u('b1')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('anon cannot list', r LIKE 'permission denied%', r);

  -- The PDF of a waiting post.
  PERFORM pg_temp.as_user('0a');
  v_ok := post_media_locked(pg_temp.u('0a') || '/live file.pdf');
  RESET ROLE;
  PERFORM pg_temp.check_('PDF of a scheduled post is locked', v_ok);
  PERFORM pg_temp.as_user('0a');
  v_ok := post_media_locked(pg_temp.u('0a') || '/draft.pdf');
  RESET ROLE;
  PERFORM pg_temp.check_('PDF of a draft is free', NOT v_ok);
  PERFORM pg_temp.as_user('0a');
  v_ok := post_media_locked(pg_temp.u('0a') || '/pic.jpg');
  RESET ROLE;
  PERFORM pg_temp.check_('image of a scheduled post is still locked', v_ok);
  PERFORM pg_temp.as_user('0a');
  v_ok := post_media_locked(pg_temp.u('0a') || '/other.pdf');
  RESET ROLE;
  PERFORM pg_temp.check_('another file is free', NOT v_ok);
  UPDATE publishing_posts SET status = 'published' WHERE id = pg_temp.u('b3');
  PERFORM pg_temp.as_user('0a');
  v_ok := post_media_locked(pg_temp.u('0a') || '/live file.pdf');
  RESET ROLE;
  PERFORM pg_temp.check_('PDF is free once the post is published', NOT v_ok);

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', detail) ORDER BY ok, t_results.name) FROM t_results);
END $$;
