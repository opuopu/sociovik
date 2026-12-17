-- Access tests for 20261215185000_teammate_profiles.sql.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
CREATE TEMP TABLE t_results (name text, ok boolean, detail text);
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role) VALUES
 ('00000000-0000-4000-8000-00000000000a', 'owner@sec.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000000b', 'attacker@sec.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000000c', 'creator@sec.example', now(), 'authenticated', 'authenticated');
INSERT INTO public.workspaces (id, name, owner_id) VALUES
 ('00000000-0000-4000-8000-0000000000f1', 'Sec WS', '00000000-0000-4000-8000-00000000000a');
INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES
 ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000a', 'admin', 'active'),
 ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000c', 'content_creator', 'active');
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
  a text := '00000000-0000-4000-8000-00000000000b';
  c text := '00000000-0000-4000-8000-00000000000c';
  q text := 'SELECT 1 FROM get_teammate_profiles(ARRAY[%L]::uuid[])';
  m text := 'SELECT 1 FROM get_teammate_profiles(ARRAY[%L]::uuid[]) WHERE email IS NOT NULL';
BEGIN
  PERFORM pg_temp.attempt('member sees teammate', c, 'allowed', format(q, o));
  PERFORM pg_temp.attempt('member does not see teammate email', c, 'denied', format(m, o));
  PERFORM pg_temp.attempt('member sees own email', c, 'allowed', format(m, c));
  PERFORM pg_temp.attempt('owner sees member email', o, 'allowed', format(m, c));
  PERFORM pg_temp.attempt('outsider sees nobody', a, 'denied', format(q, o));
  PERFORM pg_temp.attempt('owner does not see outsider', o, 'denied', format(q, a));
  PERFORM pg_temp.attempt('anon refused', '', 'denied', format(q, o));
  UPDATE public.workspace_members SET status = 'suspended' WHERE user_id = c::uuid;
  PERFORM pg_temp.attempt('suspended member sees nobody', c, 'denied', format(q, o));
  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(detail, 90)) ORDER BY ok, name) FROM t_results);
END $$;
