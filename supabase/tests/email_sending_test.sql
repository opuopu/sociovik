-- Access and send-once tests for 20261216100000_email_sending.sql.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
CREATE TEMP TABLE t_results (name text, ok boolean, detail text);
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role) VALUES
 ('00000000-0000-4000-8000-00000000000a', 'owner@sec.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000000b', 'attacker@sec.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000000c', 'creator@sec.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000000d', 'manager@sec.example', now(), 'authenticated', 'authenticated');
INSERT INTO public.workspaces (id, name, owner_id) VALUES
 ('00000000-0000-4000-8000-0000000000f1', 'Sec WS', '00000000-0000-4000-8000-00000000000a'),
 ('00000000-0000-4000-8000-0000000000f2', 'Other WS', '00000000-0000-4000-8000-00000000000b');
INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES
 ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000a', 'admin', 'active'),
 ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000c', 'content_creator', 'active'),
 ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000d', 'manager', 'active');
INSERT INTO public.review_customers (id, workspace_id, name, email) VALUES
 ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000f1', 'One', 'One@cust.example'),
 ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000f1', 'One again', 'one@cust.example '),
 ('00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-0000000000f1', 'Two', 'two@cust.example'),
 ('00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000f1', 'Bad', 'not an address'),
 ('00000000-0000-4000-8000-0000000000c5', '00000000-0000-4000-8000-0000000000f2', 'Foreign', 'foreign@cust.example');
INSERT INTO public.review_templates (id, workspace_id, name, channel, body) VALUES
 ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000f2', 'Foreign template', 'email', 'secret');
INSERT INTO public.review_campaigns (id, workspace_id, name, channel, status, settings, template_id) VALUES
 ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000f1', 'C1', 'email', 'draft', '{"review_url":"https://r.example/x"}', NULL),
 ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000f1', 'C2', 'email', 'draft', '{"review_url":"javascript:alert(1)"}', NULL),
 ('00000000-0000-4000-8000-0000000000d3', '00000000-0000-4000-8000-0000000000f1', 'C3', 'email', 'draft', '{"review_url":"https://r.example/x"}', '00000000-0000-4000-8000-0000000000e2');
INSERT INTO public.publishing_posts (user_id, workspace_id, platform, content, status, published_at) VALUES
 ('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-0000000000f1', 'facebook', 'x', 'published', now() - interval '1 day'),
 ('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-0000000000f1', 'facebook', 'old', 'published', now() - interval '90 days'),
 ('00000000-0000-4000-8000-00000000000a', NULL, 'facebook', 'no workspace', 'published', now() - interval '1 day'),
 ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-0000000000f2', 'facebook', 'foreign', 'published', now() - interval '1 day');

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
  m text := '00000000-0000-4000-8000-00000000000d';
  w text := '00000000-0000-4000-8000-0000000000f1';
  c1 text := '00000000-0000-4000-8000-0000000000d1';
  sched text := 'INSERT INTO scheduled_reports(workspace_id,created_by,name,frequency,recipients,next_run_at,is_active) VALUES (%L,%L,''R'',''weekly'',%L,now()+interval ''%s'',true)';
  inv jsonb; j jsonb; k jsonb; tok text; rep uuid; run timestamptz;
