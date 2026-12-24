-- Attack tests for 20261224160000_demo_requests.sql.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
CREATE TEMP TABLE t_results (name text, ok boolean, detail text);

-- Runs SQL as a user. "denied" means an error or zero affected rows.
CREATE FUNCTION pg_temp.attempt(p_name text, p_uid text, p_expect text, p_sql text, p_reason text DEFAULT '') RETURNS void LANGUAGE plpgsql AS $$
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
  INSERT INTO t_results VALUES (p_name, r = p_expect AND strpos(d, p_reason) > 0, d);
END $$;

DO $$
DECLARE
  adm text := '00000000-0000-4000-8000-00000000002a';
  u text := '00000000-0000-4000-8000-00000000002b';
  pick text := 'SELECT * FROM demo_requests WHERE email=''v@demo.example''';
  ins text := 'INSERT INTO demo_requests(name,email) VALUES (''x'',''x@demo.example'')';
  mark text := 'UPDATE demo_requests SET status=''contacted'' WHERE email=''v@demo.example''';
  del text := 'DELETE FROM demo_requests WHERE email=''v@demo.example''';
BEGIN
  INSERT INTO auth.users (id, email, email_confirmed_at, aud, role) VALUES
   (adm::uuid, 'admin@demo.example', now(), 'authenticated', 'authenticated'),
   (u::uuid, 'user@demo.example', now(), 'authenticated', 'authenticated');
  INSERT INTO public.users_profile (id, email, is_admin) VALUES
   (adm::uuid, 'admin@demo.example', true), (u::uuid, 'user@demo.example', false)
  ON CONFLICT (id) DO UPDATE SET is_admin = EXCLUDED.is_admin;
  INSERT INTO public.demo_requests (name, email) VALUES ('Visitor', 'v@demo.example');

  INSERT INTO t_results SELECT 'new row is new and pending',
    EXISTS (SELECT 1 FROM public.demo_requests WHERE email = 'v@demo.example' AND status = 'new' AND email_status = 'pending'), '';

  PERFORM pg_temp.attempt('anon cannot read', '', 'denied', pick, 'permission denied');
  PERFORM pg_temp.attempt('anon cannot insert', '', 'denied', ins, 'permission denied');
  PERFORM pg_temp.attempt('anon cannot mark', '', 'denied', mark, 'permission denied');
  PERFORM pg_temp.attempt('user cannot read', u, 'denied', pick);
  PERFORM pg_temp.attempt('user cannot insert', u, 'denied', ins, 'permission denied');
  PERFORM pg_temp.attempt('user cannot mark', u, 'denied', mark);
  PERFORM pg_temp.attempt('user cannot delete', u, 'denied', del, 'permission denied');
  PERFORM pg_temp.attempt('admin can read', adm, 'allowed', pick);
  PERFORM pg_temp.attempt('admin can mark contacted', adm, 'allowed', mark);
  PERFORM pg_temp.attempt('admin cannot insert', adm, 'denied', ins, 'permission denied');
  PERFORM pg_temp.attempt('admin cannot delete', adm, 'denied', del, 'permission denied');
  PERFORM pg_temp.attempt('admin cannot set unknown status', adm, 'denied', 'UPDATE demo_requests SET status=''other'' WHERE email=''v@demo.example''', 'check constraint');
  PERFORM pg_temp.attempt('admin cannot edit details', adm, 'denied', 'UPDATE demo_requests SET email=''z@demo.example'' WHERE email=''v@demo.example''', 'permission denied');
  PERFORM pg_temp.attempt('admin cannot edit email result', adm, 'denied', 'UPDATE demo_requests SET email_status=''sent'' WHERE email=''v@demo.example''', 'permission denied');

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(detail, 90)) ORDER BY ok, name) FROM t_results);
END $$;
