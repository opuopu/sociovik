-- Access and counting tests for 20261222110000_dashboard_figures.sql.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
-- In the SQL texts #d1 stands for 00000000-0000-4000-8000-0000000000d1.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);

CREATE FUNCTION pg_temp.ids(p_sql text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(p_sql, '#([0-9a-f]{2})', '00000000-0000-4000-8000-0000000000\1', 'g') $$;
-- Runs a query as a user ('' = anon) and compares its single value or its error text.
CREATE FUNCTION pg_temp.expect(p_name text, p_uid text, p_expect text, p_sql text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  PERFORM set_config('request.jwt.claims', CASE WHEN p_uid = '' THEN '{"role":"anon"}'
    ELSE json_build_object('sub', pg_temp.ids('#' || p_uid), 'role', 'authenticated')::text END, true);
  BEGIN
    EXECUTE format('SET LOCAL ROLE %I', CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END);
    EXECUTE pg_temp.ids(p_sql) INTO r;
  EXCEPTION WHEN OTHERS THEN
    r := CASE WHEN SQLERRM LIKE 'permission denied%' THEN 'no privilege' ELSE SQLERRM END;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, r IS NOT DISTINCT FROM p_expect,
    CASE WHEN r IS DISTINCT FROM p_expect THEN 'got ' || coalesce(r, 'null') ELSE '' END);
END $$;

-- 0a owner, 1a admin, 0b manager, 2b manager without options and accounts, 0c scheduler without options,
-- 2c scheduler with analytics, 0d client without options, 1d client with all options, 0e suspended, 0f outsider
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.ids('#' || x)::uuid, 'u' || x || '@dash.example', now(), 'authenticated', 'authenticated'
FROM unnest(ARRAY['0a', '1a', '0b', '2b', '0c', '2c', '0d', '1d', '0e', '0f']) x;

DO $$
BEGIN
  EXECUTE pg_temp.ids($q$
    INSERT INTO public.workspaces (id, name, owner_id) VALUES ('#f1', 'Dash WS', '#0a'), ('#f2', 'Other WS', '#0f'), ('#f3', 'Clock WS', '#0f');
    INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
      ('#f1', '#0a', 'admin', 'active', '{}'), ('#f1', '#1a', 'admin', 'active', '{}'),
      ('#f1', '#0b', 'manager', 'active', '{analytics}'), ('#f1', '#2b', 'manager', 'active', '{}'),
      ('#f1', '#0c', 'content_creator', 'active', '{}'), ('#f1', '#2c', 'content_creator', 'active', '{analytics}'),
      ('#f1', '#0d', 'client', 'active', '{}'), ('#f1', '#1d', 'client', 'active', '{analytics,approve_posts}'),
      ('#f1', '#0e', 'manager', 'suspended', '{analytics}');
    -- d5 (scheduler) and d7 (manager) are private, d6 and d9 belong to other workspaces
    INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, account_display_name, external_id, is_active, connection_status, followers_count) VALUES
      ('#d1', '#0a', '#f1', 'facebook', 'd1', 'Alpha', 'x1', true, 'connected', 9),
      ('#d2', '#0b', '#f1', 'facebook', 'd2', 'Beta', 'x2', true, 'connected', 0),
      ('#d3', '#0c', '#f1', 'instagram', 'd3', '', 'x3', true, 'expired', 7),
      ('#d4', '#0a', '#f1', 'facebook', 'd4', 'Delta', 'x4', true, 'connected', 1),
      ('#d5', '#0c', NULL, 'facebook', 'd5', 'Echo', 'x5', true, 'error', 5),
      ('#d6', '#0f', '#f2', 'facebook', 'd6', 'Foxtrot', 'x6', true, 'connected', 6),
      ('#d7', '#0b', NULL, 'facebook', 'd7', 'Golf', 'x7', true, 'connected', 7),
      ('#d9', '#0f', '#f3', 'facebook', 'd9', 'India', 'x9', true, 'connected', 9);
    INSERT INTO public.account_groups (id, workspace_id, name, created_by) VALUES
      ('#91', '#f1', 'One', '#0a'), ('#92', '#f1', 'Empty', '#0a'), ('#93', '#f1', 'Three', '#0a'), ('#94', '#f2', 'Other', '#0f');
    INSERT INTO public.account_group_members (group_id, account_id, added_by) VALUES
      ('#91', '#d1', '#0a'), ('#93', '#d1', '#0a'), ('#93', '#d4', '#0a'), ('#94', '#d6', '#0f');
    INSERT INTO public.member_account_access (workspace_id, user_id, account_id)
      SELECT '#f1', u::uuid, '#d4' FROM unnest(ARRAY['#0b', '#0c', '#2c', '#0d', '#1d', '#0e']) u;
    INSERT INTO public.member_group_access (workspace_id, user_id, group_id) VALUES ('#f1', '#0b', '#91');

    INSERT INTO public.publishing_posts (id, user_id, workspace_id, social_account_id, platform, content, status, approval_status, created_at, scheduled_at, published_at, last_retry_at) VALUES
      ('#a1', '#0a', '#f1', '#d1', 'facebook', 'x', 'published', 'none', now() - interval '60 days', NULL, now() - interval '1 day', NULL),
      ('#a2', '#0a', '#f1', '#d4', 'facebook', 'x', 'published', 'none', now(), NULL, now() - interval '1 day', NULL),
      ('#a3', '#0c', '#f1', '#d4', 'facebook', 'x', 'failed', 'none', now() - interval '60 days', now() - interval '40 days', NULL, now() - interval '1 day'),
      ('#a4', '#0c', '#f1', '#d5', 'facebook', 'x', 'published', 'none', now(), NULL, now() - interval '1 day', NULL),
      ('#a5', '#0b', '#f1', '#d7', 'facebook', 'x', 'published', 'none', now(), NULL, now() - interval '1 day', NULL),
      ('#a6', '#0f', '#f2', '#d6', 'facebook', 'x', 'published', 'none', now(), NULL, now() - interval '1 day', NULL),
      ('#a7', '#0c', '#f1', '#d4', 'facebook', 'x', 'draft', 'pending', now(), NULL, NULL, NULL),
      ('#a8', '#0a', '#f1', '#d4', 'facebook', 'x', 'draft', 'none', now(), NULL, NULL, NULL),
      ('#a9', '#0a', '#f1', '#d4', 'facebook', 'x', 'scheduled', 'none', now(), now() + interval '3 days', NULL, NULL),
      ('#aa', '#0a', '#f1', '#d4', 'facebook', 'x', 'scheduled', 'none', now(), now() + interval '20 days', NULL, NULL),
      ('#ab', '#0a', '#f1', NULL, 'facebook', 'account removed', 'published', 'none', now(), NULL, now() - interval '1 day', NULL),
      ('#ac', '#0f', '#f2', '#d4', 'facebook', 'account of another workspace', 'published', 'none', now(), NULL, now() - interval '1 day', NULL),
      ('#ad', '#0a', '#f1', '#d5', 'facebook', 'private account of somebody else', 'published', 'none', now(), NULL, now() - interval '1 day', NULL),
      ('#ae', '#0c', '#f1', '#d4', 'facebook', 'late', 'scheduled', 'none', now(), now() - interval '2 days', NULL, NULL),
      ('#af', '#0a', '#f1', '#d1', 'facebook', 'too old', 'published', 'none', now(), NULL, now() - interval '200 days', NULL);
    INSERT INTO public.post_metrics (post_id, user_id, platform, likes, views, synced_at) VALUES
      ('#a1', '#0a', 'facebook', 0, NULL, now()), ('#a2', '#0a', 'facebook', 5, NULL, now()), ('#a4', '#0c', 'facebook', 1, NULL, now()),
      ('#a6', '#0f', 'facebook', 1, NULL, now()), ('#ad', '#0a', 'facebook', 1, NULL, now());
    INSERT INTO public.account_metrics (account_id, user_id, platform, followers, synced_at) VALUES
      ('#d1', '#0a', 'facebook', NULL, now()), ('#d4', '#0a', 'facebook', 42, now()), ('#d2', '#0b', 'facebook', NULL, NULL);
  $q$);
