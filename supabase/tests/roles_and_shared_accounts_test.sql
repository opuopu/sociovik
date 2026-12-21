-- Access tests for 20261221140000_roles_and_shared_accounts.sql.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
-- In the SQL texts #d1 stands for 00000000-0000-4000-8000-0000000000d1, and @b1 for the present approval_requested_at of post b1.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);

CREATE FUNCTION pg_temp.ids(p_sql text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(p_sql, '#([0-9a-f]{2})', '00000000-0000-4000-8000-0000000000\1', 'g') $$;
CREATE FUNCTION pg_temp.run(p_name text, p_role text, p_claims text, p_expect text, p_sql text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r text; x text;
BEGIN
  FOR x IN SELECT DISTINCT m[1] FROM regexp_matches(p_sql, '@([be][0-9a-f])\M', 'g') m LOOP
    p_sql := replace(p_sql, '@' || x, quote_nullable((SELECT approval_requested_at FROM public.publishing_posts WHERE id = pg_temp.ids('#' || x)::uuid)));
  END LOOP;
  PERFORM set_config('request.jwt.claims', p_claims, true);
  BEGIN
    EXECUTE format('SET LOCAL ROLE %I', p_role);
    EXECUTE pg_temp.ids(p_sql) INTO r;
  EXCEPTION WHEN OTHERS THEN
    r := CASE WHEN SQLERRM LIKE 'permission denied%' THEN 'no privilege' WHEN SQLERRM LIKE '%row-level security%' THEN 'rls'
              WHEN SQLSTATE = '23514' THEN 'check' WHEN SQLSTATE = '23505' THEN 'unique' ELSE SQLERRM END;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, r IS NOT DISTINCT FROM p_expect,
    CASE WHEN r IS DISTINCT FROM p_expect THEN 'got ' || coalesce(r, 'null') ELSE '' END);
END $$;
-- Runs a query as a user ('' = anon), or as the server, and compares its single value or its error text.
CREATE FUNCTION pg_temp.expect(p_name text, p_uid text, p_expect text, p_sql text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.run(p_name, CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END,
    CASE WHEN p_uid = '' THEN '{"role":"anon"}' ELSE json_build_object('sub', pg_temp.ids('#' || p_uid), 'role', 'authenticated')::text END,
    p_expect, p_sql) $$;
CREATE FUNCTION pg_temp.server(p_name text, p_expect text, p_sql text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.run(p_name, 'service_role', '{"role":"service_role"}', p_expect, p_sql) $$;
-- An insert as the composer does it. An empty workspace or account is NULL.
CREATE FUNCTION pg_temp.ins(p_id text, p_user text, p_ws text, p_acc text, p_status text) RETURNS text LANGUAGE sql AS $$
  SELECT format('INSERT INTO publishing_posts (id, user_id, workspace_id, social_account_id, platform, content, status, scheduled_at)
    VALUES (''#%s'', ''#%s'', %s, %s, ''facebook'', ''x'', %L, now() + interval ''1 day'') RETURNING status',
    p_id, p_user, coalesce('''#' || nullif(p_ws, '') || '''', 'NULL'), coalesce('''#' || nullif(p_acc, '') || '''', 'NULL'), p_status) $$;
CREATE FUNCTION pg_temp.upd(p_id text, p_set text) RETURNS text LANGUAGE sql AS $$
  SELECT format('UPDATE publishing_posts SET %s WHERE id = ''#%s'' RETURNING status || '' '' || approval_status', p_set, p_id) $$;

-- 0a owner, 1a admin, 0b manager, 2b manager without accounts, 0c scheduler, 2c scheduler with auto approve,
-- 0d client without options, 1d client with all options, 0e suspended manager, 0f outsider with an own workspace, 3a to 3c invited
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.ids('#' || x)::uuid, 'u' || x || '@rol.example', now(), 'authenticated', 'authenticated'
FROM unnest(ARRAY['0a', '1a', '0b', '2b', '0c', '2c', '0d', '1d', '0e', '0f', '3a', '3b', '3c']) x;
DO $$
BEGIN
  EXECUTE pg_temp.ids($q$
    UPDATE public.users_profile SET full_name = 'Olga Owner' WHERE id = '#0a';
    UPDATE public.users_profile SET full_name = 'Cem Creator' WHERE id = '#0c';
    INSERT INTO public.workspaces (id, name, owner_id) VALUES ('#f1', 'Rol WS', '#0a'), ('#f2', 'Other WS', '#0f'), ('#f3', 'Creator WS', '#0c');
    INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
      ('#f1', '#0a', 'admin', 'active', '{}'), ('#f1', '#1a', 'admin', 'active', '{}'),
      ('#f1', '#0b', 'manager', 'active', '{analytics,inbox,library}'), ('#f1', '#2b', 'manager', 'active', '{}'),
      ('#f1', '#0c', 'content_creator', 'active', '{}'), ('#f1', '#2c', 'content_creator', 'active', '{auto_approve,analytics}'),
      ('#f1', '#0d', 'client', 'active', '{}'),
      ('#f1', '#1d', 'client', 'active', '{publish,analytics,inbox,connect_accounts,library,approve_posts,auto_approve}'),
      ('#f1', '#0e', 'manager', 'suspended', '{analytics,inbox,library}');
    -- d1 d4 d8 owner, d2 d7 manager, d3 d5 scheduler, d6 outsider. d5 and d7 are private.
    INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, account_display_name, external_id,
        access_token, access_token_encrypted, refresh_token, extra_data, is_active, connection_status) VALUES
      ('#d1', '#0a', '#f1', 'facebook', 'd1', 'Alpha 100%', 'x1', 'SECRETVALUE', 'SECRETVALUE', 'SECRETVALUE', '{}', true, 'connected'),
      ('#d2', '#0b', '#f1', 'facebook', 'd2', 'beta_two', 'x2', 'SECRETVALUE', 'SECRETVALUE', 'SECRETVALUE', '{}', true, 'connected'),
      ('#d3', '#0c', '#f1', 'instagram', 'd3', '', 'x3', 'SECRETVALUE', 'SECRETVALUE', 'SECRETVALUE', '{}', true, 'expired'),
      ('#d4', '#0a', '#f1', 'pinterest', 'd4', 'Delta', 'x4', 'SECRETVALUE', 'SECRETVALUE', 'SECRETVALUE', '{"default_board_name":"Travel","k":"SECRETVALUE"}', true, 'connected'),
      ('#d5', '#0c', NULL, 'facebook', 'd5', 'Echo', 'x5', 'SECRETVALUE', 'SECRETVALUE', 'SECRETVALUE', '{}', true, 'connected'),
      ('#d6', '#0f', '#f2', 'facebook', 'd6', 'Foxtrot', 'x6', 'SECRETVALUE', 'SECRETVALUE', 'SECRETVALUE', '{}', true, 'connected'),
      ('#d7', '#0b', NULL, 'facebook', 'd7', 'Golf', 'x7', 'SECRETVALUE', 'SECRETVALUE', 'SECRETVALUE', '{}', true, 'connected'),
      ('#d8', '#0a', '#f1', 'facebook', 'd8', 'Hotel', 'x8', 'SECRETVALUE', 'SECRETVALUE', 'SECRETVALUE', '{}', true, 'connected');
    -- 91 holds d1 and d8, 92 is empty, 93 holds d8, 94 belongs to the outsider
    INSERT INTO public.account_groups (id, workspace_id, name, created_by) VALUES
      ('#91', '#f1', 'G one', '#0a'), ('#92', '#f1', 'G two', '#0a'), ('#93', '#f1', 'G three', '#0a'), ('#94', '#f2', 'G x', '#0f');
    INSERT INTO public.account_group_members (group_id, account_id, added_by) VALUES
      ('#91', '#d1', '#0a'), ('#93', '#d8', '#0a'), ('#94', '#d6', '#0f');
    INSERT INTO public.member_account_access (workspace_id, user_id, account_id)
      SELECT '#f1', u::uuid, '#d4' FROM unnest(ARRAY['#0b', '#0c', '#2c', '#0d', '#1d', '#0e']) u;
    INSERT INTO public.member_group_access (workspace_id, user_id, group_id) VALUES ('#f1', '#0b', '#91');
  $q$);
END $$;

DO $$
DECLARE
  who text[]; t text; fn text; v text; started timestamptz;
  can text := 'SELECT concat_ws('' '', can_use_account(''#%s'', ''#%s'', ''view''), can_use_account(''#%1$s'', ''#%2$s'', ''post''), can_use_account(''#%1$s'', ''#%2$s'', ''connect''))';
  lst text := 'SELECT coalesce(string_agg(right(id::text, 2), '','' ORDER BY id), '''') FROM list_workspace_accounts(''#f1'', %L, %L, %L, %L, %L, 1000, 0)';
  refusal text := 'SELECT coalesce(post_publish_refusal(''#%s''), ''ok'')';
  need text := 'This post needs approval first';
  no_acc text := 'You cannot post to this account';
BEGIN
  -- ==================== Who may use which account: view, post, connect ====================
  FOREACH who SLICE 1 IN ARRAY ARRAY[
    ['owner, any shared', '0a', 'd2', 't t t'], ['admin, any shared', '1a', 'd8', 't t t'],
    ['admin, private of a teammate', '1a', 'd5', 'f f f'], ['owner, private of a teammate', '0a', 'd5', 'f f f'],
    ['manager, connected it', '0b', 'd2', 't t t'], ['manager, assigned', '0b', 'd4', 't t t'],
    ['manager, through a group', '0b', 'd1', 't t t'], ['manager, not assigned', '0b', 'd8', 'f f f'],
    ['manager, own private', '0b', 'd7', 't t t'], ['manager without accounts', '2b', 'd4', 'f f f'],
    ['scheduler, assigned', '0c', 'd4', 't t f'], ['scheduler, connected it', '0c', 'd3', 't t f'],
    ['scheduler, own private', '0c', 'd5', 't t t'], ['scheduler, not assigned', '0c', 'd1', 'f f f'],
    ['client without options, assigned', '0d', 'd4', 't f f'], ['client with options, assigned', '1d', 'd4', 't t t'],
    ['client with options, not assigned', '1d', 'd1', 'f f f'], ['suspended, assigned', '0e', 'd4', 'f f f'],
    ['outsider', '0f', 'd4', 'f f f'], ['owner, account of another workspace', '0a', 'd6', 'f f f'],
    ['unknown account', '0a', 'de', 'f f f']] LOOP
    PERFORM pg_temp.server('use: ' || who[1], who[4], format(can, who[2], who[3]));
  END LOOP;
  FOR t, v, fn IN SELECT * FROM (VALUES
    ('0a', 'd1', 'true'), ('0a', 'd3', 'true'), ('0a', 'd5', 'false'), ('0a', 'd6', 'false'), ('1a', 'd2', 'true'), ('1a', 'd7', 'false'),
    ('0b', 'd2', 'true'), ('0b', 'd7', 'true'), ('0b', 'd4', 'false'), ('0b', 'd1', 'false'), ('0c', 'd3', 'true'), ('0c', 'd4', 'false'),
    ('2c', 'd4', 'false'), ('0d', 'd4', 'false'), ('1d', 'd4', 'false'), ('0e', 'd4', 'false'), ('0f', 'd1', 'false'), ('0a', 'de', 'false')) q LOOP
    PERFORM pg_temp.server('manage: ' || t || ' ' || v, fn, format('SELECT can_use_account(''#%s'', ''#%s'', ''manage'')::text', t, v));
  END LOOP;
  PERFORM pg_temp.expect('list: can_manage follows the same rule', '0b', 'd2,d7', 'SELECT string_agg(right(id::text, 2), '','' ORDER BY id) FROM list_workspace_accounts(''#f1'', NULL, NULL, NULL, NULL, NULL, 100, 0) WHERE can_manage');
  PERFORM pg_temp.server('use: unknown action', 'f', 'SELECT left(can_use_account(''#0a'', ''#d1'', ''delete'')::text, 1)');
  PERFORM pg_temp.server('use: missing values', 'false', 'SELECT can_use_account(NULL, NULL, NULL)::text');
  FOREACH who SLICE 1 IN ARRAY ARRAY[['owner', '0a', 'true'], ['admin', '1a', 'true'], ['manager', '0b', 'true'], ['scheduler', '0c', 'false'],
    ['client', '0d', 'false'], ['client with the option', '1d', 'true'], ['suspended', '0e', 'false'], ['outsider', '0f', 'false']] LOOP
    PERFORM pg_temp.server('connect: ' || who[1], who[3], format('SELECT can_connect_accounts(''#f1'', ''#%s'')::text', who[2]));
  END LOOP;

  -- ==================== Privileges ====================
  FOREACH fn IN ARRAY ARRAY['workspace_role(''#f1'', ''#0a'')', 'has_workspace_permission(''#f1'', ''#0a'', ''inbox'')', 'role_permission_options(''client'')',
      'usable_shared_accounts(''#f1'', ''#0a'', NULL)', 'visible_accounts(''#f1'', ''#0a'')', 'managed_accounts(''#f1'', ''#0a'', NULL)', 'reachable_groups(''#f1'', ''#0a'')',
      'can_use_account(''#0a'', ''#d1'', ''view'')', 'can_connect_accounts(''#f1'', ''#0a'')', 'needs_post_approval(''#f1'', ''#0a'')',
      'post_target_refusal(''#0a'', ''#f1'', ''#d1'')', 'post_publish_refusal(''#d1'')', 'can_review_post(''#0a'', ''#f1'', ''#0c'', ''#d1'')',
      'check_access_lists(''#f1'', NULL, NULL)', 'begin_publish_now(''#a1'', ''#0a'')', 'metric_posts_for_account(''#d1'')'] LOOP
    PERFORM pg_temp.expect('owner cannot call ' || split_part(fn, '(', 1), '0a', 'no privilege', 'SELECT count(*) FROM ' || fn);
    PERFORM pg_temp.expect('anon cannot call ' || split_part(fn, '(', 1), '', 'no privilege', 'SELECT count(*) FROM ' || fn);
  END LOOP;
  FOREACH fn IN ARRAY ARRAY['my_workspaces(NULL)', 'list_workspace_accounts(NULL,NULL,NULL,NULL,NULL,NULL,1,0)', 'share_accounts(NULL,NULL)', 'unshare_accounts(NULL,NULL)',
      'remove_accounts(NULL,NULL)', 'get_member_access(NULL,NULL)', 'set_member_access(NULL,NULL,NULL,NULL)', 'set_member_role(NULL,NULL,NULL,NULL)',
      'create_workspace_invitation(NULL,NULL,NULL,NULL,NULL,NULL)', 'create_workspace_invitation(NULL,NULL,NULL)', 'accept_workspace_invitation(NULL)',
      'submit_posts_for_approval(NULL)', 'review_post(NULL,NULL,NULL,NULL)', 'list_posts_to_review(NULL,1,0)'] LOOP
    PERFORM pg_temp.expect('anon cannot call ' || fn, '', 'no privilege', 'SELECT count(*) FROM ' || fn);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['member_account_access', 'member_group_access'] LOOP
    INSERT INTO t_results (name, ok, detail) SELECT t || ': RLS is on', relrowsecurity, '' FROM pg_class WHERE oid = ('public.' || t)::regclass;
    FOREACH v IN ARRAY ARRAY['SELECT count(*) FROM %I', 'INSERT INTO %I DEFAULT VALUES', 'UPDATE %I SET created_at = now()', 'DELETE FROM %I'] LOOP
      PERFORM pg_temp.expect(t || ': owner has no direct ' || split_part(v, ' ', 1), '0a', 'no privilege', format(v, t));
      PERFORM pg_temp.expect(t || ': anon has no direct ' || split_part(v, ' ', 1), '', 'no privilege', format(v, t));
    END LOOP;
  END LOOP;

  -- ==================== List of accounts ====================
  PERFORM pg_temp.expect('list: owner sees every shared account', '0a', 'd1,d2,d3,d4,d8', format(lst, NULL, NULL, NULL, NULL, NULL));
  PERFORM pg_temp.expect('list: admin too', '1a', 'd1,d2,d3,d4,d8', format(lst, '', '{}', '{}', '{}', NULL));
  PERFORM pg_temp.expect('list: manager sees assigned, group, own and private', '0b', 'd1,d2,d4,d7', format(lst, NULL, NULL, NULL, NULL, NULL));
  PERFORM pg_temp.expect('list: scheduler', '0c', 'd3,d4,d5', format(lst, NULL, NULL, NULL, NULL, NULL));
  PERFORM pg_temp.expect('list: client', '0d', 'd4', format(lst, NULL, NULL, NULL, NULL, NULL));
  PERFORM pg_temp.expect('list: manager without accounts', '2b', '', format(lst, NULL, NULL, NULL, NULL, NULL));
  PERFORM pg_temp.expect('list: suspended', '0e', 'Not allowed', format(lst, NULL, NULL, NULL, NULL, NULL));
  PERFORM pg_temp.expect('list: outsider', '0f', 'Not allowed', format(lst, NULL, NULL, NULL, NULL, NULL));
  PERFORM pg_temp.expect('list: search in any case', '0a', 'd1', format(lst, ' ALPHA ', NULL, NULL, NULL, NULL));
  PERFORM pg_temp.expect('list: % is a character', '0a', 'd1', format(lst, '%', NULL, NULL, NULL, NULL));
  PERFORM pg_temp.expect('list: _ is a character', '0a', 'd2', format(lst, '_', NULL, NULL, NULL, NULL));
  PERFORM pg_temp.expect('list: \ is a character', '0a', '', format(lst, '\', NULL, NULL, NULL, NULL));
  PERFORM pg_temp.expect('list: search in the username', '0a', 'd3', format(lst, 'd3', NULL, NULL, NULL, NULL));
  PERFORM pg_temp.expect('list: platforms', '0a', 'd3,d4', format(lst, NULL, '{instagram,pinterest}', NULL, NULL, NULL));
  PERFORM pg_temp.expect('list: statuses', '0a', 'd3', format(lst, NULL, NULL, NULL, '{expired}', NULL));
  PERFORM pg_temp.expect('list: group', '0a', 'd1', format(lst, NULL, NULL, '{#91}', NULL, NULL));
  PERFORM pg_temp.expect('list: group of another workspace', '0a', '', format(lst, NULL, NULL, '{#94}', NULL, NULL));
  PERFORM pg_temp.expect('list: a group does not show accounts the caller cannot use', '0b', '', format(lst, NULL, NULL, '{#93}', NULL, NULL));
  PERFORM pg_temp.expect('list: accounts of a member', '0a', 'd1,d2,d4', format(lst, NULL, NULL, NULL, NULL, '#0b'));
  PERFORM pg_temp.expect('list: only admins ask about a member', '0b', 'Not allowed', format(lst, NULL, NULL, NULL, NULL, '#0c'));
  PERFORM pg_temp.expect('list: page and total', '0a', 'd2,d3 5 5', 'SELECT string_agg(right(id::text, 2), '','' ORDER BY ord) || '' '' || min(total) || '' '' || max(total)
    FROM (SELECT id, total_count AS total, ord FROM list_workspace_accounts(''#f1'', NULL, NULL, NULL, NULL, NULL, 2, 1) WITH ORDINALITY AS r(id, platform, name, username, avatar_url,
      profile_url, connection_status, is_active, is_mine, is_shared, connected_by, connected_by_name, last_connected_at, followers, group_ids, member_count, board_name, can_post, can_manage, created_at, total_count, ord)) x');
  PERFORM pg_temp.expect('list: limit is at least 1', '0a', '1', 'SELECT count(*) FROM list_workspace_accounts(''#f1'', NULL, NULL, NULL, NULL, NULL, -5, -5)');
  PERFORM pg_temp.expect('list: details for the owner', '0a', 'Delta t t Olga Owner 5 Travel t t', 'SELECT concat_ws('' '', name, is_mine, is_shared, connected_by_name, member_count, board_name, can_post, can_manage)
    FROM list_workspace_accounts(''#f1'', ''Delta'', NULL, NULL, NULL, NULL, 10, 0)');
  PERFORM pg_temp.expect('list: details for a client', '0d', 'f t - f f', 'SELECT concat_ws('' '', is_mine, is_shared, coalesce(member_count::text, ''-''), can_post, can_manage)
    FROM list_workspace_accounts(''#f1'', ''Delta'', NULL, NULL, NULL, NULL, 10, 0)');
  PERFORM pg_temp.expect('list: private account', '0c', 't f - t t', 'SELECT concat_ws('' '', is_mine, is_shared, coalesce(member_count::text, ''-''), can_post, can_manage)
    FROM list_workspace_accounts(''#f1'', ''Echo'', NULL, NULL, NULL, NULL, 10, 0)');
  PERFORM pg_temp.expect('list: groups of an account', '0b', '91', 'SELECT right(group_ids[1]::text, 2) FROM list_workspace_accounts(''#f1'', ''Alpha'', NULL, NULL, NULL, NULL, 10, 0)');
  PERFORM pg_temp.expect('list: no tokens', '0a', 'false', 'SELECT bool_or(to_jsonb(r)::text ~* ''SECRETVALUE|token|encrypt|extra_data'')::text FROM list_workspace_accounts(''#f1'', NULL, NULL, NULL, NULL, NULL, 100, 0) r');

  -- ==================== Direct access to social_accounts ====================
  PERFORM pg_temp.expect('direct: a teammate cannot read a shared account', '0a', '0', 'SELECT count(*) FROM social_accounts WHERE id = ''#d3''');
  PERFORM pg_temp.expect('direct: the connector reads it', '0c', '1', 'SELECT count(*) FROM social_accounts WHERE id = ''#d3''');
  PERFORM pg_temp.expect('direct: own private account can be edited as before', '0c', 'Echo 2', 'UPDATE social_accounts SET account_display_name = ''Echo 2'' WHERE id = ''#d5'' RETURNING account_display_name');
  PERFORM pg_temp.expect('direct: own private account can be added as before', '0c', 'd9', 'INSERT INTO social_accounts (id, user_id, platform, account_username, external_id) VALUES (''#d9'', ''#0c'', ''facebook'', ''n'', ''x9'') RETURNING right(id::text, 2)');
  PERFORM pg_temp.expect('direct: own private account can be deleted as before', '0c', 'd9', 'DELETE FROM social_accounts WHERE id = ''#d9'' RETURNING right(id::text, 2)');
  FOREACH v IN ARRAY ARRAY['workspace_id = ''#f1''', 'workspace_id = ''#f2''', 'user_id = ''#0a''', 'last_connected_by = ''#0c''', 'last_connected_at = now()', 'id = ''#dd'''] LOOP
    PERFORM pg_temp.expect('direct: cannot set ' || v, '0c', 'Not allowed', 'UPDATE social_accounts SET ' || v || ' WHERE id = ''#d5'' RETURNING ''changed''');
  END LOOP;
  FOREACH v IN ARRAY ARRAY['workspace_id = NULL', 'external_id = ''evil''', 'access_token = ''evil''', 'is_active = false'] LOOP
    PERFORM pg_temp.expect('direct: cannot change a shared account: ' || v, '0c', 'Not allowed', 'UPDATE social_accounts SET ' || v || ' WHERE id = ''#d3'' RETURNING ''changed''');
  END LOOP;
  PERFORM pg_temp.expect('direct: cannot insert into a workspace', '0c', 'Not allowed', 'INSERT INTO social_accounts (user_id, workspace_id, platform, external_id) VALUES (''#0c'', ''#f1'', ''facebook'', ''q'') RETURNING ''added''');
  PERFORM pg_temp.server('server can reconnect a shared account', 'd3', 'UPDATE social_accounts SET last_connected_by = ''#0b'', last_connected_at = now() WHERE id = ''#d3'' RETURNING right(id::text, 2)');
  PERFORM pg_temp.server('unique: one row per network account in a workspace', 'unique', 'INSERT INTO social_accounts (user_id, workspace_id, platform, external_id) VALUES (''#0a'', ''#f1'', ''instagram'', ''x3'') RETURNING ''added''');
  PERFORM pg_temp.server('unique: one private row per person', 'unique', 'INSERT INTO social_accounts (user_id, platform, external_id) VALUES (''#0c'', ''facebook'', ''x5'') RETURNING ''added''');
  PERFORM pg_temp.server('unique: another person can have it privately', 'd9', 'INSERT INTO social_accounts (id, user_id, platform, external_id) VALUES (''#d9'', ''#0a'', ''instagram'', ''x3'') RETURNING right(id::text, 2)');
  PERFORM pg_temp.server('unique: empty network ids do not clash', '2', 'WITH i AS (INSERT INTO social_accounts (user_id, platform, external_id) VALUES (''#0f'', ''facebook'', ''''), (''#0f'', ''facebook'', '''') RETURNING 1) SELECT count(*) FROM i');
  PERFORM pg_temp.server('unique: the server can update the row it finds', 'd5', 'UPDATE social_accounts SET external_id = ''x5'', connection_status = ''connected'' WHERE user_id = ''#0c'' AND platform = ''facebook'' AND external_id = ''x5'' RETURNING right(id::text, 2)');

  -- ==================== Share, unshare, remove ====================
  PERFORM pg_temp.expect('share: refused when the team has the account', '0a', 'This account is already in your team', 'SELECT share_accounts(''#f1'', ''{#d9}'')');
  DELETE FROM public.social_accounts WHERE id = pg_temp.ids('#d9')::uuid;
  PERFORM pg_temp.expect('share: a shared account again', '0c', 'This account is already in your team', 'SELECT share_accounts(''#f1'', ''{#d5,#d3}'')');
  PERFORM pg_temp.server('share: nothing happened to the other one', 'true', 'SELECT (workspace_id IS NULL)::text FROM social_accounts WHERE id = ''#d5''');
  PERFORM pg_temp.expect('share: private account of a teammate', '0a', 'Not allowed', 'SELECT share_accounts(''#f1'', ''{#d5}'')');
  PERFORM pg_temp.expect('share: into a workspace the caller is not in', '0c', 'Not allowed', 'SELECT share_accounts(''#f2'', ''{#d5}'')');
  PERFORM pg_temp.expect('share: an account shared elsewhere', '0c', 'Not allowed', 'SELECT share_accounts(''#f3'', ''{#d3}'')');
  PERFORM pg_temp.expect('share: suspended', '0e', 'Not allowed', 'SELECT share_accounts(''#f1'', ''{}'')');
  PERFORM pg_temp.expect('share: client without the option', '0d', 'Not allowed', 'SELECT share_accounts(''#f1'', ''{}'')');
  PERFORM pg_temp.expect('share: client with the option', '1d', '0', 'SELECT share_accounts(''#f1'', ''{}'')');
  PERFORM pg_temp.expect('own post without a workspace on a private account, as before', '0c', 'scheduled', pg_temp.ins('a1', '0c', '', 'd5', 'scheduled'));
  PERFORM pg_temp.server('it may be published', 'ok', format(refusal, 'a1'));
  PERFORM pg_temp.expect('share: own private account', '0b', '1', 'SELECT share_accounts(''#f1'', ''{#d7,#d7,NULL}'')');
  PERFORM pg_temp.server('share: the owner can use it now', 't t t', format(can, '0a', 'd7'));
  PERFORM pg_temp.expect('unshare: not the connector', '0a', 'Not allowed', 'SELECT unshare_accounts(''#f1'', ''{#d7}'')');
  PERFORM pg_temp.expect('unshare: from another workspace', '0c', 'Not allowed', 'SELECT unshare_accounts(''#f3'', ''{#d3}'')');
  PERFORM pg_temp.expect('owner schedules on the shared account', '0a', 'scheduled', pg_temp.ins('a2', '0a', 'f1', 'd7', 'scheduled'));
  PERFORM pg_temp.expect('unshare: a teammate has a scheduled post', '0b', 'A teammate has a scheduled post for this account', 'SELECT unshare_accounts(''#f1'', ''{#d7}'')');
  PERFORM pg_temp.expect('the teammate cancels', '0a', 'cancelled none', pg_temp.upd('a2', 'status = ''cancelled'''));
  INSERT INTO public.account_group_members (group_id, account_id) VALUES (pg_temp.ids('#92')::uuid, pg_temp.ids('#d7')::uuid);
  INSERT INTO public.member_account_access (workspace_id, user_id, account_id) VALUES (pg_temp.ids('#f1')::uuid, pg_temp.ids('#0c')::uuid, pg_temp.ids('#d7')::uuid);
  PERFORM pg_temp.server('a private double of the connector', 'da', 'INSERT INTO social_accounts (id, user_id, platform, external_id) VALUES (''#da'', ''#0b'', ''facebook'', ''x7'') RETURNING right(id::text, 2)');
  PERFORM pg_temp.expect('unshare: refused with a private double', '0b', 'You already have this account as a private account', 'SELECT unshare_accounts(''#f1'', ''{#d7}'')');
  DELETE FROM public.social_accounts WHERE id = pg_temp.ids('#da')::uuid;
  PERFORM pg_temp.expect('unshare: works', '0b', '1', 'SELECT unshare_accounts(''#f1'', ''{#d7}'')');
  PERFORM pg_temp.server('unshare: groups and assignments are gone', '0 0', 'SELECT (SELECT count(*) FROM account_group_members WHERE account_id = ''#d7'') || '' '' || (SELECT count(*) FROM member_account_access WHERE account_id = ''#d7'')');
  PERFORM pg_temp.server('unshare: the owner cannot use it', 'f f f', format(can, '0a', 'd7'));
  PERFORM pg_temp.expect('the cancelled post cannot go back to it', '0a', no_acc, pg_temp.upd('a2', 'status = ''scheduled'''));

  PERFORM pg_temp.expect('remove: manager cannot remove an assigned account', '0b', 'Not allowed', 'SELECT remove_accounts(''#f1'', ''{#d4}'')');
  PERFORM pg_temp.expect('remove: one wrong account stops all', '0b', 'Not allowed', 'SELECT remove_accounts(''#f1'', ''{#d7,#d4}'')');
  PERFORM pg_temp.expect('remove: admin cannot remove a private account', '1a', 'Not allowed', 'SELECT remove_accounts(''#f1'', ''{#d5}'')');
  PERFORM pg_temp.expect('remove: account of another workspace', '0a', 'Not allowed', 'SELECT remove_accounts(''#f1'', ''{#d6}'')');
  PERFORM pg_temp.expect('remove: outsider', '0f', 'Not allowed', 'SELECT remove_accounts(''#f1'', ''{#d1}'')');
  PERFORM pg_temp.server('all accounts are still there', '8', 'SELECT count(*) FROM social_accounts WHERE id::text LIKE ''00000000-0000-4000-8000-0000000000d_''');

  -- ==================== Posts: direct writes ====================
  FOREACH who SLICE 1 IN ARRAY ARRAY[
    ['owner', '0a', 'f1', 'd2', 'scheduled'], ['admin', '1a', 'f1', 'd3', 'publishing'], ['manager', '0b', 'f1', 'd4', 'scheduled'],
    ['manager through a group', '0b', 'f1', 'd1', 'draft'], ['scheduler, draft', '0c', 'f1', 'd4', 'draft'],
    ['scheduler with auto approve', '2c', 'f1', 'd4', 'scheduled'], ['client with auto approve', '1d', 'f1', 'd4', 'scheduled'],
    ['scheduler, private account in their own workspace', '0c', 'f3', 'd5', 'scheduled'], ['draft without an account', '0c', 'f1', '', 'draft'],
    ['failed', '0b', '', 'd7', 'failed'], ['cancelled', '0b', '', 'd7', 'cancelled'], ['publishing on a private account', '0b', 'f1', 'd7', 'publishing']] LOOP
    PERFORM pg_temp.expect('post allowed: ' || who[1], who[2], who[5], pg_temp.ins('b0', who[2], who[3], who[4], who[5]));
    PERFORM pg_temp.expect('delete own post: ' || who[1], who[2], 'b0', 'DELETE FROM publishing_posts WHERE id = ''#b0'' RETURNING right(id::text, 2)');
  END LOOP;
  FOREACH who SLICE 1 IN ARRAY ARRAY[
    ['manager, not assigned', '0b', 'f1', 'd8', 'draft', no_acc], ['client without publish', '0d', 'f1', 'd4', 'draft', no_acc],
    ['scheduler, private account of a teammate', '0c', 'f1', 'd7', 'draft', no_acc], ['owner, account of another workspace', '0a', 'f1', 'd6', 'draft', no_acc],
    ['shared account without the workspace', '0a', '', 'd4', 'draft', no_acc], ['shared account with another own workspace', '0c', 'f3', 'd3', 'scheduled', no_acc],
    ['a workspace the author is not in', '0c', 'f2', 'd5', 'draft', 'Not allowed'], ['suspended', '0e', 'f1', 'd4', 'draft', 'Not allowed'],
    ['outsider', '0f', 'f1', 'd4', 'draft', 'Not allowed'], ['outsider without the workspace', '0f', '', 'd4', 'draft', no_acc],
    ['published', '0a', 'f1', 'd4', 'published', 'Not allowed'], ['published on a private account', '0b', '', 'd7', 'published', 'Not allowed'],
    ['scheduler, scheduled', '0c', 'f1', 'd4', 'scheduled', need], ['scheduler, queued', '0c', 'f1', 'd4', 'queued', need],
    ['scheduler, publishing', '0c', 'f1', 'd4', 'publishing', need], ['scheduler, private account in the team workspace', '0c', 'f1', 'd5', 'scheduled', need],
    ['scheduler, scheduled without an account', '0c', 'f1', '', 'scheduled', need]] LOOP
    PERFORM pg_temp.expect('post refused: ' || who[1], who[2], who[6], pg_temp.ins('b0', who[2], who[3], who[4], who[5]));
  END LOOP;
  PERFORM pg_temp.expect('post refused: in the name of another user', '0c', 'rls', pg_temp.ins('b0', '0a', '', '', 'draft'));
  PERFORM pg_temp.expect('insert with approval', '0c', 'Not allowed', 'INSERT INTO publishing_posts (user_id, workspace_id, social_account_id, platform, content, status, approval_status) VALUES (''#0c'', ''#f1'', ''#d4'', ''pinterest'', ''x'', ''scheduled'', ''approved'') RETURNING status');
  PERFORM pg_temp.expect('insert with a reviewer', '0c', 'Not allowed', 'INSERT INTO publishing_posts (user_id, platform, content, reviewed_by) VALUES (''#0c'', ''pinterest'', ''x'', ''#0a'') RETURNING status');

  -- The scheduler's post b1 on d4
  PERFORM pg_temp.expect('scheduler saves a draft', '0c', 'draft', pg_temp.ins('b1', '0c', 'f1', 'd4', 'draft'));
  FOREACH v IN ARRAY ARRAY['approval_status = ''approved''', 'approval_status = ''pending''', 'approval_note = ''x''', 'approval_requested_at = now()', 'reviewed_by = ''#0a''', 'reviewed_at = now()',
      'status = ''published''', 'workspace_id = NULL', 'workspace_id = ''#f2''', 'workspace_id = ''#f3''', 'published_at = now()', 'external_post_id = ''1''', 'external_permalink = ''u''',
      'platform_response = ''{"a":1}''', 'id = ''#b9''', 'user_id = ''#0a'''] LOOP
    PERFORM pg_temp.expect('scheduler cannot set ' || v, '0c', 'Not allowed', pg_temp.upd('b1', v));
  END LOOP;
  FOREACH v IN ARRAY ARRAY['status = ''scheduled''', 'status = ''queued''', 'status = ''publishing''', 'status = ''scheduled'', social_account_id = ''#d5'''] LOOP
    PERFORM pg_temp.expect('scheduler without approval: ' || v, '0c', need, pg_temp.upd('b1', v));
  END LOOP;
  PERFORM pg_temp.expect('scheduler cannot move it to an account they cannot use', '0c', no_acc, pg_temp.upd('b1', 'social_account_id = ''#d8'''));
  PERFORM pg_temp.expect('another user cannot touch it', '2c', NULL, pg_temp.upd('b1', 'content = ''y'''));
  PERFORM pg_temp.server('begin_publish_now: refused without approval', need, 'SELECT begin_publish_now(''#b1'', ''#0c'')::text');
  PERFORM pg_temp.server('begin_publish_now: the post is unchanged', 'draft {}', 'SELECT status || '' '' || metadata FROM publishing_posts WHERE id = ''#b1''');
  PERFORM pg_temp.server('gate: needs approval', need, format(refusal, 'b1'));

  -- ==================== Approval ====================
  PERFORM pg_temp.expect('submit: not the author', '0a', 'Not allowed', 'SELECT submit_posts_for_approval(''{#b1}'')');
  PERFORM pg_temp.expect('submit: one wrong post stops all', '0c', 'Not allowed', 'SELECT submit_posts_for_approval(''{#b1,#a2}'')');
  PERFORM pg_temp.expect('submit: unknown post', '0c', 'Not allowed', 'SELECT submit_posts_for_approval(''{#ee}'')');
  PERFORM pg_temp.expect('review: not submitted yet', '0a', 'This post was changed. Read it again.', 'SELECT review_post(''#b1'', ''approved'', NULL, @b1)');
  PERFORM pg_temp.expect('submit: works', '0c', '1', 'SELECT submit_posts_for_approval(''{#b1,#b1}'')');
  PERFORM pg_temp.expect('submit: twice changes nothing', '0c', '0', 'SELECT submit_posts_for_approval(''{#b1}'')');
  PERFORM pg_temp.expect('it waits as a draft', '0c', 'draft pending true', 'SELECT concat_ws('' '', status, approval_status, (approval_requested_at IS NOT NULL)::text) FROM publishing_posts WHERE id = ''#b1''');
  PERFORM pg_temp.expect('a waiting post cannot be scheduled', '0c', need, pg_temp.upd('b1', 'status = ''scheduled'''));
  PERFORM pg_temp.server('a waiting post cannot be published now', need, 'SELECT begin_publish_now(''#b1'', ''#0c'')::text');
  PERFORM pg_temp.expect('submit: author without need', '0b', 'draft', pg_temp.ins('b2', '0b', 'f1', 'd4', 'draft'));
  PERFORM pg_temp.expect('submit: refused without need', '0b', 'This post does not need approval', 'SELECT submit_posts_for_approval(''{#b2}'')');
  PERFORM pg_temp.expect('submit: draft without account', '0c', 'draft', pg_temp.ins('b3', '0c', 'f1', '', 'draft'));
  PERFORM pg_temp.expect('submit: refused without account', '0c', no_acc, 'SELECT submit_posts_for_approval(''{#b3}'')');
  PERFORM pg_temp.expect('submit: mixed list is refused as a whole', '0c', no_acc, 'SELECT submit_posts_for_approval(''{#b1,#b3}'')');

  FOREACH who SLICE 1 IN ARRAY ARRAY[['author', '0c'], ['scheduler', '2c'], ['client without the option', '0d'], ['manager without the account', '2b'], ['suspended', '0e'], ['outsider', '0f']] LOOP
    PERFORM pg_temp.expect('review refused: ' || who[1], who[2], 'Not allowed', 'SELECT review_post(''#b1'', ''approved'', NULL, @b1)');
  END LOOP;
  PERFORM pg_temp.expect('review: unknown post', '0a', 'Not allowed', 'SELECT review_post(''#ee'', ''approved'', NULL, @ee)');
  -- The approver decides on the version they read.
  FOREACH v IN ARRAY ARRAY['content = ''swapped''', 'title = ''swapped''', 'metadata = ''{"youtube":{"privacyStatus":"public","x":"SECRETVALUE"},"tiktok":{"privacyLevel":"SELF_ONLY"},"k":"SECRETVALUE"}'''] LOOP
    SELECT approval_requested_at::text INTO t FROM public.publishing_posts WHERE id = pg_temp.ids('#b1')::uuid;
    PERFORM pg_temp.expect('edit of a waiting post: ' || left(v, 8), '0c', 'draft none', pg_temp.upd('b1', v));
    PERFORM pg_temp.expect('edited, not sent again: ' || left(v, 8), '0a', 'This post was changed. Read it again.', format('SELECT review_post(''#b1'', ''approved'', NULL, %L)', t));
    PERFORM pg_temp.expect('sent again: ' || left(v, 8), '0c', '1', 'SELECT submit_posts_for_approval(''{#b1}'')');
    PERFORM pg_temp.expect('approve the old version: ' || left(v, 8), '0a', 'This post was changed. Read it again.', format('SELECT review_post(''#b1'', ''approved'', NULL, %L)', t));
    PERFORM pg_temp.expect('reject the old version: ' || left(v, 8), '0a', 'This post was changed. Read it again.', format('SELECT review_post(''#b1'', ''rejected'', NULL, %L)', t));
  END LOOP;
  PERFORM pg_temp.expect('review without a version', '0a', 'This post was changed. Read it again.', 'SELECT review_post(''#b1'', ''approved'', NULL, NULL)');
  PERFORM pg_temp.server('it still waits', 'draft pending', 'SELECT status || '' '' || approval_status FROM publishing_posts WHERE id = ''#b1''');
  PERFORM pg_temp.server('no version of three arguments', 'true', 'SELECT (to_regprocedure(''public.review_post(uuid, text, text)'') IS NULL)::text');
  PERFORM pg_temp.expect('review list: only the published metadata', '0a', '{"tiktok": {"privacyLevel": "SELF_ONLY"}, "youtube": {"privacyStatus": "public"}}', 'SELECT metadata::text FROM list_posts_to_review(''#f1'', 50, 0) WHERE id = ''#b1''');
  PERFORM pg_temp.expect('review: unknown decision', '0b', 'Choose approved or rejected', 'SELECT review_post(''#b1'', ''published'', NULL, @b1)');
  FOREACH who SLICE 1 IN ARRAY ARRAY[['owner', '0a', 'b1ft1'], ['admin', '1a', 'b1ft1'], ['manager', '0b', 'b1ft1'], ['client with the option', '1d', 'b1ft1'],
      ['author', '0c', 'b1tf1'], ['client without the option', '0d', ''], ['manager without the account', '2b', '']] LOOP
    PERFORM pg_temp.expect('review list: ' || who[1], who[2], who[3], 'SELECT coalesce(string_agg(right(id::text, 2) || left(is_mine::text, 1) || left(can_review::text, 1) || total_count, '',''), '''') FROM list_posts_to_review(''#f1'', 50, 0)');
  END LOOP;
  PERFORM pg_temp.expect('review list: suspended', '0e', 'Not allowed', 'SELECT count(*) FROM list_posts_to_review(''#f1'', 50, 0)');
  PERFORM pg_temp.expect('review list: outsider', '0f', 'Not allowed', 'SELECT count(*) FROM list_posts_to_review(''#f1'', 50, 0)');
  PERFORM pg_temp.expect('review list: names', '0a', 'Cem Creator Delta', 'SELECT author_name || '' '' || account_name FROM list_posts_to_review(''#f1'', 50, 0)');

  PERFORM pg_temp.expect('reject', '0b', 'draft', 'SELECT review_post(''#b1'', ''rejected'', '' Fix it '', @b1)');
  PERFORM pg_temp.expect('the author reads the note', '0c', 'rejected Fix it f', 'SELECT concat_ws('' '', approval_status, approval_note, can_review) FROM list_posts_to_review(''#f1'', 50, 0)');
  PERFORM pg_temp.expect('a rejected post is not in the reviewer''s list', '0b', '0', 'SELECT count(*) FROM list_posts_to_review(''#f1'', 50, 0)');
  PERFORM pg_temp.expect('a rejected post cannot be scheduled', '0c', need, pg_temp.upd('b1', 'status = ''scheduled'''));
  PERFORM pg_temp.expect('review: a rejected post cannot be approved', '0a', 'This post is not waiting for approval', 'SELECT review_post(''#b1'', ''approved'', NULL, @b1)');
  PERFORM pg_temp.expect('editing keeps the note', '0c', 'draft rejected', pg_temp.upd('b1', 'content = ''fixed'''));
  PERFORM pg_temp.expect('submit again', '0c', '1', 'SELECT submit_posts_for_approval(''{#b1}'')');
  PERFORM pg_temp.expect('approve with a future time', '1d', 'scheduled', 'SELECT review_post(''#b1'', ''approved'', NULL, @b1)');
  PERFORM pg_temp.server('it is in the queue at its time', 'pending true', 'SELECT q.status || '' '' || (q.process_after = p.scheduled_at AND p.scheduled_at > now())::text FROM publishing_queue q JOIN publishing_posts p ON p.id = q.post_id WHERE p.id = ''#b1''');
  PERFORM pg_temp.server('gate: approved', 'ok', format(refusal, 'b1'));
  PERFORM pg_temp.expect('submit: an approved post stays', '0c', '0', 'SELECT submit_posts_for_approval(''{#b1}'')');
  PERFORM pg_temp.expect('review: twice', '0a', 'This post is not waiting for approval', 'SELECT review_post(''#b1'', ''rejected'', NULL, @b1)');

  -- Every change of an approved post needs a new approval
  FOREACH v IN ARRAY ARRAY['content = ''new''', 'title = ''new''', 'media_urls = ''{u}''', 'link_url = ''u''', 'hashtags = ''{a}''', 'content_type = ''reel''', 'metadata = ''{"tiktok":1}''',
      'platform = ''facebook''', 'social_account_id = ''#d3''', 'scheduled_at = now()', 'scheduled_at = NULL', 'content = ''new'', status = ''scheduled'''] LOOP
    UPDATE public.publishing_posts SET status = 'scheduled', approval_status = 'approved', content = 'x', title = 't', media_urls = '{}', link_url = '', hashtags = '{}', content_type = 'post', metadata = '{}',
      platform = 'pinterest', social_account_id = pg_temp.ids('#d4')::uuid, scheduled_at = now() + interval '1 day' WHERE id = pg_temp.ids('#b1')::uuid;
    PERFORM pg_temp.expect('edit after approval: ' || v, '0c', 'draft none', pg_temp.upd('b1', v));
    PERFORM pg_temp.server('out of the queue after: ' || v, '0', 'SELECT count(*) FROM publishing_queue WHERE post_id = ''#b1'' AND status = ''pending''');
  END LOOP;
  PERFORM pg_temp.expect('then it cannot be scheduled again', '0c', need, pg_temp.upd('b1', 'status = ''scheduled'''));
  UPDATE public.publishing_posts SET status = 'publishing', approval_status = 'approved' WHERE id = pg_temp.ids('#b1')::uuid;
  PERFORM pg_temp.expect('edit while publishing', '0c', 'draft none', pg_temp.upd('b1', 'content = ''late'''));
  PERFORM pg_temp.server('gate: refused after the late edit', need, format(refusal, 'b1'));
  UPDATE public.publishing_posts SET status = 'scheduled', approval_status = 'approved', content = 'x' WHERE id = pg_temp.ids('#b1')::uuid;
  PERFORM pg_temp.expect('a change of nothing keeps the approval', '0c', 'scheduled approved', pg_temp.upd('b1', 'content = ''x'', error_message = '''''));
  PERFORM pg_temp.expect('cancel keeps the approval', '0c', 'cancelled approved', pg_temp.upd('b1', 'status = ''cancelled'''));
  PERFORM pg_temp.expect('undo of cancel without a change', '0c', 'scheduled approved', pg_temp.upd('b1', 'status = ''scheduled'''));
  UPDATE public.publishing_posts SET status = 'failed' WHERE id = pg_temp.ids('#b1')::uuid;
  PERFORM pg_temp.expect('retry with a new time needs approval', '0c', need, pg_temp.upd('b1', 'status = ''scheduled'', scheduled_at = now()'));
  PERFORM pg_temp.expect('a failed approved post can be sent again', '0c', '1', 'SELECT submit_posts_for_approval(''{#b1}'')');
  PERFORM pg_temp.expect('editing a waiting post stops the waiting', '0c', 'draft none', pg_temp.upd('b1', 'content = ''z'''));
  PERFORM pg_temp.expect('review: the edited post is not waiting', '0a', 'This post was changed. Read it again.', 'SELECT review_post(''#b1'', ''approved'', NULL, @b1)');
  PERFORM pg_temp.expect('without a time', '0c', 'draft none', pg_temp.upd('b1', 'scheduled_at = NULL'));
  PERFORM pg_temp.expect('submit without a time', '0c', '1', 'SELECT submit_posts_for_approval(''{#b1}'')');
  PERFORM pg_temp.expect('approve without a time', '0a', 'scheduled', 'SELECT review_post(''#b1'', ''approved'', NULL, @b1)');
  PERFORM pg_temp.server('it is due now', 'true', 'SELECT (process_after <= now())::text FROM publishing_queue WHERE post_id = ''#b1'' AND status = ''pending''');
  UPDATE public.publishing_posts SET status = 'draft', approval_status = 'pending', approval_requested_at = now(), scheduled_at = now() - interval '2 days' WHERE id = pg_temp.ids('#b1')::uuid;
  PERFORM pg_temp.expect('approve with a past time', '0a', 'scheduled', 'SELECT review_post(''#b1'', ''approved'', NULL, @b1)');
  PERFORM pg_temp.server('it is scheduled for now', 'true', 'SELECT (scheduled_at = now())::text FROM publishing_posts WHERE id = ''#b1''');
  PERFORM pg_temp.expect('delete the approved post', '0c', 'b1', 'DELETE FROM publishing_posts WHERE id = ''#b1'' RETURNING right(id::text, 2)');
  PERFORM pg_temp.expect('the same id again has no approval', '0c', need, pg_temp.ins('b1', '0c', 'f1', 'd4', 'scheduled'));

  -- A private account inside the team workspace: only owner and admins review it
  PERFORM pg_temp.expect('private account: draft', '0c', 'draft', pg_temp.ins('b4', '0c', 'f1', 'd5', 'draft'));
  PERFORM pg_temp.expect('private account: submit', '0c', '1', 'SELECT submit_posts_for_approval(''{#b4}'')');
  PERFORM pg_temp.expect('private account: manager cannot review', '0b', 'Not allowed', 'SELECT review_post(''#b4'', ''approved'', NULL, @b4)');
  PERFORM pg_temp.expect('private account: owner reviews', '0a', 'scheduled', 'SELECT review_post(''#b4'', ''approved'', NULL, @b4)');
  PERFORM pg_temp.expect('a post without a workspace moves into the team: back to draft', '0c', 'draft none', pg_temp.upd('a1', 'workspace_id = ''#f1'''));

  -- Authors who need no approval keep the old behaviour
  PERFORM pg_temp.expect('manager edits a scheduled post', '0b', 'scheduled none', pg_temp.upd('b2', 'status = ''scheduled'''));
  PERFORM pg_temp.expect('it stays scheduled', '0b', 'scheduled none', pg_temp.upd('b2', 'content = ''new'', title = ''new'''));
  PERFORM pg_temp.expect('reschedule', '0b', 'scheduled none', pg_temp.upd('b2', 'scheduled_at = now() + interval ''2 days'', status = ''scheduled'''));
  PERFORM pg_temp.server('the queue follows', 'true', 'SELECT (process_after = now() + interval ''2 days'')::text FROM publishing_queue WHERE post_id = ''#b2'' AND status = ''pending''');
  UPDATE public.publishing_posts SET status = 'failed' WHERE id = pg_temp.ids('#b2')::uuid;
  PERFORM pg_temp.expect('edit a failed post', '0b', 'failed none', pg_temp.upd('b2', 'content = ''fix'''));
  PERFORM pg_temp.expect('retry', '0b', 'scheduled none', pg_temp.upd('b2', 'status = ''scheduled'', scheduled_at = now(), error_message = '''', retry_count = 1, last_retry_at = now()'));
  PERFORM pg_temp.server('server: publish as before', '1 1', 'WITH c AS (SELECT job_id FROM claim_publishing_jobs(50) WHERE job_post_id = ''#b2'') SELECT count(*) || '' '' || count(job_id) FROM c');
  PERFORM pg_temp.server('server: finish as before', 'published', 'SELECT finish_publishing_job(id, true, ''1_2'', ''u'') FROM publishing_queue WHERE post_id = ''#b2'' AND status = ''processing''');
  FOREACH v IN ARRAY ARRAY['status = ''draft''', 'status = ''scheduled''', 'content = ''fake''', 'social_account_id = ''#d2''', 'external_post_id = ''9''', 'workspace_id = NULL'] LOOP
    PERFORM pg_temp.expect('a published post is final: ' || v, '0b', 'Not allowed', pg_temp.upd('b2', v));
  END LOOP;
  PERFORM pg_temp.expect('publish now: row of the composer', '0b', 'publishing', pg_temp.ins('b5', '0b', 'f1', 'd4', 'publishing'));
  PERFORM pg_temp.server('publish now: claimed once', 'true', 'SELECT begin_publish_now(''#b5'', ''#0b'')::text');
  PERFORM pg_temp.server('publish now: not twice', 'false', 'SELECT begin_publish_now(''#b5'', ''#0b'')::text');
  PERFORM pg_temp.server('publish now: not for another user', 'false', 'SELECT begin_publish_now(''#b5'', ''#0a'')::text');
  PERFORM pg_temp.expect('queue items do not send a post', '0c', 'queued', 'WITH q AS (INSERT INTO post_queues (id, workspace_id, name) VALUES (''#c0'', ''#f1'', ''Q'') RETURNING id) SELECT ''queued'' FROM q');
  PERFORM pg_temp.expect('queue item for the draft', '0c', 'queued', 'INSERT INTO post_queue_items (queue_id, workspace_id, post_id, status, scheduled_for) VALUES (''#c0'', ''#f1'', ''#b3'', ''queued'', now()) RETURNING status');
  PERFORM pg_temp.server('the draft is still a draft and not in the queue', 'draft 0', 'SELECT status || '' '' || (SELECT count(*) FROM publishing_queue WHERE post_id = ''#b3'') FROM publishing_posts WHERE id = ''#b3''');

  -- ==================== The gate at sending time ====================
  PERFORM pg_temp.expect('gate: post of the auto approve scheduler', '2c', 'scheduled', pg_temp.ins('b6', '2c', 'f1', 'd4', 'scheduled'));
  PERFORM pg_temp.server('gate: allowed', 'ok', format(refusal, 'b6'));
  UPDATE public.workspace_members SET permissions = '{}' WHERE user_id = pg_temp.ids('#2c')::uuid;
  PERFORM pg_temp.server('gate: auto approve taken away', need, format(refusal, 'b6'));
  PERFORM pg_temp.expect('such a post can be sent for approval', '2c', '1', 'SELECT submit_posts_for_approval(''{#b6}'')');
  PERFORM pg_temp.server('and leaves the queue', '0', 'SELECT count(*) FROM publishing_queue WHERE post_id = ''#b6'' AND status = ''pending''');
  PERFORM pg_temp.expect('and is approved', '0b', 'scheduled', 'SELECT review_post(''#b6'', ''approved'', NULL, @b6)');
  DELETE FROM public.member_account_access WHERE user_id = pg_temp.ids('#2c')::uuid;
  PERFORM pg_temp.server('gate: assignment taken away', no_acc, format(refusal, 'b6'));
  INSERT INTO public.member_account_access (workspace_id, user_id, account_id) VALUES (pg_temp.ids('#f1')::uuid, pg_temp.ids('#2c')::uuid, pg_temp.ids('#d4')::uuid);
  PERFORM pg_temp.server('gate: assignment is back', 'ok', format(refusal, 'b6'));
  UPDATE public.workspace_members SET status = 'suspended' WHERE user_id = pg_temp.ids('#2c')::uuid;
  PERFORM pg_temp.server('gate: author suspended', 'Not allowed', format(refusal, 'b6'));
  PERFORM pg_temp.expect('a suspended author can still cancel', '2c', 'cancelled approved', pg_temp.upd('b6', 'status = ''cancelled'''));
  PERFORM pg_temp.expect('but not schedule', '2c', 'Not allowed', pg_temp.upd('b6', 'status = ''scheduled'''));
  PERFORM pg_temp.expect('suspended: no accounts', '2c', 'Not allowed', format(lst, NULL, NULL, NULL, NULL, NULL));
  UPDATE public.publishing_posts SET status = 'draft', approval_status = 'pending', approval_requested_at = now() WHERE id = pg_temp.ids('#b6')::uuid;
  PERFORM pg_temp.expect('a post of a suspended author cannot be approved', '0a', 'Not allowed', 'SELECT review_post(''#b6'', ''approved'', NULL, @b6)');
  PERFORM pg_temp.expect('but can be rejected', '0a', 'draft', 'SELECT review_post(''#b6'', ''rejected'', NULL, @b6)');
  PERFORM pg_temp.server('gate: unknown post', 'Post not found', format(refusal, 'ee'));
  UPDATE public.publishing_posts SET workspace_id = pg_temp.ids('#f3')::uuid, social_account_id = pg_temp.ids('#d3')::uuid, status = 'scheduled' WHERE id = pg_temp.ids('#a1')::uuid;
  PERFORM pg_temp.server('gate: shared with another workspace than the post', no_acc, format(refusal, 'a1'));
  UPDATE public.publishing_posts SET workspace_id = NULL WHERE id = pg_temp.ids('#a1')::uuid;
  PERFORM pg_temp.server('gate: shared account, post without a workspace', no_acc, format(refusal, 'a1'));
  UPDATE public.publishing_posts SET social_account_id = NULL WHERE id = pg_temp.ids('#a1')::uuid;
  PERFORM pg_temp.server('gate: no account', no_acc, format(refusal, 'a1'));

  -- ==================== Groups ====================
  PERFORM pg_temp.expect('groups: a manager sees only reachable ones', '0b', 'G one', 'SELECT string_agg(name, '','' ORDER BY name) FROM list_account_groups(''#f1'')');
  PERFORM pg_temp.expect('groups: the owner sees all', '0a', '3', 'SELECT count(*) FROM list_account_groups(''#f1'')');
  PERFORM pg_temp.expect('groups: a scheduler without accounts in them sees none', '0c', '0', 'SELECT count(*) FROM list_account_groups(''#f1'')');
  FOREACH v IN ARRAY ARRAY['92', '93', '94', 'ee'] LOOP
    PERFORM pg_temp.expect('groups: a manager cannot save an unreachable group ' || v, '0b', 'Group not found', format('SELECT save_account_group(''#f1'', ''#%s'', ''Z'', NULL, NULL, ''{#d2}'')', v));
    PERFORM pg_temp.expect('groups: cannot open it with an own account ' || v, '0b', 'Not allowed', format('SELECT set_my_group_accounts(''#%s'', ''{#d2}'')', v));
    PERFORM pg_temp.expect('groups: cannot delete it ' || v, '0b', 'Not allowed', format('SELECT delete_account_group(''#%s'')', v));
  END LOOP;
  PERFORM pg_temp.expect('groups: owner adds an account the manager cannot see', '0a', 'saved', 'SELECT ''saved'' FROM save_account_group(''#f1'', ''#92'', ''G two'', NULL, NULL, ''{#d2,#d8}'')');
  PERFORM pg_temp.expect('groups: the manager sees only their part', '0b', 'd2', 'SELECT string_agg(right(a->>''id'', 2), '','') FROM list_account_groups(''#f1'') l, jsonb_array_elements(l.accounts) a WHERE l.name = ''G two''');
  PERFORM pg_temp.expect('groups: saving keeps the unseen account', '0b', 'saved', 'SELECT ''saved'' FROM save_account_group(''#f1'', ''#92'', ''G two'', NULL, NULL, ''{#d2,#d4}'')');
  PERFORM pg_temp.server('groups: all three are there', 'd2,d4,d8', 'SELECT string_agg(right(account_id::text, 2), '','' ORDER BY account_id) FROM account_group_members WHERE group_id = ''#92''');
  PERFORM pg_temp.expect('groups: the unseen account cannot be named', '0b', 'Not allowed', 'SELECT save_account_group(''#f1'', ''#92'', ''G two'', NULL, NULL, ''{#d2,#d8}'')');
  PERFORM pg_temp.server('groups: saving gave no new account', 'f f f', format(can, '0b', 'd8'));
  PERFORM pg_temp.expect('groups: a group with an unseen account cannot be deleted by a manager', '0b', 'Not allowed', 'SELECT delete_account_group(''#92'')');
  PERFORM pg_temp.expect('groups: an emptied list removes only what the manager sees', '0b', 'saved', 'SELECT ''saved'' FROM save_account_group(''#f1'', ''#92'', ''G two'', NULL, NULL, ''{}'')');
  PERFORM pg_temp.server('groups: the unseen account stayed', 'd8', 'SELECT string_agg(right(account_id::text, 2), '','') FROM account_group_members WHERE group_id = ''#92''');
  PERFORM pg_temp.expect('groups: the owner can delete it', '0a', '', 'SELECT delete_account_group(''#92'')');
  PERFORM pg_temp.expect('groups: a manager makes a group', '0b', 'saved', 'SELECT ''saved'' FROM save_account_group(''#f1'', NULL, ''Mine'', NULL, NULL, ''{}'')');
  PERFORM pg_temp.expect('groups: the maker reaches it while empty', '0b', '1', 'SELECT count(*) FROM list_account_groups(''#f1'') WHERE name = ''Mine''');
  PERFORM pg_temp.expect('groups: and can delete it', '0b', '', 'SELECT delete_account_group(id) FROM list_account_groups(''#f1'') WHERE name = ''Mine''');
  PERFORM pg_temp.expect('groups: a private account must be shared first', '0b', 'Share this account with the team first', 'SELECT save_account_group(''#f1'', ''#91'', ''G one'', NULL, NULL, ''{#d1,#d7}'')');
  PERFORM pg_temp.expect('groups: also for own accounts', '0b', 'Share this account with the team first', 'SELECT set_my_group_accounts(''#91'', ''{#d7}'')');

  -- ==================== Members ====================
  PERFORM pg_temp.expect('access: owner reads', '0a', '{"group_ids": ["' || pg_temp.ids('#91') || '"], "account_ids": ["' || pg_temp.ids('#d4') || '"]}', 'SELECT get_member_access(''#f1'', ''#0b'')::text');
  FOREACH who SLICE 1 IN ARRAY ARRAY[['manager', '0b'], ['scheduler', '0c'], ['client', '1d'], ['suspended', '0e'], ['outsider', '0f']] LOOP
    PERFORM pg_temp.expect('access: ' || who[1] || ' cannot read', who[2], 'Not allowed', 'SELECT get_member_access(''#f1'', ''#0c'')::text');
    PERFORM pg_temp.expect('access: ' || who[1] || ' cannot assign', who[2], 'Not allowed', format('SELECT set_member_access(''#f1'', ''#%s'', ''{#d8}'', ''{}'')', who[2]));
    PERFORM pg_temp.expect('role: ' || who[1] || ' cannot set', who[2], 'Not allowed', 'SELECT set_member_role(''#f1'', ''#2b'', ''admin'', ''{}'')');
    PERFORM pg_temp.expect('role: ' || who[1] || ' cannot set the own role', who[2], 'Not allowed', format('SELECT set_member_role(''#f1'', ''#%s'', ''admin'', ''{}'')', who[2]));
    PERFORM pg_temp.expect('invite: ' || who[1] || ' cannot', who[2], 'Access denied', 'SELECT create_workspace_invitation(''#f1'', ''z@rol.example'', ''client'', ''{}'', ''{}'', ''{}'')::text');
  END LOOP;
  PERFORM pg_temp.expect('access: member of another workspace', '0a', 'Not allowed', 'SELECT set_member_access(''#f1'', ''#0f'', ''{}'', ''{}'')');
  PERFORM pg_temp.expect('access: private account', '0a', 'Share this account with the team first', 'SELECT set_member_access(''#f1'', ''#2b'', ''{#d5}'', ''{}'')');
  PERFORM pg_temp.expect('access: account of another workspace', '0a', 'Share this account with the team first', 'SELECT set_member_access(''#f1'', ''#2b'', ''{#d6}'', ''{}'')');
  PERFORM pg_temp.expect('access: group of another workspace', '0a', 'Group not found', 'SELECT set_member_access(''#f1'', ''#2b'', ''{#d8}'', ''{#94}'')');
  PERFORM pg_temp.expect('access: admin assigns', '1a', '', 'SELECT set_member_access(''#f1'', ''#2b'', ''{#d4,#d4,NULL}'', ''{#93}'')');
  PERFORM pg_temp.server('access: both ways count', 't t t|t t t', 'SELECT (' || format(can, '2b', 'd4') || ') || ''|'' || (' || format(can, '2b', 'd8') || ')');
  PERFORM pg_temp.expect('access: the lists are replaced', '0a', '', 'SELECT set_member_access(''#f1'', ''#2b'', ''{#d1}'', NULL)');
  PERFORM pg_temp.expect('access: only the new ones', '2b', 'd1', format(lst, NULL, NULL, NULL, NULL, NULL));

  PERFORM pg_temp.expect('role: not the owner', '1a', 'Not allowed', 'SELECT set_member_role(''#f1'', ''#0a'', ''client'', ''{}'')');
  PERFORM pg_temp.expect('role: not oneself', '1a', 'Not allowed', 'SELECT set_member_role(''#f1'', ''#1a'', ''manager'', ''{}'')');
  PERFORM pg_temp.expect('role: unknown role', '0a', 'Not allowed', 'SELECT set_member_role(''#f1'', ''#2b'', ''owner'', ''{}'')');
  PERFORM pg_temp.expect('role: not a member', '0a', 'Not allowed', 'SELECT set_member_role(''#f1'', ''#0f'', ''client'', ''{}'')');
  PERFORM pg_temp.expect('role: unknown permission', '0a', 'This role cannot have one of these permissions', 'SELECT set_member_role(''#f1'', ''#2b'', ''client'', ''{billing}'')');
  PERFORM pg_temp.expect('role: option of another role', '0a', 'This role cannot have one of these permissions', 'SELECT set_member_role(''#f1'', ''#2b'', ''content_creator'', ''{approve_posts}'')');
  PERFORM pg_temp.expect('role: a wrong option that is already set', '0a', 'This role cannot have one of these permissions', 'SELECT set_member_role(''#f1'', ''#1d'', ''manager'', ''{publish,analytics,inbox,connect_accounts,library,approve_posts,auto_approve}'')');
  PERFORM pg_temp.expect('role: works', '1a', '', 'SELECT set_member_role(''#f1'', ''#2b'', ''client'', ''{publish,inbox}'')');
  PERFORM pg_temp.expect('role: a direct change drops options that do not fit', '0a', 'manager {inbox}', 'UPDATE workspace_members SET role = ''manager'' WHERE workspace_id = ''#f1'' AND user_id = ''#2b'' RETURNING role || '' '' || permissions::text');
  PERFORM pg_temp.expect('role: no direct write of permissions', '0a', 'no privilege', 'UPDATE workspace_members SET permissions = ''{library}'' WHERE user_id = ''#2b'' RETURNING role');
  PERFORM pg_temp.expect('role: an admin cannot change the owner directly', '1a', NULL, 'UPDATE workspace_members SET status = ''suspended'' WHERE workspace_id = ''#f1'' AND user_id = ''#0a'' RETURNING status');
  PERFORM pg_temp.expect('role: a client cannot change themselves directly', '1d', NULL, 'UPDATE workspace_members SET role = ''admin'' WHERE user_id = ''#1d'' RETURNING role');
  PERFORM pg_temp.server('unknown permission names are refused by the table', 'check', 'INSERT INTO workspace_invitations (workspace_id, invited_by, invite_email, token_hash, permissions) VALUES (''#f1'', ''#0a'', ''q@rol.example'', ''h'', ''{billing}'') RETURNING role');

  -- ==================== Invitations ====================
  PERFORM pg_temp.expect('invite: wrong option', '0a', 'This role cannot have one of these permissions', 'SELECT create_workspace_invitation(''#f1'', ''u3a@rol.example'', ''manager'', ''{publish}'', ''{}'', ''{}'')::text');
  PERFORM pg_temp.expect('invite: private account', '0a', 'Share this account with the team first', 'SELECT create_workspace_invitation(''#f1'', ''u3a@rol.example'', ''manager'', ''{}'', ''{#d7}'', ''{}'')::text');
  PERFORM pg_temp.expect('invite: group of another workspace', '0a', 'Group not found', 'SELECT create_workspace_invitation(''#f1'', ''u3a@rol.example'', ''manager'', ''{}'', ''{}'', ''{#94}'')::text');
  PERFORM pg_temp.expect('invite: existing member', '0a', 'This person is already a member', 'SELECT create_workspace_invitation(''#f1'', ''u0c@rol.example'', ''client'', ''{}'', ''{}'', ''{}'')::text');
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.ids('#1a'), 'role', 'authenticated')::text, true);
  v := public.create_workspace_invitation(pg_temp.ids('#f1')::uuid, ' U3a@rol.example ', 'client', '{publish,analytics}', pg_temp.ids('{#d4,#d3}')::uuid[], pg_temp.ids('{#93}')::uuid[])->>'token';
  t := public.create_workspace_invitation(pg_temp.ids('#f1')::uuid, 'u3b@rol.example', 'content_creator')->>'token';
  UPDATE public.social_accounts SET workspace_id = NULL WHERE id = pg_temp.ids('#d3')::uuid;  -- it leaves the team before the answer
  PERFORM pg_temp.expect('invite: another person', '3b', 'This invitation was sent to a different email address', format('SELECT accept_workspace_invitation(%L)::text', v));
  PERFORM pg_temp.expect('invite: accept', '3a', 'client', format('SELECT accept_workspace_invitation(%L)->>''role''', v));
  PERFORM pg_temp.expect('invite: options and accounts are applied', '3a', 'd4,d8 publish,analytics', 'SELECT (' || format(lst, NULL, NULL, NULL, NULL, NULL) || ') || '' '' || (SELECT string_agg(x, '','' ORDER BY x DESC) FROM workspace_members, unnest(permissions) x WHERE user_id = ''#3a'')');
  PERFORM pg_temp.expect('invite: used', '3a', 'This invitation is not valid or was already used', format('SELECT accept_workspace_invitation(%L)::text', v));
  PERFORM pg_temp.expect('invite: the old form still works', '3b', 'content_creator', format('SELECT accept_workspace_invitation(%L)->>''role''', t));
  PERFORM pg_temp.expect('invite: it gives no accounts', '3b', '', format(lst, NULL, NULL, NULL, NULL, NULL));
  UPDATE public.social_accounts SET workspace_id = pg_temp.ids('#f1')::uuid WHERE id = pg_temp.ids('#d3')::uuid;

  -- ==================== Inbox and library options ====================
  EXECUTE pg_temp.ids($q$
    INSERT INTO public.inbox_labels (workspace_id, name) VALUES ('#f1', 'L');
    INSERT INTO public.media_library (workspace_id, name, file_url, file_type, uploaded_by) VALUES ('#f1', 'm', 'u', 'image', '#0a');
  $q$);
  FOREACH who SLICE 1 IN ARRAY ARRAY[['owner', '0a', '1 1'], ['admin', '1a', '1 1'], ['manager with options', '0b', '1 1'], ['manager with inbox only', '2b', '1 0'], ['scheduler', '0c', '0 0'],
      ['client', '0d', '0 0'], ['client with options', '1d', '1 1'], ['suspended', '0e', '0 0'], ['outsider', '0f', '0 0']] LOOP
    PERFORM pg_temp.expect('inbox and media: ' || who[1], who[2], who[3], 'SELECT (SELECT count(*) FROM inbox_labels WHERE workspace_id = ''#f1'') || '' '' || (SELECT count(*) FROM media_library WHERE workspace_id = ''#f1'')');
  END LOOP;
  PERFORM pg_temp.expect('inbox: no write without the option', '0c', 'rls', 'INSERT INTO inbox_saved_replies (workspace_id, name, content) VALUES (''#f1'', ''x'', ''y'') RETURNING name');
  PERFORM pg_temp.expect('media: the composer can still upload', '0c', 'mine', 'INSERT INTO media_library (workspace_id, name, file_url, file_type, uploaded_by) VALUES (''#f1'', ''mine'', ''u'', ''image'', ''#0c'') RETURNING name');
  PERFORM pg_temp.expect('media: not in the name of another person', '0c', 'rls', 'INSERT INTO media_library (workspace_id, name, file_url, file_type, uploaded_by) VALUES (''#f1'', ''x'', ''u'', ''image'', ''#0a'') RETURNING name');
  PERFORM pg_temp.expect('library: without the option', '0c', 'rls', 'INSERT INTO ai_content_library (user_id, workspace_id, title, content) VALUES (''#0c'', ''#f1'', ''t'', ''c'') RETURNING title');
  PERFORM pg_temp.expect('library: with the option', '0b', 't', 'INSERT INTO ai_content_library (user_id, workspace_id, title, content) VALUES (''#0b'', ''#f1'', ''t'', ''c'') RETURNING title');
  PERFORM pg_temp.expect('library: own items without a workspace, as before', '0c', 't', 'INSERT INTO ai_content_library (user_id, title, content) VALUES (''#0c'', ''t'', ''c'') RETURNING title');

  -- ==================== Reports and metrics ====================
  UPDATE public.publishing_posts SET platform = 'pinterest', external_post_id = '4_1', published_at = now() WHERE id = pg_temp.ids('#b2')::uuid;  -- by the manager, on the owner's d4
  FOREACH who SLICE 1 IN ARRAY ARRAY[['owner', '0a', '1'], ['manager', '0b', '1'], ['client with the option', '1d', '1'], ['scheduler', '0c', 'Not allowed'], ['client', '0d', 'Not allowed'],
      ['manager without the option', '2b', 'Not allowed'], ['suspended', '0e', 'Not allowed'], ['outsider', '0f', 'Not allowed']] LOOP
    PERFORM pg_temp.expect('report posts: ' || who[1], who[2], who[3], 'SELECT count(*) FROM report_posts(''#f1'', ''{#d4,#d5,#d6}'', NULL, NULL, 100, 0)');
    PERFORM pg_temp.expect('report accounts: ' || who[1], who[2], CASE WHEN who[3] = '1' THEN 'true' ELSE who[3] END, 'SELECT bool_or(id = ''#d4'')::text FROM report_accounts(''#f1'', NULL, NULL)');
  END LOOP;
  PERFORM pg_temp.server('metrics: a teammate''s post on a shared account is read', '4_1', 'SELECT string_agg(external_id, '','') FROM metric_posts_for_account(''#d4'')');
  PERFORM pg_temp.server('metrics: saved with the author, not the connector', '0b', 'INSERT INTO post_metrics (post_id, user_id, platform, likes) VALUES (''#b2'', ''#0a'', ''pinterest'', 3) RETURNING right(user_id::text, 2)');
  PERFORM pg_temp.server('metrics: also when saved again', '0b 4', 'INSERT INTO post_metrics (post_id, user_id, platform, likes) VALUES (''#b2'', ''#0a'', ''pinterest'', 4) ON CONFLICT (post_id) DO UPDATE SET user_id = EXCLUDED.user_id, likes = EXCLUDED.likes RETURNING right(user_id::text, 2) || '' '' || likes');
  PERFORM pg_temp.expect('metrics: the author reads them', '0b', '4', 'SELECT likes FROM post_metrics WHERE user_id = ''#0b''');
  PERFORM pg_temp.expect('metrics: the connector reads them', '0a', '4', 'SELECT likes FROM post_metrics WHERE post_id = ''#b2''');
  PERFORM pg_temp.expect('metrics: an outsider does not', '0f', NULL, 'SELECT likes FROM post_metrics WHERE post_id = ''#b2''');

  -- ==================== A member leaves ====================
  PERFORM pg_temp.expect('before leaving: draft on the own shared account', '0c', 'draft', pg_temp.ins('b7', '0c', 'f1', 'd3', 'draft'));
  PERFORM pg_temp.expect('before leaving: submit', '0c', '1', 'SELECT submit_posts_for_approval(''{#b7}'')');
  PERFORM pg_temp.expect('before leaving: approved', '0a', 'scheduled', 'SELECT review_post(''#b7'', ''approved'', NULL, @b7)');
  PERFORM pg_temp.expect('the owner removes the member', '0a', 'content_creator', 'DELETE FROM workspace_members WHERE workspace_id = ''#f1'' AND user_id = ''#0c'' RETURNING role');
  PERFORM pg_temp.server('gone: the scheduled post is refused', 'Not allowed', format(refusal, 'b7'));
  PERFORM pg_temp.server('gone: no access', 'f f f', format(can, '0c', 'd3'));
  PERFORM pg_temp.server('gone: cannot manage it', 'false', 'SELECT can_use_account(''#0c'', ''#d3'', ''manage'')::text');
  PERFORM pg_temp.server('gone: the shared account stays', 't t t', format(can, '0a', 'd3'));
  PERFORM pg_temp.server('gone: assignments are deleted', '0', 'SELECT count(*) FROM member_account_access WHERE user_id = ''#0c''');
  PERFORM pg_temp.expect('gone: cannot read the row and its tokens', '0c', '0', 'SELECT count(*) FROM social_accounts WHERE id = ''#d3''');
  PERFORM pg_temp.expect('gone: cannot delete the account directly', '0c', NULL, 'DELETE FROM social_accounts WHERE id = ''#d3'' RETURNING ''deleted''');
  PERFORM pg_temp.expect('gone: cannot change it', '0c', NULL, 'UPDATE social_accounts SET is_active = false WHERE id = ''#d3'' RETURNING ''changed''');
  PERFORM pg_temp.expect('gone: cannot take it back', '0c', 'Not allowed', 'SELECT unshare_accounts(''#f1'', ''{#d3}'')');
  PERFORM pg_temp.expect('gone: cannot remove it', '0c', 'Not allowed', 'SELECT remove_accounts(''#f1'', ''{#d3}'')');
  PERFORM pg_temp.expect('gone: the private account still works', '0c', 'scheduled', pg_temp.ins('b8', '0c', '', 'd5', 'scheduled'));
  PERFORM pg_temp.server('gone: and is published', 'ok', format(refusal, 'b8'));
  PERFORM pg_temp.expect('admin removes the account that stayed', '1a', '1', 'SELECT remove_accounts(''#f1'', ''{#d3}'')');
  PERFORM pg_temp.server('posts stay after the account is removed', 'scheduled', 'SELECT status FROM publishing_posts WHERE id = ''#b7'' AND social_account_id IS NULL');

  -- ==================== Media of waiting and approved posts ====================
  PERFORM set_config('storage.allow_delete_query', 'true', true);  -- as the Storage API does, otherwise every delete is refused
  PERFORM pg_temp.expect('media: normal upload', '0a', 'ok', 'INSERT INTO storage.objects (bucket_id, name) VALUES (''post-media'', ''#0a/kept.jpg'') RETURNING ''ok''');
  PERFORM pg_temp.server('media: a post with two files', 'ok', 'INSERT INTO publishing_posts (id, user_id, workspace_id, social_account_id, platform, content, status, media_urls) VALUES (''#c1'', ''#0a'', ''#f1'', ''#d4'', ''pinterest'', ''x'', ''draft'',
    ''{https://p.example/storage/v1/object/public/post-media/#0a/kept.jpg,https://p.example/storage/v1/object/public/post-media/#0a/gone.jpg}'') RETURNING ''ok''');
  FOR t, v, fn IN SELECT * FROM (VALUES ('draft', 'pending', 'locked'), ('scheduled', 'none', 'locked'), ('scheduled', 'approved', 'locked'), ('queued', 'none', 'locked'),
    ('publishing', 'none', 'locked'), ('failed', 'approved', 'locked'), ('draft', 'none', 'free'), ('draft', 'rejected', 'free'), ('published', 'approved', 'free'), ('published', 'none', 'free')) q LOOP
    UPDATE public.publishing_posts SET status = t, approval_status = v WHERE id = pg_temp.ids('#c1')::uuid;
    PERFORM pg_temp.expect(format('media: delete, %s %s', t, v), '0a', CASE fn WHEN 'free' THEN 'ok' END, 'DELETE FROM storage.objects WHERE bucket_id = ''post-media'' AND name = ''#0a/kept.jpg'' RETURNING ''ok''');
    PERFORM pg_temp.expect(format('media: insert, %s %s', t, v), '0a', CASE fn WHEN 'free' THEN 'ok' ELSE 'rls' END, 'INSERT INTO storage.objects (bucket_id, name) VALUES (''post-media'', ''#0a/gone.jpg'') RETURNING ''ok''');
    DELETE FROM storage.objects WHERE name = pg_temp.ids('#0a/gone.jpg');
    INSERT INTO storage.objects (bucket_id, name) VALUES ('post-media', pg_temp.ids('#0a/kept.jpg')) ON CONFLICT DO NOTHING;
  END LOOP;
  UPDATE public.publishing_posts SET status = 'scheduled', approval_status = 'approved' WHERE id = pg_temp.ids('#c1')::uuid;
  PERFORM pg_temp.expect('media: another upload while a post is scheduled', '0a', 'ok', 'INSERT INTO storage.objects (bucket_id, name) VALUES (''post-media'', ''#0a/other.jpg'') RETURNING ''ok''');
  PERFORM pg_temp.expect('media: and its delete', '0a', 'ok', 'DELETE FROM storage.objects WHERE bucket_id = ''post-media'' AND name = ''#0a/other.jpg'' RETURNING ''ok''');
  PERFORM pg_temp.expect('media: no answer about the folder of another user', '0b', 'false', 'SELECT post_media_locked(''#0a/kept.jpg'')::text');
  PERFORM pg_temp.expect('media: anon cannot ask', '', 'no privilege', 'SELECT post_media_locked(''#0a/kept.jpg'')::text');
  PERFORM pg_temp.server('media: the server deletes', 'ok', 'DELETE FROM storage.objects WHERE bucket_id = ''post-media'' AND name = ''#0a/kept.jpg'' RETURNING ''ok''');
  FOR v, fn IN SELECT * FROM (VALUES ('my%20f.jpg', 'true'), ('%6Dy%20f%2Ejpg?v=1', 'true'), ('my f.jpg?a=/x', 'true'), ('my f.jpg#t=1', 'true'), ('x/../my%20f.jpg', 'true'),
    ('x/y/%2e%2E/../my%20f.jpg', 'true'), ('./my%20f.jpg', 'true'), (E'my%20\tf.jpg', 'true'), ('my%2520f.jpg', 'false'), ('my%20f.jpg.png', 'false'), ('%ff%zz', 'false')) q LOOP
    UPDATE public.publishing_posts SET media_urls = ARRAY['https://p.example/storage/v1/object/public/post-media/' || pg_temp.ids('#0a/') || v] WHERE id = pg_temp.ids('#c1')::uuid;
    PERFORM pg_temp.expect('media: link ' || v, '0a', fn, 'SELECT post_media_locked(''#0a/my f.jpg'')::text');
  END LOOP;
  INSERT INTO public.publishing_posts (user_id, workspace_id, platform, content, status, media_urls)
    SELECT pg_temp.ids('#0a')::uuid, pg_temp.ids('#f1')::uuid, 'facebook', 'many media', 'scheduled', ARRAY['https://p.example/storage/v1/object/public/post-media/' || pg_temp.ids('#0a/') || i || '%20.jpg'] FROM generate_series(1, 5000) i;
  started := clock_timestamp();
  PERFORM pg_temp.expect('media: found among 5,000 posts', '0a', 'true', 'SELECT post_media_locked(''#0a/4321 .jpg'')::text');
  INSERT INTO t_results (name, ok, detail) SELECT 'media: 5,000 posts within 50 ms', d < interval '50 ms', d::text FROM (SELECT clock_timestamp() - started AS d) x;
  DELETE FROM public.publishing_posts WHERE content = 'many media' OR id = pg_temp.ids('#c1')::uuid;

  -- ==================== Many accounts ====================
  INSERT INTO public.social_accounts (user_id, workspace_id, platform, account_username, external_id)
    SELECT pg_temp.ids('#0a')::uuid, pg_temp.ids('#f1')::uuid, 'facebook', 'many ' || i, 'many' || i FROM generate_series(1, 1200) i;
  INSERT INTO public.account_groups (workspace_id, name) SELECT pg_temp.ids('#f1')::uuid, 'many ' || i FROM generate_series(1, 60) i;
  INSERT INTO public.account_group_members (group_id, account_id)
    SELECT g.id, a.id FROM public.account_groups g, public.social_accounts a WHERE g.name LIKE 'many %' AND a.external_id LIKE 'many%' AND right(g.id::text, 1) = right(a.id::text, 1);
  INSERT INTO public.member_group_access (workspace_id, user_id, group_id)
    SELECT g.workspace_id, pg_temp.ids('#0b')::uuid, g.id FROM public.account_groups g WHERE g.name LIKE 'many %';
  started := clock_timestamp();
  PERFORM pg_temp.expect('1,200 accounts: a full page', '0a', '1000 1200', 'SELECT count(*) || '' '' || max(total_count) FROM list_workspace_accounts(''#f1'', ''many'', NULL, NULL, NULL, NULL, 5000, 0)');
  PERFORM pg_temp.expect('1,200 accounts: manager through 60 groups', '0b', 'true', 'SELECT (count(*) > 500)::text FROM list_workspace_accounts(''#f1'', ''many'', NULL, NULL, NULL, NULL, 1000, 0)');
  PERFORM pg_temp.expect('1,200 accounts: groups', '0b', 'true', 'SELECT (count(*) >= 50)::text FROM list_account_groups(''#f1'')');
  INSERT INTO t_results (name, ok, detail) SELECT '1,200 accounts: three lists within 2 seconds', d < interval '2 seconds', d::text FROM (SELECT clock_timestamp() - started AS d) x;

  -- ==================== Deleting a workspace ====================
  PERFORM pg_temp.server('a private double before the workspace goes', 'db', 'INSERT INTO social_accounts (id, user_id, platform, external_id) VALUES (''#db'', ''#0a'', ''facebook'', ''x1'') RETURNING right(id::text, 2)');
  PERFORM pg_temp.expect('the owner deletes the workspace', '0a', 'f1', 'DELETE FROM workspaces WHERE id = ''#f1'' RETURNING right(id::text, 2)');
  PERFORM pg_temp.server('accounts become private, the double is gone', 'd2,d4,d8,db', 'SELECT string_agg(right(id::text, 2), '','' ORDER BY id) FROM social_accounts WHERE id IN (''#d1'', ''#d2'', ''#d4'', ''#d8'', ''#db'') AND workspace_id IS NULL');

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(translate(detail, '[]{}', '()()'), 90)) ORDER BY ok, n) FROM t_results);
END $$;
