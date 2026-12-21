-- Access tests for 20261221100000_account_groups.sql with the rules of 20261221140000_roles_and_shared_accounts.sql.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);
-- 0a owner, 0b manager, 0c creator, 0d client, 0e suspended manager, 0f outsider, 1a admin, 1b invited manager
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role) VALUES
 ('00000000-0000-4000-8000-00000000000a', 'owner@grp.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000000b', 'manager@grp.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000000c', 'creator@grp.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000000d', 'client@grp.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000000e', 'suspended@grp.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000000f', 'outsider@grp.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000001a', 'admin@grp.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000001b', 'invited@grp.example', now(), 'authenticated', 'authenticated');
-- f1 is the team; f2 belongs to the outsider.
INSERT INTO public.workspaces (id, name, owner_id) VALUES
 ('00000000-0000-4000-8000-0000000000f1', 'Grp WS', '00000000-0000-4000-8000-00000000000a'),
 ('00000000-0000-4000-8000-0000000000f2', 'Other WS', '00000000-0000-4000-8000-00000000000f');
INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES
 ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000b', 'manager', 'active'),
 ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000c', 'content_creator', 'active'),
 ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000d', 'client', 'active'),
 ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000e', 'manager', 'suspended'),
 ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000001a', 'admin', 'active'),
 ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000001b', 'manager', 'pending');
-- d1 owner, d2 manager, d3 d4 d5 creator (d5 is private), d6 outsider
INSERT INTO public.social_accounts (id, user_id, platform, account_username, account_display_name, external_id, access_token, refresh_token, is_active, connection_status) VALUES
 ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-00000000000a', 'facebook', 'd1', 'D1', 'g1', 'SECRETVALUE', 'SECRETVALUE', true, 'connected'),
 ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-00000000000b', 'facebook', 'd2', 'D2', 'g2', 'SECRETVALUE', 'SECRETVALUE', true, 'connected'),
 ('00000000-0000-4000-8000-0000000000d3', '00000000-0000-4000-8000-00000000000c', 'instagram', 'd3', '', 'g3', 'SECRETVALUE', 'SECRETVALUE', true, 'connected'),
 ('00000000-0000-4000-8000-0000000000d4', '00000000-0000-4000-8000-00000000000c', 'youtube', 'd4', 'D4', 'g4', 'SECRETVALUE', 'SECRETVALUE', true, 'connected'),
 ('00000000-0000-4000-8000-0000000000d5', '00000000-0000-4000-8000-00000000000c', 'facebook', 'd5', 'D5', 'g5', 'SECRETVALUE', 'SECRETVALUE', true, 'connected'),
 ('00000000-0000-4000-8000-0000000000d6', '00000000-0000-4000-8000-00000000000f', 'facebook', 'd6', 'D6', 'g6', 'SECRETVALUE', 'SECRETVALUE', true, 'connected');
-- e1-e4 and e7 (another author on the shared d3) count. e5 other workspace, e6 no workspace, e8 draft, e9 on the private d5.
UPDATE public.social_accounts SET workspace_id = '00000000-0000-4000-8000-0000000000f1' WHERE id IN ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000d3', '00000000-0000-4000-8000-0000000000d4');
UPDATE public.social_accounts SET workspace_id = '00000000-0000-4000-8000-0000000000f2' WHERE id = '00000000-0000-4000-8000-0000000000d6';
UPDATE public.workspace_members SET permissions = '{analytics}' WHERE workspace_id = '00000000-0000-4000-8000-0000000000f1' AND user_id IN ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000c');
INSERT INTO public.publishing_posts (id, user_id, workspace_id, social_account_id, platform, content, status, published_at) VALUES
 ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000c', '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000d3', 'instagram', repeat('x', 600), 'published', '2026-11-01 00:00+00'),
 ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-00000000000c', '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000d3', 'instagram', 'x', 'published', '2026-11-10 00:00+00'),
 ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-00000000000c', '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000d4', 'youtube', 'x', 'published', '2026-11-10 00:00+00'),
 ('00000000-0000-4000-8000-0000000000e4', '00000000-0000-4000-8000-00000000000c', '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000d3', 'instagram', 'x', 'published', '2026-12-01 00:00+00'),
 ('00000000-0000-4000-8000-0000000000e5', '00000000-0000-4000-8000-00000000000c', '00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000d3', 'instagram', 'x', 'published', '2026-11-05 00:00+00'),
 ('00000000-0000-4000-8000-0000000000e6', '00000000-0000-4000-8000-00000000000c', NULL, '00000000-0000-4000-8000-0000000000d3', 'instagram', 'x', 'published', '2026-11-05 00:00+00'),
 ('00000000-0000-4000-8000-0000000000e7', '00000000-0000-4000-8000-00000000000f', '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000d3', 'instagram', 'x', 'published', '2026-11-05 00:00+00'),
 ('00000000-0000-4000-8000-0000000000e8', '00000000-0000-4000-8000-00000000000c', '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000d3', 'instagram', 'x', 'draft', '2026-11-05 00:00+00'),
 ('00000000-0000-4000-8000-0000000000e9', '00000000-0000-4000-8000-00000000000c', '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000d5', 'facebook', 'x', 'published', '2026-11-05 00:00+00');
