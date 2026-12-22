-- Access tests for 20261223150000_calendar_notes.sql. Always ends by raising an exception with the results.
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
-- 0a owner, 0c content creator, 0d client, 0f outsider
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.ids('#' || x)::uuid, 'u' || x || '@calnotes.example', now(), 'authenticated', 'authenticated'
FROM unnest(ARRAY['0a', '0c', '0d', '0f']) x;
DO $$
BEGIN
  EXECUTE pg_temp.ids($q$
    INSERT INTO public.workspaces (id, name, owner_id, timezone) VALUES ('#f1', 'Notes WS', '#0a', 'UTC'), ('#f2', 'Other WS', '#0f', 'UTC');
    INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
      ('#f1', '#0a', 'admin', 'active', '{}'), ('#f1', '#0c', 'content_creator', 'active', '{}'), ('#f1', '#0d', 'client', 'active', '{}');
    INSERT INTO public.calendar_notes (workspace_id, user_id, note_date, body) VALUES ('#f1', '#0a', '2026-12-25', 'Holiday post');
  $q$);
END $$;

DO $$
BEGIN
  PERFORM pg_temp.expect('creator adds a note', '0c', 'ok', $s$INSERT INTO calendar_notes (workspace_id, note_date, body) VALUES ('#f1', '2026-12-26', 'Sale starts') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('empty note refused', '0c', 'check', $s$INSERT INTO calendar_notes (workspace_id, note_date, body) VALUES ('#f1', '2026-12-26', '   ') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('note over 500 characters refused', '0c', 'check', $s$INSERT INTO calendar_notes (workspace_id, note_date, body) VALUES ('#f1', '2026-12-26', repeat('a', 501)) RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('cannot write as another user', '0c', 'no privilege', $s$INSERT INTO calendar_notes (workspace_id, user_id, note_date, body) VALUES ('#f1', '#0a', '2026-12-26', 'x') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('outsider cannot add a note here', '0f', 'rls', $s$INSERT INTO calendar_notes (workspace_id, note_date, body) VALUES ('#f1', '2026-12-26', 'x') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('client cannot add a note', '0d', 'rls', $s$INSERT INTO calendar_notes (workspace_id, note_date, body) VALUES ('#f1', '2026-12-26', 'x') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('creator reads both notes', '0c', '2', 'SELECT count(*)::text FROM calendar_notes');
  PERFORM pg_temp.expect('outsider reads none', '0f', '0', 'SELECT count(*)::text FROM calendar_notes');
  PERFORM pg_temp.expect('anon cannot read', '', 'no privilege', 'SELECT count(*)::text FROM calendar_notes');
  PERFORM pg_temp.expect('author edits own note', '0c', '1', $s$WITH x AS (UPDATE calendar_notes SET body = 'Sale on' WHERE body = 'Sale starts' RETURNING 1) SELECT count(*)::text FROM x$s$);
  PERFORM pg_temp.expect('creator cannot edit the note of another', '0c', '0', $s$WITH x AS (UPDATE calendar_notes SET body = 'no' WHERE body = 'Holiday post' RETURNING 1) SELECT count(*)::text FROM x$s$);
  PERFORM pg_temp.expect('creator cannot delete the note of another', '0c', '0', $s$WITH x AS (DELETE FROM calendar_notes WHERE body = 'Holiday post' RETURNING 1) SELECT count(*)::text FROM x$s$);
  PERFORM pg_temp.expect('author deletes own note', '0c', '1', $s$WITH x AS (DELETE FROM calendar_notes WHERE body = 'Sale on' RETURNING 1) SELECT count(*)::text FROM x$s$);

  PERFORM pg_temp.expect('person saves settings', '0c', 'ok', $s$INSERT INTO calendar_settings (settings) VALUES ('{"hour12": true}') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('settings must be an object', '0a', 'check', $s$INSERT INTO calendar_settings (settings) VALUES ('[1]') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('person updates settings', '0c', '1', $s$WITH x AS (UPDATE calendar_settings SET settings = '{"hour12": false}' RETURNING 1) SELECT count(*)::text FROM x$s$);
  PERFORM pg_temp.expect('person sees own settings only', '0a', '0', 'SELECT count(*)::text FROM calendar_settings');
  PERFORM pg_temp.expect('anon cannot read settings', '', 'no privilege', 'SELECT count(*)::text FROM calendar_settings');

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', CASE WHEN ok THEN '' ELSE left(detail, 300) END) ORDER BY ok, n) FROM t_results);
END $$;
