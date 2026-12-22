-- Tests for 20261223130000_rss_feeds.sql. Run after 20261223120000_queue_templates.sql.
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
    r := CASE WHEN SQLERRM LIKE 'permission denied%' THEN 'no privilege' WHEN SQLSTATE = '23514' THEN 'check'
              WHEN SQLSTATE = '23505' THEN 'unique' ELSE SQLERRM END;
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
-- Ids looked up by the test itself, so member calls do not need to read the tables.
CREATE FUNCTION pg_temp.item(p_guid text) RETURNS text LANGUAGE sql AS $$ SELECT id::text FROM public.rss_feed_items WHERE guid = p_guid $$;
CREATE FUNCTION pg_temp.feed(p_url text) RETURNS text LANGUAGE sql AS $$ SELECT id::text FROM public.rss_feeds WHERE url = p_url $$;
-- add_rss_feed as the rss-fetch function calls it.
CREATE FUNCTION pg_temp.add(p_user text, p_ws text, p_url text, p_mode text, p_accounts text, p_group text, p_items text)
RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT CASE WHEN add_rss_feed(''#%s'', ''#%s'', %L, ''Feed'', %L, %s::uuid[], %s, NULL, %L::jsonb, NULL, NULL) IS NOT NULL THEN ''added'' END',
    p_user, p_ws, p_url, p_mode, p_accounts, coalesce('''#' || nullif(p_group, '') || '''::uuid', 'NULL'), p_items) $$;

-- 0a owner (Essential, 10 feeds), 1a admin, 0c content creator (needs approval), 0d client without options,
-- 0f outsider whose trial has ended, with an own workspace f2.
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.ids('#' || x)::uuid, 'u' || x || '@rss.example', now(), 'authenticated', 'authenticated'
FROM unnest(ARRAY['0a', '1a', '0c', '0d', '0f']) x;
DO $$
BEGIN
  EXECUTE pg_temp.ids($q$
    UPDATE public.users_profile SET plan = 'essential' WHERE id = '#0a';
    UPDATE public.users_profile SET plan = 'free', trial_ends_at = now() - interval '1 day', is_admin = false WHERE id = '#0f';
    INSERT INTO public.workspaces (id, name, owner_id, timezone) VALUES ('#f1', 'RSS WS', '#0a', 'Asia/Kolkata'), ('#f2', 'Locked WS', '#0f', 'UTC');
    INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
      ('#f1', '#0a', 'admin', 'active', '{}'), ('#f1', '#1a', 'admin', 'active', '{}'),
      ('#f1', '#0c', 'content_creator', 'active', '{}'), ('#f1', '#0d', 'client', 'active', '{}'),
      ('#f2', '#0f', 'admin', 'active', '{}');
    INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, external_id, is_active, connection_status) VALUES
      ('#d1', '#0a', '#f1', 'facebook', 'd1', 'r1', true, 'connected'),
      ('#d2', '#0a', '#f1', 'linkedin', 'd2', 'r2', true, 'connected'),
      ('#d6', '#0f', NULL, 'facebook', 'd6', 'r6', true, 'connected');
    INSERT INTO public.member_account_access (workspace_id, user_id, account_id) VALUES ('#f1', '#0c', '#d1');
    INSERT INTO public.account_groups (id, workspace_id, name) VALUES ('#e1', '#f1', 'Group');
    INSERT INTO public.account_group_members (group_id, account_id) VALUES ('#e1', '#d2');
    -- c1 is the default queue template of f1 (09:00 every day); c3 has no times.
    INSERT INTO public.queue_templates (id, workspace_id, name, is_default) VALUES ('#c1', '#f1', 'Daily', true), ('#c3', '#f1', 'Empty', false);
    INSERT INTO public.queue_template_slots (template_id, weekday, slot_time) SELECT '#c1', d, '09:00' FROM generate_series(1, 7) d;
  $q$);
END $$;

DO $$
DECLARE v_items text := '[{"guid":"g1","title":"One","link":"https://n.example/1","summary":"S","image_url":"javascript:x","published_at":"2020-01-01T10:00:00Z"},
                          {"guid":"g2","title":"Two","link":"https://n.example/2","published_at":"2099-01-01T00:00:00Z"},
                          {"guid":"g3","title":"Same link","link":"https://n.example/1"},
                          {"guid":"","title":"No guid"}]';