END $$;

DO $$
DECLARE
  who text[]; fn text; tz text; v_first timestamptz; v_today timestamptz; started timestamptz;
  counts text := 'SELECT concat_ws('' '', coalesce(f->>''delivered'', ''-''), coalesce(f->>''failed'', ''-''), coalesce(f->>''scheduled'', ''-''), f->>''waiting'') FROM dashboard_figures(''#f1'', 7, ''UTC'') f';
  named text := 'SELECT coalesce((SELECT string_agg(concat(x->>''name'', '' '', x->>''delivered'', ''/'', x->>''failed''), '', '' ORDER BY o) FROM jsonb_array_elements(f->%L) WITH ORDINALITY e(x, o)), '''') FROM dashboard_figures(''#f1'', 7, ''UTC'') f';
  posts text := 'SELECT coalesce(string_agg(right(id::text, 2), '','' ORDER BY id), '''') FROM analytics_posts(''#f1'', 1000, 0)';
  accs text := 'SELECT coalesce(string_agg(right(id::text, 2) || '':'' || coalesce(followers_count::text, ''none''), '','' ORDER BY id), '''') FROM analytics_accounts(''#f1'', 1000, 0)';
  direct text := 'SELECT coalesce(string_agg(right(post_id::text, 2), '','' ORDER BY post_id), '''') FROM post_metrics WHERE post_id::text LIKE ''00000000-0000-4000-8000-%''';
