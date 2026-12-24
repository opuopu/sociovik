-- Access tests for 20261224120000_workspace_calendar.sql (posts of the workspace on the calendar and the status lists).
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
-- 0a owner, 1a admin, 3a manager (account d1), 4a manager without accounts, 0c content scheduler (d1), 0d client (d1),
-- 1d client with approve_posts (d1), 2d client without accounts, 0e suspended manager (d1), 0f outsider with an own workspace
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.ids('#' || x)::uuid, 'u' || x || '@calendar.example', now(), 'authenticated', 'authenticated'
FROM unnest(ARRAY['0a', '1a', '3a', '4a', '0c', '0d', '1d', '2d', '0e', '0f']) x;
DO $$
BEGIN
  EXECUTE pg_temp.ids($q$
    INSERT INTO public.workspaces (id, name, owner_id, timezone) VALUES ('#f1', 'Calendar WS', '#0a', 'UTC'), ('#f2', 'Other WS', '#0f', 'UTC');
    INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
      ('#f1', '#0a', 'admin', 'active', '{}'), ('#f1', '#1a', 'admin', 'active', '{}'), ('#f1', '#3a', 'manager', 'active', '{}'),
      ('#f1', '#4a', 'manager', 'active', '{}'), ('#f1', '#0c', 'content_creator', 'active', '{}'), ('#f1', '#0d', 'client', 'active', '{}'),
      ('#f1', '#1d', 'client', 'active', '{approve_posts}'), ('#f1', '#2d', 'client', 'active', '{}'), ('#f1', '#0e', 'manager', 'suspended', '{}');
    INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, account_display_name, external_id, access_token, is_active, connection_status) VALUES
      ('#d1', '#0a', '#f1', 'facebook', 'd1', 'Alpha', 'c1', 'S', true, 'connected'),
      ('#d2', '#0a', '#f1', 'instagram', 'd2', 'Beta', 'c2', 'S', true, 'connected'),
      ('#d9', '#0f', '#f2', 'facebook', 'd9', 'Elsewhere', 'c9', 'S', true, 'connected');
    INSERT INTO public.member_account_access (workspace_id, user_id, account_id, added_by) VALUES
      ('#f1', '#3a', '#d1', '#0a'), ('#f1', '#0c', '#d1', '#0a'), ('#f1', '#0d', '#d1', '#0a'), ('#f1', '#1d', '#d1', '#0a'), ('#f1', '#0e', '#d1', '#0a');
    INSERT INTO public.publishing_posts (id, user_id, workspace_id, social_account_id, platform, content, status, approval_status, scheduled_at, published_at) VALUES
      ('#b1', '#0c', '#f1', '#d1', 'facebook', 'scheduled one', 'scheduled', 'approved', '2030-01-10 10:00+00', NULL),
      ('#b2', '#0c', '#f1', '#d1', 'facebook', 'plain draft', 'draft', 'none', '2030-01-11 10:00+00', NULL),
      ('#b3', '#0c', '#f1', '#d1', 'facebook', 'waiting draft', 'draft', 'pending', '2030-01-12 10:00+00', NULL),
      ('#b4', '#0a', '#f1', '#d2', 'instagram', 'owner post', 'scheduled', 'none', '2030-01-13 10:00+00', NULL),
      ('#b5', '#0c', '#f1', '#d1', 'facebook', 'went out', 'published', 'approved', '2030-01-05 10:00+00', '2030-01-05 10:01+00'),
      ('#b6', '#0c', '#f1', '#d1', 'facebook', 'did not go out', 'failed', 'approved', '2030-01-06 10:00+00', NULL),
      ('#b7', '#0c', '#f1', '#d1', 'facebook', 'taken back', 'cancelled', 'none', '2030-01-07 10:00+00', NULL),
      ('#b8', '#0c', '#f1', '#d1', 'facebook', 'next month', 'scheduled', 'approved', '2030-02-10 10:00+00', NULL),
      ('#b9', '#0f', '#f2', '#d9', 'facebook', 'other workspace', 'scheduled', 'none', '2030-01-10 10:00+00', NULL);
  $q$);
