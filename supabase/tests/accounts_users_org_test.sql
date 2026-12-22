-- Tests for 20261223160000_accounts_users_org.sql. Ends by raising an exception with the results: nothing is saved.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);
CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-0000000000' || p)::uuid $$;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
END $$;
CREATE FUNCTION pg_temp.check_(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, coalesce(p_ok, false), CASE WHEN p_ok THEN '' ELSE coalesce(p_detail, 'null') END) $$;

-- 0a owner, 0b admin, 0c manager, 0d content scheduler, 0e client, 07 suspended client, 0f outsider
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.u(x), 'a' || x || '@accounts.example', now(), 'authenticated', 'authenticated'
FROM unnest(ARRAY['0a','0b','0c','0d','0e','07','0f']) x;
UPDATE public.users_profile SET full_name = 'Zed Manager' WHERE id = pg_temp.u('0c');
UPDATE public.users_profile SET full_name = 'Amy Scheduler' WHERE id = pg_temp.u('0d');
INSERT INTO public.workspaces (id, name, owner_id) VALUES (pg_temp.u('f1'), 'Accounts WS', pg_temp.u('0a'));
INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
  (pg_temp.u('f1'), pg_temp.u('0a'), 'admin', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0b'), 'admin', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0c'), 'manager', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0d'), 'content_creator', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0e'), 'client', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('07'), 'client', 'suspended', '{}');
-- d1 shared (owner), d2 shared (connected by the manager), d3 private (owner), d4 shared (owner, in group g1)
INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, account_display_name, external_id, access_token, is_active, connection_status) VALUES
  (pg_temp.u('d1'), pg_temp.u('0a'), pg_temp.u('f1'), 'facebook', 'd1', 'Alpha', 'x1', 'T', true, 'connected'),
  (pg_temp.u('d2'), pg_temp.u('0c'), pg_temp.u('f1'), 'instagram', 'd2', 'Bravo', 'x2', 'T', true, 'expired'),
  (pg_temp.u('d3'), pg_temp.u('0a'), NULL, 'facebook', 'd3', 'Charlie', 'x3', 'T', true, 'connected'),
  (pg_temp.u('d4'), pg_temp.u('0a'), pg_temp.u('f1'), 'linkedin', 'd4', 'Delta', 'x4', 'T', true, 'connected');
INSERT INTO public.account_groups (id, workspace_id, name, created_by) VALUES (pg_temp.u('91'), pg_temp.u('f1'), 'G1', pg_temp.u('0a'));
INSERT INTO public.account_group_members (group_id, account_id, added_by) VALUES (pg_temp.u('91'), pg_temp.u('d4'), pg_temp.u('0a'));
INSERT INTO public.member_group_access (workspace_id, user_id, group_id) VALUES (pg_temp.u('f1'), pg_temp.u('0d'), pg_temp.u('91'));
INSERT INTO public.member_account_access (workspace_id, user_id, account_id) VALUES
  (pg_temp.u('f1'), pg_temp.u('0c'), pg_temp.u('d1')),
  (pg_temp.u('f1'), pg_temp.u('0e'), pg_temp.u('d1')),
  (pg_temp.u('f1'), pg_temp.u('07'), pg_temp.u('d1'));

