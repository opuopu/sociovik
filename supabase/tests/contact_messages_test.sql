-- Attack tests for 20261215200000_contact_messages.sql.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
-- All writes to real tables are inside the final DO block, which is always rolled back.
CREATE TEMP TABLE t_results (name text, ok boolean, detail text);

-- Runs SQL as a user. "denied" means an error or zero affected rows.
-- p_reason, when given, must appear in the error, so a refusal for the wrong reason fails.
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

-- Builds a submit call.
CREATE FUNCTION pg_temp.submit(p_name text, p_email text, p_subject text, p_message text, p_website text DEFAULT '') RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT public.submit_contact_message(%L,%L,%L,%L,%L)', p_name, p_email, p_subject, p_message, p_website);
$$;

DO $$
DECLARE
  adm text := '00000000-0000-4000-8000-00000000001a';
  u text := '00000000-0000-4000-8000-00000000001b';
  msg text := 'This is a test message';
BEGIN
  INSERT INTO auth.users (id, email, email_confirmed_at, aud, role) VALUES
   (adm::uuid, 'admin@contact.example', now(), 'authenticated', 'authenticated'),
   (u::uuid, 'user@contact.example', now(), 'authenticated', 'authenticated');
  INSERT INTO public.users_profile (id, email, is_admin) VALUES
   (adm::uuid, 'admin@contact.example', true), (u::uuid, 'user@contact.example', false)
  ON CONFLICT (id) DO UPDATE SET is_admin = EXCLUDED.is_admin;
  -- Keeps recent real messages from counting towards the limits during the test.
  UPDATE public.contact_messages SET created_at = created_at - interval '1 day' WHERE created_at > now() - interval '1 hour';

  PERFORM pg_temp.attempt('empty name refused', '', 'denied', pg_temp.submit('  ', 'v@contact.example', 'Hi', msg), 'name');
  PERFORM pg_temp.attempt('null name refused', '', 'denied', pg_temp.submit(NULL, 'v@contact.example', 'Hi', msg), 'name');
  PERFORM pg_temp.attempt('long name refused', '', 'denied', pg_temp.submit(repeat('a', 101), 'v@contact.example', 'Hi', msg), 'name');
  PERFORM pg_temp.attempt('email without domain refused', '', 'denied', pg_temp.submit('V', 'not-an-email', 'Hi', msg), 'valid email');
  PERFORM pg_temp.attempt('email without dot refused', '', 'denied', pg_temp.submit('V', 'v@contact', 'Hi', msg), 'valid email');
  PERFORM pg_temp.attempt('email with extra header refused', '', 'denied', pg_temp.submit('V', E'v@contact.example\nbcc:x@contact.example', 'Hi', msg), 'valid email');
  PERFORM pg_temp.attempt('long email refused', '', 'denied', pg_temp.submit('V', repeat('a', 250) || '@contact.example', 'Hi', msg), 'valid email');
  PERFORM pg_temp.attempt('empty subject refused', '', 'denied', pg_temp.submit('V', 'v@contact.example', '', msg), 'subject');
  PERFORM pg_temp.attempt('long subject refused', '', 'denied', pg_temp.submit('V', 'v@contact.example', repeat('a', 201), msg), 'subject');
  PERFORM pg_temp.attempt('subject with line break refused', '', 'denied', pg_temp.submit('V', 'v@contact.example', E'a\nb', msg), 'subject');
  PERFORM pg_temp.attempt('short message refused', '', 'denied', pg_temp.submit('V', 'v@contact.example', 'Hi', 'short'), 'between 10 and 5000');
  PERFORM pg_temp.attempt('long message refused', '', 'denied', pg_temp.submit('V', 'v@contact.example', 'Hi', repeat('a', 5001)), 'between 10 and 5000');
  PERFORM pg_temp.attempt('honeypot refused', '', 'denied', pg_temp.submit('V', 'v@contact.example', 'Hi', msg, 'http://spam.example'), 'could not be accepted');
  INSERT INTO t_results SELECT 'refused messages are not stored',
    NOT EXISTS (SELECT 1 FROM public.contact_messages WHERE email LIKE '%contact.example%'), '';

  PERFORM pg_temp.attempt('anon can submit', '', 'allowed', pg_temp.submit(' Visitor ', ' V@Contact.example ', 'Hi', msg));
  INSERT INTO t_results SELECT 'message stored trimmed and new',
    EXISTS (SELECT 1 FROM public.contact_messages WHERE name = 'Visitor' AND email = 'v@contact.example' AND message = msg AND status = 'new'), '';
  PERFORM pg_temp.attempt('user can submit', u, 'allowed', pg_temp.submit('User', 'user@contact.example', 'Hi', msg));

  PERFORM pg_temp.attempt('anon cannot read', '', 'denied', 'SELECT * FROM contact_messages');
  PERFORM pg_temp.attempt('user cannot read, even own message', u, 'denied', 'SELECT * FROM contact_messages');
  PERFORM pg_temp.attempt('anon cannot insert directly', '', 'denied', format('INSERT INTO contact_messages(name,email,subject,message) VALUES (''x'',''x@contact.example'',''x'',%L)', msg), 'permission denied');
  PERFORM pg_temp.attempt('user cannot insert directly', u, 'denied', format('INSERT INTO contact_messages(name,email,subject,message) VALUES (''x'',''x@contact.example'',''x'',%L)', msg), 'permission denied');
  PERFORM pg_temp.attempt('admin cannot insert directly', adm, 'denied', format('INSERT INTO contact_messages(name,email,subject,message) VALUES (''x'',''x@contact.example'',''x'',%L)', msg), 'permission denied');
  PERFORM pg_temp.attempt('anon cannot change status', '', 'denied', 'UPDATE contact_messages SET status=''closed'' WHERE email=''v@contact.example''');
  PERFORM pg_temp.attempt('user cannot change status', u, 'denied', 'UPDATE contact_messages SET status=''closed'' WHERE email=''v@contact.example''');
  PERFORM pg_temp.attempt('user cannot delete', u, 'denied', 'DELETE FROM contact_messages WHERE email=''v@contact.example''');

  PERFORM pg_temp.attempt('admin can read', adm, 'allowed', 'SELECT * FROM contact_messages WHERE email=''v@contact.example''');
  PERFORM pg_temp.attempt('admin can mark read', adm, 'allowed', 'UPDATE contact_messages SET status=''read'' WHERE email=''v@contact.example''');
  PERFORM pg_temp.attempt('admin can close', adm, 'allowed', 'UPDATE contact_messages SET status=''closed'' WHERE email=''v@contact.example''');
  PERFORM pg_temp.attempt('admin cannot set unknown status', adm, 'denied', 'UPDATE contact_messages SET status=''other'' WHERE email=''v@contact.example''', 'check constraint');
  PERFORM pg_temp.attempt('admin cannot edit message text', adm, 'denied', 'UPDATE contact_messages SET message=''changed by admin'' WHERE email=''v@contact.example''', 'permission denied');

  PERFORM pg_temp.attempt('second message allowed', '', 'allowed', pg_temp.submit('V', 'v@contact.example', 'Hi', msg));
  PERFORM pg_temp.attempt('third message allowed', '', 'allowed', pg_temp.submit('V', 'v@contact.example', 'Hi', msg));
  PERFORM pg_temp.attempt('fourth message refused', '', 'denied', pg_temp.submit('V', 'V@CONTACT.example', 'Hi', msg), 'several messages');
  PERFORM pg_temp.attempt('another email still allowed', '', 'allowed', pg_temp.submit('W', 'w@contact.example', 'Hi', msg));
  UPDATE public.contact_messages SET created_at = now() - interval '61 minutes' WHERE email = 'v@contact.example';
  PERFORM pg_temp.attempt('allowed again after an hour', '', 'allowed', pg_temp.submit('V', 'v@contact.example', 'Hi', msg));

  -- Fill up to 99 recent messages: one more fits, the next does not.
  INSERT INTO public.contact_messages (name, email, subject, message)
  SELECT 'Flood', 'flood' || g || '@contact.example', 'Hi', msg
  FROM generate_series(1, 99 - (SELECT count(*)::int FROM public.contact_messages WHERE created_at > now() - interval '1 hour')) g;
  PERFORM pg_temp.attempt('100th message in an hour allowed', '', 'allowed', pg_temp.submit('X', 'x@contact.example', 'Hi', msg));
  PERFORM pg_temp.attempt('101st message in an hour refused', '', 'denied', pg_temp.submit('Y', 'y@contact.example', 'Hi', msg), 'too many messages');

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(detail, 90)) ORDER BY ok, name) FROM t_results);
END $$;
