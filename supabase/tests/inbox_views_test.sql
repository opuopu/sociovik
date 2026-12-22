-- Tests for 20261222160000_inbox_views.sql.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
-- In the SQL texts #e1 stands for 00000000-0000-4000-8000-0000000000e1.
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
    r := CASE WHEN SQLERRM LIKE 'permission denied%' THEN 'no privilege' ELSE SQLERRM END;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, r IS NOT DISTINCT FROM p_expect,
    CASE WHEN r IS DISTINCT FROM p_expect THEN 'got ' || coalesce(r, 'null') ELSE '' END);
END $$;
CREATE FUNCTION pg_temp.expect(p_name text, p_uid text, p_expect text, p_sql text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.run(p_name, CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END,
    CASE WHEN p_uid = '' THEN '{"role":"anon"}' ELSE json_build_object('sub', pg_temp.ids('#' || p_uid), 'role', 'authenticated')::text END, p_expect, p_sql) $$;
CREATE FUNCTION pg_temp.server(p_name text, p_expect text, p_sql text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.run(p_name, 'service_role', '{"role":"service_role"}', p_expect, p_sql) $$;
CREATE FUNCTION pg_temp.item(p_acc text, p_thread text, p_ext text, p_text text, p_minutes numeric) RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT save_inbox_item(''#%s'', %L, ''webhook'')->>''result''', p_acc, jsonb_build_object('op', 'save', 'kind', 'message', 'thread_id', p_thread,
    'external_id', p_ext, 'direction', 'inbound', 'text', p_text, 'author_id', p_thread, 'author_name', 'Ann', 'author_handle', '+' || p_thread,
    'created_at', now() - p_minutes * interval '1 minute')) $$;
CREATE FUNCTION pg_temp.conv(p_acc text, p_thread text) RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM public.inbox_conversations WHERE social_account_id = pg_temp.ids('#' || p_acc)::uuid AND external_id = p_thread $$;
CREATE FUNCTION pg_temp.same(p_name text, p_expect text, p_got text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, p_got IS NOT DISTINCT FROM p_expect, CASE WHEN p_got IS DISTINCT FROM p_expect THEN 'got ' || coalesce(p_got, 'null') ELSE '' END) $$;
CREATE FUNCTION pg_temp.status(p_ext text, p_status text) RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT save_inbox_status(''#e1'', %L)', jsonb_build_object('external_id', p_ext, 'status', p_status, 'error', 'Not delivered')) $$;

-- Tests for 20261223170000_inbox_views.sql.
-- 0a admin, 0b manager with the inbox option and d1 assigned, 0c client with the option and d1 assigned, 0f outsider.
-- d1 and d2 are shared Facebook Pages; d2 is not assigned to 0b.
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.ids('#' || x)::uuid, 'u' || x || '@v.example', now(), 'authenticated', 'authenticated' FROM unnest(ARRAY['0a', '0b', '0c', '0f']) x;
DO $$
BEGIN
  EXECUTE pg_temp.ids($q$
    INSERT INTO public.workspaces (id, name, owner_id) VALUES ('#f1', 'View WS', '#0a'), ('#f2', 'Other WS', '#0f');
    INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
      ('#f1', '#0a', 'admin', 'active', '{}'), ('#f1', '#0b', 'manager', 'active', '{inbox}'), ('#f1', '#0c', 'client', 'active', '{inbox}');
    INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, external_id, page_id, is_active, connection_status) VALUES
      ('#d1', '#0a', '#f1', 'facebook', 'Page one', 'tp100', 'tp100', true, 'connected'),
      ('#d2', '#0a', '#f1', 'facebook', 'Page two', 'tp200', 'tp200', true, 'connected'),
      ('#d3', '#0f', '#f2', 'facebook', 'Page far', 'tp300', 'tp300', true, 'connected');
    INSERT INTO public.member_account_access (workspace_id, user_id, account_id) SELECT '#f1', u::uuid, '#d1' FROM unnest(ARRAY['#0b', '#0c']) u;
  $q$);
END $$;

DO $$
DECLARE v1 uuid; c1 uuid; c2 uuid;
BEGIN
  UPDATE public.inbox_account_state SET is_enabled = false;
  PERFORM pg_temp.server('setup d1', NULL, 'SELECT save_inbox_setup(''#d1'', true, ''{}'', 168, NULL)::text');
  PERFORM pg_temp.server('setup d2', NULL, 'SELECT save_inbox_setup(''#d2'', true, ''{}'', 168, NULL)::text');
  PERFORM pg_temp.server('item 1', 'saved', pg_temp.item('d1', 't1', 'm1', 'Hello', 5));
  PERFORM pg_temp.server('item 2', 'saved', pg_temp.item('d2', 't2', 'm2', 'Hi there', 3));
  c1 := pg_temp.conv('d1', 't1'); c2 := pg_temp.conv('d2', 't2');

  PERFORM pg_temp.expect('admin creates a view', '0a', 'ok', 'SELECT CASE WHEN save_inbox_view(''#f1'', NULL, ''  Both pages '', ARRAY[''#d1'', ''#d2'']::uuid[]) IS NOT NULL THEN ''ok'' END');
  v1 := (SELECT id FROM public.inbox_views WHERE workspace_id = pg_temp.ids('#f1')::uuid);
  PERFORM pg_temp.same('name is trimmed', 'Both pages', (SELECT name FROM public.inbox_views WHERE id = v1));
  PERFORM pg_temp.expect('same name again is refused', '0a', 'An inbox with this name already exists', 'SELECT save_inbox_view(''#f1'', NULL, ''both PAGES'', ''{}'')::text');
  PERFORM pg_temp.expect('empty name is refused', '0a', 'Give the inbox a name of up to 60 characters', 'SELECT save_inbox_view(''#f1'', NULL, ''   '', ''{}'')::text');
  PERFORM pg_temp.expect('account of another workspace is refused', '0a', 'Not allowed', 'SELECT save_inbox_view(''#f1'', NULL, ''Far'', ARRAY[''#d3'']::uuid[])::text');
  PERFORM pg_temp.expect('client cannot create', '0c', 'Not allowed', 'SELECT save_inbox_view(''#f1'', NULL, ''Mine'', ''{}'')::text');
  PERFORM pg_temp.expect('outsider cannot create', '0f', 'Not allowed', 'SELECT save_inbox_view(''#f1'', NULL, ''Mine'', ''{}'')::text');
  PERFORM pg_temp.expect('anonymous cannot create', '', 'no privilege', 'SELECT save_inbox_view(''#f1'', NULL, ''Mine'', ''{}'')::text');
  PERFORM pg_temp.expect('manager cannot add an account they may not use', '0b', 'Not allowed', 'SELECT save_inbox_view(''#f1'', NULL, ''M'', ARRAY[''#d2'']::uuid[])::text');

  PERFORM pg_temp.expect('owner sees both accounts and 2 unread', '0a', '2:2', 'SELECT cardinality(account_ids) || '':'' || unread_count FROM list_inbox_views(''#f1'')');
  PERFORM pg_temp.expect('manager sees only d1 and 1 unread', '0b', '1:1', 'SELECT cardinality(account_ids) || '':'' || unread_count FROM list_inbox_views(''#f1'')');
  PERFORM pg_temp.expect('client can read, not manage', '0c', 'false', 'SELECT can_manage::text FROM list_inbox_views(''#f1'')');
  PERFORM pg_temp.expect('outsider cannot list', '0f', 'Not allowed', 'SELECT count(*)::text FROM list_inbox_views(''#f1'')');
  PERFORM pg_temp.expect('no direct table read', '0a', 'no privilege', 'SELECT count(*)::text FROM public.inbox_views');

  PERFORM pg_temp.expect('rename', '0b', 'ok', format('SELECT CASE WHEN save_inbox_view(''#f1'', %L, ''Page one only'', ARRAY[''#d1'']::uuid[]) IS NOT NULL THEN ''ok'' END', v1));
  PERFORM pg_temp.same('renamed', 'Page one only', (SELECT name FROM public.inbox_views WHERE id = v1));
  PERFORM pg_temp.expect('view of another workspace cannot be changed', '0f', 'Not allowed', format('SELECT save_inbox_view(''#f2'', %L, ''x'', ''{}'')::text', v1));
  PERFORM pg_temp.expect('client cannot delete', '0c', 'Not allowed', format('SELECT delete_inbox_view(%L)::text', v1));
  PERFORM pg_temp.expect('manager deletes', '0b', '', format('SELECT delete_inbox_view(%L)::text', v1));
  PERFORM pg_temp.same('deleted', '0', (SELECT count(*)::text FROM public.inbox_views));

  PERFORM pg_temp.expect('tag a conversation', '0a', '', format('SELECT update_inbox_conversation(%L, ''{"tags":["VIP","Refund"]}'')::text', c1));
  PERFORM pg_temp.expect('tag the second one', '0a', '', format('SELECT update_inbox_conversation(%L, ''{"tags":["VIP"]}'')::text', c2));
  PERFORM pg_temp.expect('owner sees tags with counts', '0a', 'VIP:2,Refund:1', 'SELECT string_agg(tag || '':'' || conversation_count, '','' ORDER BY conversation_count DESC, tag) FROM list_inbox_tags(''#f1'')');
  PERFORM pg_temp.expect('manager counts only own accounts', '0b', 'Refund:1,VIP:1', 'SELECT string_agg(tag || '':'' || conversation_count, '','' ORDER BY tag) FROM list_inbox_tags(''#f1'')');
  PERFORM pg_temp.expect('outsider cannot list tags', '0f', 'Not allowed', 'SELECT count(*)::text FROM list_inbox_tags(''#f1'')');

  PERFORM pg_temp.expect('set a note', '0b', '', format('SELECT set_inbox_note(%L, ''  Prefers email '')::text', c1));
  PERFORM pg_temp.expect('read the note', '0b', 'Prefers email', format('SELECT get_inbox_note(%L)', c1));
  PERFORM pg_temp.expect('note too long', '0b', 'A note can have up to 2000 characters', format('SELECT set_inbox_note(%L, repeat(''a'', 2001))::text', c1));
  PERFORM pg_temp.expect('manager cannot read a note of d2', '0b', 'Not allowed', format('SELECT get_inbox_note(%L)', c2));
  PERFORM pg_temp.expect('manager cannot write a note of d2', '0b', 'Not allowed', format('SELECT set_inbox_note(%L, ''x'')::text', c2));
  PERFORM pg_temp.expect('outsider cannot read a note', '0f', 'Not allowed', format('SELECT get_inbox_note(%L)', c1));
  PERFORM pg_temp.expect('empty note clears it', '0b', '', format('SELECT set_inbox_note(%L, ''   '')::text', c1));
  PERFORM pg_temp.same('note is null', 'null', coalesce((SELECT contact_note FROM public.inbox_conversations WHERE id = c1), 'null'));

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', translate(name, '[]{}', '()()'), 'ok', ok, 'd', left(translate(detail, '[]{}', '()()'), 160)) ORDER BY ok, n) FROM t_results);
END $$;
