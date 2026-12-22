-- Tests for 20261223230000_security_enforce.sql (ADR-029).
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
    r := CASE WHEN SQLERRM LIKE 'permission denied%' THEN 'no privilege' WHEN SQLERRM LIKE '%row-level security%' THEN 'rls' ELSE SQLERRM END;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, r IS NOT DISTINCT FROM p_expect,
    CASE WHEN r IS DISTINCT FROM p_expect THEN 'got ' || coalesce(r, 'null') ELSE '' END);
END $$;
-- A signed-in user with a session level: aal1 (password only) or aal2 (code step passed).
CREATE FUNCTION pg_temp.as_user(p_name text, p_uid text, p_aal text, p_expect text, p_sql text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.run(p_name, 'authenticated',
    json_build_object('sub', pg_temp.ids('#' || p_uid), 'role', 'authenticated', 'aal', p_aal)::text, p_expect, p_sql) $$;
CREATE FUNCTION pg_temp.server(p_name text, p_expect text, p_sql text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.run(p_name, 'service_role', '{"role":"service_role"}', p_expect, p_sql) $$;

-- 0a owner, 1a admin, 0c content scheduler, 3a invited, 0f owner of another workspace, 0d locked, 0b super admin
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.ids('#' || x)::uuid, 'u' || x || '@sec.example', now(), 'authenticated', 'authenticated'
FROM unnest(ARRAY['0a', '1a', '0c', '3a', '0f', '0d', '0b']) x;
DO $$
BEGIN
  EXECUTE pg_temp.ids($q$
    UPDATE public.users_profile SET plan = 'essential' WHERE id IN ('#0a', '#0f');
    UPDATE public.users_profile SET plan = 'free', trial_ends_at = now() - interval '1 day' WHERE id = '#0d';
    UPDATE public.users_profile SET is_admin = true WHERE id = '#0b';
    INSERT INTO public.workspaces (id, name, owner_id) VALUES ('#f1', 'Sec WS', '#0a'), ('#f2', 'Other WS', '#0f');
    INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
      ('#f1', '#0a', 'admin', 'active', '{}'), ('#f1', '#1a', 'admin', 'active', '{}'),
      ('#f1', '#0c', 'content_creator', 'active', '{}'), ('#f2', '#0f', 'admin', 'active', '{}');
    INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, external_id) VALUES
      ('#d1', '#0a', '#f1', 'facebook', 'd1', 'x1'), ('#d6', '#0f', '#f2', 'facebook', 'd6', 'x6');
    INSERT INTO public.member_account_access (workspace_id, user_id, account_id) VALUES ('#f1', '#0c', '#d1');
    INSERT INTO public.publishing_posts (id, user_id, workspace_id, social_account_id, platform, content, status) VALUES
      ('#b1', '#0c', '#f1', '#d1', 'facebook', 'hello', 'draft'), ('#b6', '#0f', '#f2', '#d6', 'facebook', 'other', 'draft');
  $q$);
END $$;

DO $$
DECLARE v text; lim int := (SELECT social_accounts FROM public.plan_limits WHERE plan_key = 'essential');
BEGIN
  -- ==================== Turning it on ====================
  PERFORM pg_temp.as_user('anon cannot call the switch', '0a', 'aal2', 'true', 'SELECT (NOT has_function_privilege(''anon'', ''set_workspace_require_mfa(uuid,boolean)'', ''execute''))::text');
  PERFORM pg_temp.as_user('admin without the code step cannot turn it on', '1a', 'aal1', 'Turn on two-factor for your own sign in first', 'SELECT set_workspace_require_mfa(''#f1'', true)::text');
  PERFORM pg_temp.as_user('a scheduler cannot turn it on', '0c', 'aal2', 'Not allowed', 'SELECT set_workspace_require_mfa(''#f1'', true)::text');
  PERFORM pg_temp.as_user('an outsider cannot turn it on', '0f', 'aal2', 'Not allowed', 'SELECT set_workspace_require_mfa(''#f1'', true)::text');
  PERFORM pg_temp.as_user('a direct update of the setting is refused', '0a', 'aal1', 'no privilege', 'UPDATE workspaces SET require_mfa = true WHERE id = ''#f1'' RETURNING ''x''');
  PERFORM pg_temp.as_user('before: scheduler without code reads posts', '0c', 'aal1', '1', 'SELECT count(*)::text FROM publishing_posts WHERE workspace_id = ''#f1''');
  PERFORM pg_temp.as_user('owner with the code step turns it on', '0a', 'aal2', 'true', 'SELECT set_workspace_require_mfa(''#f1'', true)::text');

  -- ==================== Reads ====================
  PERFORM pg_temp.as_user('scheduler without code sees no posts', '0c', 'aal1', '0', 'SELECT count(*)::text FROM publishing_posts WHERE workspace_id = ''#f1''');
  PERFORM pg_temp.as_user('scheduler with code sees the post', '0c', 'aal2', '1', 'SELECT count(*)::text FROM publishing_posts WHERE workspace_id = ''#f1''');
  PERFORM pg_temp.as_user('a session with no level counts as without code', '0c', '', '0', 'SELECT count(*)::text FROM publishing_posts WHERE workspace_id = ''#f1''');
  PERFORM pg_temp.as_user('owner without code sees no shared accounts', '0a', 'aal1', '0', 'SELECT count(*)::text FROM social_accounts WHERE workspace_id = ''#f1''');
  PERFORM pg_temp.as_user('membership stays readable, so the app can ask for setup', '0c', 'aal1', '1', 'SELECT count(*)::text FROM workspace_members WHERE user_id = ''#0c'' AND workspace_id = ''#f1''');
  PERFORM pg_temp.as_user('the workspace and its setting stay readable', '0c', 'aal1', 'true', 'SELECT require_mfa::text FROM workspaces WHERE id = ''#f1''');
  PERFORM pg_temp.as_user('other workspaces are not affected', '0f', 'aal1', '1', 'SELECT count(*)::text FROM publishing_posts WHERE workspace_id = ''#f2''');

  -- ==================== Writes and RPCs ====================
  PERFORM pg_temp.as_user('scheduler without code cannot add a post', '0c', 'aal1', 'Two-factor sign in is required in this workspace',
    'INSERT INTO publishing_posts (user_id, workspace_id, social_account_id, platform, content, status) VALUES (''#0c'', ''#f1'', ''#d1'', ''facebook'', ''facebook'', ''draft'') RETURNING ''added''');
  PERFORM pg_temp.as_user('a private post still works without code', '0c', 'aal1', 'added',
    'INSERT INTO publishing_posts (user_id, platform, content, status) VALUES (''#0c'', ''facebook'', ''facebook'', ''draft'') RETURNING ''added''');
  PERFORM pg_temp.as_user('scheduler without code cannot change a post', '0c', 'aal1', '0', 'WITH u AS (UPDATE publishing_posts SET content = ''y'' WHERE id = ''#b1'' RETURNING 1) SELECT count(*)::text FROM u');
  PERFORM pg_temp.as_user('sending for approval is refused without code', '0c', 'aal1', 'Two-factor sign in is required in this workspace', 'SELECT submit_posts_for_approval(''{#b1}'')::text');
  PERFORM pg_temp.as_user('sending for approval works with code', '0c', 'aal2', '1', 'SELECT submit_posts_for_approval(''{#b1}'')::text');
  PERFORM pg_temp.as_user('admin without code cannot change a role', '1a', 'aal1', 'Two-factor sign in is required in this workspace', 'SELECT ''ok'' FROM (SELECT set_member_role(''#f1'', ''#0c'', ''client'', ''{}'')) x');
  PERFORM pg_temp.as_user('admin without code cannot invite', '1a', 'aal1', 'Two-factor sign in is required in this workspace', 'SELECT create_workspace_invitation(''#f1'', ''u3a@sec.example'', ''client'')::text');
  PERFORM pg_temp.as_user('admin without code cannot remove a member', '1a', 'aal1', 'Two-factor sign in is required in this workspace', 'DELETE FROM workspace_members WHERE user_id = ''#0c'' AND workspace_id = ''#f1'' RETURNING ''gone''');
  PERFORM pg_temp.as_user('users cannot write inbox rows directly', '1a', 'aal1', 'no privilege', 'INSERT INTO inbox_conversations (workspace_id, platform) VALUES (''#f1'', ''facebook'') RETURNING ''added''');
  PERFORM pg_temp.as_user('admin with code changes a role', '1a', 'aal2', 'ok', 'SELECT ''ok'' FROM (SELECT set_member_role(''#f1'', ''#0c'', ''content_creator'', ''{}'')) x');
  PERFORM pg_temp.server('the server (scheduler) still works', 'publishing', 'UPDATE publishing_posts SET status = ''publishing'' WHERE id = ''#b1'' RETURNING status');
  PERFORM pg_temp.server('the server writes inbox data', 'added', 'INSERT INTO inbox_conversations (workspace_id, platform) VALUES (''#f1'', ''facebook'') RETURNING ''added''');

  -- An invitation made with the code step can be accepted without it; the new member is then asked for setup.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.ids('#0a'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  v := public.create_workspace_invitation(pg_temp.ids('#f1')::uuid, 'u3a@sec.example', 'client', '{}', pg_temp.ids('{#d1}')::uuid[], '{}')->>'token';
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM pg_temp.as_user('invitee without code can join', '3a', 'aal1', 'client', format('SELECT accept_workspace_invitation(%L)->>''role''', v));
  PERFORM pg_temp.as_user('the new member sees nothing until setup', '3a', 'aal1', '0', 'SELECT count(*)::text FROM social_accounts WHERE workspace_id = ''#f1''');
  PERFORM pg_temp.as_user('a member can leave without code', '3a', 'aal1', 'gone', 'DELETE FROM workspace_members WHERE user_id = ''#3a'' RETURNING ''gone''');

  PERFORM pg_temp.as_user('owner turns it off with the code step', '0a', 'aal2', 'false', 'SELECT set_workspace_require_mfa(''#f1'', false)::text');
  PERFORM pg_temp.as_user('after: scheduler without code reads posts again', '0c', 'aal1', '1', 'SELECT count(*)::text FROM publishing_posts WHERE workspace_id = ''#f1''');

  -- ==================== Account limit ====================
  PERFORM pg_temp.as_user('users cannot read anyone''s limit', '0f', 'aal1', 'no privilege', 'SELECT social_account_limit(''#0a'', NULL)::text');
  PERFORM pg_temp.as_user('outsider cannot read a workspace limit', '0f', 'aal1', 'Not allowed', 'SELECT my_social_account_limit(''#f1'')::text');
  PERFORM pg_temp.as_user('own limit: 1 used', '0f', 'aal1', '1 ' || lim, 'SELECT (my_social_account_limit(''#f2'')->>''used'') || '' '' || (my_social_account_limit(''#f2'')->>''allowed'')');
  -- Fill up to one below the limit: one private, the rest shared. Both count for the same payer.
  PERFORM pg_temp.server('a private account counts', 'added', 'INSERT INTO social_accounts (user_id, platform, external_id) VALUES (''#0f'', ''facebook'', ''p1'') RETURNING ''added''');
  EXECUTE pg_temp.ids(format('INSERT INTO public.social_accounts (user_id, workspace_id, platform, external_id) SELECT ''#0f'', ''#f2'', ''facebook'', ''n'' || i FROM generate_series(1, %s) i', lim - 3));
  PERFORM pg_temp.server('the last free place', 'added', 'INSERT INTO social_accounts (user_id, workspace_id, platform, external_id) VALUES (''#0f'', ''#f2'', ''facebook'', ''last'') RETURNING ''added''');
  PERFORM pg_temp.server('one more is refused', 'Your plan allows ' || lim || ' accounts', 'INSERT INTO social_accounts (user_id, workspace_id, platform, external_id) VALUES (''#0f'', ''#f2'', ''facebook'', ''over'') RETURNING ''added''');
  PERFORM pg_temp.server('a member connecting into a full workspace is refused too', 'Your plan allows ' || lim || ' accounts', 'INSERT INTO social_accounts (user_id, workspace_id, platform, external_id) VALUES (''#0c'', ''#f2'', ''facebook'', ''over2'') RETURNING ''added''');
  PERFORM pg_temp.server('reconnecting an existing account still works', 'ok', 'UPDATE social_accounts SET account_username = ''new'' WHERE id = ''#d6'' RETURNING ''ok''');
  PERFORM pg_temp.server('sharing an own private account into an own workspace is allowed', 'ok', 'UPDATE social_accounts SET workspace_id = ''#f2'' WHERE user_id = ''#0f'' AND external_id = ''p1'' RETURNING ''ok''');
  INSERT INTO public.social_accounts (user_id, platform, external_id) VALUES (pg_temp.ids('#0c')::uuid, 'facebook', 'c1');
  PERFORM pg_temp.server('a private account of another person cannot be shared into the full workspace', 'Your plan allows ' || lim || ' accounts',
    'UPDATE social_accounts SET workspace_id = ''#f2'' WHERE user_id = ''#0c'' AND external_id = ''c1'' RETURNING ''ok''');
  -- Over the limit (for example after a downgrade): existing accounts keep working, new ones wait.
  UPDATE public.plan_limits SET social_accounts = 2 WHERE plan_key = 'essential';
  PERFORM pg_temp.server('over the limit: existing accounts keep working', 'ok', 'UPDATE social_accounts SET is_active = true WHERE workspace_id = ''#f2'' AND external_id = ''n1'' RETURNING ''ok''');
  PERFORM pg_temp.server('over the limit: no new account', 'Your plan allows 2 accounts', 'INSERT INTO social_accounts (user_id, platform, external_id) VALUES (''#0f'', ''facebook'', ''p2'') RETURNING ''added''');
  PERFORM pg_temp.server('a locked user cannot add accounts', 'Choose a plan to connect more accounts', 'INSERT INTO social_accounts (user_id, platform, external_id) VALUES (''#0d'', ''facebook'', ''l1'') RETURNING ''added''');
  PERFORM pg_temp.server('a super admin has no limit', 'added', 'INSERT INTO social_accounts (user_id, platform, external_id) VALUES (''#0b'', ''facebook'', ''s1''), (''#0b'', ''facebook'', ''s2''), (''#0b'', ''facebook'', ''s3'') RETURNING ''added''');
  PERFORM pg_temp.as_user('a user adding a private account directly is limited too', '0f', 'aal1', 'Your plan allows 2 accounts', 'INSERT INTO social_accounts (user_id, platform, external_id) VALUES (''#0f'', ''facebook'', ''p3'') RETURNING ''added''');

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(translate(detail, '[]{}', '()()'), 90)) ORDER BY ok, n) FROM t_results);
END $$;
