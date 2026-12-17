-- Access tests for 20261216110000_onboarding_and_notifications.sql.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
CREATE TEMP TABLE t_results (name text, ok boolean, detail text);
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role) VALUES
 ('00000000-0000-4000-8000-00000000000a', 'owner@sec.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000000b', 'outsider@sec.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000000c', 'creator@sec.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000000d', 'suspended@sec.example', now(), 'authenticated', 'authenticated');
INSERT INTO public.workspaces (id, name, owner_id) VALUES
 ('00000000-0000-4000-8000-0000000000f1', 'Sec WS', '00000000-0000-4000-8000-00000000000a'),
 ('00000000-0000-4000-8000-0000000000f2', 'Other WS', '00000000-0000-4000-8000-00000000000b');
INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES
 ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000a', 'admin', 'active'),
 ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000c', 'content_creator', 'active'),
 ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000d', 'content_creator', 'suspended'),
 ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-00000000000b', 'admin', 'active');

-- Runs SQL as a user. "denied" means an error or zero affected rows.
CREATE FUNCTION pg_temp.attempt(p_name text, p_uid text, p_expect text, p_sql text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE n bigint := 0; r text := 'allowed'; d text := '';
BEGIN
  PERFORM set_config('request.jwt.claims', CASE WHEN p_uid = '' THEN '{"role":"anon"}'
    ELSE json_build_object('sub', p_uid, 'role', 'authenticated')::text END, true);
  BEGIN
    EXECUTE format('SET LOCAL ROLE %I', CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END);
    EXECUTE p_sql;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n = 0 THEN r := 'denied'; d := 'no rows'; END IF;
  EXCEPTION WHEN OTHERS THEN r := 'denied'; d := SQLERRM; END;
  RESET ROLE;
  INSERT INTO t_results VALUES (p_name, r = p_expect, d);
END $$;

DO $$
DECLARE
  o text := '00000000-0000-4000-8000-00000000000a';
  b text := '00000000-0000-4000-8000-00000000000b';
  c text := '00000000-0000-4000-8000-00000000000c';
  s text := '00000000-0000-4000-8000-00000000000d';
  w text := '00000000-0000-4000-8000-0000000000f1';
  w2 text := '00000000-0000-4000-8000-0000000000f2';
  q text := 'INSERT INTO notifications(user_id, workspace_id, type, title) VALUES (%L, %L, ''general'', ''t'')';
  f text := 'UPDATE users_profile SET onboarding_completed = true WHERE id = %L';
BEGIN
  INSERT INTO t_results SELECT 'new user starts with onboarding open',
    (SELECT onboarding_completed FROM public.users_profile WHERE id = c::uuid) IS NOT DISTINCT FROM false, '';
  PERFORM pg_temp.attempt('cannot finish onboarding for another user', b, 'denied', format(f, c));
  PERFORM pg_temp.attempt('anon cannot finish onboarding', '', 'denied', format(f, c));
  PERFORM pg_temp.attempt('can finish own onboarding', c, 'allowed', format(f, c));
  INSERT INTO t_results SELECT 'own onboarding is saved',
    (SELECT onboarding_completed FROM public.users_profile WHERE id = c::uuid) IS NOT DISTINCT FROM true, '';
  PERFORM pg_temp.attempt('still cannot make self admin', c, 'denied', format('UPDATE users_profile SET onboarding_completed=true, is_admin=true WHERE id=%L', c));
  PERFORM pg_temp.attempt('still cannot set own plan', c, 'denied', format('UPDATE users_profile SET plan=''ultimate'' WHERE id=%L', c));

  PERFORM pg_temp.attempt('member can notify a member', c, 'allowed', format(q, o, w));
  PERFORM pg_temp.attempt('member can notify self in the workspace', c, 'allowed', format(q, c, w));
  PERFORM pg_temp.attempt('can notify self without a workspace', c, 'allowed', format(q, c, NULL));
  PERFORM pg_temp.attempt('cannot notify another user without a workspace', c, 'denied', format(q, o, NULL));
  PERFORM pg_temp.attempt('member cannot notify an outsider', c, 'denied', format(q, b, w));
  PERFORM pg_temp.attempt('member cannot notify a suspended member', c, 'denied', format(q, s, w));
  PERFORM pg_temp.attempt('suspended member cannot notify', s, 'denied', format(q, o, w));
  PERFORM pg_temp.attempt('outsider cannot notify a member', b, 'denied', format(q, o, w));
  PERFORM pg_temp.attempt('cannot notify through own other workspace', b, 'denied', format(q, o, w2));
  PERFORM pg_temp.attempt('cannot notify self in a foreign workspace', b, 'denied', format(q, b, w));
  PERFORM pg_temp.attempt('anon cannot notify', '', 'denied', format(q, o, w));
  PERFORM pg_temp.attempt('anon cannot call the member check', '', 'denied', format('SELECT can_notify_member(%L, %L)', w, o));
  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(detail, 90)) ORDER BY ok, name) FROM t_results);
END $$;
