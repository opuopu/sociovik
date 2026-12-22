-- Access tests for 20261223100000_setup_tools.sql (custom fields, mention groups, post tags).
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
-- 0a owner, 1a admin, 3a manager, 0c content creator (account d1 only), 0d client, 0f outsider
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.ids('#' || x)::uuid, 'u' || x || '@setup.example', now(), 'authenticated', 'authenticated'
FROM unnest(ARRAY['0a', '1a', '3a', '0c', '0d', '0f']) x;
DO $$
BEGIN
  EXECUTE pg_temp.ids($q$
    INSERT INTO public.workspaces (id, name, owner_id, timezone) VALUES ('#f1', 'Setup WS', '#0a', 'UTC'), ('#f2', 'Other WS', '#0f', 'UTC');
    INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
      ('#f1', '#0a', 'admin', 'active', '{}'), ('#f1', '#1a', 'admin', 'active', '{}'), ('#f1', '#3a', 'manager', 'active', '{}'),
      ('#f1', '#0c', 'content_creator', 'active', '{}'), ('#f1', '#0d', 'client', 'active', '{}');
    INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, account_display_name, external_id, access_token, is_active, connection_status) VALUES
      ('#d1', '#0a', '#f1', 'facebook', 'd1', 'Alpha', 't1', 'S', true, 'connected'),
      ('#d2', '#0a', '#f1', 'instagram', 'd2', 'Beta', 't2', 'S', true, 'connected'),
      ('#d9', '#0f', '#f2', 'facebook', 'd9', 'Elsewhere', 't9', 'S', true, 'connected');
    INSERT INTO public.member_account_access (workspace_id, user_id, account_id, added_by) VALUES
      ('#f1', '#0c', '#d1', '#0a'), ('#f1', '#3a', '#d1', '#0a'), ('#f1', '#3a', '#d2', '#0a');
    INSERT INTO public.custom_fields (id, workspace_id, key) VALUES ('00000000-0000-4000-8000-0000000000e1', '#f1', 'phone');
    INSERT INTO public.custom_field_values (field_id, workspace_id, account_id, value) VALUES
      ('00000000-0000-4000-8000-0000000000e1', '#f1', '#d1', '111'), ('00000000-0000-4000-8000-0000000000e1', '#f1', '#d2', '222');
    INSERT INTO public.publishing_posts (id, user_id, workspace_id, social_account_id, platform, content, status)
    VALUES ('00000000-0000-4000-8000-0000000000b1', '#0c', '#f1', '#d1', 'facebook', 'hi', 'draft'),
           ('00000000-0000-4000-8000-0000000000b2', '#0a', '#f1', '#d2', 'instagram', 'yo', 'draft');
  $q$);
END $$;