BEGIN
  -- ==================== Counts per role: delivered failed scheduled waiting ====================
  FOREACH who SLICE 1 IN ARRAY ARRAY[
    ['owner', '0a', '3 1 2 1'], ['admin: not the private ones', '1a', '2 1 2 1'], ['manager: assigned, group and own private', '0b', '3 1 2 1'],
    ['manager without the option', '2b', '- - - 0'], ['scheduler with the option: assigned only', '2c', '1 1 2 0'],
    ['scheduler without the option: own waiting post', '0c', '- - - 1'], ['client without the option', '0d', '- - - 0'],
    ['client with options', '1d', '1 1 2 1'], ['suspended', '0e', 'Not allowed'], ['outsider', '0f', 'Not allowed'], ['anon', '', 'no privilege']] LOOP
    PERFORM pg_temp.expect('counts: ' || who[1], who[2], who[3], counts);
  END LOOP;
  PERFORM pg_temp.expect('counts: other workspace, own account only', '0f', '1 0 0 0', replace(counts, '#f1', '#f2'));
  PERFORM pg_temp.expect('counts: 30 days ahead', '0a', '3 1 3 1', replace(counts, ', 7,', ', 30,'));
  PERFORM pg_temp.expect('no figure keys without the option', '0c', 'analytics,days,reconnect,reconnect_total,waiting',
    'SELECT string_agg(k, '','' ORDER BY k) FROM jsonb_object_keys(dashboard_figures(''#f1'', 7, ''UTC'')) k');

  -- ==================== Accounts, groups, reconnect ====================
  FOREACH who SLICE 1 IN ARRAY ARRAY[
    ['by_account', 'owner', '0a', 'Delta 1/1, Alpha 1/0'], ['by_account', 'manager with own private', '0b', 'Delta 1/1, Alpha 1/0, Golf 1/0'],
    ['by_account', 'scheduler', '2c', 'Delta 1/1'], ['by_account', 'no option', '0c', ''],
    ['by_group', 'owner', '0a', 'Three 2/1, One 1/0'], ['by_group', 'scheduler: a group counts only usable accounts', '2c', 'Three 1/1'],
    ['by_group', 'client', '1d', '']] LOOP
    PERFORM pg_temp.expect(who[1] || ': ' || who[2], who[3], who[4], format(named, who[1]));
  END LOOP;
  FOREACH who SLICE 1 IN ARRAY ARRAY[['owner', '0a', '1 d3'], ['private one of its owner too, without the option', '0c', '2 d3,Echo'], ['client', '1d', '0 '], ['manager', '0b', '0 ']] LOOP
    PERFORM pg_temp.expect('reconnect: ' || who[1], who[2], who[3],
      'SELECT concat(f->>''reconnect_total'', '' '', (SELECT string_agg(x->>''name'', '','' ORDER BY x->>''name'') FROM jsonb_array_elements(f->''reconnect'') x)) FROM dashboard_figures(''#f1'', 7, ''UTC'') f');
  END LOOP;

  -- ==================== Input ====================
  FOREACH fn IN ARRAY ARRAY['NULL', '''''', '''Mars/Phobos''', '''ABC+99''', '''UTC; x''', '''asia''', '''' || repeat('a/', 40) || 'a'''] LOOP
    PERFORM pg_temp.expect('time zone refused: ' || left(fn, 20), '0a', 'Unknown time zone', 'SELECT dashboard_figures(''#f1'', 7, ' || fn || ')');
  END LOOP;
  FOREACH fn IN ARRAY ARRAY['Asia/Dhaka', 'America/Argentina/Buenos_Aires', 'America/Port-au-Prince', 'Etc/GMT+3', 'GMT'] LOOP
    PERFORM pg_temp.expect('time zone accepted: ' || fn, '0a', '7', 'SELECT dashboard_figures(''#f1'', 7, ''' || fn || ''')->>''days''');
  END LOOP;
  FOREACH fn IN ARRAY ARRAY['NULL', '0', '8', '100000'] LOOP
    PERFORM pg_temp.expect('days refused: ' || fn, '0a', 'Choose 7, 30 or 90 days', 'SELECT dashboard_figures(''#f1'', ' || fn || ', ''UTC'')');
  END LOOP;

  -- ==================== Day borders in the time zone of the viewer ====================
  FOREACH tz IN ARRAY ARRAY['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'America/New_York', 'Asia/Kolkata', 'UTC'] LOOP
    v_today := date_trunc('day', now() AT TIME ZONE tz) AT TIME ZONE tz;
    v_first := (date_trunc('day', now() AT TIME ZONE tz) - interval '6 days') AT TIME ZONE tz;
    DELETE FROM publishing_posts WHERE workspace_id = pg_temp.ids('#f3')::uuid;
    INSERT INTO publishing_posts (user_id, workspace_id, social_account_id, platform, content, status, published_at)
      SELECT pg_temp.ids('#0f')::uuid, pg_temp.ids('#f3')::uuid, pg_temp.ids('#d9')::uuid, 'facebook', 'x', 'published', t
      FROM unnest(ARRAY[v_first - interval '1 microsecond', v_first, v_today - interval '1 microsecond', v_today]) t;
    INSERT INTO publishing_posts (user_id, workspace_id, social_account_id, platform, content, status, scheduled_at)
      SELECT pg_temp.ids('#0f')::uuid, pg_temp.ids('#f3')::uuid, pg_temp.ids('#d9')::uuid, 'facebook', 'x', 'scheduled', t
      FROM unnest(ARRAY[(date_trunc('day', now() AT TIME ZONE tz) + interval '7 days') AT TIME ZONE tz - interval '1 microsecond',
                        (date_trunc('day', now() AT TIME ZONE tz) + interval '7 days') AT TIME ZONE tz]) t;
    PERFORM pg_temp.expect('day borders: ' || tz, '0f', '3 1 1,0,0,0,0,1,1 ' || (now() AT TIME ZONE tz)::date, format(
      'SELECT concat_ws('' '', f->>''delivered'', f->>''scheduled'', (SELECT string_agg(x->>''delivered'', '','' ORDER BY x->>''day'') FROM jsonb_array_elements(f->''by_day'') x),
        f->''by_day''->-1->>''day'') FROM dashboard_figures(''#f3'', 7, %L) f', tz));
  END LOOP;

  -- ==================== Analytics ====================
  FOREACH who SLICE 1 IN ARRAY ARRAY[
    ['owner', '0a', 'a1,a2,a3,a8,a9,aa,ab,ae,af'], ['admin: no drafts and no private posts of teammates', '1a', 'a1,a2,a3,a9,aa,ae,af'],
    ['manager', '0b', 'a1,a2,a3,a5,a9,aa,ae,af'], ['manager without the option', '2b', 'Not allowed'], ['scheduler', '2c', 'a2,a3,a9,aa,ae'],
    ['scheduler without the option', '0c', 'Not allowed'], ['client', '1d', 'a2,a3,a9,aa,ae'], ['client without the option', '0d', 'Not allowed'],
    ['suspended', '0e', 'Not allowed'], ['outsider', '0f', 'Not allowed'], ['anon', '', 'no privilege']] LOOP
    PERFORM pg_temp.expect('posts: ' || who[1], who[2], who[3], posts);
  END LOOP;
  PERFORM pg_temp.expect('posts: other workspace', '0f', 'a6', replace(posts, '#f1', '#f2'));
  PERFORM pg_temp.expect('posts: a missing figure stays empty, a zero stays zero', '1a', 'a1 0 -,a2 5 -,a3 - -',
    'SELECT string_agg(concat_ws('' '', right(id::text, 2), coalesce(likes::text, ''-''), coalesce(views::text, ''-'')), '','' ORDER BY id) FROM analytics_posts(''#f1'', 1000, 0) WHERE right(id::text, 2) IN (''a1'', ''a2'', ''a3'')');
  PERFORM pg_temp.expect('posts: a failed post has the time of the last try', '1a', 'true',
    'SELECT (failed_at = now() - interval ''1 day'')::text FROM analytics_posts(''#f1'', 1000, 0) WHERE status = ''failed''');
  FOREACH who SLICE 1 IN ARRAY ARRAY[
    ['owner', '0a', 'd1:none,d2:none,d3:7,d4:42'], ['manager with own private', '0b', 'd1:none,d2:none,d4:42,d7:7'], ['scheduler', '2c', 'd4:42'],
    ['client', '1d', 'd4:42'], ['without the option', '0c', 'Not allowed'], ['suspended', '0e', 'Not allowed'], ['outsider', '0f', 'Not allowed'], ['anon', '', 'no privilege']] LOOP
    PERFORM pg_temp.expect('accounts: ' || who[1], who[2], who[3], accs);
  END LOOP;

  -- ==================== Direct reads and internal functions ====================
  FOREACH who SLICE 1 IN ARRAY ARRAY[['owner', '0a', 'a1,a2'], ['manager', '0b', 'a1,a2'], ['scheduler', '2c', 'a2'], ['without the option, also not the own post', '0c', ''],
    ['client without the option', '0d', ''], ['suspended', '0e', ''], ['outsider', '0f', 'a6']] LOOP
    PERFORM pg_temp.expect('post_metrics: ' || who[1], who[2], who[3], direct);
  END LOOP;
  FOREACH fn IN ARRAY ARRAY['workspace_visible_posts(''#f1'', ''#0a'')', 'post_failed_at(now(), now(), now())'] LOOP
    PERFORM pg_temp.expect('owner cannot call ' || split_part(fn, '(', 1), '0a', 'no privilege', 'SELECT count(*) FROM ' || fn);
    PERFORM pg_temp.expect('anon cannot call ' || split_part(fn, '(', 1), '', 'no privilege', 'SELECT count(*) FROM ' || fn);
  END LOOP;

  -- ==================== The option decides at once ====================
  UPDATE workspace_members SET permissions = '{analytics}' WHERE workspace_id = pg_temp.ids('#f1')::uuid AND user_id = pg_temp.ids('#0c')::uuid;
  PERFORM pg_temp.expect('counts: scheduler after the option is ticked', '0c', '2 1 2 1', counts);
  PERFORM pg_temp.expect('post_metrics: scheduler after the option is ticked', '0c', 'a2,a4', direct);
  DELETE FROM member_account_access WHERE user_id = pg_temp.ids('#2c')::uuid;
  PERFORM pg_temp.expect('counts: nothing after the account is taken away', '2c', '0 0 0 0', counts);
  PERFORM pg_temp.expect('posts: nothing after the account is taken away', '2c', '', posts);

  -- ==================== Many rows ====================
  DELETE FROM publishing_posts WHERE workspace_id = pg_temp.ids('#f3')::uuid;
  INSERT INTO social_accounts (user_id, workspace_id, platform, account_username, account_display_name, external_id, connection_status)
    SELECT pg_temp.ids('#0f')::uuid, pg_temp.ids('#f3')::uuid, 'facebook', 'many' || n, 'Many ' || n, 'many' || n, 'expired' FROM generate_series(1, 12) n;
  INSERT INTO publishing_posts (user_id, workspace_id, social_account_id, platform, content, status, published_at)
    SELECT pg_temp.ids('#0f')::uuid, a.workspace_id, a.id, 'facebook', 'x', 'published', now()
    FROM social_accounts a, generate_series(1, 100) n WHERE a.workspace_id = pg_temp.ids('#f3')::uuid AND a.account_username LIKE 'many%';
  started := clock_timestamp();
  PERFORM pg_temp.expect('1,200 posts: counted, lists hold ten', '0f', '1200 12 10 12 10',
    'SELECT concat_ws('' '', f->>''delivered'', f->>''account_total'', jsonb_array_length(f->''by_account''), f->>''reconnect_total'', jsonb_array_length(f->''reconnect'')) FROM dashboard_figures(''#f3'', 90, ''UTC'') f');
  PERFORM pg_temp.expect('1,200 posts: pages', '0f', '1000 200 1200',
    'SELECT concat_ws('' '', (SELECT count(*) FROM analytics_posts(''#f3'', 5000, 0)), (SELECT count(*) FROM analytics_posts(''#f3'', 1000, 1000)),
      (SELECT count(DISTINCT id) FROM (SELECT id FROM analytics_posts(''#f3'', 1000, 0) UNION ALL SELECT id FROM analytics_posts(''#f3'', 1000, 1000)) x))');
  INSERT INTO t_results (name, ok, detail) SELECT '1,200 posts: within 2 seconds', d < interval '2 seconds', d::text FROM (SELECT clock_timestamp() - started AS d) x;

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(translate(detail, '[]{}', '()()'), 90)) ORDER BY ok, n) FROM t_results);
END $$;