INSERT INTO public.post_metrics (post_id, user_id, platform, likes, comments, synced_at) VALUES
 ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000c', 'instagram', 5, 0, '2026-11-20 00:00+00');
INSERT INTO public.account_metrics (account_id, user_id, platform, followers) VALUES
 ('00000000-0000-4000-8000-0000000000d3', '00000000-0000-4000-8000-00000000000c', 'instagram', 40);
INSERT INTO public.account_metrics_daily (account_id, day, followers) VALUES
 ('00000000-0000-4000-8000-0000000000d3', '2026-10-31', 10),
 ('00000000-0000-4000-8000-0000000000d3', '2026-11-01', 20),
 ('00000000-0000-4000-8000-0000000000d3', '2026-11-15', 25),
 ('00000000-0000-4000-8000-0000000000d3', '2026-11-30', 30),
 ('00000000-0000-4000-8000-0000000000d3', '2026-12-01', 40);

-- Runs a query as a user ('' = anon) and compares its single value, or its error text.
CREATE FUNCTION pg_temp.expect(p_name text, p_uid text, p_expect text, p_sql text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  PERFORM set_config('request.jwt.claims', CASE WHEN p_uid = '' THEN '{"role":"anon"}'
    ELSE json_build_object('sub', p_uid, 'role', 'authenticated')::text END, true);
  BEGIN
    EXECUTE format('SET LOCAL ROLE %I', CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END);
    EXECUTE p_sql INTO r;
  EXCEPTION WHEN OTHERS THEN r := CASE WHEN SQLSTATE = '42501' THEN 'no privilege' ELSE SQLERRM END; END;
  RESET ROLE;
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, r IS NOT DISTINCT FROM p_expect,
    CASE WHEN r IS DISTINCT FROM p_expect THEN 'got ' || coalesce(r, 'null') ELSE '' END);
END $$;