DO $$
BEGIN
  -- Custom fields
  PERFORM pg_temp.expect('manager adds a field', '3a', 'ok', $s$INSERT INTO custom_fields (workspace_id, key) VALUES ('#f1', 'email') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('key with capitals', '3a', 'check', $s$INSERT INTO custom_fields (workspace_id, key) VALUES ('#f1', 'Phone2') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('key with a dash', '3a', 'check', $s$INSERT INTO custom_fields (workspace_id, key) VALUES ('#f1', 'a-b') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('same key twice', '1a', 'duplicate key value violates unique constraint "custom_fields_workspace_id_key_key"',
    $s$INSERT INTO custom_fields (workspace_id, key) VALUES ('#f1', 'phone') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('content creator cannot add a field', '0c', 'rls', $s$INSERT INTO custom_fields (workspace_id, key) VALUES ('#f1', 'zzz') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('outsider cannot add a field here', '0f', 'rls', $s$INSERT INTO custom_fields (workspace_id, key) VALUES ('#f1', 'zzz') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('content creator reads fields', '0c', '2', 'SELECT count(*)::text FROM custom_fields');
  PERFORM pg_temp.expect('client reads no fields', '0d', '0', 'SELECT count(*)::text FROM custom_fields');
  PERFORM pg_temp.expect('outsider reads no fields', '0f', '0', 'SELECT count(*)::text FROM custom_fields');
  PERFORM pg_temp.expect('anon cannot read fields', '', 'no privilege', 'SELECT count(*)::text FROM custom_fields');
  PERFORM pg_temp.expect('content creator sees values of own account only', '0c', '1', 'SELECT count(*)::text FROM custom_field_values');
  PERFORM pg_temp.expect('admin sees all values', '1a', '2', 'SELECT count(*)::text FROM custom_field_values');
  PERFORM pg_temp.expect('manager sets a value on an assigned account', '3a', '1',
    $s$WITH x AS (UPDATE custom_field_values SET value = '333' WHERE account_id = '#d2' RETURNING 1) SELECT count(*)::text FROM x$s$);
  PERFORM pg_temp.expect('manager cannot set a value on an account not assigned', '3a', '0',
    $s$WITH x AS (UPDATE custom_field_values SET value = '444' WHERE account_id = '#d9' RETURNING 1) SELECT count(*)::text FROM x$s$);
  PERFORM pg_temp.expect('content creator cannot change a value', '0c', '0',
    $s$WITH x AS (UPDATE custom_field_values SET value = 'x' WHERE account_id = '#d1' RETURNING 1) SELECT count(*)::text FROM x$s$);
  PERFORM pg_temp.expect('value for an account of another workspace', '1a', 'This account is not shared with the workspace',
    $s$INSERT INTO custom_field_values (field_id, workspace_id, account_id, value) VALUES ('00000000-0000-4000-8000-0000000000e1', '#f1', '#d9', 'x') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('value too long', '1a', 'check',
    $s$INSERT INTO custom_field_values (field_id, workspace_id, account_id, value) SELECT f.id, '#f1', '#d1', repeat('a', 1001) FROM custom_fields f WHERE f.key = 'email' RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('admin adds a value', '1a', 'ok',
    $s$INSERT INTO custom_field_values (field_id, workspace_id, account_id, value) SELECT f.id, '#f1', '#d1', 'a@b.c' FROM custom_fields f WHERE f.key = 'email' RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('field cannot move to another workspace', '1a', 'no privilege', $s$UPDATE custom_fields SET workspace_id = '#f2' WHERE key = 'email' RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('admin deletes a field', '1a', '1',
    $s$WITH x AS (DELETE FROM custom_fields WHERE key = 'email' RETURNING 1) SELECT count(*)::text FROM x$s$);
  PERFORM pg_temp.expect('its values are gone', '1a', '0', $s$SELECT count(*)::text FROM custom_field_values WHERE value = 'a@b.c'$s$);

  -- Mention groups
  PERFORM pg_temp.expect('manager adds a group', '3a', 'ok',
    $s$INSERT INTO mention_groups (workspace_id, name, handles) VALUES ('#f1', ' Team ', '{"instagram":["@a","@b"],"x":["@c"]}') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('name is trimmed and unique', '1a', 'duplicate key value violates unique constraint "mention_groups_name_idx"',
    $s$INSERT INTO mention_groups (workspace_id, name) VALUES ('#f1', 'team') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('handles with a space', '1a', 'check', $s$INSERT INTO mention_groups (workspace_id, name, handles) VALUES ('#f1', 'g2', '{"x":["@a b"]}') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('handles not an object', '1a', 'check', $s$INSERT INTO mention_groups (workspace_id, name, handles) VALUES ('#f1', 'g3', '["@a"]') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('network value not a list', '1a', 'check', $s$INSERT INTO mention_groups (workspace_id, name, handles) VALUES ('#f1', 'g4', '{"x":"@a"}') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('empty name', '1a', 'check', $s$INSERT INTO mention_groups (workspace_id, name) VALUES ('#f1', '') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('content creator cannot add a group', '0c', 'rls', $s$INSERT INTO mention_groups (workspace_id, name) VALUES ('#f1', 'zz') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('content creator reads groups', '0c', '1', 'SELECT count(*)::text FROM mention_groups');
  PERFORM pg_temp.expect('client reads no groups', '0d', '0', 'SELECT count(*)::text FROM mention_groups');
  PERFORM pg_temp.expect('outsider reads no groups', '0f', '0', 'SELECT count(*)::text FROM mention_groups');
  PERFORM pg_temp.expect('content creator cannot change a group', '0c', '0',
    $s$WITH x AS (UPDATE mention_groups SET name = 'q' RETURNING 1) SELECT count(*)::text FROM x$s$);
  PERFORM pg_temp.expect('manager changes handles', '3a', '1',
    $s$WITH x AS (UPDATE mention_groups SET handles = '{"x":["@z"]}' RETURNING 1) SELECT count(*)::text FROM x$s$);
  PERFORM pg_temp.expect('outsider cannot delete a group', '0f', '0',
    $s$WITH x AS (DELETE FROM mention_groups RETURNING 1) SELECT count(*)::text FROM x$s$);
  PERFORM pg_temp.expect('manager deletes a group', '3a', '1',
    $s$WITH x AS (DELETE FROM mention_groups RETURNING 1) SELECT count(*)::text FROM x$s$);

  -- Post tags
  PERFORM pg_temp.expect('manager adds a tag', '3a', 'ok', $s$INSERT INTO post_tags (workspace_id, name, colour) VALUES ('#f1', 'Sale', '#' || 'ff0000') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('second tag', '1a', 'ok', $s$INSERT INTO post_tags (workspace_id, name) VALUES ('#f1', 'News') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('bad colour', '1a', 'check', $s$INSERT INTO post_tags (workspace_id, name, colour) VALUES ('#f1', 'Bad', 'red') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('same tag name in other case', '1a', 'duplicate key value violates unique constraint "post_tags_name_idx"',
    $s$INSERT INTO post_tags (workspace_id, name) VALUES ('#f1', 'SALE') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('content creator cannot add a tag', '0c', 'rls', $s$INSERT INTO post_tags (workspace_id, name) VALUES ('#f1', 'zz') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('content creator reads tags', '0c', '2', 'SELECT count(*)::text FROM post_tags');
  PERFORM pg_temp.expect('outsider reads no tags', '0f', '0', 'SELECT count(*)::text FROM post_tags');
  PERFORM pg_temp.expect('author tags own post', '0c', 'ok',
    $s$INSERT INTO post_tag_links (post_id, tag_id, workspace_id) SELECT '00000000-0000-4000-8000-0000000000b1', t.id, '#f1' FROM post_tags t WHERE t.name = 'Sale' RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('cannot tag the post of another', '0c', 'rls',
    $s$INSERT INTO post_tag_links (post_id, tag_id, workspace_id) SELECT '00000000-0000-4000-8000-0000000000b2', t.id, '#f1' FROM post_tags t WHERE t.name = 'Sale' RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('outsider cannot tag (sees no tag, adds no row)', '0f', NULL,
    $s$INSERT INTO post_tag_links (post_id, tag_id, workspace_id) SELECT '00000000-0000-4000-8000-0000000000b1', t.id, '#f1' FROM post_tags t WHERE t.name = 'News' RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('author removes a tag from the post', '0c', '1',
    $s$WITH x AS (DELETE FROM post_tag_links WHERE post_id = '00000000-0000-4000-8000-0000000000b1' RETURNING 1) SELECT count(*)::text FROM x$s$);
  PERFORM pg_temp.expect('another member cannot remove a tag', '3a', '0',
    $s$WITH x AS (DELETE FROM post_tag_links WHERE post_id = '00000000-0000-4000-8000-0000000000b1' RETURNING 1) SELECT count(*)::text FROM x$s$);

  -- The list with a tag filter
  PERFORM pg_temp.expect('owner tags own post', '0a', 'ok',
    $s$INSERT INTO post_tag_links (post_id, tag_id, workspace_id) SELECT '00000000-0000-4000-8000-0000000000b2', t.id, '#f1' FROM post_tags t WHERE t.name = 'Sale' RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('tag filter on the list', '0a', '1',
    $s$SELECT (SELECT count(*) FROM jsonb_array_elements(public.list_workspace_posts('#f1', 'all', '{}', '{}', '{}', NULL, NULL, NULL, NULL, 50, 0,
      ARRAY(SELECT t.id FROM post_tags t WHERE t.name = 'Sale'))->'posts'))::text$s$);
  PERFORM pg_temp.expect('no tag filter lists everything of the owner', '0a', '1',
    $s$SELECT (SELECT count(*) FROM jsonb_array_elements(public.list_workspace_posts('#f1', 'all', '{}', '{}', '{}', NULL, NULL, NULL, NULL, 50, 0, '{}')->'posts'))::text$s$);
  PERFORM pg_temp.expect('anon cannot call the list', '', 'no privilege',
    $s$SELECT public.list_workspace_posts('#f1', 'all', '{}', '{}', '{}', NULL, NULL, NULL, NULL, 50, 0, '{}')::text$s$);
  PERFORM pg_temp.expect('deleting a tag removes its links', '1a', '0',
    $s$WITH x AS (DELETE FROM post_tags RETURNING 1) SELECT (SELECT count(*) FROM post_tag_links)::text$s$);

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', CASE WHEN ok THEN '' ELSE left(detail, 300) END) ORDER BY ok, n) FROM t_results);
END $$;
