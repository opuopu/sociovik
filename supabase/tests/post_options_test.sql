-- Access and next-occurrence tests for 20261222150000_post_options_and_saved_captions.sql.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
-- In the SQL texts #d1 stands for 00000000-0000-4000-8000-0000000000d1.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);
CREATE FUNCTION pg_temp.ids(p_sql text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(p_sql, '#([0-9a-f]{2})', '00000000-0000-4000-8000-0000000000\1', 'g') $$;
CREATE FUNCTION pg_temp.run(p_name text, p_role text, p_claims text, p_expect text, p_sql text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  PERFORM set_config('request.jwt.claims', p_claims, true);
  BEGIN
    EXECUTE format('SET LOCAL ROLE %I', p_role);
    EXECUTE pg_temp.ids(p_sql) INTO r;
  EXCEPTION WHEN OTHERS THEN
    r := CASE WHEN SQLERRM LIKE 'permission denied%' THEN 'no privilege' WHEN SQLERRM LIKE '%row-level security%' THEN 'rls'
      WHEN SQLERRM LIKE '%violates check constraint%' THEN 'check' ELSE SQLERRM END;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, r IS NOT DISTINCT FROM p_expect,
    CASE WHEN r IS DISTINCT FROM p_expect THEN 'got ' || coalesce(r, 'null') ELSE '' END);
END $$;
CREATE FUNCTION pg_temp.expect(p_name text, p_uid text, p_expect text, p_sql text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.run(p_name, CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END,
    CASE WHEN p_uid = '' THEN '{"role":"anon"}' ELSE json_build_object('sub', pg_temp.ids('#' || p_uid), 'role', 'authenticated')::text END,
    p_expect, p_sql) $$;
CREATE FUNCTION pg_temp.server(p_name text, p_expect text, p_sql text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.run(p_name, 'service_role', '{"role":"service_role"}', p_expect, p_sql) $$;
-- A scheduled post of the owner with the given extra columns and values.
CREATE FUNCTION pg_temp.post(p_cols text, p_vals text) RETURNS text LANGUAGE sql AS $$
  SELECT format('INSERT INTO publishing_posts (user_id, workspace_id, social_account_id, platform, content, status, scheduled_at%s)
    VALUES (''#0a'', ''#f1'', ''#d1'', ''facebook'', ''hi'', ''scheduled'', now() + interval ''1 day''%s) RETURNING ''ok''', p_cols, p_vals) $$;

-- 0a owner, 1a admin, 0c content creator, 2c second content creator, 0d client without publish, 0f outsider
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.ids('#' || x)::uuid, 'u' || x || '@opt.example', now(), 'authenticated', 'authenticated'
FROM unnest(ARRAY['0a', '1a', '0c', '2c', '0d', '0f']) x;
DO $$
BEGIN
  EXECUTE pg_temp.ids($q$
    INSERT INTO public.workspaces (id, name, owner_id, timezone) VALUES ('#f1', 'Opt WS', '#0a', 'Asia/Dhaka'), ('#f2', 'Other WS', '#0f', 'UTC');
    INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
      ('#f1', '#0a', 'admin', 'active', '{}'), ('#f1', '#1a', 'admin', 'active', '{}'),
      ('#f1', '#0c', 'content_creator', 'active', '{}'), ('#f1', '#2c', 'content_creator', 'active', '{}'),
      ('#f1', '#0d', 'client', 'active', '{}');
    INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, account_display_name, external_id, access_token, is_active, connection_status) VALUES
      ('#d1', '#0a', '#f1', 'facebook', 'd1', 'Alpha', 't1', 'S', true, 'connected');
  $q$);
END $$;

DO $$
DECLARE v uuid; v2 uuid; cnt int; r record;
BEGIN
  -- Recurrence rules
  PERFORM pg_temp.expect('weekly rule with count', '0a', 'ok', pg_temp.post(', recurrence', ', ''{"freq":"weekly","interval":2,"count":5}''::jsonb'));
  PERFORM pg_temp.expect('monthly rule with until date and zone', '0a', 'ok',
    pg_temp.post(', recurrence', ', ''{"freq":"monthly","interval":1,"until":"2027-06-30","timezone":"Asia/Dhaka"}''::jsonb'));
  PERFORM pg_temp.expect('unknown frequency', '0a', 'check', pg_temp.post(', recurrence', ', ''{"freq":"hourly","interval":1}''::jsonb'));
  PERFORM pg_temp.expect('interval 0', '0a', 'check', pg_temp.post(', recurrence', ', ''{"freq":"daily","interval":0}''::jsonb'));
  PERFORM pg_temp.expect('interval as text', '0a', 'check', pg_temp.post(', recurrence', ', ''{"freq":"daily","interval":"1"}''::jsonb'));
  PERFORM pg_temp.expect('extra key', '0a', 'check', pg_temp.post(', recurrence', ', ''{"freq":"daily","interval":1,"x":1}''::jsonb'));
  PERFORM pg_temp.expect('count 1', '0a', 'check', pg_temp.post(', recurrence', ', ''{"freq":"daily","interval":1,"count":1}''::jsonb'));
  PERFORM pg_temp.expect('bad until', '0a', 'check', pg_temp.post(', recurrence', ', ''{"freq":"daily","interval":1,"until":"soon"}''::jsonb'));

  -- Other options
  PERFORM pg_temp.expect('first comment, alt texts and thumbnail', '0a', 'ok',
    pg_temp.post(', first_comment, media_alt_texts, video_thumbnail_url', ', ''More in the comments'', ''{"A red bike",""}'', ''https://cdn.example/t.jpg'''));
  PERFORM pg_temp.expect('first comment too long', '0a', 'check', pg_temp.post(', first_comment', ', repeat(''x'', 2201)'));
  PERFORM pg_temp.expect('21 alt texts', '0a', 'check', pg_temp.post(', media_alt_texts', ', array_fill(''a''::text, ARRAY[21])'));
  PERFORM pg_temp.expect('alt text too long', '0a', 'check', pg_temp.post(', media_alt_texts', ', ARRAY[repeat(''a'', 1001)]'));
  PERFORM pg_temp.expect('thumbnail over http', '0a', 'check', pg_temp.post(', video_thumbnail_url', ', ''http://cdn.example/t.jpg'''));

  -- Server columns
  PERFORM pg_temp.expect('user sets the index', '0a', 'Not allowed', pg_temp.post(', recurrence_index', ', 3'));
  PERFORM pg_temp.expect('user sets extras', '0a', 'Not allowed', pg_temp.post(', publish_extras', ', ''{"first_comment":{"status":"posted"}}'''));
  PERFORM pg_temp.expect('user changes the index later', '0a', 'Not allowed',
    'UPDATE publishing_posts SET recurrence_index = 9 WHERE first_comment = ''More in the comments'' RETURNING ''ok''');
  PERFORM pg_temp.expect('user changes the comment of a scheduled post', '0a', 'ok',
    'UPDATE publishing_posts SET first_comment = ''Link below'' WHERE first_comment = ''More in the comments'' RETURNING ''ok''');

  -- Next occurrence
  SELECT id INTO v FROM publishing_posts WHERE recurrence->>'count' = '5';
  PERFORM pg_temp.expect('a user cannot make occurrences', '0a', 'no privilege',
    format('SELECT public.create_next_occurrence(%L, 1, now() + interval ''7 days'')::text', v));
  PERFORM pg_temp.server('not before it is published', NULL,
    format('SELECT public.create_next_occurrence(%L, 1, now() + interval ''7 days'')::text', v));
  UPDATE publishing_posts SET status = 'published', published_at = now(), approval_status = 'approved', reviewed_by = pg_temp.ids('#1a')::uuid,
    reviewed_at = now() WHERE id = v;
  PERFORM pg_temp.expect('published series cannot be edited', '0a', 'Not allowed',
    format('UPDATE publishing_posts SET recurrence = NULL WHERE id = %L RETURNING ''ok''', v));
  PERFORM pg_temp.server('index must move on', NULL, format('SELECT public.create_next_occurrence(%L, 0, now() + interval ''7 days'')::text', v));
  PERFORM pg_temp.server('date must be ahead', NULL, format('SELECT public.create_next_occurrence(%L, 1, now() - interval ''1 minute'')::text', v));
  PERFORM pg_temp.server('count reached', NULL, format('SELECT public.create_next_occurrence(%L, 5, now() + interval ''7 days'')::text', v));
  PERFORM pg_temp.server('next is made', 'true', format('SELECT (public.create_next_occurrence(%L, 1, now() + interval ''14 days'') IS NOT NULL)::text', v));
  SELECT id INTO v2 FROM publishing_posts WHERE recurrence_parent_id = v;
  PERFORM pg_temp.server('a retry returns the same row', v2::text, format('SELECT public.create_next_occurrence(%L, 1, now() + interval ''21 days'')::text', v));
  SELECT count(*) INTO cnt FROM publishing_posts WHERE recurrence_parent_id = v;
  INSERT INTO t_results (name, ok, detail) VALUES ('only one next occurrence', cnt = 1, cnt::text);
  SELECT * INTO r FROM publishing_posts WHERE id = v2;
  INSERT INTO t_results (name, ok, detail) VALUES ('next is scheduled with the series values',
    r.status = 'scheduled' AND r.recurrence_index = 1 AND r.recurrence->>'count' = '5' AND r.approval_status = 'approved'
    AND r.recurrence_anchor_at IS NOT NULL AND r.scheduled_at > now() + interval '13 days' AND r.publish_extras = '{}'::jsonb,
    row_to_json(r)::text);
  INSERT INTO t_results (name, ok, detail) SELECT 'next is in the queue', count(*) = 1, count(*)::text
    FROM publishing_queue WHERE post_id = v2 AND status = 'pending';
  UPDATE publishing_posts SET status = 'published', published_at = now(), recurrence = NULL WHERE id = v2;
  PERFORM pg_temp.server('a series without rule ends', NULL, format('SELECT public.create_next_occurrence(%L, 2, now() + interval ''7 days'')::text', v2));

  -- Saved captions
  PERFORM pg_temp.expect('personal caption, name trimmed', '0c', 'Mine',
    'INSERT INTO saved_captions (user_id, kind, name, text) VALUES (''#0c'', ''caption'', '' Mine '', ''Hello'') RETURNING name');
  PERFORM pg_temp.expect('workspace hashtag group', '0c', 'ok',
    'INSERT INTO saved_captions (workspace_id, user_id, kind, name, text) VALUES (''#f1'', ''#0c'', ''hashtag_group'', ''Tags'', ''#a #b'') RETURNING ''ok''');
  PERFORM pg_temp.expect('owner adds one', '0a', 'ok',
    'INSERT INTO saved_captions (workspace_id, user_id, kind, name, text) VALUES (''#f1'', ''#0a'', ''caption'', ''Owner'', ''x'') RETURNING ''ok''');
  PERFORM pg_temp.expect('wrong kind', '0c', 'check',
    'INSERT INTO saved_captions (user_id, kind, name, text) VALUES (''#0c'', ''note'', ''n'', ''x'') RETURNING ''ok''');
  PERFORM pg_temp.expect('empty name', '0c', 'Enter a name of at most 100 characters',
    'INSERT INTO saved_captions (user_id, kind, name, text) VALUES (''#0c'', ''caption'', ''  '', ''x'') RETURNING ''ok''');
  PERFORM pg_temp.expect('in the name of another', '0c', 'rls',
    'INSERT INTO saved_captions (user_id, kind, name, text) VALUES (''#2c'', ''caption'', ''n'', ''x'') RETURNING ''ok''');
  PERFORM pg_temp.expect('client without publish cannot add', '0d', 'rls',
    'INSERT INTO saved_captions (workspace_id, user_id, kind, name, text) VALUES (''#f1'', ''#0d'', ''caption'', ''n'', ''x'') RETURNING ''ok''');
  PERFORM pg_temp.expect('outsider cannot add to the workspace', '0f', 'rls',
    'INSERT INTO saved_captions (workspace_id, user_id, kind, name, text) VALUES (''#f1'', ''#0f'', ''caption'', ''n'', ''x'') RETURNING ''ok''');
  PERFORM pg_temp.expect('teammate sees workspace items, not personal ones', '2c', '2', 'SELECT count(*)::text FROM saved_captions');
  PERFORM pg_temp.expect('maker sees all three', '0c', '3', 'SELECT count(*)::text FROM saved_captions');
  PERFORM pg_temp.expect('client sees nothing', '0d', '0', 'SELECT count(*)::text FROM saved_captions');
  PERFORM pg_temp.expect('outsider sees nothing', '0f', '0', 'SELECT count(*)::text FROM saved_captions');
  PERFORM pg_temp.expect('anon cannot read', '', 'no privilege', 'SELECT count(*)::text FROM saved_captions');
  PERFORM pg_temp.expect('teammate cannot change it', '2c', '0',
    'WITH x AS (UPDATE saved_captions SET text = ''y'' WHERE name = ''Tags'' RETURNING 1) SELECT count(*)::text FROM x');
  PERFORM pg_temp.expect('maker cannot move it to another user', '0c', 'no privilege',
    'UPDATE saved_captions SET user_id = ''#2c'' WHERE name = ''Tags'' RETURNING ''ok''');
  PERFORM pg_temp.expect('maker changes it', '0c', '1',
    'WITH x AS (UPDATE saved_captions SET text = ''#c'' WHERE name = ''Tags'' RETURNING 1) SELECT count(*)::text FROM x');
  PERFORM pg_temp.expect('admin deletes it', '1a', '1',
    'WITH x AS (DELETE FROM saved_captions WHERE name = ''Tags'' RETURNING 1) SELECT count(*)::text FROM x');
  PERFORM pg_temp.expect('admin cannot delete a personal one', '1a', '0',
    'WITH x AS (DELETE FROM saved_captions WHERE name = ''Mine'' RETURNING 1) SELECT count(*)::text FROM x');

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', CASE WHEN ok THEN '' ELSE left(detail, 300) END) ORDER BY ok, n) FROM t_results);
END $$;
