-- Access, period and send-once tests for 20261222130000_report_templates_and_schedule.sql.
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
CREATE FUNCTION pg_temp.expect(p_name text, p_uid text, p_expect text, p_sql text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.run(p_name, CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END,
    CASE WHEN p_uid = '' THEN '{"role":"anon"}' ELSE json_build_object('sub', pg_temp.ids('#' || p_uid), 'role', 'authenticated')::text END,
    p_expect, p_sql) $$;
CREATE FUNCTION pg_temp.server(p_name text, p_expect text, p_sql text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.run(p_name, 'service_role', '{"role":"service_role"}', p_expect, p_sql) $$;
CREATE FUNCTION pg_temp.st(p_kind text, p_accounts text) RETURNS text LANGUAGE sql AS $$
  SELECT format('{"kind":"%s","format":"tabular","period":"last_month","columns":["account","likes","engagement"],"sections":["table"],"accounts":%s,"branding":{"notes":"private note"}}', p_kind, p_accounts) $$;
CREATE FUNCTION pg_temp.tpl(p_ws text, p_user text, p_name text, p_settings text) RETURNS text LANGUAGE sql AS $$
  SELECT format('INSERT INTO report_templates (workspace_id, created_by, name, settings) VALUES (''#%s'', ''#%s'', %L, %L) RETURNING name', p_ws, p_user, p_name, p_settings) $$;
CREATE FUNCTION pg_temp.sch(p_user text, p_tpl text, p_name text, p_freq text) RETURNS text LANGUAGE sql AS $$
  SELECT format('INSERT INTO scheduled_reports (workspace_id, created_by, template_id, name, frequency, recipients, is_active)
    VALUES (''#f1'', ''#%s'', ''#%s'', %L, %L, ''{to@tpl.example}'', true) RETURNING ''ok''', p_user, p_tpl, p_name, p_freq) $$;

-- 0a owner, 1a admin, 0b manager, 2b manager without analytics, 2c scheduler with analytics, 0c scheduler without, 0d client,
-- 0e suspended manager, 0f outsider, 3b second manager with analytics and only account d3
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.ids('#' || x)::uuid, 'u' || x || '@tpl.example', now(), 'authenticated', 'authenticated'
FROM unnest(ARRAY['0a', '1a', '0b', '2b', '3b', '0c', '2c', '0d', '0e', '0f']) x;
DO $$
BEGIN
  EXECUTE pg_temp.ids($q$
    INSERT INTO public.workspaces (id, name, owner_id, timezone) VALUES ('#f1', 'Tpl WS', '#0a', 'Asia/Dhaka'), ('#f2', 'Other WS', '#0f', 'Not/AZone');
    INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
      ('#f1', '#0a', 'admin', 'active', '{}'), ('#f1', '#1a', 'admin', 'active', '{}'),
      ('#f1', '#0b', 'manager', 'active', '{analytics}'), ('#f1', '#2b', 'manager', 'active', '{}'), ('#f1', '#3b', 'manager', 'active', '{analytics}'),
      ('#f1', '#0c', 'content_creator', 'active', '{}'), ('#f1', '#2c', 'content_creator', 'active', '{analytics}'),
      ('#f1', '#0d', 'client', 'active', '{}'), ('#f1', '#0e', 'manager', 'suspended', '{analytics}');
    -- d1 and d2 assigned to the manager 0b, d3 not, d4 private of 0b, d5 private of the owner, d6 other workspace
    INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, account_display_name, external_id, access_token, is_active, connection_status) VALUES
      ('#d1', '#0a', '#f1', 'facebook', 'd1', 'Alpha', 't1', 'S', true, 'connected'), ('#d2', '#0a', '#f1', 'instagram', 'd2', 'Beta', 't2', 'S', true, 'connected'),
      ('#d3', '#0a', '#f1', 'facebook', 'd3', 'Gamma', 't3', 'S', true, 'connected'), ('#d4', '#0b', NULL, 'facebook', 'd4', 'Delta', 't4', 'S', true, 'connected'),
      ('#d5', '#0a', NULL, 'facebook', 'd5', 'Echo', 't5', 'S', true, 'connected'), ('#d6', '#0f', '#f2', 'facebook', 'd6', 'Fox', 't6', 'S', true, 'connected');
    INSERT INTO public.account_groups (id, workspace_id, name, created_by) VALUES ('#91', '#f1', 'G one', '#0a');
    INSERT INTO public.account_group_members (group_id, account_id, added_by) VALUES ('#91', '#d2', '#0a'), ('#91', '#d3', '#0a');
    INSERT INTO public.member_account_access (workspace_id, user_id, account_id) VALUES
      ('#f1', '#0b', '#d1'), ('#f1', '#0b', '#d2'), ('#f1', '#3b', '#d3'), ('#f1', '#2c', '#d1');
    -- November in Dhaka is 31 Oct 18:00 to 30 Nov 18:00 UTC. a2 and a4 are just outside.
    INSERT INTO public.publishing_posts (id, user_id, workspace_id, social_account_id, platform, title, content, status, published_at) VALUES
      ('#a1', '#0a', '#f1', '#d1', 'facebook', '', 'first minute', 'published', '2026-10-31 18:00+00'), ('#a2', '#0a', '#f1', '#d1', 'facebook', 'early', 'x', 'published', '2026-10-31 17:59+00'),
      ('#a3', '#0c', '#f1', '#d1', 'facebook', 'last', 'x', 'published', '2026-11-30 17:59+00'), ('#a4', '#0a', '#f1', '#d1', 'facebook', 'late', 'x', 'published', '2026-11-30 18:00+00'),
      ('#a5', '#0a', '#f1', '#d2', 'instagram', 'beta', 'x', 'published', '2026-11-10 10:00+00'), ('#a6', '#0a', '#f1', '#d3', 'facebook', 'gamma', 'x', 'published', '2026-11-10 10:00+00'),
      ('#a7', '#0b', '#f1', '#d4', 'facebook', 'delta', 'x', 'published', '2026-11-10 10:00+00'), ('#a8', '#0a', '#f1', '#d5', 'facebook', 'echo', 'x', 'published', '2026-11-10 10:00+00'),
      ('#a9', '#0f', '#f2', '#d6', 'facebook', 'fox', 'x', 'published', '2026-11-10 10:00+00'), ('#aa', '#0a', '#f1', '#d1', 'facebook', 'failed', 'x', 'failed', '2026-11-10 10:00+00');
    -- Failed posts. b1 b2 b3: made in October, failed in November by the last try or the due time. b4 b5: made in November, failed in
    -- December or never due. b6: on an account the manager may not use.
    INSERT INTO public.publishing_posts (id, user_id, workspace_id, social_account_id, platform, content, status, created_at, scheduled_at, last_retry_at) VALUES
      ('#b1', '#0a', '#f1', '#d1', 'facebook', 'x', 'failed', '2026-10-05', '2026-10-06', '2026-11-03 10:00+00'),
      ('#b2', '#0a', '#f1', '#d1', 'facebook', 'x', 'failed', '2026-10-05', '2026-11-04 10:00+00', NULL),
      ('#b3', '#0a', '#f1', '#d1', 'facebook', 'x', 'failed', '2026-10-05', '2026-11-30 17:59+00', NULL),
      ('#b4', '#0a', '#f1', '#d1', 'facebook', 'x', 'failed', '2026-11-05', '2026-11-06', '2026-11-30 18:00+00'),
      ('#b5', '#0a', '#f1', '#d1', 'facebook', 'x', 'failed', '2026-11-05', NULL, NULL),
      ('#b6', '#0a', '#f1', '#d3', 'facebook', 'x', 'failed', '2026-11-05', NULL, NULL);
    INSERT INTO public.post_metrics (post_id, user_id, platform, likes, comments, shares, views) VALUES
      ('#a1', '#0a', 'facebook', 1, 1, NULL, NULL), ('#a2', '#0a', 'facebook', 1000, 0, 0, 0), ('#a4', '#0a', 'facebook', 1000, 0, 0, 0),
      ('#a5', '#0a', 'instagram', 10, 0, 0, 50), ('#a6', '#0a', 'facebook', 100, 0, 0, 0), ('#a7', '#0b', 'facebook', 7, 0, 0, 0),
      ('#a8', '#0a', 'facebook', 5000, 0, 0, 0), ('#a9', '#0f', 'facebook', 9000, 0, 0, 0);
    INSERT INTO public.account_metrics_daily (account_id, day, followers) VALUES
      ('#d1', '2026-10-31', 5), ('#d1', '2026-11-02', 100), ('#d1', '2026-11-29', 90), ('#d1', '2026-12-01', 900);
    INSERT INTO public.report_templates (id, workspace_id, created_by, name, settings) VALUES
      ('#e6', '#f2', '#0f', 'Foreign', '{"kind":"post","format":"tabular","period":"last_month","columns":[],"sections":[],"accounts":{"mode":"all","platforms":[],"groupIds":[],"accountIds":[]}}');
  $q$);
END $$;

DO $$
DECLARE
  every text := '{"mode":"all","platforms":[],"groupIds":[],"accountIds":[]}';
  who text[]; t text; j jsonb; k jsonb; v uuid; run timestamptz := '2026-12-01 02:00+00';
  totals text := 'SELECT concat_ws('' '', f->>''accounts'', f->>''posts'', f#>>''{totals,likes,0}'', f#>>''{totals,likes,1}'') FROM scheduled_report_figures(''%s'', ''2026-12-01 02:00+00'') f';
BEGIN
  -- ==================== Templates: who reads, makes, changes, deletes ====================
  PERFORM pg_temp.expect('manager with analytics makes one', '0b', 'M', pg_temp.tpl('f1', '0b', ' M ', pg_temp.st('post', every)));
  PERFORM pg_temp.expect('scheduler with analytics makes one', '2c', 'S', pg_temp.tpl('f1', '2c', 'S', pg_temp.st('post', every)));
  FOREACH t IN ARRAY ARRAY['2b', '0c', '0d', '0e', '0f'] LOOP
    PERFORM pg_temp.expect('no template by ' || t, t, 'rls', pg_temp.tpl('f1', t, 'X', pg_temp.st('post', every)));
  END LOOP;
  PERFORM pg_temp.expect('not in the name of somebody else', '0b', 'rls', pg_temp.tpl('f1', '0a', 'X', pg_temp.st('post', every)));
  PERFORM pg_temp.expect('not in another workspace', '0b', 'rls', pg_temp.tpl('f2', '0b', 'X', pg_temp.st('post', every)));
  PERFORM pg_temp.expect('anon has no access', '', 'no privilege', 'SELECT count(*) FROM report_templates');
  FOREACH who SLICE 1 IN ARRAY ARRAY[['0a', '2'], ['1a', '2'], ['0b', '2'], ['2c', '2'], ['2b', '0'], ['0c', '0'], ['0d', '0'], ['0e', '0'], ['0f', '1']] LOOP
    PERFORM pg_temp.expect('templates seen by ' || who[1], who[1], who[2], 'SELECT count(*) FROM report_templates');
  END LOOP;
  FOREACH who SLICE 1 IN ARRAY ARRAY[['2c', '0'], ['3b', '0'], ['2b', '0'], ['0f', '0'], ['0b', '1'], ['1a', '1'], ['0a', '1']] LOOP
    PERFORM pg_temp.expect('rename by ' || who[1], who[1], who[2], 'WITH u AS (UPDATE report_templates SET name = ''M2'' WHERE name IN (''M'', ''M2'') RETURNING 1) SELECT count(*) FROM u');
  END LOOP;
  PERFORM pg_temp.expect('other members do not delete it', '2c', '0', 'WITH u AS (DELETE FROM report_templates WHERE name = ''M2'' RETURNING 1) SELECT count(*) FROM u');
  PERFORM pg_temp.expect('an admin deletes it', '1a', '1', 'WITH u AS (DELETE FROM report_templates WHERE name = ''M2'' RETURNING 1) SELECT count(*) FROM u');
  PERFORM pg_temp.expect('the maker cannot move it', '2c', 'no privilege', 'UPDATE report_templates SET workspace_id = ''#f2'' RETURNING 1');
  FOREACH t IN ARRAY ARRAY['[]', '{}', '{"kind":"post"}', pg_temp.st('other', every), pg_temp.st('post', '{"mode":"all"}'),
    pg_temp.st('post', '{"mode":"accounts","platforms":[],"groupIds":[],"accountIds":["x"]}'), pg_temp.st('post', '{"mode":"groups","platforms":[],"groupIds":[7],"accountIds":[]}'),
    replace(pg_temp.st('post', every), '"likes"', '"token"')] LOOP
    PERFORM pg_temp.expect('settings refused: ' || left(t, 40), '0b', 'The template settings are not valid', pg_temp.tpl('f1', '0b', 'X', t));
  END LOOP;
  PERFORM pg_temp.expect('empty name refused', '0b', 'Enter a template name of at most 100 characters', pg_temp.tpl('f1', '0b', ' ', pg_temp.st('post', every)));

  -- ==================== Saved reports ====================
  -- c1 owner, c2 manager 0b, c3 scheduler 2c, c4 manager without analytics, c5 suspended, c6 other workspace, c7 without a maker. 3a: platform admin
  EXECUTE pg_temp.ids($q$
    INSERT INTO auth.users (id, email, email_confirmed_at, aud, role) VALUES ('#3a', 'u3a@tpl.example', now(), 'authenticated', 'authenticated');
    UPDATE users_profile SET is_admin = true WHERE id = '#3a';
    INSERT INTO reports (id, workspace_id, created_by, name) VALUES ('#c1', '#f1', '#0a', 'c1'), ('#c2', '#f1', '#0b', 'c2'), ('#c3', '#f1', '#2c', 'c3'),
      ('#c4', '#f1', '#2b', 'c4'), ('#c5', '#f1', '#0e', 'c5'), ('#c6', '#f2', '#0f', 'c6'), ('#c7', '#f1', NULL, 'c7');
  $q$);
  FOREACH who SLICE 1 IN ARRAY ARRAY[['0a', 'c1 c2 c3 c4 c5 c7'], ['1a', 'c1 c2 c3 c4 c5 c7'], ['0b', 'c2'], ['2c', 'c3'], ['3b', NULL], ['2b', NULL],
    ['0c', NULL], ['0d', NULL], ['0e', NULL], ['0f', 'c6'], ['3a', 'c1 c2 c3 c4 c5 c6 c7']] LOOP
    PERFORM pg_temp.expect('reports read by ' || who[1], who[1], who[2],
      'SELECT string_agg(name, '' '' ORDER BY name) FROM reports WHERE id::text LIKE ''00000000-0000-4000-8000-0000000000c_''');
    IF who[1] <> '3a' THEN
      PERFORM pg_temp.expect('reports changed by ' || who[1], who[1], who[2],
        'WITH u AS (UPDATE reports SET status = ''ready'' WHERE id::text LIKE ''00000000-0000-4000-8000-0000000000c_'' RETURNING name) SELECT string_agg(name, '' '' ORDER BY name) FROM u');
    END IF;
  END LOOP;
  PERFORM pg_temp.expect('platform admin only reads', '3a', '0 0', 'WITH u AS (UPDATE reports SET name = ''x'' WHERE id = ''#c1'' RETURNING 1), d AS (DELETE FROM reports WHERE id = ''#c2'' RETURNING 1)
    SELECT (SELECT count(*) FROM u) || '' '' || (SELECT count(*) FROM d)');
  PERFORM pg_temp.expect('anon reads no report', '', 'no privilege', 'SELECT count(*) FROM reports');
  FOREACH who SLICE 1 IN ARRAY ARRAY[['0a', 'f1', '0a', 'new'], ['0b', 'f1', '0b', 'new'], ['2c', 'f1', '2c', 'new'], ['2b', 'f1', '2b', 'rls'], ['0c', 'f1', '0c', 'rls'], ['0d', 'f1', '0d', 'rls'],
    ['0e', 'f1', '0e', 'rls'], ['0f', 'f1', '0f', 'rls'], ['0b', 'f2', '0b', 'rls'], ['0b', 'f1', '0a', 'rls'], ['1a', 'f1', '0a', 'rls']] LOOP
    PERFORM pg_temp.expect('report saved by ' || who[1] || ' in ' || who[2] || ' as ' || who[3], who[1], who[4],
      format('INSERT INTO reports (workspace_id, created_by, name) VALUES (''#%s'', ''#%s'', ''new'') RETURNING name', who[2], who[3]));
  END LOOP;
  PERFORM pg_temp.expect('a report without a maker is refused', '0a', 'rls', 'INSERT INTO reports (workspace_id, name) VALUES (''#f1'', ''new'') RETURNING name');
  PERFORM pg_temp.expect('the maker of a report stays', '0a', 'no privilege', 'UPDATE reports SET created_by = ''#0a'' WHERE id = ''#c2'' RETURNING 1');
  PERFORM pg_temp.expect('the workspace of a report stays', '0a', 'no privilege', 'UPDATE reports SET workspace_id = ''#f2'' WHERE id = ''#c1'' RETURNING 1');
  FOREACH who SLICE 1 IN ARRAY ARRAY[['0b', 'c1', '0'], ['3b', 'c2', '0'], ['2b', 'c4', '0'], ['0e', 'c5', '0'], ['0f', 'c1', '0'], ['0a', 'c6', '0'], ['0b', 'c2', '1'], ['2c', 'c3', '1'], ['1a', 'c4', '1'], ['0a', 'c7', '1']] LOOP
    PERFORM pg_temp.expect('report ' || who[2] || ' deleted by ' || who[1], who[1], who[3], format('WITH u AS (DELETE FROM reports WHERE id = ''#%s'' RETURNING 1) SELECT count(*) FROM u', who[2]));
  END LOOP;

  EXECUTE pg_temp.ids(format($q$INSERT INTO report_templates (id, workspace_id, created_by, name, settings) VALUES
    ('#e1', '#f1', '#2c', 'All posts', %L), ('#e2', '#f1', '#0b', 'Profiles', %L), ('#e3', '#f1', '#0b', 'Group', %L), ('#e4', '#f1', '#0b', 'Not mine', %L), ('#e5', '#f1', '#0b', 'Instagram', %L)$q$,
    pg_temp.st('post', every), pg_temp.st('profile', every), pg_temp.st('post', '{"mode":"groups","platforms":[],"groupIds":["#91"],"accountIds":[]}'),
    pg_temp.st('post', '{"mode":"accounts","platforms":[],"groupIds":[],"accountIds":["#d3","#d5","#d6"]}'),
    pg_temp.st('post', '{"mode":"platform","platforms":["instagram"],"groupIds":[],"accountIds":[]}')));

  -- ==================== Schedules ====================
  PERFORM pg_temp.expect('scheduler cannot send mail', '2c', 'rls', pg_temp.sch('2c', 'e1', 'x', 'monthly'));
  PERFORM pg_temp.expect('manager without analytics', '2b', 'This template is not available', pg_temp.sch('2b', 'e1', 'x', 'monthly'));
  PERFORM pg_temp.expect('template of another workspace', '0b', 'This template is not available', pg_temp.sch('0b', 'e6', 'x', 'monthly'));
  PERFORM pg_temp.expect('daily has no closed period', '0b', 'A performance report is sent every week, month, quarter or year', pg_temp.sch('0b', 'e1', 'x', 'daily'));
  PERFORM pg_temp.expect('only accounts of others', '0b', 'This report has no account that you and its maker can both see', pg_temp.sch('0b', 'e4', 'x', 'monthly'));
  PERFORM pg_temp.expect('settings cannot be written directly', '0b', 'no privilege',
    'INSERT INTO scheduled_reports (workspace_id, created_by, name, frequency, recipients, is_active, report_config) VALUES (''#f1'', ''#0b'', ''x'', ''weekly'', ''{a@tpl.example}'', true, ''{"kind":"post"}'')');
  PERFORM pg_temp.expect('manager schedules posts', '0b', 'ok', pg_temp.sch('0b', 'e1', 'posts', 'monthly'));
  PERFORM pg_temp.expect('manager schedules profiles', '0b', 'ok', pg_temp.sch('0b', 'e2', 'profiles', 'monthly'));
  PERFORM pg_temp.expect('manager schedules a group', '0b', 'ok', pg_temp.sch('0b', 'e3', 'group', 'weekly'));
  PERFORM pg_temp.expect('manager schedules a platform', '0b', 'ok', pg_temp.sch('0b', 'e5', 'platform', 'yearly'));
  PERFORM pg_temp.server('first run is 08:00 local on day 1, in the future', 'true',
    'SELECT (extract(day FROM next_run_at AT TIME ZONE ''Asia/Dhaka'') = 1 AND extract(hour FROM next_run_at AT TIME ZONE ''Asia/Dhaka'') = 8 AND next_run_at > now())::text FROM scheduled_reports WHERE name = ''posts''');
  PERFORM pg_temp.server('the copy has no branding text', 'false', 'SELECT (report_config ? ''branding'')::text FROM scheduled_reports WHERE name = ''posts''');

  -- ==================== Periods ====================
  FOREACH who SLICE 1 IN ARRAY ARRAY[
    ['weekly', '2026-12-21 02:00+00', '2026-12-14 2026-12-20'], ['weekly', '2027-01-03 12:00+00', '2026-12-21 2026-12-27'],
    ['monthly', '2027-01-01 02:00+00', '2026-12-01 2026-12-31'], ['monthly', '2028-03-01 02:00+00', '2028-02-01 2028-02-29'],
    ['monthly', '2026-11-30 18:00+00', '2026-11-01 2026-11-30'], ['monthly', '2026-11-30 17:59+00', '2026-10-01 2026-10-31'],
    ['quarterly', '2027-01-01 02:00+00', '2026-10-01 2026-12-31'], ['yearly', '2027-01-01 02:00+00', '2026-01-01 2026-12-31'], ['daily', '2027-01-01 02:00+00', NULL]] LOOP
    PERFORM pg_temp.server('period ' || who[1] || ' ' || who[2], who[3],
      format('SELECT start_day || '' '' || end_day FROM report_closed_period(%L, ''Asia/Dhaka'', %L)', who[1], who[2]));
  END LOOP;
  PERFORM pg_temp.server('summer time: the hour stays 08:00', '08:00 08:00',
    'SELECT to_char(report_next_run(''monthly'', ''America/New_York'', ''2026-02-10'') AT TIME ZONE ''America/New_York'', ''HH24:MI'') || '' '' || to_char(report_next_run(''monthly'', ''America/New_York'', ''2026-03-10'') AT TIME ZONE ''America/New_York'', ''HH24:MI'')');
  PERFORM pg_temp.server('a wrong time zone becomes UTC', 'UTC', 'SELECT report_timezone(''#f2'')');

  -- ==================== Figures: rights of the maker ====================
  UPDATE scheduled_reports SET next_run_at = now() + interval '9 days' WHERE workspace_id = pg_temp.ids('#f1')::uuid;
  SELECT id INTO v FROM scheduled_reports WHERE name = 'posts' AND workspace_id = pg_temp.ids('#f1')::uuid;
  PERFORM pg_temp.expect('users cannot read the figures', '0a', 'no privilege', format('SELECT scheduled_report_figures(%L, now())', v));
  -- a1 a3 on d1, a5 on d2, a7 on the own private d4. Not d3, not the private d5 of the owner, not d6.
  PERFORM pg_temp.server('posts: own accounts and the month only', '3 4 18 3', format(totals, v));
  j := public.scheduled_report_figures(v, run);
  INSERT INTO t_results (name, ok, detail) SELECT 'posts: rows are sorted, unknown stays empty', j#>>'{rows,0,account}' = 'Beta' AND j#>>'{rows,2,text}' = 'first minute'
    AND j#>>'{rows,2,shares}' IS NULL AND j#>>'{rows,3,engagement}' IS NULL AND jsonb_array_length(j->'rows') = 4 AND j->>'start_day' = '2026-11-01' AND j->>'end_day' = '2026-11-30', j::text;
  SELECT public.scheduled_report_figures(id, run) INTO j FROM scheduled_reports WHERE name = 'profiles';
  INSERT INTO t_results (name, ok, detail) SELECT 'profiles: followers inside the period', (SELECT concat_ws(' ', x->>'followersStart', x->>'followersEnd', x->>'change', x->>'posts', x->>'engagementPerPost')
    FROM jsonb_array_elements(j->'rows') x WHERE x->>'account' = 'Alpha') = '100 90 -10 2 2.0', j::text;
  PERFORM pg_temp.server('group: only the member the maker may use', '1', 'SELECT scheduled_report_figures(id, ''2026-11-16 02:00+00'')->>''accounts'' FROM scheduled_reports WHERE name = ''group''');
  PERFORM pg_temp.server('platform: one account', '1', 'SELECT scheduled_report_figures(id, now())->>''accounts'' FROM scheduled_reports WHERE name = ''platform''');

  -- b1 b2 b3 b5 failed in November. The plain counts have b6 too. The post aa was made today, so it failed today.
  PERFORM pg_temp.server('performance: failed posts on the day they failed', '4', format('SELECT scheduled_report_figures(%L, ''2026-12-01 02:00+00'')->>''failed''', v));
  PERFORM pg_temp.server('post counts: failed posts on the day they failed', '5 5',
    'SELECT concat_ws('' '', f#>>''{by_status,failed}'', (SELECT x->>''failed'' FROM jsonb_array_elements(f->''by_platform'') x WHERE x->>''platform'' = ''facebook''))
     FROM workspace_report_figures(''#f1'', ''2026-10-31 18:00+00'', ''2026-11-30 18:00+00'') f');
  PERFORM pg_temp.server('post counts: a day with one late failure', '1', 'SELECT workspace_report_figures(''#f1'', ''2026-11-03'', ''2026-11-04'')#>>''{by_status,failed}''');

  -- Another manager changes the recipients: nobody gets accounts that this manager may not see.
  PERFORM pg_temp.expect('a manager with no account in common is refused', '3b', 'This report has no account that you and its maker can both see',
    'UPDATE scheduled_reports SET recipients = ''{evil@tpl.example}'' WHERE name = ''posts'' RETURNING 1');
  UPDATE member_account_access SET account_id = pg_temp.ids('#d1')::uuid WHERE user_id = pg_temp.ids('#3b')::uuid;
  PERFORM pg_temp.expect('with one in common the change is allowed', '3b', '1', 'UPDATE scheduled_reports SET recipients = ''{two@tpl.example}'' WHERE name = ''posts'' RETURNING 1');
  PERFORM pg_temp.server('and only that account is left', '1 2 1 1', format(totals, v));
  PERFORM pg_temp.expect('the maker takes it back', '0b', '1', 'UPDATE scheduled_reports SET recipients = ''{to@tpl.example,b@tpl.example}'' WHERE name = ''posts'' RETURNING 1');

  -- The template goes, the schedule keeps its approved settings and approver.
  PERFORM pg_temp.expect('maker of the template deletes it', '2c', '1', 'WITH u AS (DELETE FROM report_templates WHERE id = ''#e1'' RETURNING 1) SELECT count(*) FROM u');
  PERFORM pg_temp.server('schedule keeps settings and approver', 'true', format('SELECT (template_id IS NULL AND report_config->>''kind'' = ''post'' AND approved_by = ''#0b'' AND is_active)::text FROM scheduled_reports WHERE id = %L', v));

  DELETE FROM member_account_access WHERE user_id = pg_temp.ids('#0b')::uuid AND account_id = pg_temp.ids('#d2')::uuid;
  PERFORM pg_temp.server('an account no longer assigned is left out', '2 3 8 2', format(totals, v));

  -- ==================== Sending ====================
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  UPDATE scheduled_reports SET next_run_at = run WHERE id = v;
  j := public.claim_due_report();
  INSERT INTO t_results (name, ok, detail) SELECT 'due report carries the figures of November', j->>'id' = v::text AND j#>>'{performance,end_day}' = '2026-11-30'
    AND NOT j ? 'figures' AND NOT j::text ~ 'Beta|Gamma|Echo|Fox', j::text;
  INSERT INTO t_results (name, ok, detail) SELECT 'claimed once', public.claim_due_report() IS NULL, '';
  k := public.claim_report_email(v, run, 'to@tpl.example');
  INSERT INTO t_results (name, ok, detail) SELECT 'address claimed', k->>'state' = 'claimed', k::text;
  UPDATE scheduled_reports SET run_claimed_at = now() - interval '16 minutes' WHERE id = v;
  k := public.claim_due_report();
  INSERT INTO t_results (name, ok, detail) SELECT 'after a crash the same period comes back', k->'performance' = j->'performance' AND k->>'run_at' = j->>'run_at', k::text;
  INSERT INTO t_results (name, ok, detail) SELECT 'and the first address is not claimed again', public.claim_report_email(v, run, 'to@tpl.example')->>'state' = 'duplicate', '';
  UPDATE workspace_members SET permissions = '{}' WHERE user_id = pg_temp.ids('#0b')::uuid;
  INSERT INTO t_results (name, ok, detail) SELECT 'right lost during the run: no more emails', public.claim_report_email(v, run, 'b@tpl.example')->>'state' = 'invalid', '';
  PERFORM public.finish_report_run(v, run);
  INSERT INTO t_results (name, ok, detail) SELECT 'next run is the start of the next month', next_run_at > now() AND next_run_at <= now() + interval '32 days'
    AND to_char(next_run_at AT TIME ZONE 'Asia/Dhaka', 'DD HH24') = '01 08', next_run_at::text FROM scheduled_reports WHERE id = v;

  -- ==================== A new time zone ====================
  UPDATE workspace_members SET permissions = '{analytics}' WHERE user_id = pg_temp.ids('#0b')::uuid;
  UPDATE scheduled_reports SET is_active = false WHERE workspace_id = pg_temp.ids('#f1')::uuid;
  SELECT id INTO v FROM scheduled_reports WHERE name = 'group';
  UPDATE member_account_access SET account_id = pg_temp.ids('#d2')::uuid WHERE user_id = pg_temp.ids('#0b')::uuid;
  UPDATE scheduled_reports SET is_active = true, next_run_at = '2027-03-01 02:00+00', run_claimed_at = NULL, last_period_end = '2027-02-21' WHERE id = v;
  FOREACH who SLICE 1 IN ARRAY ARRAY[['America/New_York', '2027-03-01 13:00'], ['Pacific/Auckland', '2027-02-28 19:00'], ['No/Zone', '2027-03-01 08:00'], ['Asia/Dhaka', '2027-03-01 02:00']] LOOP
    PERFORM pg_temp.expect('an admin sets ' || who[1], '1a', '1', format('WITH u AS (UPDATE workspaces SET timezone = %L WHERE id = ''#f1'' RETURNING 1) SELECT count(*) FROM u', who[1]));
    INSERT INTO t_results (name, ok, detail) SELECT 'run moves, same period, same approver: ' || who[1], to_char(s.next_run_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') = who[2]
      AND s.approved_by = pg_temp.ids('#0b')::uuid AND d.end_day = '2027-02-28', s.next_run_at || ' ' || d.end_day
    FROM scheduled_reports s, public.report_closed_period(s.frequency, public.report_timezone(s.workspace_id), s.next_run_at) d WHERE s.id = v;
  END LOOP;
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  -- Monday 30 Nov 08:00 in Dhaka is Sunday in New York. The zone changes while the mails go out, and the run dies.
  UPDATE scheduled_reports SET next_run_at = '2026-11-30 02:00+00', last_period_end = '2026-11-22', recipients = '{w1@tpl.example,w2@tpl.example}' WHERE id = v;
  j := public.claim_due_report();
  k := public.claim_report_email(v, '2026-11-30 02:00+00', 'w1@tpl.example');
  PERFORM public.finish_email_send((k->>'id')::uuid, 'sent', 'p1');
  UPDATE workspaces SET timezone = 'America/New_York' WHERE id = pg_temp.ids('#f1')::uuid;
  INSERT INTO t_results (name, ok, detail) SELECT 'a run being sent is not moved', next_run_at = '2026-11-30 02:00+00', next_run_at::text FROM scheduled_reports WHERE id = v;
  UPDATE scheduled_reports SET run_claimed_at = now() - interval '16 minutes' WHERE id = v;
  k := public.claim_due_report();
  INSERT INTO t_results (name, ok, detail) SELECT 'the retry keeps the period', j#>>'{performance,end_day}' = '2026-11-29' AND k#>>'{performance,end_day}' = '2026-11-29'
    AND (k->>'run_at')::timestamptz = '2026-11-30 13:00+00', k::text;
  INSERT INTO t_results (name, ok, detail) SELECT 'the first address does not get the period again', public.claim_report_email(v, '2026-11-30 13:00+00', 'w1@tpl.example')->>'state' = 'duplicate', '';
  INSERT INTO t_results (name, ok, detail) SELECT 'the second address still gets it', public.claim_report_email(v, '2026-11-30 13:00+00', 'w2@tpl.example')->>'state' = 'claimed', '';
  PERFORM public.finish_report_run(v, '2026-11-30 13:00+00');
  INSERT INTO t_results (name, ok, detail) SELECT 'then the next Monday, 08:00 in New York', next_run_at > now() AND last_sent_at IS NOT NULL
    AND to_char(next_run_at AT TIME ZONE 'America/New_York', 'ID HH24') = '1 08', next_run_at::text FROM scheduled_reports WHERE id = v;
  -- The same period at another run time: nobody gets it twice.
  UPDATE scheduled_reports SET next_run_at = '2026-12-01 13:00+00' WHERE id = v;
  k := public.claim_due_report();
  INSERT INTO t_results (name, ok, detail) SELECT 'one period is mailed once per address', k#>>'{performance,end_day}' = '2026-11-29'
    AND public.claim_report_email(v, '2026-12-01 13:00+00', 'w1@tpl.example')->>'state' = 'duplicate'
    AND public.claim_report_email(v, '2026-12-01 13:00+00', 'w2@tpl.example')->>'state' = 'duplicate', k::text;
  -- An error while moving the runs does not stop the change.
  UPDATE scheduled_reports SET next_run_at = '2027-05-31 12:00+00', run_claimed_at = NULL, frequency = 'yearly' WHERE id = v;
  ALTER TABLE scheduled_reports ADD CONSTRAINT t_block CHECK (next_run_at = '2027-05-31 12:00+00') NOT VALID;
  UPDATE workspaces SET timezone = 'Asia/Dhaka' WHERE id = pg_temp.ids('#f1')::uuid;
  INSERT INTO t_results (name, ok, detail) SELECT 'the zone is saved even when the runs cannot be moved', w.timezone = 'Asia/Dhaka' AND s.next_run_at = '2027-05-31 12:00+00', ''
    FROM workspaces w, scheduled_reports s WHERE w.id = pg_temp.ids('#f1')::uuid AND s.id = v;
  ALTER TABLE scheduled_reports DROP CONSTRAINT t_block;
  UPDATE scheduled_reports SET is_active = false WHERE id = v;
  SELECT id INTO v FROM scheduled_reports WHERE name = 'posts';

  -- Every way to lose the right pauses the schedule, and nothing is claimed.
  FOREACH who SLICE 1 IN ARRAY ARRAY[
    ['no analytics option', 'UPDATE workspace_members SET permissions = ''{}'' WHERE user_id = ''#0b'''],
    ['suspended', 'UPDATE workspace_members SET permissions = ''{analytics}'', status = ''suspended'' WHERE user_id = ''#0b'''],
    ['maker suspended, the owner approved', 'UPDATE scheduled_reports SET approved_by = ''#0a'' WHERE name = ''posts'''],
    ['removed', 'DELETE FROM workspace_members WHERE user_id = ''#0b''']] LOOP
    EXECUTE pg_temp.ids(who[2]);
    UPDATE scheduled_reports SET next_run_at = run, run_claimed_at = NULL, is_active = true WHERE id = v;
    INSERT INTO t_results (name, ok, detail) SELECT 'nothing is sent: ' || who[1], public.claim_due_report() IS NULL, '';
    INSERT INTO t_results (name, ok, detail) SELECT 'and paused: ' || who[1], NOT is_active, '' FROM scheduled_reports WHERE id = v;
  END LOOP;

  -- A schedule without a template works as before.
  PERFORM pg_temp.expect('plain schedule, by a manager without analytics', '2b', 'true',
    'INSERT INTO scheduled_reports (workspace_id, created_by, name, frequency, recipients, next_run_at, is_active) VALUES (''#f1'', ''#2b'', ''plain'', ''daily'', ''{p@tpl.example}'', now() + interval ''1 day'', true) RETURNING (next_run_at = now() + interval ''1 day'')::text');
  UPDATE scheduled_reports SET next_run_at = '2026-11-11 00:00+00' WHERE name = 'plain';
  j := public.claim_due_report();
  INSERT INTO t_results (name, ok, detail) SELECT 'plain schedule has post counts', j->>'name' = 'plain' AND (j#>>'{figures,total}')::int > 0 AND NOT j ? 'performance', j::text;

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', CASE WHEN ok THEN '' ELSE left(detail, 300) END) ORDER BY ok, n) FROM t_results);
END $$;