BEGIN
  -- ==================== Direct access is closed ====================
  PERFORM pg_temp.expect('members cannot read the feeds table', '0a', 'no privilege', 'SELECT count(*)::text FROM rss_feeds');
  PERFORM pg_temp.expect('members cannot read the items table', '0a', 'no privilege', 'SELECT count(*)::text FROM rss_feed_items');
  PERFORM pg_temp.expect('members cannot call add_rss_feed', '0a', 'no privilege', pg_temp.add('0a', 'f1', 'https://a.example/rss', 'review', '''{}''', '', '[]'));
  PERFORM pg_temp.expect('members cannot claim feeds', '0a', 'no privilege', 'SELECT count(*)::text FROM claim_rss_feeds(10)');
  PERFORM pg_temp.expect('members cannot queue items', '0a', 'no privilege', 'SELECT rss_queue_item(''#a1'')::text');
  PERFORM pg_temp.expect('anon cannot list feeds', '', 'no privilege', 'SELECT count(*)::text FROM list_rss_feeds(''#f1'')');

  -- ==================== Adding ====================
  PERFORM pg_temp.server('owner adds a review feed with items', 'added', pg_temp.add('0a', 'f1', 'https://n.example/rss', 'review', '''{#d1}''', '', v_items));
  PERFORM pg_temp.server('same address twice', 'This feed is already added', pg_temp.add('1a', 'f1', 'https://n.example/rss', 'review', '''{}''', '', '[]'));
  PERFORM pg_temp.server('items: de-duplicated by link, bad image dropped, future date capped', '2|true|true|true',
    'SELECT count(*) || ''|'' || bool_and(image_url IS NULL) || ''|'' || bool_and(published_at <= now()) || ''|'' || bool_and(status = ''new'') FROM rss_feed_items');
  PERFORM pg_temp.server('client without the publish option', 'Not allowed', pg_temp.add('0d', 'f1', 'https://b.example/rss', 'review', '''{}''', '', '[]'));
  PERFORM pg_temp.server('outsider in another workspace', 'Not allowed', pg_temp.add('0f', 'f1', 'https://b.example/rss', 'review', '''{}''', '', '[]'));
  PERFORM pg_temp.server('creator cannot target an account not assigned', 'You cannot post to one of the chosen accounts',
    pg_temp.add('0c', 'f1', 'https://b.example/rss', 'review', '''{#d2}''', '', '[]'));
  PERFORM pg_temp.server('private account of someone else', 'You cannot post to one of the chosen accounts',
    pg_temp.add('0a', 'f1', 'https://b.example/rss', 'review', '''{#d6}''', '', '[]'));
  PERFORM pg_temp.server('auto mode needs accounts', 'Choose at least one account or group for automatic posting',
    pg_temp.add('0a', 'f1', 'https://b.example/rss', 'auto_queue', '''{}''', '', '[]'));
  PERFORM pg_temp.server('bad mode', 'Choose how new items are used', pg_temp.add('0a', 'f1', 'https://b.example/rss', 'push', '''{}''', '', '[]'));
  PERFORM pg_temp.server('locked trial cannot add', 'The free trial of this workspace has ended. Choose a plan to add feeds.',
    pg_temp.add('0f', 'f2', 'https://b.example/rss', 'review', '''{}''', '', '[]'));
  PERFORM pg_temp.server('non-http address is refused by the table', 'check', pg_temp.add('0a', 'f1', 'file:///etc/passwd', 'review', '''{}''', '', '[]'));
  PERFORM pg_temp.server('auto feed added', 'added',
    pg_temp.add('0a', 'f1', 'https://auto.example/rss', 'auto_queue', '''{#d1,#d2}''', 'e1', '[{"guid":"old","title":"Old"}]'));
  PERFORM pg_temp.server('auto feed: first items are skipped', 'skipped', 'SELECT status FROM rss_feed_items WHERE guid = ''old''');

  -- Plan limit: Essential allows 10, two exist. Feeds 3 to 10 succeed, the 11th is refused.
  FOR i IN 3..10 LOOP
    PERFORM pg_temp.server('feed ' || i || ' within the limit', 'added', pg_temp.add('0a', 'f1', 'https://lim.example/' || i, 'review', '''{}''', '', '[]'));
  END LOOP;
  PERFORM pg_temp.server('11th feed is over the limit', 'Your plan allows 10 RSS feeds. Remove a feed or choose a bigger plan.',
    pg_temp.add('0a', 'f1', 'https://lim.example/11', 'review', '''{}''', '', '[]'));
  PERFORM pg_temp.expect('quota for a member', '0c', '10/10/false', 'SELECT (q->>''used'') || ''/'' || (q->>''limit'') || ''/'' || (q->>''locked'') FROM rss_feed_quota(''#f1'') q');
  PERFORM pg_temp.expect('quota for an outsider', '0f', 'Not allowed', 'SELECT rss_feed_quota(''#f1'')::text');
  EXECUTE pg_temp.ids('DELETE FROM rss_feeds WHERE url LIKE ''https://lim.example/%''');

  -- ==================== Listing ====================
  PERFORM pg_temp.expect('member lists feeds', '0c', '2', 'SELECT count(*)::text FROM list_rss_feeds(''#f1'')');
  PERFORM pg_temp.expect('creator sees only accounts and groups it may view', '0c', '1|false|true',
    'SELECT cardinality(account_ids) || ''|'' || (group_id IS NOT NULL) || ''|'' || can_manage FROM list_rss_feeds(''#f1'') WHERE url = ''https://auto.example/rss''');
  PERFORM pg_temp.expect('admin sees all accounts and the group', '1a', '2|true|true',
    'SELECT cardinality(account_ids) || ''|'' || (group_id IS NOT NULL) || ''|'' || can_manage FROM list_rss_feeds(''#f1'') WHERE url = ''https://auto.example/rss''');
  PERFORM pg_temp.expect('outsider cannot list', '0f', 'Not allowed', 'SELECT count(*)::text FROM list_rss_feeds(''#f1'')');
  PERFORM pg_temp.expect('new items, newest first', '0d', 'Two,One|2',
    'SELECT string_agg(title, '','' ORDER BY rn) || ''|'' || max(total_count) FROM (SELECT title, total_count, row_number() OVER () rn FROM list_rss_items(''#f1'', NULL, NULL, NULL, 30, 0)) x');
  PERFORM pg_temp.expect('search', '0d', 'One', 'SELECT string_agg(title, '','') FROM list_rss_items(''#f1'', NULL, ''new'', ''on'', 30, 0)');
  PERFORM pg_temp.expect('search with wildcards is literal', '0d', NULL, 'SELECT string_agg(title, '','') FROM list_rss_items(''#f1'', NULL, ''new'', ''%'', 30, 0)');
  PERFORM pg_temp.expect('skipped items stay hidden in all', '0d', '2', 'SELECT count(*)::text FROM list_rss_items(''#f1'', NULL, ''all'', NULL, 30, 0)');
  PERFORM pg_temp.expect('outsider cannot list items', '0f', 'Not allowed', 'SELECT count(*)::text FROM list_rss_items(''#f1'', NULL, NULL, NULL, 30, 0)');

  -- ==================== Changing ====================
  PERFORM pg_temp.expect('client without publish cannot dismiss', '0d', 'Not allowed',
    'SELECT set_rss_items_status(ARRAY[''' || pg_temp.item('g1') || '''::uuid], ''dismissed'')::text');
  PERFORM pg_temp.expect('creator dismisses', '0c', '1', 'SELECT set_rss_items_status(ARRAY[''' || pg_temp.item('g1') || '''::uuid], ''dismissed'')::text');
  PERFORM pg_temp.expect('creator cannot queue by status', '0c', 'Not allowed', 'SELECT set_rss_items_status(ARRAY[''' || pg_temp.item('g2') || '''::uuid], ''queued'')::text');
  PERFORM pg_temp.expect('creator edits', '0c', '',
    'SELECT update_rss_feed(''' || pg_temp.feed('https://auto.example/rss') || ''', ''Renamed'', ''auto_queue'', ''{#d1}'', NULL)::text');
  PERFORM pg_temp.server('the edit keeps hidden accounts and the hidden group', '2|true|Renamed',
    'SELECT cardinality(account_ids) || ''|'' || (group_id IS NOT NULL) || ''|'' || name FROM rss_feeds WHERE url = ''https://auto.example/rss''');
  PERFORM pg_temp.expect('creator cannot add an account not assigned', '0c', 'You cannot post to one of the chosen accounts',
    'SELECT update_rss_feed(''' || pg_temp.feed('https://auto.example/rss') || ''', ''Renamed'', ''auto_queue'', ''{#d1,#d2}'', NULL)::text');
  PERFORM pg_temp.expect('client cannot pause', '0d', 'Not allowed', 'SELECT set_rss_feed_paused(''' || pg_temp.feed('https://n.example/rss') || ''', true)::text');
  PERFORM pg_temp.expect('creator pauses', '0c', 'true', 'SELECT set_rss_feed_paused(''' || pg_temp.feed('https://n.example/rss') || ''', true)::text');

  -- ==================== Fetching ====================
  EXECUTE pg_temp.ids('UPDATE rss_feeds SET next_fetch_at = now() - interval ''1 minute''');
  PERFORM pg_temp.server('claim skips paused feeds', 'https://auto.example/rss', 'SELECT string_agg(url, '','') FROM claim_rss_feeds(50)');
  PERFORM pg_temp.server('the claimed feed is held', 'true', 'SELECT (next_fetch_at > now() + interval ''10 minutes'')::text FROM rss_feeds WHERE url = ''https://auto.example/rss''');
  PERFORM pg_temp.server('a second claim gets nothing', '0', 'SELECT count(*)::text FROM claim_rss_feeds(50)');
  PERFORM pg_temp.server('failure is saved', NULL, 'SELECT rss_feed_failed(id, ''Timeout'', 60)::text FROM rss_feeds WHERE url = ''https://auto.example/rss''');
  PERFORM pg_temp.server('failure backs off and keeps the reason', '1|true|Timeout',
    'SELECT error_count || ''|'' || (next_fetch_at > now() + interval ''50 minutes'') || ''|'' || last_error FROM rss_feeds WHERE url = ''https://auto.example/rss''');

  -- Auto queue: the creator 0a (admin) needs no approval. d1 directly and d2 through the group: two posts at one time.
  PERFORM pg_temp.server('new items are queued for every account', '{"new": 2, "queued": 2}',
    'SELECT save_rss_fetch(id, ''[{"guid":"n1","title":"Fresh","link":"https://auto.example/1"},{"guid":"n2","title":"Later","link":"https://auto.example/2"},{"guid":"old","title":"Old"}]''::jsonb, ''"e1"'', NULL, NULL)::text FROM rss_feeds WHERE url = ''https://auto.example/rss''');
  PERFORM pg_temp.server('posts are scheduled at two different 09:00 India times', '4|scheduled|2|09:00',
    'SELECT count(*) || ''|'' || min(p.status) || ''|'' || count(DISTINCT p.scheduled_at) || ''|'' || min(to_char(p.scheduled_at AT TIME ZONE ''Asia/Kolkata'', ''HH24:MI''))
     FROM publishing_posts p WHERE p.content LIKE ''Fresh%'' OR p.content LIKE ''Later%''');
  PERFORM pg_temp.server('posts carry the queue template', '4', 'SELECT count(*)::text FROM publishing_posts WHERE queue_template_id = ''#c1''');
  PERFORM pg_temp.server('items are marked queued', 'queued,queued', 'SELECT string_agg(status, '','') FROM rss_feed_items WHERE guid IN (''n1'', ''n2'')');
  PERFORM pg_temp.server('the same items again add nothing', '{"new": 0, "queued": 0}',
    'SELECT save_rss_fetch(id, ''[{"guid":"n1","title":"Fresh","link":"https://auto.example/1"},{"guid":"n1b","title":"Fresh copy","link":"https://auto.example/1"}]''::jsonb, ''"e1"'', NULL, NULL)::text FROM rss_feeds WHERE url = ''https://auto.example/rss''');
  PERFORM pg_temp.server('a good read clears the error', '0|', 'SELECT error_count || ''|'' || coalesce(last_error, '''') FROM rss_feeds WHERE url = ''https://auto.example/rss''');
  PERFORM pg_temp.server('304 adds nothing', '{"new": 0, "queued": 0}', 'SELECT save_rss_fetch(id, NULL, NULL, NULL, NULL)::text FROM rss_feeds WHERE url = ''https://auto.example/rss''');
  PERFORM pg_temp.server('304 keeps the etag', '"e1"', 'SELECT etag FROM rss_feeds WHERE url = ''https://auto.example/rss''');

  -- A creator who needs approval: drafts waiting for approval.
  EXECUTE pg_temp.ids('UPDATE rss_feeds SET created_by = ''#0c'', account_ids = ''{#d1}'', group_id = NULL WHERE url = ''https://auto.example/rss''');
  PERFORM pg_temp.server('with approval: queued', '{"new": 1, "queued": 1}',
    'SELECT save_rss_fetch(id, ''[{"guid":"n3","title":"Review me","link":"https://auto.example/3"}]''::jsonb, NULL, NULL, NULL)::text FROM rss_feeds WHERE url = ''https://auto.example/rss''');
  PERFORM pg_temp.server('with approval: a pending draft', 'draft|pending',
    'SELECT status || ''|'' || approval_status FROM publishing_posts WHERE content LIKE ''Review me%''');
  -- An account whose queue has no times: the item stays new with a note.
  EXECUTE pg_temp.ids('INSERT INTO queue_template_accounts (account_id, template_id) VALUES (''#d1'', ''#c3'')');
  PERFORM pg_temp.server('no free time: nothing queued', '{"new": 1, "queued": 0}',
    'SELECT save_rss_fetch(id, ''[{"guid":"n4","title":"No slot"}]''::jsonb, NULL, NULL, NULL)::text FROM rss_feeds WHERE url = ''https://auto.example/rss''');
  PERFORM pg_temp.server('no free time: kept with a note', 'new|The chosen accounts have no queue times, or none free in the next 8 weeks',
    'SELECT status || ''|'' || note FROM rss_feed_items WHERE guid = ''n4''');
  -- The creator lost the account: nothing is posted.
  EXECUTE pg_temp.ids('DELETE FROM queue_template_accounts WHERE account_id = ''#d1''; DELETE FROM member_account_access WHERE user_id = ''#0c''');
  PERFORM pg_temp.server('lost access: nothing queued', '{"new": 1, "queued": 0}',
    'SELECT save_rss_fetch(id, ''[{"guid":"n5","title":"Nobody"}]''::jsonb, NULL, NULL, NULL)::text FROM rss_feeds WHERE url = ''https://auto.example/rss''');
  PERFORM pg_temp.server('lost access: nothing posted', 'new|None of the chosen accounts can be used',
    'SELECT status || ''|'' || note FROM rss_feed_items WHERE guid = ''n5''');

  -- ==================== Deleting ====================
  PERFORM pg_temp.expect('client cannot delete', '0d', 'Not allowed', 'SELECT delete_rss_feed(''' || pg_temp.feed('https://n.example/rss') || ''')::text');
  PERFORM pg_temp.expect('admin deletes', '1a', '', 'SELECT delete_rss_feed(''' || pg_temp.feed('https://n.example/rss') || ''')::text');
  PERFORM pg_temp.expect('items go too', '1a', '0', 'SELECT count(*)::text FROM list_rss_items(''#f1'', NULL, ''all'', ''Two'', 30, 0)');

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(translate(detail, '[]{}', '()()'), 90)) ORDER BY ok, n) FROM t_results);
END $$;