DO $$
DECLARE r text; n int; t text; ws uuid := pg_temp.u('f1');
BEGIN
  -- ── accounts table ───────────────────────────────────────────────────────
  PERFORM pg_temp.as_user('0b');
  SELECT string_agg(x.name || ':' || x.team_count || '/' || x.client_count, ',' ORDER BY x.name) INTO t
  FROM list_accounts_table(ws, NULL, NULL, NULL, NULL, NULL, NULL, 'name', false, 50, 0) x WHERE x.is_shared;
  RESET ROLE;
  PERFORM pg_temp.check_('admin sees team and client counts (suspended client not counted)', t = 'Alpha:1/1,Bravo:1/0,Delta:1/0', t);

  PERFORM pg_temp.as_user('0b');
  SELECT count(*) INTO n FROM list_accounts_table(ws, NULL, NULL, NULL, NULL, NULL, NULL, 'name', false, 50, 0);
  RESET ROLE;
  PERFORM pg_temp.check_('admin does not see the owner''s private account', n = 3, n::text);

  PERFORM pg_temp.as_user('0a');
  SELECT string_agg(x.name, ',' ORDER BY x.name) INTO t FROM list_accounts_table(ws, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 50, 0) x;
  RESET ROLE;
  PERFORM pg_temp.check_('owner sees own private account too', t = 'Alpha,Bravo,Charlie,Delta', t);

  PERFORM pg_temp.as_user('0b');
  SELECT string_agg(x.name, ',') INTO t FROM list_accounts_table(ws, NULL, NULL, NULL, NULL, NULL, NULL, 'name', true, 50, 0) x;
  RESET ROLE;
  PERFORM pg_temp.check_('sort by name, descending', t = 'Delta,Bravo,Alpha', t);

  PERFORM pg_temp.as_user('0b');
  SELECT string_agg(x.name, ',') INTO t FROM list_accounts_table(ws, NULL, NULL, NULL, NULL, NULL, NULL, 'clients', true, 50, 0) x;
  RESET ROLE;
  PERFORM pg_temp.check_('sort by client count, ties by name', t = 'Alpha,Bravo,Delta', t);

  PERFORM pg_temp.as_user('0b');
  SELECT string_agg(x.name || '#' || x.total_count, ',') INTO t FROM list_accounts_table(ws, NULL, NULL, NULL, NULL, NULL, NULL, 'name', false, 1, 1) x;
  RESET ROLE;
  PERFORM pg_temp.check_('paging returns the second row and the full total', t = 'Bravo#3', t);

  PERFORM pg_temp.as_user('0b');
  SELECT string_agg(x.name, ',') INTO t FROM list_accounts_table(ws, NULL, NULL, NULL, ARRAY['expired'], NULL, NULL, 'name', false, 50, 0) x;
  RESET ROLE;
  PERFORM pg_temp.check_('status filter', t = 'Bravo', t);

  PERFORM pg_temp.as_user('0b');
  SELECT string_agg(x.name, ',') INTO t FROM list_accounts_table(ws, NULL, NULL, NULL, NULL, NULL, pg_temp.u('0e'), 'name', false, 50, 0) x;
  RESET ROLE;
  PERFORM pg_temp.check_('client filter: accounts that client can use', t = 'Alpha', t);

  PERFORM pg_temp.as_user('0b');
  SELECT string_agg(x.name, ',') INTO t FROM list_accounts_table(ws, NULL, NULL, NULL, NULL, pg_temp.u('0d'), NULL, 'name', false, 50, 0) x;
  RESET ROLE;
  PERFORM pg_temp.check_('team member filter includes accounts through a group', t = 'Delta', t);

  PERFORM pg_temp.as_user('0c');
  SELECT string_agg(x.name || ':' || coalesce(x.team_count::text, 'null'), ',') INTO t
  FROM list_accounts_table(ws, NULL, NULL, NULL, NULL, NULL, NULL, 'team', true, 50, 0) x;
  RESET ROLE;
  PERFORM pg_temp.check_('manager sees only usable accounts, no counts, sort by team falls back to name', t = 'Alpha:null,Bravo:null', t);

  PERFORM pg_temp.as_user('0c');
  BEGIN PERFORM list_accounts_table(ws, NULL, NULL, NULL, NULL, NULL, pg_temp.u('0e'), NULL, NULL, 50, 0); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('manager cannot filter by client', r = 'Not allowed', r);

  PERFORM pg_temp.as_user('0e');
  SELECT string_agg(x.name, ',') INTO t FROM list_accounts_table(ws, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 50, 0) x;
  RESET ROLE;
  PERFORM pg_temp.check_('client sees only the assigned account', t = 'Alpha', t);

  PERFORM pg_temp.as_user('0f');
  BEGIN PERFORM list_accounts_table(ws, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 50, 0); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('outsider cannot list accounts', r = 'Not allowed', r);

  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM account_access_rows(ws, NULL); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('internal access function is not callable by members', r = 'denied', r);

  -- ── people of one account ────────────────────────────────────────────────
  PERFORM pg_temp.as_user('0b');
  SELECT string_agg(x.name || ':' || x.direct || x.via_group, ',' ORDER BY x.name) INTO t FROM account_people(ws, pg_temp.u('d1'), 'team', 50, 0) x;
  RESET ROLE;
  PERFORM pg_temp.check_('team people of an account with how they reach it', t = 'Amy Scheduler:falsefalse,Zed Manager:truefalse', t);

  PERFORM pg_temp.as_user('0b');
  SELECT string_agg(x.name || ':' || x.via_group, ',' ORDER BY x.name) INTO t FROM account_people(ws, pg_temp.u('d4'), 'team', 50, 0) x;
  RESET ROLE;
  PERFORM pg_temp.check_('access through a group is shown', t = 'Amy Scheduler:true,Zed Manager:false', t);

  PERFORM pg_temp.as_user('0b');
  SELECT count(*) INTO n FROM account_people(ws, pg_temp.u('d1'), 'client', 50, 0) x WHERE x.user_id = pg_temp.u('07');
  RESET ROLE;
  PERFORM pg_temp.check_('suspended client is not listed', n = 0, n::text);

  PERFORM pg_temp.as_user('0c');
  BEGIN PERFORM account_people(ws, pg_temp.u('d1'), 'team', 50, 0); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('manager cannot see people of an account', r = 'Not allowed', r);

  PERFORM pg_temp.as_user('0a');
  BEGIN PERFORM account_people(ws, pg_temp.u('d3'), 'team', 50, 0); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('private account has no people', r = 'Share this account with the team first', r);

  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM account_people(ws, pg_temp.u('d1'), 'admin', 50, 0); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('unknown kind is refused', r = 'Not allowed', r);

  -- ── assign people to one account ─────────────────────────────────────────
  PERFORM pg_temp.as_user('0b');
  n := set_account_people(ws, pg_temp.u('d1'), 'team', ARRAY[pg_temp.u('0d')]);
  RESET ROLE;
  PERFORM pg_temp.check_('admin replaces the team of an account',
    n = 1
    AND EXISTS (SELECT 1 FROM member_account_access WHERE account_id = pg_temp.u('d1') AND user_id = pg_temp.u('0d'))
    AND NOT EXISTS (SELECT 1 FROM member_account_access WHERE account_id = pg_temp.u('d1') AND user_id = pg_temp.u('0c')), n::text);
  PERFORM pg_temp.check_('clients of the account are not touched by a team change',
    (SELECT count(*) = 2 FROM member_account_access WHERE account_id = pg_temp.u('d1') AND user_id IN (pg_temp.u('0e'), pg_temp.u('07'))));

  PERFORM pg_temp.as_user('0b');
  n := set_account_people(ws, pg_temp.u('d1'), 'client', '{}');
  RESET ROLE;
  PERFORM pg_temp.check_('emptying clients keeps the suspended client''s assignment',
    NOT EXISTS (SELECT 1 FROM member_account_access WHERE account_id = pg_temp.u('d1') AND user_id = pg_temp.u('0e'))
    AND EXISTS (SELECT 1 FROM member_account_access WHERE account_id = pg_temp.u('d1') AND user_id = pg_temp.u('07')));

  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM set_account_people(ws, pg_temp.u('d1'), 'team', ARRAY[pg_temp.u('0e')]); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('a client cannot be added as team', r = 'Not allowed', r);

  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM set_account_people(ws, pg_temp.u('d1'), 'team', ARRAY[pg_temp.u('0f')]); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('an outsider cannot be assigned', r = 'Not allowed', r);

  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM set_account_people(ws, pg_temp.u('d1'), 'client', ARRAY[pg_temp.u('07')]); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('a suspended member cannot be assigned', r = 'Not allowed', r);

  PERFORM pg_temp.as_user('0c');
  BEGIN PERFORM set_account_people(ws, pg_temp.u('d2'), 'team', ARRAY[pg_temp.u('0d')]); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('manager cannot assign people', r = 'Not allowed', r);

  PERFORM pg_temp.as_user('0a');
  BEGIN PERFORM set_account_people(ws, pg_temp.u('d3'), 'team', ARRAY[pg_temp.u('0d')]); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('private account cannot be assigned', r = 'Share this account with the team first', r);

  -- ── users list ───────────────────────────────────────────────────────────
  PERFORM pg_temp.as_user('0b');
  SELECT string_agg(x.role || ':' || x.account_count, ',' ORDER BY x.role, x.account_count) INTO t
  FROM list_workspace_users(ws, NULL, NULL, 'role', false, 50, 0) x;
  RESET ROLE;
  -- owner and admin: 3 shared; manager: d2 (connected); scheduler: d1 direct + d4 group; client 0e: none now; suspended: 0
  PERFORM pg_temp.check_('users with role and account count',
    t = 'admin:3,client:0,client:0,content_creator:2,manager:1,owner:3', t);

  PERFORM pg_temp.as_user('0b');
  SELECT string_agg(x.role, ',') INTO t FROM list_workspace_users(ws, NULL, NULL, 'role', false, 50, 0) x;
  RESET ROLE;
  PERFORM pg_temp.check_('sort by role puts the owner first', t LIKE 'owner,admin,manager,content_creator,client%', t);

  PERFORM pg_temp.as_user('0b');
  SELECT count(*) INTO n FROM list_workspace_users(ws, NULL, ARRAY['client'], NULL, NULL, 50, 0);
  RESET ROLE;
  PERFORM pg_temp.check_('role filter', n = 2, n::text);

  PERFORM pg_temp.as_user('0b');
  SELECT string_agg(x.name, ',') INTO t FROM list_workspace_users(ws, 'amy', NULL, NULL, NULL, 50, 0) x;
  RESET ROLE;
  PERFORM pg_temp.check_('search by name', t = 'Amy Scheduler', t);

  PERFORM pg_temp.as_user('0b');
  SELECT string_agg(x.name, ',') INTO t FROM list_workspace_users(ws, NULL, ARRAY['manager', 'content_creator'], 'accounts', true, 1, 0) x;
  RESET ROLE;
  PERFORM pg_temp.check_('sort by account count, page of one', t = 'Amy Scheduler', t);

  PERFORM pg_temp.as_user('0c');
  BEGIN PERFORM list_workspace_users(ws, NULL, NULL, NULL, NULL, 50, 0); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('manager cannot list users', r = 'Not allowed', r);

  PERFORM pg_temp.as_user('0f');
  BEGIN PERFORM list_workspace_users(ws, NULL, NULL, NULL, NULL, 50, 0); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('outsider cannot list users', r = 'Not allowed', r);

  -- ── account usage ────────────────────────────────────────────────────────
  PERFORM pg_temp.as_user('0b');
  t := workspace_account_usage(ws)->>'used';
  RESET ROLE;
  PERFORM pg_temp.check_('usage counts shared accounts and the owner''s private ones', t = '4', t);

  PERFORM pg_temp.as_user('0d');
  BEGIN PERFORM workspace_account_usage(ws); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('content scheduler cannot read usage', r = 'Not allowed', r);

  -- ── organization profile ─────────────────────────────────────────────────
  PERFORM pg_temp.as_user('0b');
  UPDATE workspaces SET business_type = 'agency', company_size = '11-50' WHERE id = ws;
  GET DIAGNOSTICS n = ROW_COUNT;
  RESET ROLE;
  PERFORM pg_temp.check_('admin saves business type and size', n = 1 AND (SELECT business_type = 'agency' AND company_size = '11-50' FROM workspaces WHERE id = ws), n::text);

  PERFORM pg_temp.as_user('0c');
  UPDATE workspaces SET business_type = 'other' WHERE id = ws;
  GET DIAGNOSTICS n = ROW_COUNT;
  RESET ROLE;
  PERFORM pg_temp.check_('manager cannot change the organization', n = 0 AND (SELECT business_type = 'agency' FROM workspaces WHERE id = ws), n::text);

  PERFORM pg_temp.as_user('0b');
  BEGIN UPDATE workspaces SET company_size = 'huge' WHERE id = ws; r := 'allowed'; EXCEPTION WHEN check_violation THEN r := 'check'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('unknown company size is refused', r = 'check', r);

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', detail) ORDER BY ok, t_results.name) FROM t_results);
END $$;