BEGIN
  -- Server functions and tables are closed to users.
  PERFORM pg_temp.attempt('user cannot claim an email', o, 'denied', format('SELECT claim_email_send(%L,''review_campaign'',''k'',''v@sec.example'',%L)', w, o));
  PERFORM pg_temp.attempt('user cannot start campaign directly', o, 'denied', format('SELECT start_review_campaign(%L,%L)', c1, o));
  PERFORM pg_temp.attempt('user cannot claim campaign email', o, 'denied', format('SELECT claim_campaign_email(%L)', c1));
  PERFORM pg_temp.attempt('user cannot claim report', o, 'denied', 'SELECT claim_due_report()');
  PERFORM pg_temp.attempt('user cannot read foreign figures', a, 'denied', format('SELECT workspace_report_figures(%L,now()-interval ''7 days'',now())', w));
  PERFORM pg_temp.attempt('user cannot look up roles', a, 'denied', format('SELECT email_actor_role(%L,%L)', w, o));
  PERFORM pg_temp.attempt('user cannot run the cron call', o, 'denied', 'SELECT invoke_email_jobs()');
  PERFORM pg_temp.attempt('user cannot write the log', o, 'denied', format('INSERT INTO email_sends(workspace_id,kind,dedupe_key,recipient) VALUES (%L,''invitation'',''z'',''v@sec.example'')', w));
  PERFORM pg_temp.attempt('user cannot raise the daily limit', o, 'denied', format('UPDATE workspaces SET email_daily_limit=99999 WHERE id=%L', w));

  -- Campaign rows.
  PERFORM pg_temp.attempt('creator cannot create campaign', c, 'denied', format('INSERT INTO review_campaigns(workspace_id,name,status,created_by) VALUES (%L,''x'',''draft'',%L)', w, c));
  PERFORM pg_temp.attempt('manager can create draft', m, 'allowed', format('INSERT INTO review_campaigns(workspace_id,name,status,created_by) VALUES (%L,''x'',''draft'',%L)', w, m));
  PERFORM pg_temp.attempt('manager cannot insert an active campaign', m, 'denied', format('INSERT INTO review_campaigns(workspace_id,name,status,created_by) VALUES (%L,''x'',''active'',%L)', w, m));
  PERFORM pg_temp.attempt('manager cannot set status directly', m, 'denied', format('UPDATE review_campaigns SET status=''active'' WHERE id=%L', c1));
  PERFORM pg_temp.attempt('creator cannot schedule', c, 'denied', format('SELECT schedule_review_campaign(%L,now()+interval ''1 day'')', c1));
  PERFORM pg_temp.attempt('outsider cannot schedule', a, 'denied', format('SELECT schedule_review_campaign(%L,now()+interval ''1 day'')', c1));
  PERFORM pg_temp.attempt('cannot schedule in the past', m, 'denied', format('SELECT schedule_review_campaign(%L,now()-interval ''1 day'')', c1));
  PERFORM pg_temp.attempt('unsafe review link refused', m, 'denied', 'SELECT schedule_review_campaign(''00000000-0000-4000-8000-0000000000d2'',now()+interval ''1 day'')');
  PERFORM pg_temp.attempt('foreign template refused', m, 'denied', 'SELECT schedule_review_campaign(''00000000-0000-4000-8000-0000000000d3'',now()+interval ''1 day'')');
  PERFORM pg_temp.attempt('manager can schedule', m, 'allowed', format('SELECT schedule_review_campaign(%L,now()+interval ''1 day'')', c1));
  PERFORM pg_temp.attempt('manager can cancel the schedule', m, 'allowed', format('SELECT schedule_review_campaign(%L,NULL)', c1));

  -- Report schedules.
  PERFORM pg_temp.attempt('creator cannot schedule a report', c, 'denied', format(sched, w, c, '{v@sec.example}', '1 day'));
  PERFORM pg_temp.attempt('outsider cannot schedule a report', a, 'denied', format(sched, w, a, '{v@sec.example}', '1 day'));
  PERFORM pg_temp.attempt('bad address refused', m, 'denied', format(sched, w, m, '{not an address}', '1 day'));
  PERFORM pg_temp.attempt('no recipients refused', m, 'denied', format(sched, w, m, '{}', '1 day'));
  PERFORM pg_temp.attempt('past date refused', m, 'denied', format(sched, w, m, '{v@sec.example}', '-1 day'));
  PERFORM pg_temp.attempt('manager can schedule a report', m, 'allowed', format(sched, w, m, '{V@sec.example,u@sec.example}', '1 day'));
  PERFORM pg_temp.attempt('creator cannot change a schedule', c, 'denied', format('UPDATE scheduled_reports SET recipients=''{x@sec.example}'' WHERE workspace_id=%L', w));

  -- From here on as the server.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  inv := public.create_workspace_invitation(w::uuid, 'new@sec.example', 'client');
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

  INSERT INTO t_results SELECT 'manager cannot email an invitation', public.claim_invitation_email((inv->>'id')::uuid, inv->>'token', m::uuid)->>'state' = 'forbidden', '';
  INSERT INTO t_results SELECT 'outsider cannot email an invitation', public.claim_invitation_email((inv->>'id')::uuid, inv->>'token', a::uuid)->>'state' = 'forbidden', '';
  INSERT INTO t_results SELECT 'wrong invitation token refused', public.claim_invitation_email((inv->>'id')::uuid, 'x', o::uuid)->>'state' = 'invalid', '';
  j := public.claim_invitation_email((inv->>'id')::uuid, inv->>'token', o::uuid);
  INSERT INTO t_results SELECT 'invitation goes to the saved address', j->>'state' = 'claimed' AND j->>'recipient' = 'new@sec.example', j->>'state';
  INSERT INTO t_results SELECT 'invitation is claimed once', public.claim_invitation_email((inv->>'id')::uuid, inv->>'token', o::uuid)->>'state' = 'duplicate', '';

  PERFORM public.start_review_campaign(c1::uuid, m::uuid);
  BEGIN
    PERFORM public.start_review_campaign(c1::uuid, m::uuid);
    INSERT INTO t_results VALUES ('campaign starts once', false, '');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_results VALUES ('campaign starts once', true, SQLERRM); END;
  j := public.claim_campaign_email(c1::uuid);
  INSERT INTO t_results SELECT 'first customer claimed', j->>'state' = 'claimed' AND j->>'recipient' = 'one@cust.example', j::text;
  PERFORM public.finish_email_send((j->>'id')::uuid, 'sent', 'p1');
  tok := j->>'unsubscribe_token';
  k := public.claim_campaign_email(c1::uuid);
  INSERT INTO t_results SELECT 'same address only once', k->>'recipient' = 'two@cust.example', k::text;
  PERFORM public.finish_email_send((k->>'id')::uuid, 'released');
  UPDATE public.workspaces SET email_daily_limit = 2 WHERE id = w::uuid;
  INSERT INTO t_results SELECT 'daily limit stops the claim', public.claim_campaign_email(c1::uuid)->>'state' = 'limit', '';
  UPDATE public.workspaces SET email_daily_limit = 200 WHERE id = w::uuid;
  INSERT INTO public.email_unsubscribes VALUES (w::uuid, 'two@cust.example');
  INSERT INTO t_results SELECT 'unsubscribed, bad and foreign customers are skipped', public.claim_campaign_email(c1::uuid)->>'state' = 'done', '';
  INSERT INTO t_results SELECT 'sent count is real', (SELECT sent_count = 1 AND status = 'completed' FROM public.review_campaigns WHERE id = c1::uuid), '';

  SELECT id INTO rep FROM public.scheduled_reports WHERE workspace_id = w::uuid;
  UPDATE public.scheduled_reports SET next_run_at = now() - interval '1 hour' WHERE id = rep RETURNING next_run_at INTO run;
  j := public.claim_due_report();
  INSERT INTO t_results SELECT 'due report has only own posts of the period', j->>'id' = rep::text AND (j->'figures'->>'total')::int = 1, j::text;
  INSERT INTO t_results SELECT 'due report is claimed once', public.claim_due_report() IS NULL, '';
  INSERT INTO t_results SELECT 'address outside the schedule refused', public.claim_report_email(rep, run, 'evil@sec.example')->>'state' = 'invalid', '';
  k := public.claim_report_email(rep, run, 'v@sec.example');
  INSERT INTO t_results SELECT 'saved address claimed', k->>'state' = 'claimed', k::text;
  INSERT INTO t_results SELECT 'report is sent once per run', public.claim_report_email(rep, run, 'v@sec.example')->>'state' = 'duplicate', '';
  PERFORM public.finish_email_send((k->>'id')::uuid, 'sent', 'p2');
  PERFORM public.finish_report_run(rep, run);
  INSERT INTO t_results SELECT 'next run is one week later', (SELECT next_run_at = run + interval '7 days' AND last_sent_at IS NOT NULL FROM public.scheduled_reports WHERE id = rep), '';
  UPDATE public.scheduled_reports SET next_run_at = now() - interval '1 hour' WHERE id = rep;
  UPDATE public.workspace_members SET role = 'client' WHERE user_id = m::uuid;
  j := public.claim_due_report();
  INSERT INTO t_results SELECT 'schedule pauses when its manager lost the role', j IS NULL
    AND NOT (SELECT is_active FROM public.scheduled_reports WHERE id = rep), '';

  -- Log and unsubscribe link.
  PERFORM pg_temp.attempt('owner can read the log', o, 'allowed', 'SELECT id, recipient, status FROM email_sends');
  PERFORM pg_temp.attempt('owner cannot read unsubscribe hashes', o, 'denied', 'SELECT unsubscribe_hash FROM email_sends');
  PERFORM pg_temp.attempt('creator cannot read the log', c, 'denied', 'SELECT id FROM email_sends');
  PERFORM pg_temp.attempt('outsider cannot read the log', a, 'denied', 'SELECT id FROM email_sends');
  PERFORM pg_temp.attempt('anon cannot read the unsubscribe list', '', 'denied', 'SELECT * FROM email_unsubscribes');
  PERFORM pg_temp.attempt('owner cannot delete an unsubscribe', o, 'denied', 'DELETE FROM email_unsubscribes');
  PERFORM pg_temp.attempt('wrong unsubscribe link refused', '', 'denied', format('SELECT unsubscribe_email(%L)', repeat('0', 64)));
  PERFORM pg_temp.attempt('anon can unsubscribe with the link', '', 'allowed', format('SELECT unsubscribe_email(%L)', tok));
  PERFORM pg_temp.attempt('the link works again without an error', '', 'allowed', format('SELECT unsubscribe_email(%L)', tok));
  INSERT INTO t_results SELECT 'unsubscribed only in that workspace', (SELECT count(*) = 1 AND bool_and(workspace_id = w::uuid)
    FROM public.email_unsubscribes WHERE email = 'one@cust.example'), '';

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(detail, 90)) ORDER BY ok, name) FROM t_results);
END $$;
