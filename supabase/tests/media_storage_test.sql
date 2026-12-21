-- Attack tests for 20261215190000_media_storage.sql.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
CREATE TEMP TABLE t_results (name text, ok boolean, detail text);
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role) VALUES
 ('00000000-0000-4000-8000-00000000000a', 'owner@media.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000000b', 'attacker@media.example', now(), 'authenticated', 'authenticated');
INSERT INTO storage.buckets (id, name, public) VALUES ('media-test-other', 'media-test-other', false);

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
  ins text := 'INSERT INTO storage.objects(bucket_id,name) VALUES (%L,%L)';
  del text := 'DELETE FROM storage.objects WHERE bucket_id=''post-media'' AND name=%L';
  sel text := 'SELECT 1 FROM storage.objects WHERE bucket_id=''post-media'' AND name=%L';
BEGIN
  -- Storage blocks SQL deletes unless this is set (the Storage API sets it too).
  -- Without it every delete would be refused and the delete checks would prove nothing.
  PERFORM set_config('storage.allow_delete_query', 'true', true);

  PERFORM pg_temp.attempt('can upload to own folder', o, 'allowed', format(ins, 'post-media', o || '/one.jpg'));
  PERFORM pg_temp.attempt('cannot upload to other folder', a, 'denied', format(ins, 'post-media', o || '/evil.jpg'));
  PERFORM pg_temp.attempt('cannot upload to bucket root', a, 'denied', format(ins, 'post-media', 'evil.jpg'));
  PERFORM pg_temp.attempt('cannot hide own id deeper in path', a, 'denied', format(ins, 'post-media', o || '/' || a || '/evil.jpg'));
  PERFORM pg_temp.attempt('cannot use a look-alike folder', a, 'denied', format(ins, 'post-media', a || 'x/evil.jpg'));
  PERFORM pg_temp.attempt('cannot upload to another bucket', a, 'denied', format(ins, 'media-test-other', a || '/evil.jpg'));
  PERFORM pg_temp.attempt('anon cannot upload', '', 'denied', format(ins, 'post-media', o || '/anon.jpg'));
  PERFORM pg_temp.attempt('anon cannot upload to root', '', 'denied', format(ins, 'post-media', 'anon.jpg'));

  PERFORM pg_temp.attempt('can see own file', o, 'allowed', format(sel, o || '/one.jpg'));
  PERFORM pg_temp.attempt('cannot see other file', a, 'denied', format(sel, o || '/one.jpg'));
  PERFORM pg_temp.attempt('cannot list other files', a, 'denied', 'SELECT 1 FROM storage.objects WHERE bucket_id=''post-media''');
  PERFORM pg_temp.attempt('anon cannot list files', '', 'denied', 'SELECT 1 FROM storage.objects WHERE bucket_id=''post-media''');

  PERFORM pg_temp.attempt('cannot move own file to other folder', o, 'denied', format('UPDATE storage.objects SET name=%L WHERE name=%L', a || '/moved.jpg', o || '/one.jpg'));
  PERFORM pg_temp.attempt('cannot change other file', a, 'denied', format('UPDATE storage.objects SET name=%L WHERE name=%L', a || '/stolen.jpg', o || '/one.jpg'));
  PERFORM pg_temp.attempt('cannot delete other file', a, 'denied', format(del, o || '/one.jpg'));
  PERFORM pg_temp.attempt('anon cannot delete file', '', 'denied', format(del, o || '/one.jpg'));
  PERFORM pg_temp.attempt('can delete own file', o, 'allowed', format(del, o || '/one.jpg'));

  INSERT INTO t_results SELECT 'bucket is public with a 1 GB limit',
    EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'post-media' AND public AND file_size_limit = 1073741824), '';
  INSERT INTO t_results SELECT 'bucket allows only the listed media types',
    COALESCE((SELECT allowed_mime_types @> t.m AND allowed_mime_types <@ t.m FROM storage.buckets,
      (SELECT ARRAY['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/quicktime','audio/mpeg'] AS m) t
      WHERE id = 'post-media'), false), '';

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(detail, 90)) ORDER BY ok, name) FROM t_results);
END $$;
