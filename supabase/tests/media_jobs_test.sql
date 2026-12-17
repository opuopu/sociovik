-- Attack and refund tests for 20261216120000_media_jobs.sql.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
CREATE TEMP TABLE t_results (name text, ok boolean, detail text);
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role) VALUES
 ('00000000-0000-4000-8000-00000000000a', 'owner@jobs.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000000b', 'attacker@jobs.example', now(), 'authenticated', 'authenticated');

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
  j uuid; j2 uuid; j3 uuid; r jsonb; n integer;
  new_job text := 'SELECT start_media_job(%L,NULL,''video'',''kling-25-turbo'',''p'',''general'',''video_concept'',''{}'',0)';
BEGIN
  UPDATE public.users_profile SET token_bank = 1000 WHERE id = o::uuid;

  -- Start: tokens and job together
  r := public.start_media_job(o::uuid, NULL, 'video', 'kling-25-turbo', 'a cat', 'general', 'video_concept', '{}', 300);
  j := (r->>'job_id')::uuid;
  INSERT INTO t_results SELECT 'start takes the tokens', (r->>'token_bank')::int IS NOT DISTINCT FROM 700 AND j IS NOT NULL, r::text;
  r := public.start_media_job(o::uuid, NULL, 'video', 'kling-25-turbo', 'a cat', 'general', 'video_concept', '{}', 701);
  INSERT INTO t_results SELECT 'too few tokens saves no job', r->>'success' = 'false' AND (SELECT count(*) FROM public.media_jobs WHERE user_id = o::uuid) = 1, r::text;
  INSERT INTO t_results SELECT 'attach works once', public.attach_media_job(j, 'r1', 'https://queue.fal.run/s', 'https://queue.fal.run/r')
    AND NOT public.attach_media_job(j, 'r2', 'x', 'y'), '';

  -- Users: read own job only, write nothing, call nothing
  PERFORM pg_temp.attempt('can read own job', o, 'allowed', format('SELECT id, status, output_url FROM media_jobs WHERE id=%L', j));
  PERFORM pg_temp.attempt('cannot read other job', a, 'denied', format('SELECT id FROM media_jobs WHERE id=%L', j));
  PERFORM pg_temp.attempt('anon cannot read jobs', '', 'denied', 'SELECT id FROM media_jobs');
  PERFORM pg_temp.attempt('cannot read provider links', o, 'denied', format('SELECT status_url FROM media_jobs WHERE id=%L', j));
  PERFORM pg_temp.attempt('cannot insert a job', o, 'denied', format('INSERT INTO media_jobs(user_id,kind,model_key,prompt,platform,content_type,token_cost) VALUES (%L,''video'',''x'',''p'',''general'',''x'',9999)', o));
  PERFORM pg_temp.attempt('cannot raise the refund', o, 'denied', format('UPDATE media_jobs SET token_cost=9999 WHERE id=%L', j));
  PERFORM pg_temp.attempt('cannot delete a job', o, 'denied', format('DELETE FROM media_jobs WHERE id=%L', j));
  PERFORM pg_temp.attempt('cannot start a job directly', o, 'denied', format(new_job, o));
  PERFORM pg_temp.attempt('cannot refund own job', o, 'denied', format('SELECT fail_media_job(%L,''X'',''x'')', j));
  PERFORM pg_temp.attempt('cannot finish own job', o, 'denied', format('SELECT finish_media_job(%L,''https://evil.example'')', j));
  PERFORM pg_temp.attempt('cannot attach own links', o, 'denied', format('SELECT attach_media_job(%L,''r'',''https://evil.example'',''x'')', j));
  PERFORM pg_temp.attempt('cannot claim a job', o, 'denied', format('SELECT claim_media_job(%L)', j));
  PERFORM pg_temp.attempt('cannot release a job', o, 'denied', format('SELECT release_media_job(%L,true)', j));
  PERFORM pg_temp.attempt('cannot run the refund job', o, 'denied', 'SELECT refund_expired_media_jobs()');
  PERFORM pg_temp.attempt('cannot run the sweep', o, 'denied', 'SELECT invoke_media_sweep()');
  PERFORM pg_temp.attempt('anon cannot refund', '', 'denied', format('SELECT fail_media_job(%L,''X'',''x'')', j));

  -- One check at a time
  SELECT count(*) INTO n FROM public.claim_media_job(j);
  INSERT INTO t_results SELECT 'first claim gets the job', n = 1, '';
  SELECT count(*) INTO n FROM public.claim_media_job(j);
  INSERT INTO t_results SELECT 'second claim gets nothing', n = 0, '';
  PERFORM public.release_media_job(j, false);
  SELECT count(*) INTO n FROM public.claim_media_job(j);
  INSERT INTO t_results SELECT 'a released job can be claimed', n = 1, '';

  -- Finished once, and never refunded after that
  INSERT INTO t_results SELECT 'finish works once', public.finish_media_job(j, 'https://our/file.mp4')->>'applied' = 'true'
    AND public.finish_media_job(j, 'https://our/other.mp4')->>'applied' = 'false', '';
  INSERT INTO t_results SELECT 'one history row with the link',
    (SELECT count(*) = 1 AND min(output_url) = 'https://our/file.mp4' FROM public.ai_generations WHERE user_id = o::uuid), '';
  INSERT INTO t_results SELECT 'a finished job is not refunded', public.fail_media_job(j, 'X', 'x')->>'applied' = 'false'
    AND (SELECT token_bank FROM public.users_profile WHERE id = o::uuid) = 700, '';

  -- Failed: refunded once
  j2 := (public.start_media_job(o::uuid, NULL, 'image', 'flux-dev', 'p', 'general', 'ai_image', '{}', 50)->>'job_id')::uuid;
  INSERT INTO t_results SELECT 'failure refunds once', public.fail_media_job(j2, 'X', 'x')->>'applied' = 'true'
    AND public.fail_media_job(j2, 'X', 'x')->>'applied' = 'false', '';
  INSERT INTO t_results SELECT 'balance is back after one refund', (SELECT token_bank FROM public.users_profile WHERE id = o::uuid) = 700, '';
  INSERT INTO t_results SELECT 'a failed job cannot be finished', public.finish_media_job(j2, 'https://our/x')->>'applied' = 'false', '';

  -- Nobody came back: the cron job refunds once, and only when the time is up
  j3 := (public.start_media_job(o::uuid, NULL, 'video', 'hailuo', 'p', 'general', 'video_concept', '{}', 300)->>'job_id')::uuid;
  PERFORM public.refund_expired_media_jobs(j3);
  INSERT INTO t_results SELECT 'a fresh job is not refunded', (SELECT status FROM public.media_jobs WHERE id = j3) = 'submitting', '';
  UPDATE public.media_jobs SET expires_at = now() - interval '1 minute' WHERE id = j3;
  PERFORM public.refund_expired_media_jobs(j3);
  PERFORM public.refund_expired_media_jobs(j3);
  INSERT INTO t_results SELECT 'an expired job is refunded once', (SELECT status FROM public.media_jobs WHERE id = j3) = 'failed'
    AND (SELECT token_bank FROM public.users_profile WHERE id = o::uuid) = 700, '';

  INSERT INTO t_results SELECT 'bucket accepts speech files', 'audio/mpeg' = ANY (allowed_mime_types), '' FROM storage.buckets WHERE id = 'post-media';
  INSERT INTO t_results SELECT 'only the seven checked models are active', (SELECT count(*) FROM public.fal_models WHERE is_active) = 7, '';

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(detail, 90)) ORDER BY ok, name) FROM t_results);
END $$;