DO $$
DECLARE
  o text := '00000000-0000-4000-8000-00000000000a'; m text := '00000000-0000-4000-8000-00000000000b'; c text := '00000000-0000-4000-8000-00000000000c'; k text := '00000000-0000-4000-8000-00000000000d';
  s text := '00000000-0000-4000-8000-00000000000e'; x text := '00000000-0000-4000-8000-00000000000f'; ad text := '00000000-0000-4000-8000-00000000001a'; pe text := '00000000-0000-4000-8000-00000000001b';
  g1 uuid; g2 uuid; g3 uuid; gx uuid;
  t text; fn text; who text[]; q text;
  -- These return the last two characters of each id.
  members text := 'SELECT coalesce((SELECT string_agg(right(a->>''id'', 2), '','' ORDER BY a->>''id'') FROM jsonb_array_elements(l.accounts) a), '''') FROM list_account_groups(''00000000-0000-4000-8000-0000000000f1'') l WHERE l.name = %L';
  posts text := 'SELECT coalesce(string_agg(right(r.id::text, 2), '','' ORDER BY r.ord), '''') FROM report_posts(''00000000-0000-4000-8000-0000000000f1'', %L::uuid[], %L, %L, %s, %s) WITH ORDINALITY AS r(id, account_id, platform, published_at, title, content, content_type, permalink, likes, comments, shares, views, synced_at, ord)';
  accs text := 'SELECT coalesce(string_agg(right(id::text, 2), '','' ORDER BY id), '''') FROM report_accounts(''00000000-0000-4000-8000-0000000000f1'', ''2026-11-01'', ''2026-11-30'')';
  allacc text := '{00000000-0000-4000-8000-0000000000d1,00000000-0000-4000-8000-0000000000d2,00000000-0000-4000-8000-0000000000d3,00000000-0000-4000-8000-0000000000d4,00000000-0000-4000-8000-0000000000d5,00000000-0000-4000-8000-0000000000d6}';
  save text := 'SELECT ''saved'' FROM save_account_group(''00000000-0000-4000-8000-0000000000f1'', %L, %L, NULL, NULL, %L::uuid[])';
  mine text := 'SELECT set_my_group_accounts(%L, %L::uuid[])';
  del text := 'SELECT delete_account_group(%L)';
  not_mine text := 'You can only add accounts you connected';
BEGIN
  -- Create
  PERFORM pg_temp.expect('manager creates; spaces trimmed, nulls and repeats ignored', m, 'saved', format(save, NULL, E'  North \t', '{00000000-0000-4000-8000-0000000000d2,NULL,00000000-0000-4000-8000-0000000000d2}'));
  PERFORM pg_temp.expect('owner creates', o, 'saved', format(save, NULL, 'South', '{00000000-0000-4000-8000-0000000000d1}'));
  PERFORM pg_temp.expect('admin creates an empty group', ad, 'saved', format(save, NULL, 'East', '{}'));
  PERFORM pg_temp.expect('a missing list is an empty list', ad, 'saved', format(save, NULL, 'West', NULL));
  PERFORM pg_temp.expect('outsider creates in their own workspace', x, 'saved',
    'SELECT ''saved'' FROM save_account_group(''00000000-0000-4000-8000-0000000000f2'', NULL, ''North'', ''d'', ''#A1B2C3'', ''{00000000-0000-4000-8000-0000000000d6}'')');
  SELECT id INTO g1 FROM public.account_groups WHERE workspace_id = '00000000-0000-4000-8000-0000000000f1' AND name = 'North';
  SELECT id INTO g2 FROM public.account_groups WHERE workspace_id = '00000000-0000-4000-8000-0000000000f1' AND name = 'South';
  SELECT id INTO g3 FROM public.account_groups WHERE workspace_id = '00000000-0000-4000-8000-0000000000f1' AND name = 'East';
  SELECT id INTO gx FROM public.account_groups WHERE workspace_id = '00000000-0000-4000-8000-0000000000f2';
  INSERT INTO t_results (name, ok, detail) VALUES ('the name was saved trimmed', g1 IS NOT NULL, '');
  PERFORM pg_temp.expect('colour and description are returned', x, 'd #a1b2c3', 'SELECT description || '' '' || color FROM list_account_groups(''00000000-0000-4000-8000-0000000000f2'')');

  -- Names
  PERFORM pg_temp.expect('same name on create', m, 'A group with this name already exists', format(save, NULL, 'nORTH ', '{}'));
  PERFORM pg_temp.expect('same name on rename', o, 'A group with this name already exists', format(save, g2, 'north', '{00000000-0000-4000-8000-0000000000d1}'));
  PERFORM pg_temp.expect('a group can change the case of its name', m, 'saved', format(save, g1, 'NORTH', '{00000000-0000-4000-8000-0000000000d2}'));
  PERFORM pg_temp.expect('rename back', m, 'saved', format(save, g1, 'North', '{00000000-0000-4000-8000-0000000000d2}'));
  PERFORM pg_temp.expect('empty name', m, 'Enter a group name', format(save, NULL, E' \n ', '{}'));
  PERFORM pg_temp.expect('missing name', m, 'Enter a group name', format(save, NULL, NULL, '{}'));
  PERFORM pg_temp.expect('group of another workspace', m, 'Group not found', format(save, gx, 'Z', '{}'));
  PERFORM pg_temp.expect('unknown group', m, 'Group not found', format(save, gen_random_uuid(), 'Z', '{}'));

  -- Who can call what. gen_random_uuid stands for a group that does not exist.
  FOREACH who SLICE 1 IN ARRAY ARRAY[ARRAY['client', k], ARRAY['suspended manager', s], ARRAY['invited manager', pe], ARRAY['outsider', x]] LOOP
    PERFORM pg_temp.expect(who[1] || ': list', who[2], 'Not allowed', 'SELECT count(*) FROM list_account_groups(''00000000-0000-4000-8000-0000000000f1'')');
    PERFORM pg_temp.expect(who[1] || ': create', who[2], 'Not allowed', format(save, NULL, 'Z', '{}'));
    PERFORM pg_temp.expect(who[1] || ': change', who[2], 'Not allowed', format(save, g1, 'Z', '{}'));
    PERFORM pg_temp.expect(who[1] || ': change unknown group', who[2], 'Not allowed', format(save, gen_random_uuid(), 'Z', '{}'));
    PERFORM pg_temp.expect(who[1] || ': add own accounts', who[2], 'Not allowed', format(mine, g1, '{}'));
    PERFORM pg_temp.expect(who[1] || ': add to unknown group', who[2], 'Not allowed', format(mine, gen_random_uuid(), '{}'));
    PERFORM pg_temp.expect(who[1] || ': delete', who[2], 'Not allowed', format(del, g1));
    PERFORM pg_temp.expect(who[1] || ': delete unknown group', who[2], 'Not allowed', format(del, gen_random_uuid()));
    PERFORM pg_temp.expect(who[1] || ': report accounts', who[2], 'Not allowed', accs);
    PERFORM pg_temp.expect(who[1] || ': report posts', who[2], 'Not allowed', format(posts, allacc, NULL, NULL, 10, 0));
  END LOOP;
  PERFORM pg_temp.expect('creator cannot create', c, 'Not allowed', format(save, NULL, 'Z', '{}'));
  PERFORM pg_temp.expect('creator cannot change a group', c, 'Not allowed', format(save, g1, 'Z', '{}'));
  PERFORM pg_temp.expect('creator cannot delete', c, 'Not allowed', format(del, g1));
  PERFORM pg_temp.expect('missing workspace', o, 'Not allowed', 'SELECT count(*) FROM list_account_groups(NULL)');

  FOREACH fn IN ARRAY ARRAY['list_account_groups(NULL)', 'save_account_group(NULL,NULL,NULL,NULL,NULL,NULL)', 'set_my_group_accounts(NULL,NULL)',
      'delete_account_group(NULL)', 'report_accounts(NULL,NULL,NULL)', 'report_posts(NULL,NULL,NULL,NULL,NULL,NULL)'] LOOP
    PERFORM pg_temp.expect('anon cannot call ' || split_part(fn, '(', 1), '', 'no privilege', 'SELECT count(*) FROM ' || fn);
  END LOOP;
  FOREACH fn IN ARRAY ARRAY['account_group_role(''00000000-0000-4000-8000-0000000000f1'', ''00000000-0000-4000-8000-00000000000a'')', 'usable_shared_accounts(''00000000-0000-4000-8000-0000000000f1'', ''00000000-0000-4000-8000-00000000000a'', NULL)', 'reachable_groups(''00000000-0000-4000-8000-0000000000f1'', ''00000000-0000-4000-8000-00000000000a'')'] LOOP
    PERFORM pg_temp.expect('owner cannot call internal ' || split_part(fn, '(', 1), o, 'no privilege', 'SELECT count(*) FROM ' || fn);
    PERFORM pg_temp.expect('anon cannot call internal ' || split_part(fn, '(', 1), '', 'no privilege', 'SELECT count(*) FROM ' || fn);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['account_groups', 'account_group_members'] LOOP
    INSERT INTO t_results (name, ok, detail) SELECT t || ': RLS is on', relrowsecurity, '' FROM pg_class WHERE oid = ('public.' || t)::regclass;
    FOREACH q IN ARRAY ARRAY['SELECT count(*) FROM %I', 'INSERT INTO %I DEFAULT VALUES', 'UPDATE %I SET created_at = now()', 'DELETE FROM %I'] LOOP
      PERFORM pg_temp.expect(t || ': owner has no direct ' || split_part(q, ' ', 1), o, 'no privilege', format(q, t));
      PERFORM pg_temp.expect(t || ': anon has no direct ' || split_part(q, ' ', 1), '', 'no privilege', format(q, t));
    END LOOP;
  END LOOP;

  -- Adding and removing accounts
  PERFORM pg_temp.expect('without assignments only the own account', m, 'd2', accs);
  PERFORM pg_temp.expect('manager cannot add an unassigned account', m, 'Not allowed', format(save, g1, 'North', '{00000000-0000-4000-8000-0000000000d2,00000000-0000-4000-8000-0000000000d3}'));
  PERFORM pg_temp.expect('manager cannot create with an unassigned account', m, 'Not allowed', format(save, NULL, 'Z', '{00000000-0000-4000-8000-0000000000d3}'));
  PERFORM pg_temp.expect('an unknown account gives the same error', m, 'Not allowed', format(save, g1, 'North', '{00000000-0000-4000-8000-0000000000dd}'));
  PERFORM pg_temp.expect('being in another group is not enough', m, 'Not allowed', format(save, g1, 'North', '{00000000-0000-4000-8000-0000000000d1}'));
  PERFORM pg_temp.expect('creator cannot add to a group they cannot reach', c, 'Not allowed', format(mine, g1, '{00000000-0000-4000-8000-0000000000d3}'));
  INSERT INTO public.member_group_access (workspace_id, user_id, group_id)
    SELECT '00000000-0000-4000-8000-0000000000f1', u::uuid, g FROM unnest(ARRAY[m, c]) u, unnest(ARRAY[g1, g2]) g;
  PERFORM pg_temp.expect('creator cannot add a teammate''s account', c, not_mine, format(mine, g1, '{00000000-0000-4000-8000-0000000000d3,00000000-0000-4000-8000-0000000000d1}'));
  PERFORM pg_temp.expect('creator adds own accounts', c, '', format(mine, g1, '{00000000-0000-4000-8000-0000000000d3,00000000-0000-4000-8000-0000000000d4,00000000-0000-4000-8000-0000000000d3,NULL}'));
  PERFORM pg_temp.expect('teammates'' accounts stayed', m, 'd2,d3,d4', format(members, 'North'));
  PERFORM pg_temp.expect('creator adds the same account to a second group', c, '', format(mine, g2, '{00000000-0000-4000-8000-0000000000d3}'));
  PERFORM pg_temp.expect('creator sees the group', c, 'd1,d3', format(members, 'South'));
  PERFORM pg_temp.expect('manager keeps teammates'' accounts', m, 'saved', format(save, g1, 'North', '{00000000-0000-4000-8000-0000000000d2,00000000-0000-4000-8000-0000000000d3,00000000-0000-4000-8000-0000000000d4}'));
  PERFORM pg_temp.expect('they are kept', m, 'd2,d3,d4', format(members, 'North'));
  PERFORM pg_temp.expect('manager removes a teammate''s account', m, 'saved', format(save, g1, 'North', '{00000000-0000-4000-8000-0000000000d2,00000000-0000-4000-8000-0000000000d3}'));
  PERFORM pg_temp.expect('it is removed', m, 'd2,d3', format(members, 'North'));
  PERFORM pg_temp.expect('manager cannot put it back', m, 'Not allowed', format(save, g1, 'North', '{00000000-0000-4000-8000-0000000000d2,00000000-0000-4000-8000-0000000000d3,00000000-0000-4000-8000-0000000000d4}'));
  PERFORM pg_temp.expect('a failed save changes nothing', m, 'd2,d3', format(members, 'North'));
  PERFORM pg_temp.expect('creator removes one and adds one', c, '', format(mine, g1, '{00000000-0000-4000-8000-0000000000d4}'));
  PERFORM pg_temp.expect('only own accounts were replaced', c, 'd2,d4', format(members, 'North'));
  PERFORM pg_temp.expect('creator adds both again', c, '', format(mine, g1, '{00000000-0000-4000-8000-0000000000d3,00000000-0000-4000-8000-0000000000d4}'));
  PERFORM pg_temp.expect('is_mine and the fallback name', c, 'd3 d3 true true', 'SELECT concat_ws('' '', a->>''name'', a->>''username'', a->>''is_mine'', a->>''is_active'') FROM list_account_groups(''00000000-0000-4000-8000-0000000000f1'') l, jsonb_array_elements(l.accounts) a WHERE l.name = ''South'' AND a->>''id'' = ''00000000-0000-4000-8000-0000000000d3''');
  PERFORM pg_temp.expect('is_mine is false for others', m, 'false', 'SELECT a->>''is_mine'' FROM list_account_groups(''00000000-0000-4000-8000-0000000000f1'') l, jsonb_array_elements(l.accounts) a WHERE l.name = ''South'' AND a->>''id'' = ''00000000-0000-4000-8000-0000000000d3''');
  PERFORM pg_temp.expect('an empty group is listed', o, '', format(members, 'East'));

  -- Reports: d3 is in two groups, d5 in none, d6 in another workspace
  PERFORM pg_temp.expect('accounts: own and assigned, each once', m, 'd1,d2,d3,d4', accs);
  PERFORM pg_temp.expect('accounts: creator also sees the private own one', c, 'd1,d2,d3,d4,d5', accs);
  PERFORM pg_temp.expect('posts: each once, newest first then id', m, 'e4,e2,e3,e7,e1', format(posts, allacc, NULL, NULL, 'NULL', 'NULL'));
  PERFORM pg_temp.expect('posts: repeated account ids do not repeat posts', m, 'e4,e2,e7,e1', format(posts, '{00000000-0000-4000-8000-0000000000d3,00000000-0000-4000-8000-0000000000d3,NULL}', NULL, NULL, 1000, 0));
  PERFORM pg_temp.expect('posts: creator also gets the private account', c, 'e4,e2,e3,e7,e9,e1', format(posts, allacc, NULL, NULL, 1000, 0));
  PERFORM pg_temp.expect('posts: only the asked accounts', m, 'e3', format(posts, '{00000000-0000-4000-8000-0000000000d4}', NULL, NULL, 1000, 0));
  PERFORM pg_temp.expect('posts: no accounts, no posts', m, '', format(posts, '{}', NULL, NULL, 1000, 0));
  PERFORM pg_temp.expect('posts: missing account list, no posts', m, '', format(posts, NULL, NULL, NULL, 1000, 0));
  PERFORM pg_temp.expect('posts: start included, end not', m, 'e2,e3,e7,e1', format(posts, allacc, '2026-11-01 00:00+00', '2026-12-01 00:00+00', 1000, 0));
  PERFORM pg_temp.expect('posts: just after the start and the end', m, 'e4,e2,e3,e7', format(posts, allacc, '2026-11-01 00:00:01+00', '2026-12-01 00:00:01+00', 1000, 0));
  PERFORM pg_temp.expect('posts: page 1', m, 'e4,e2', format(posts, allacc, NULL, NULL, 2, 0));
  PERFORM pg_temp.expect('posts: page 2', m, 'e3,e7', format(posts, allacc, NULL, NULL, 2, 2));
  PERFORM pg_temp.expect('posts: past the end', m, '', format(posts, allacc, NULL, NULL, 2, 5));
  PERFORM pg_temp.expect('posts: limit below 1 and negative offset', m, 'e4', format(posts, allacc, NULL, NULL, -5, -5));
  PERFORM pg_temp.expect('posts: known counts, 0 stays 0, unknown is null', m, '5 0 null null',
    'SELECT concat_ws('' '', likes, comments, coalesce(shares::text, ''null''), coalesce(views::text, ''null'')) FROM report_posts(''00000000-0000-4000-8000-0000000000f1'', ''{00000000-0000-4000-8000-0000000000d3}'', NULL, NULL, 1000, 0) WHERE id = ''00000000-0000-4000-8000-0000000000e1''');
  PERFORM pg_temp.expect('posts: never read is all null', m, '0',
    'SELECT num_nonnulls(likes, comments, shares, views, synced_at) FROM report_posts(''00000000-0000-4000-8000-0000000000f1'', ''{00000000-0000-4000-8000-0000000000d3}'', NULL, NULL, 1000, 0) WHERE id = ''00000000-0000-4000-8000-0000000000e2''');
  PERFORM pg_temp.expect('posts: text is cut at 500', m, '500', 'SELECT length(content) FROM report_posts(''00000000-0000-4000-8000-0000000000f1'', ''{00000000-0000-4000-8000-0000000000d3}'', NULL, NULL, 1000, 0) WHERE id = ''00000000-0000-4000-8000-0000000000e1''');
  -- 1001 more posts, on the private d5
  INSERT INTO public.publishing_posts (user_id, workspace_id, social_account_id, platform, content, status, published_at)
    SELECT '00000000-0000-4000-8000-00000000000c', '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000d5', 'facebook', 'x', 'published', '2026-10-01 00:00+00' FROM generate_series(1, 1001);
  PERFORM pg_temp.expect('posts: at most 1000 a call', c, '1000', 'SELECT count(*) FROM report_posts(''00000000-0000-4000-8000-0000000000f1'', ''{00000000-0000-4000-8000-0000000000d5}'', NULL, NULL, 5000, 0)');
  PERFORM pg_temp.expect('posts: the next page has the rest', c, '2', 'SELECT count(*) FROM report_posts(''00000000-0000-4000-8000-0000000000f1'', ''{00000000-0000-4000-8000-0000000000d5}'', NULL, NULL, 5000, 1000)');

  PERFORM pg_temp.expect('followers: first and last day inside the period', m, '40 20 2026-11-01 30 2026-11-30',
    'SELECT concat_ws('' '', followers, followers_start, followers_start_day, followers_end, followers_end_day) FROM report_accounts(''00000000-0000-4000-8000-0000000000f1'', ''2026-11-01'', ''2026-11-30'') WHERE id = ''00000000-0000-4000-8000-0000000000d3''');
  PERFORM pg_temp.expect('followers: one day of data', m, '25 25',
    'SELECT concat_ws('' '', followers_start, followers_end) FROM report_accounts(''00000000-0000-4000-8000-0000000000f1'', ''2026-11-02'', ''2026-11-29'') WHERE id = ''00000000-0000-4000-8000-0000000000d3''');
  PERFORM pg_temp.expect('followers: no data in the period', m, '1',
    'SELECT num_nonnulls(followers, followers_start, followers_start_day, followers_end, followers_end_day) FROM report_accounts(''00000000-0000-4000-8000-0000000000f1'', ''2020-01-01'', ''2020-01-31'') WHERE id = ''00000000-0000-4000-8000-0000000000d3''');
  PERFORM pg_temp.expect('followers: never read is null', m, '0',
    'SELECT num_nonnulls(followers, followers_start, followers_end) FROM report_accounts(''00000000-0000-4000-8000-0000000000f1'', NULL, NULL) WHERE id = ''00000000-0000-4000-8000-0000000000d4''');

  -- Tokens: neither the column names nor the values
  PERFORM pg_temp.expect('no token in the group list', c, 'false', 'SELECT bool_or(to_jsonb(r)::text ~* ''SECRETVALUE|token|encrypt|extra_data'')::text FROM list_account_groups(''00000000-0000-4000-8000-0000000000f1'') r');
  PERFORM pg_temp.expect('no token in the account report', c, 'false', 'SELECT bool_or(to_jsonb(r)::text ~* ''SECRETVALUE|token|encrypt|extra_data'')::text FROM report_accounts(''00000000-0000-4000-8000-0000000000f1'', NULL, NULL) r');
  PERFORM pg_temp.expect('no token in the post report', c, 'false', 'SELECT bool_or(to_jsonb(r)::text ~* ''SECRETVALUE|token|encrypt|platform_response'')::text FROM report_posts(''00000000-0000-4000-8000-0000000000f1'', ''{00000000-0000-4000-8000-0000000000d3}'', NULL, NULL, 1000, 0) r');

  -- A teammate who leaves
  UPDATE public.workspace_members SET role = 'client' WHERE workspace_id = '00000000-0000-4000-8000-0000000000f1' AND user_id = c::uuid;
  PERFORM pg_temp.expect('account owner became a client: still shared', m, 'd1,d2,d3,d4', accs);
  UPDATE public.workspace_members SET role = 'content_creator', status = 'suspended' WHERE workspace_id = '00000000-0000-4000-8000-0000000000f1' AND user_id = c::uuid;
  PERFORM pg_temp.expect('account owner suspended: still shared', m, 'd1,d2,d3,d4', accs);
  DELETE FROM public.workspace_members WHERE workspace_id = '00000000-0000-4000-8000-0000000000f1' AND user_id = c::uuid;
  PERFORM pg_temp.expect('account owner left: still in the account report', m, 'd1,d2,d3,d4', accs);
  PERFORM pg_temp.expect('account owner left: still in the group', m, 'd2,d3,d4', format(members, 'North'));
  PERFORM pg_temp.expect('account owner left: posts still count', m, 'e4,e2,e3,e7,e1', format(posts, allacc, NULL, NULL, 1000, 0));
  PERFORM pg_temp.expect('the one who left sees nothing', c, 'Not allowed', accs);
  INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000c', 'content_creator', 'active');

  UPDATE public.social_accounts SET user_id = '00000000-0000-4000-8000-00000000001a' WHERE id = '00000000-0000-4000-8000-0000000000d4';
  PERFORM pg_temp.expect('another owner of the account does not change the group', m, 'd2,d3,d4', format(members, 'North'));

  -- Leaving the last group, and deleting
  PERFORM pg_temp.expect('manager deletes one of two groups', m, '', format(del, g1));
  PERFORM pg_temp.expect('d3 is still assigned through the other group', m, 'd1,d2,d3', accs);
  PERFORM pg_temp.expect('the same group cannot be deleted twice', m, 'Not allowed', format(del, g1));
  PERFORM pg_temp.expect('manager cannot delete a group of another workspace', m, 'Not allowed', format(del, gx));
  PERFORM pg_temp.expect('creator leaves the last group', c, '', format(mine, g2, NULL));
  PERFORM pg_temp.expect('d3 is no longer assigned', m, 'd1,d2', accs);
  PERFORM pg_temp.expect('owner deletes', o, '', format(del, g2));
  PERFORM pg_temp.expect('admin deletes', ad, '', format(del, g3));
  INSERT INTO t_results (name, ok, detail) SELECT 'deleting groups keeps the accounts', count(*) = 6, count(*)::text
    FROM public.social_accounts WHERE id = ANY (allacc::uuid[]);
  INSERT INTO t_results (name, ok, detail) SELECT 'deleting groups removes their members', count(*) = 0, count(*)::text
    FROM public.account_group_members WHERE group_id IN (g1, g2, g3);
  DELETE FROM public.social_accounts WHERE id = '00000000-0000-4000-8000-0000000000d6';
  INSERT INTO t_results (name, ok, detail) SELECT 'deleting an account keeps the group',
    EXISTS (SELECT 1 FROM public.account_groups WHERE id = gx) AND NOT EXISTS (SELECT 1 FROM public.account_group_members WHERE group_id = gx), '';
  DELETE FROM public.workspaces WHERE id = '00000000-0000-4000-8000-0000000000f2';
  INSERT INTO t_results (name, ok, detail) SELECT 'deleting a workspace deletes its groups', NOT EXISTS (SELECT 1 FROM public.account_groups WHERE id = gx), '';

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(translate(detail, '[]{}', '()()'), 90)) ORDER BY ok, n) FROM t_results);
END $$;