END $$;

DO $$
DECLARE
  jan text := $s$SELECT jsonb_array_length(public.list_calendar_posts('#f1', '2030-01-01', '2030-02-01', NULL, 'scheduled', 500, 0))::text$s$;
  ids text := $s$SELECT string_agg(right(x->>'id', 2), ' ') FROM jsonb_array_elements(public.list_calendar_posts('#f1', %s, 'scheduled', 500, 0)) WITH ORDINALITY t(x, o)$s$;
  c text[];
BEGIN
  -- Who sees what in January
  FOREACH c SLICE 1 IN ARRAY ARRAY[
    ['author: all own posts', '0c', '6'], ['owner: every account, no plain drafts of others', '0a', '5'], ['admin', '1a', '5'],
    ['manager on the account: also the waiting draft', '3a', '4'], ['manager without the account', '4a', '0'],
    ['client on the account: no drafts', '0d', '3'], ['client who approves: also the waiting draft', '1d', '4'],
    ['client without the account', '2d', '0'], ['suspended member', '0e', 'Not allowed'], ['outsider', '0f', 'Not allowed'],
    ['anon', '', 'no privilege']] LOOP
    PERFORM pg_temp.expect('january: ' || c[1], c[2], c[3], jan);
  END LOOP;
  PERFORM pg_temp.expect('manager: which posts, in time order', '3a', 'b5 b6 b1 b3', format(ids, $s$'2030-01-01', '2030-02-01', NULL$s$));
  PERFORM pg_temp.expect('client: which posts', '0d', 'b5 b6 b1', format(ids, $s$'2030-01-01', '2030-02-01', NULL$s$));
  PERFORM pg_temp.expect('owner: which posts', '0a', 'b5 b6 b1 b3 b4', format(ids, $s$'2030-01-01', '2030-02-01', NULL$s$));
  PERFORM pg_temp.expect('outsider reads the own workspace', '0f', '1',
    $s$SELECT jsonb_array_length(public.list_calendar_posts('#f2', NULL, NULL, NULL, 'scheduled', 500, 0))::text$s$);
  PERFORM pg_temp.expect('member of f1 cannot read f2', '1a', 'Not allowed',
    $s$SELECT public.list_calendar_posts('#f2', NULL, NULL, NULL, 'scheduled', 500, 0)::text$s$);
  PERFORM pg_temp.expect('no workspace', '1a', 'Not allowed',
    $s$SELECT public.list_calendar_posts(NULL, NULL, NULL, NULL, 'scheduled', 500, 0)::text$s$);

  -- Status lists
  PERFORM pg_temp.expect('scheduled tab, manager', '3a', 'b1 b8', format(ids, $s$NULL, NULL, '{scheduled}'$s$));
  PERFORM pg_temp.expect('published tab, client', '0d', 'b5', format(ids, $s$NULL, NULL, '{published}'$s$));
  PERFORM pg_temp.expect('failed tab, admin', '1a', 'b6', format(ids, $s$NULL, NULL, '{failed}'$s$));
  PERFORM pg_temp.expect('scheduled tab, manager without the account', '4a', NULL, format(ids, $s$NULL, NULL, '{scheduled}'$s$));
  PERFORM pg_temp.expect('cancelled is only for the author', '1a', NULL, format(ids, $s$NULL, NULL, '{cancelled}'$s$));
  PERFORM pg_temp.expect('cancelled, author', '0c', 'b7', format(ids, $s$NULL, NULL, '{cancelled}'$s$));

  -- Order and pages
  PERFORM pg_temp.expect('newest first', '0c', 'b5',
    $s$SELECT right(public.list_calendar_posts('#f1', NULL, NULL, '{published,failed}', 'newest', 500, 0)->0->>'id', 2)$s$);
  PERFORM pg_temp.expect('page size', '0c', '2', $s$SELECT jsonb_array_length(public.list_calendar_posts('#f1', NULL, NULL, NULL, 'scheduled', 2, 0))::text$s$);
  PERFORM pg_temp.expect('second page', '0c', 'b7',
    $s$SELECT right(public.list_calendar_posts('#f1', NULL, NULL, NULL, 'scheduled', 2, 2)->0->>'id', 2)$s$);
  PERFORM pg_temp.expect('unknown order', '0c', 'Unknown order', $s$SELECT public.list_calendar_posts('#f1', NULL, NULL, NULL, 'x', 2, 0)::text$s$);

  -- Fields: own posts whole, posts of others only the listed fields
  PERFORM pg_temp.expect('post of a teammate: fixed fields', '3a', 'false false false facebook scheduled one Alpha',
    $s$SELECT concat_ws(' ', x->>'is_mine', (x ? 'metadata')::text, (x ? 'updated_at')::text, x->>'platform', x->>'content', x->>'account_name')
       FROM jsonb_array_elements(public.list_calendar_posts('#f1', NULL, NULL, '{scheduled}', 'scheduled', 1, 0)) x$s$);
  PERFORM pg_temp.expect('own post: whole row', '0c', 'true true',
    $s$SELECT concat_ws(' ', x->>'is_mine', (x ? 'updated_at')::text)
       FROM jsonb_array_elements(public.list_calendar_posts('#f1', NULL, NULL, '{scheduled}', 'scheduled', 1, 0)) x$s$);
  PERFORM pg_temp.expect('no token in any row', '0a', 'false',
    $s$SELECT (public.list_calendar_posts('#f1', NULL, NULL, NULL, 'scheduled', 500, 0)::text LIKE '%access_token%')::text$s$);

  -- Reading is wider, changing is not: only the author changes a post
  PERFORM pg_temp.expect('manager reads no post of others from the table', '3a', '0', 'SELECT count(*)::text FROM publishing_posts');
  PERFORM pg_temp.expect('manager cannot move a post of a teammate', '3a', '0',
    $s$WITH x AS (UPDATE publishing_posts SET scheduled_at = '2030-01-20 10:00+00' WHERE id = '#b1' RETURNING 1) SELECT count(*)::text FROM x$s$);
  PERFORM pg_temp.expect('admin cannot cancel a post of a teammate', '1a', '0',
    $s$WITH x AS (UPDATE publishing_posts SET status = 'cancelled' WHERE id = '#b1' RETURNING 1) SELECT count(*)::text FROM x$s$);
  PERFORM pg_temp.expect('admin cannot retry a failed post of a teammate', '1a', '0',
    $s$WITH x AS (UPDATE publishing_posts SET status = 'scheduled' WHERE id = '#b6' RETURNING 1) SELECT count(*)::text FROM x$s$);
  PERFORM pg_temp.expect('owner cannot delete a post of a teammate', '0a', '0',
    $s$WITH x AS (DELETE FROM publishing_posts WHERE id = '#b1' RETURNING 1) SELECT count(*)::text FROM x$s$);
  PERFORM pg_temp.expect('client cannot change a post', '0d', '0',
    $s$WITH x AS (UPDATE publishing_posts SET content = 'x' WHERE id = '#b1' RETURNING 1) SELECT count(*)::text FROM x$s$);

  -- The manager approves without an option, as the pages assume (lib/permissions.ts memberCan)
  PERFORM pg_temp.server('manager without options can review', 'true', $s$SELECT public.can_review_post('#3a', '#f1', '#0c', '#d1')::text$s$);
  PERFORM pg_temp.server('manager without the account cannot review', 'false', $s$SELECT public.can_review_post('#4a', '#f1', '#0c', '#d1')::text$s$);
  PERFORM pg_temp.server('client without the option cannot review', 'false', $s$SELECT public.can_review_post('#0d', '#f1', '#0c', '#d1')::text$s$);
  PERFORM pg_temp.server('client with the option can review', 'true', $s$SELECT public.can_review_post('#1d', '#f1', '#0c', '#d1')::text$s$);
  PERFORM pg_temp.server('content scheduler cannot review', 'false', $s$SELECT public.can_review_post('#0c', '#f1', '#0a', '#d1')::text$s$);

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', CASE WHEN ok THEN '' ELSE left(detail, 300) END) ORDER BY ok, n) FROM t_results);
END $$;
