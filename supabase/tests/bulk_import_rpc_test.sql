-- Tests for 20261223280000_bulk_import_rpc.sql (ADR-034).
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
-- In the SQL texts #d1 stands for 00000000-0000-4000-8000-0000000000d1, @fut for a time in two days, @past for yesterday.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);

CREATE FUNCTION pg_temp.ids(p_sql text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT regexp_replace(
    replace(replace(p_sql,
      '@fut', to_char((now() + interval '2 days') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')),
      '@past', to_char((now() - interval '1 day') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')),
    '#([0-9a-f]{2})', '00000000-0000-4000-8000-0000000000\1', 'g') $$;
CREATE FUNCTION pg_temp.run(p_name text, p_role text, p_claims text, p_expect text, p_sql text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  PERFORM set_config('request.jwt.claims', p_claims, true);
  BEGIN
    EXECUTE format('SET LOCAL ROLE %I', p_role);
    EXECUTE pg_temp.ids(p_sql) INTO r;
  EXCEPTION WHEN OTHERS THEN
    r := CASE WHEN SQLERRM LIKE 'permission denied%' THEN 'no privilege' WHEN SQLERRM LIKE '%row-level security%' THEN 'rls' ELSE SQLERRM END;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, r IS NOT DISTINCT FROM p_expect,
    CASE WHEN r IS DISTINCT FROM p_expect THEN 'got ' || coalesce(r, 'null') ELSE '' END);
END $$;
CREATE FUNCTION pg_temp.as_user(p_name text, p_uid text, p_expect text, p_sql text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.run(p_name, 'authenticated',
    json_build_object('sub', pg_temp.ids('#' || p_uid), 'role', 'authenticated', 'aal', 'aal1')::text, p_expect, p_sql) $$;
CREATE FUNCTION pg_temp.server(p_name text, p_expect text, p_sql text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.run(p_name, 'service_role', '{"role":"service_role"}', p_expect, p_sql) $$;

-- 0a owner, 0e manager, 0c content scheduler (needs approval), 0d client who may publish, 0f owner of another workspace
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.ids('#' || x)::uuid, 'u' || x || '@bulk.example', now(), 'authenticated', 'authenticated'
FROM unnest(ARRAY['0a', '0e', '0c', '0d', '0f']) x;
DO $$
BEGIN
  EXECUTE pg_temp.ids($q$
    UPDATE public.users_profile SET plan = 'essential' WHERE id IN ('#0a', '#0f');
    INSERT INTO public.workspaces (id, name, owner_id) VALUES ('#f1', 'Bulk WS', '#0a'), ('#f2', 'Other WS', '#0f');
    INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
      ('#f1', '#0a', 'admin', 'active', '{}'), ('#f1', '#0e', 'manager', 'active', '{library}'),
      ('#f1', '#0c', 'content_creator', 'active', '{library}'), ('#f1', '#0d', 'client', 'active', '{publish,library}'),
      ('#f2', '#0f', 'admin', 'active', '{}');
    INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, external_id) VALUES
      ('#d1', '#0a', '#f1', 'facebook', 'd1', 'bx1'), ('#d2', '#0a', '#f1', 'linkedin', 'd2', 'bx2'),
      ('#d3', '#0a', '#f1', 'whatsapp', 'd3', 'bx3'), ('#d6', '#0f', '#f2', 'facebook', 'd6', 'bx6');
    INSERT INTO public.member_account_access (workspace_id, user_id, account_id) VALUES
      ('#f1', '#0c', '#d1'), ('#f1', '#0d', '#d1'), ('#f1', '#0e', '#d1'), ('#f1', '#0e', '#d2');
    INSERT INTO public.library_folders (id, workspace_id, name, created_by) VALUES
      ('#e1', '#f1', 'Imports', '#0a'), ('#e2', '#f2', 'Other', '#0f');
  $q$);
END $$;

DO $$
DECLARE
  lim int := (SELECT least(500, coalesce(bulk_schedule_batch, 500)) FROM public.plan_limits WHERE plan_key = 'essential');
  one text := 'SELECT r->>''error'' FROM jsonb_array_elements(bulk_import_posts(''#f1'', ''%s''::jsonb, ''%s'')) r';
  made text := 'SELECT count(*)::text FROM jsonb_array_elements(bulk_import_posts(''#f1'', ''%s''::jsonb, ''%s'')) r, jsonb_array_elements(r->''items'') i WHERE i->>''result'' = ''created''';
  item text := 'SELECT concat_ws(''/'', i->>''result'', i->>''status'', i->>''approval_status'', i->>''changed'') FROM jsonb_array_elements(bulk_import_posts(''#f1'', ''%s''::jsonb, ''schedule'')) r, jsonb_array_elements(r->''items'') i';
  owner_row text := '[{"key":"k-owner-0001","text":"Owner post","scheduled_at":"@fut","first_comment":"hi","account_ids":["#d1","#d2"],"tags":["#Menu","menu","launch"],"media_urls":["https://cdn.example.com/a.jpg"]}]';
  sched_row text := '[{"key":"k-sched-0001","text":"Sched post","scheduled_at":"@fut","account_ids":["#d1"],"tags":["menu"]}]';
  lib_row text := '[{"key":"lib-row-0001","text":"Caption one","media_urls":["https://cdn.example.com/a.jpg","https://cdn.example.com/b.jpg"],"tags":["libtag"],"folder_id":"#e1"}]';
BEGIN
  -- ==================== Who may call ====================
  PERFORM pg_temp.as_user('anon cannot call it', '0a', 'true', 'SELECT (NOT has_function_privilege(''anon'', ''bulk_import_posts(uuid,jsonb,text)'', ''execute''))::text');
  PERFORM pg_temp.as_user('an outsider is refused', '0f', 'Not allowed', format(one, sched_row, 'schedule'));
  PERFORM pg_temp.as_user('an unknown mode is refused', '0a', 'Unknown mode', format(one, sched_row, 'publish'));
  PERFORM pg_temp.as_user('rows must be a list', '0a', 'Rows are not valid', format(one, '{"key":"k-owner-0001"}', 'schedule'));
  PERFORM pg_temp.as_user('a client cannot import to the library', '0d', 'Not allowed', format(one, lib_row, 'library'));

  -- ==================== Schedule: saving, tags, a second call ====================
  PERFORM pg_temp.as_user('owner: one row on two accounts makes two posts', '0a', '2', format(made, owner_row, 'schedule'));
  PERFORM pg_temp.server('they are scheduled, in the queue, with two tags each', '2/2/4',
    'SELECT concat_ws(''/'', (SELECT count(*) FROM publishing_posts WHERE user_id = ''#0a'' AND status = ''scheduled'' AND first_comment = ''hi'' AND scheduled_at > now()),
       (SELECT count(*) FROM publishing_queue q JOIN publishing_posts p ON p.id = q.post_id WHERE p.user_id = ''#0a''),
       (SELECT count(*) FROM post_tag_links l JOIN publishing_posts p ON p.id = l.post_id WHERE p.user_id = ''#0a''))');
  PERFORM pg_temp.server('(the tag links are lost, as after a failed first try)', '4',
    'WITH d AS (DELETE FROM post_tag_links l USING publishing_posts p WHERE p.id = l.post_id AND p.user_id = ''#0a'' RETURNING 1) SELECT count(*)::text FROM d');
  PERFORM pg_temp.as_user('the same rows again save nothing new', '0a', '0', format(made, owner_row, 'schedule'));
  PERFORM pg_temp.server('still two posts, and the tag links are back', '2/4',
    'SELECT concat_ws(''/'', (SELECT count(*) FROM publishing_posts WHERE user_id = ''#0a''),
       (SELECT count(*) FROM post_tag_links l JOIN publishing_posts p ON p.id = l.post_id WHERE p.user_id = ''#0a''))');

  -- ==================== Rights on accounts (ADR-007) ====================
  PERFORM pg_temp.as_user('scheduler: an account not assigned is refused', '0c', 'You cannot post to this account',
    format(one, '[{"key":"k-right-0001","text":"x","scheduled_at":"@fut","account_ids":["#d2"]}]', 'schedule'));
  PERFORM pg_temp.as_user('scheduler: an account of another workspace is refused', '0c', 'You cannot post to this account',
    format(one, '[{"key":"k-right-0002","text":"x","scheduled_at":"@fut","account_ids":["#d6"]}]', 'schedule'));
  PERFORM pg_temp.as_user('owner: an account of another workspace is refused', '0a', 'You cannot post to this account',
    format(one, '[{"key":"k-right-0003","text":"x","scheduled_at":"@fut","account_ids":["#d6"]}]', 'schedule'));
  PERFORM pg_temp.as_user('owner: a WhatsApp account is refused', '0a', 'You cannot post to this account',
    format(one, '[{"key":"k-right-0004","text":"x","scheduled_at":"@fut","account_ids":["#d3"]}]', 'schedule'));
  PERFORM pg_temp.as_user('an account that does not exist gets the same answer', '0a', 'You cannot post to this account',
    format(one, '[{"key":"k-right-0005","text":"x","scheduled_at":"@fut","account_ids":["#99"]}]', 'schedule'));
  PERFORM pg_temp.as_user('one refused account refuses the whole row', '0a', 'You cannot post to this account',
    format(one, '[{"key":"k-right-0006","text":"Mixed row","scheduled_at":"@fut","account_ids":["#d1","#d6"]}]', 'schedule'));
  PERFORM pg_temp.server('and nothing of that row is saved', '0', 'SELECT count(*)::text FROM publishing_posts WHERE content = ''Mixed row''');

  -- ==================== Approval ====================
  PERFORM pg_temp.as_user('scheduler: the post is a draft that waits for approval', '0c', 'created/draft/pending/false', format(item, sched_row));
  PERFORM pg_temp.server('it is stored as waiting, with its time and its tag', 'draft/pending/t/t/1',
    'SELECT concat_ws(''/'', status, approval_status, approval_requested_at IS NOT NULL, scheduled_at > now(),
       (SELECT count(*) FROM post_tag_links l WHERE l.post_id = p.id)) FROM publishing_posts p WHERE user_id = ''#0c''');
  PERFORM pg_temp.as_user('scheduler: a new tag is refused', '0c', 'The tag "brandnew" does not exist, and your role cannot create tags',
    format(one, '[{"key":"k-tag-00001","text":"Tag row","scheduled_at":"@fut","account_ids":["#d1"],"tags":["brandnew"]}]', 'schedule'));
  PERFORM pg_temp.server('and that row is not saved', '0', 'SELECT count(*)::text FROM publishing_posts WHERE content = ''Tag row''');
  PERFORM pg_temp.as_user('manager: a new tag is made and the post is scheduled', '0e', 'created/scheduled/none/false',
    format(item, '[{"key":"k-tag-00002","text":"Manager row","scheduled_at":"@fut","account_ids":["#d2"],"tags":["brandnew"]}]'));
  PERFORM pg_temp.server('(the waiting post falls back to a plain draft)', 'none',
    'UPDATE publishing_posts SET approval_status = ''none'', approval_requested_at = NULL WHERE user_id = ''#0c'' RETURNING approval_status');
  PERFORM pg_temp.as_user('scheduler: the second call sends that draft for approval', '0c', 'existing/draft/pending/true', format(item, sched_row));
  PERFORM pg_temp.server('one post only, and it waits', '1/pending',
    'SELECT concat_ws(''/'', count(*), min(approval_status)) FROM publishing_posts WHERE user_id = ''#0c''');
  PERFORM pg_temp.as_user('client who may publish: a draft row stays a draft', '0d', 'created/draft/none/false',
    format(item, '[{"key":"k-client-001","text":"Client draft","status":"draft","account_ids":["#d1"]}]'));

  -- ==================== Bad rows: each is refused alone ====================
  PERFORM pg_temp.as_user('bad rows come back with their reason, the good row is saved', '0a',
    'The time is in the past|Status is not valid|Media link is not a public web address|Media link is not a public web address|A post can have 10 media files at most|This row has no key|The row has no text and no media|ok|Same row twice|Choose at least one account|Date or time is not valid|Use one video, or several images|The text is too long|The first comment is too long|Date and time are missing',
    $s$SELECT string_agg(coalesce(r->>'error', 'ok'), '|' ORDER BY o) FROM jsonb_array_elements(bulk_import_posts('#f1', jsonb_build_array(
      '{"key":"k-bad-00001","text":"x","scheduled_at":"@past","account_ids":["#d1"]}'::jsonb,
      '{"key":"k-bad-00002","text":"x","scheduled_at":"@fut","account_ids":["#d1"],"status":"published"}'::jsonb,
      '{"key":"k-bad-00003","text":"x","scheduled_at":"@fut","account_ids":["#d1"],"media_urls":["ftp://example.com/a.jpg"]}'::jsonb,
      '{"key":"k-bad-00004","text":"x","scheduled_at":"@fut","account_ids":["#d1"],"media_urls":["http://192.168.1.5/a.jpg"]}'::jsonb,
      jsonb_build_object('key', 'k-bad-00005', 'text', 'x', 'scheduled_at', '@fut', 'account_ids', jsonb_build_array('#d1'),
        'media_urls', (SELECT jsonb_agg('https://cdn.example.com/' || g || '.jpg') FROM generate_series(1, 11) g)),
      '{"text":"x","scheduled_at":"@fut","account_ids":["#d1"]}'::jsonb,
      '{"key":"k-bad-00007","text":"  ","scheduled_at":"@fut","account_ids":["#d1"]}'::jsonb,
      '{"key":"k-good-00001","text":"Good row","scheduled_at":"@fut","account_ids":["#d1"]}'::jsonb,
      '{"key":"k-good-00001","text":"Good row","scheduled_at":"@fut","account_ids":["#d1"]}'::jsonb,
      '{"key":"k-bad-00010","text":"x","scheduled_at":"@fut","account_ids":[]}'::jsonb,
      '{"key":"k-bad-00011","text":"x","scheduled_at":"tomorrow","account_ids":["#d1"]}'::jsonb,
      '{"key":"k-bad-00012","text":"x","scheduled_at":"@fut","account_ids":["#d1"],"media_urls":["https://cdn.example.com/a.mp4","https://cdn.example.com/b.mp4"]}'::jsonb,
      jsonb_build_object('key', 'k-bad-00013', 'text', repeat('x', 63207), 'scheduled_at', '@fut', 'account_ids', jsonb_build_array('#d1')),
      jsonb_build_object('key', 'k-bad-00014', 'text', 'x', 'first_comment', repeat('c', 2201), 'scheduled_at', '@fut', 'account_ids', jsonb_build_array('#d1')),
      '{"key":"k-bad-00015","text":"x","account_ids":["#d1"]}'::jsonb
    ), 'schedule')) WITH ORDINALITY AS t(r, o)$s$);
  PERFORM pg_temp.server('only the good row of that call is saved', '1/0',
    'SELECT concat_ws(''/'', (SELECT count(*) FROM publishing_posts WHERE content = ''Good row''), (SELECT count(*) FROM publishing_posts WHERE user_id = ''#0a'' AND content = ''x''))');
  PERFORM pg_temp.as_user('web addresses: public ones pass, private and odd ones do not', '0a', 't,t,f,f,f,f,f,f,f,f,t,f,f',
    $s$SELECT concat_ws(',', bulk_import_url_ok('https://cdn.example.com/a.jpg'), bulk_import_url_ok('http://example.com:8080/x?y=1'),
      bulk_import_url_ok('https://user:pw@example.com/a'), bulk_import_url_ok('http://localhost/a'), bulk_import_url_ok('http://10.0.0.1/a'),
      bulk_import_url_ok('http://169.254.169.254/latest'), bulk_import_url_ok('http://[::1]/a'), bulk_import_url_ok('http://2130706433/a'),
      bulk_import_url_ok('http://0x7f.0.0.1/a'), bulk_import_url_ok('javascript:alert(1)'), bulk_import_url_ok('http://8.8.8.8/a.jpg'),
      bulk_import_url_ok('https://db.internal/a'), bulk_import_url_ok('https://example.com/a b.jpg'))$s$);

  -- ==================== Library ====================
  PERFORM pg_temp.as_user('library: a caption and two media links are saved', '0a', '3', format(made, lib_row, 'library'));
  PERFORM pg_temp.as_user('library: the same row again saves nothing new', '0a', '0', format(made, lib_row, 'library'));
  PERFORM pg_temp.server('one caption, two media items, three tag links, in the folder', '1/2/3',
    'SELECT concat_ws(''/'', (SELECT count(*) FROM ai_content_library WHERE workspace_id = ''#f1'' AND folder_id = ''#e1''),
       (SELECT count(*) FROM media_library WHERE workspace_id = ''#f1'' AND folder_id = ''#e1'' AND file_type = ''image''),
       (SELECT count(*) FROM library_item_tags WHERE workspace_id = ''#f1''))');
  PERFORM pg_temp.as_user('library: a folder of another workspace is refused', '0a', 'Folder not found in this workspace',
    format(one, '[{"key":"lib-row-0002","text":"Other folder","folder_id":"#e2"}]', 'library'));
  PERFORM pg_temp.as_user('library: a scheduler with the library option may import', '0c', '1',
    format(made, '[{"key":"lib-row-0003","text":"Scheduler caption","tags":["schedlib"]}]', 'library'));
  PERFORM pg_temp.as_user('library: a caption over 5000 characters is refused', '0a', 'The text is too long',
    $s$SELECT r->>'error' FROM jsonb_array_elements(bulk_import_posts('#f1', jsonb_build_array(jsonb_build_object('key', 'lib-row-0004', 'text', repeat('y', 5001))), 'library')) r$s$);

  -- ==================== Limits ====================
  PERFORM pg_temp.as_user('more rows than the plan allows are refused', '0a', 'You can import ' || lim || ' rows at a time',
    format($s$SELECT bulk_import_posts('#f1', (SELECT jsonb_agg(jsonb_build_object('key', 'k-limit-' || lpad(g::text, 5, '0'))) FROM generate_series(1, %s) g), 'schedule')::text$s$, lim + 1));
  UPDATE public.plan_limits SET bulk_schedule_batch = 2 WHERE plan_key = 'essential';
  PERFORM pg_temp.as_user('a member is held to the plan of the owner', '0c', 'You can import 2 rows at a time',
    $s$SELECT bulk_import_posts('#f1', (SELECT jsonb_agg(jsonb_build_object('key', 'k-limit-' || lpad(g::text, 5, '0'))) FROM generate_series(1, 3) g), 'library')::text$s$);
  UPDATE public.plan_limits SET bulk_schedule_batch = NULL WHERE plan_key = 'essential';
  PERFORM pg_temp.as_user('500 rows is the most on any plan', '0a', 'You can import 500 rows at a time',
    $s$SELECT bulk_import_posts('#f1', (SELECT jsonb_agg(jsonb_build_object('key', 'k-limit-' || lpad(g::text, 5, '0'))) FROM generate_series(1, 501) g), 'schedule')::text$s$);
  PERFORM pg_temp.as_user('500 rows are read, each refused for its own reason', '0a', '500/500',
    $s$SELECT concat_ws('/', count(*), count(*) FILTER (WHERE r->>'error' = 'The row has no text and no media'))
       FROM jsonb_array_elements(bulk_import_posts('#f1', (SELECT jsonb_agg(jsonb_build_object('key', 'k-limit-' || lpad(g::text, 5, '0'))) FROM generate_series(1, 500) g), 'schedule')) r$s$);
  PERFORM pg_temp.as_user('more than 2000 posts in one call are refused', '0a', 'This would make 2100 posts. The limit is 2000',
    $s$SELECT bulk_import_posts('#f1', (SELECT jsonb_agg(jsonb_build_object('key', 'k-many-' || lpad(g::text, 5, '0'),
         'account_ids', (SELECT jsonb_agg(gen_random_uuid()) FROM generate_series(1, 100) h WHERE g > 0))) FROM generate_series(1, 21) g), 'schedule')::text$s$);
  UPDATE public.users_profile SET plan = 'free', trial_ends_at = now() - interval '1 day' WHERE id = pg_temp.ids('#0a')::uuid;
  PERFORM pg_temp.as_user('no plan: no bulk import, also for members', '0c', 'Choose a plan to import in bulk', format(one, sched_row, 'schedule'));

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(translate(detail, '[]{}', '()()'), 90)) ORDER BY ok, n) FROM t_results);
END $$;
