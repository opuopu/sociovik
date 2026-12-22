-- Tests for 20261223210000_notification_prefs.sql. Always ends by raising an exception with the results.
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
-- 0a owner/admin, 0b member (author), 0f outsider
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.ids('#' || x)::uuid, 'u' || x || '@notifprefs.example', now(), 'authenticated', 'authenticated'
FROM unnest(ARRAY['0a', '0b', '0f']) x;
DO $$
BEGIN
  EXECUTE pg_temp.ids($q$
    INSERT INTO public.workspaces (id, name, owner_id, timezone) VALUES ('#f1', 'Prefs WS', '#0a', 'UTC'), ('#f2', 'Other WS', '#0f', 'UTC');
    INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
      ('#f1', '#0a', 'admin', 'active', '{}'), ('#f1', '#0b', 'content_creator', 'active', '{}');
  $q$);
END $$;

DO $$
DECLARE r jsonb; cnt int;
BEGIN
  -- route defaults (this is what the app did before)
  r := public.notification_route(pg_temp.ids('#0a')::uuid, pg_temp.ids('#f1')::uuid, 'post_failed');
  INSERT INTO t_results (name, ok, detail) VALUES ('default: in-app row, no email', r = '{"in_app": true, "email": null}', r::text);
  r := public.notification_route(pg_temp.ids('#0a')::uuid, pg_temp.ids('#f1')::uuid, 'approval_reminder');
  INSERT INTO t_results (name, ok, detail) VALUES ('daily approval reminder is off by default', r = '{"in_app": false, "email": null}', r::text);
  r := public.notification_route(pg_temp.ids('#0a')::uuid, pg_temp.ids('#f1')::uuid, 'plan_renewed');
  INSERT INTO t_results (name, ok, detail) VALUES ('event outside the groups keeps the old behaviour', r = '{"in_app": true, "email": null}', r::text);

  PERFORM pg_temp.expect('person saves own settings', '0a', 'ok', $s$INSERT INTO notification_prefs (workspace_id, prefs) VALUES ('#f1', '{"posting_errors": {"on": false}, "account_disconnected": {"channel": "both", "frequency": "daily"}, "inbox_messages": {"channel": "email"}, "pending_review": {"sent_back": false}}') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('settings must be an object', '0b', 'check', $s$INSERT INTO notification_prefs (workspace_id, prefs) VALUES ('#f1', '[1]') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('no settings for a workspace of others', '0a', 'rls', $s$INSERT INTO notification_prefs (workspace_id, prefs) VALUES ('#f2', '{}') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('cannot write as another person', '0b', 'rls', $s$INSERT INTO notification_prefs (user_id, workspace_id, prefs) VALUES ('#0a', '#f1', '{}') RETURNING 'ok'$s$);
  PERFORM pg_temp.expect('person reads own settings only', '0b', '0', 'SELECT count(*)::text FROM notification_prefs');
  PERFORM pg_temp.expect('anon cannot read settings', '', 'no privilege', 'SELECT count(*)::text FROM notification_prefs');
  PERFORM pg_temp.expect('member cannot read the email queue', '0a', 'no privilege', 'SELECT count(*)::text FROM notification_email_queue');
  PERFORM pg_temp.expect('member cannot call the route', '0a', 'no privilege', $s$SELECT public.notification_route('#0a', '#f1', 'post_failed')::text$s$);
  PERFORM pg_temp.expect('member cannot take email batches', '0a', 'no privilege', 'SELECT public.claim_notification_batches(5)::text');

  r := public.notification_route(pg_temp.ids('#0a')::uuid, pg_temp.ids('#f1')::uuid, 'post_failed');
  INSERT INTO t_results (name, ok, detail) VALUES ('group off: nothing', r = '{"in_app": false, "email": null}', r::text);
  r := public.notification_route(pg_temp.ids('#0a')::uuid, pg_temp.ids('#f1')::uuid, 'account_disconnected');
  INSERT INTO t_results (name, ok, detail) VALUES ('both + daily summary', r = '{"in_app": true, "email": "daily"}', r::text);
  r := public.notification_route(pg_temp.ids('#0a')::uuid, pg_temp.ids('#f1')::uuid, 'inbox_message');
  INSERT INTO t_results (name, ok, detail) VALUES ('inbox email only, hourly', r = '{"in_app": false, "email": "hourly"}', r::text);
  r := public.notification_route(pg_temp.ids('#0a')::uuid, pg_temp.ids('#f1')::uuid, 'post_rejected');
  INSERT INTO t_results (name, ok, detail) VALUES ('"sent back" switch off', r = '{"in_app": false, "email": null}', r::text);

  -- push_notification follows the route
  PERFORM public.push_notification(pg_temp.ids('#0a')::uuid, pg_temp.ids('#f1')::uuid, 'publish_failed', 'post_failed', NULL, ARRAY['p1'], 't', 'm', '%s', 'ms', '/dashboard');
  SELECT count(*) INTO cnt FROM notifications WHERE user_id = pg_temp.ids('#0a')::uuid;
  INSERT INTO t_results (name, ok, detail) VALUES ('off: no in-app row', cnt = 0, cnt::text);
  PERFORM public.push_notification(pg_temp.ids('#0a')::uuid, pg_temp.ids('#f1')::uuid, 'general', 'account_disconnected', NULL, ARRAY['a1'], 'Acc off', 'm', '%s', 'ms', '/dashboard/accounts');
  SELECT count(*) INTO cnt FROM notifications WHERE user_id = pg_temp.ids('#0a')::uuid;
  INSERT INTO t_results (name, ok, detail) VALUES ('both: in-app row written', cnt = 1, cnt::text);
  SELECT count(*) INTO cnt FROM notification_email_queue WHERE user_id = pg_temp.ids('#0a')::uuid AND mode = 'daily';
  INSERT INTO t_results (name, ok, detail) VALUES ('both: daily email queued', cnt = 1, cnt::text);
  PERFORM public.push_notification(pg_temp.ids('#0a')::uuid, pg_temp.ids('#f1')::uuid, 'general', 'inbox_message', 'x', ARRAY['i1'], 'New message', 'm', '%s', 'ms', '/dashboard/inbox');
  SELECT count(*) INTO cnt FROM notifications WHERE user_id = pg_temp.ids('#0a')::uuid;
  INSERT INTO t_results (name, ok, detail) VALUES ('email only: no extra in-app row', cnt = 1, cnt::text);
  SELECT count(*) INTO cnt FROM notification_email_queue WHERE user_id = pg_temp.ids('#0a')::uuid AND mode = 'hourly';
  INSERT INTO t_results (name, ok, detail) VALUES ('email only: hourly email queued', cnt = 1, cnt::text);

  -- batches: hourly goes now, daily goes once
  r := public.claim_notification_batches(10);
  INSERT INTO t_results (name, ok, detail) VALUES ('two batches taken', jsonb_array_length(r) = 2, r::text);
  r := public.claim_notification_batches(10);
  INSERT INTO t_results (name, ok, detail) VALUES ('taken rows are not taken twice', jsonb_array_length(r) = 0, r::text);
  UPDATE notification_email_queue SET claimed_at = NULL;
  PERFORM public.finish_notification_batch(ARRAY(SELECT id FROM notification_email_queue WHERE mode = 'daily'), 'sent');
  PERFORM public.push_notification(pg_temp.ids('#0a')::uuid, pg_temp.ids('#f1')::uuid, 'general', 'account_disconnected', 'k2', ARRAY['a2'], 'Acc 2', 'm', '%s', 'ms', '/dashboard/accounts');
  r := public.claim_notification_batches(10);
  INSERT INTO t_results (name, ok, detail) VALUES ('second daily summary waits 23 hours', NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r) b WHERE b->>'mode' = 'daily'), r::text);

  -- the claim in email_sends
  r := public.claim_notification_email(pg_temp.ids('#f1')::uuid, pg_temp.ids('#0a')::uuid, 'k1');
  INSERT INTO t_results (name, ok, detail) VALUES ('email claimed once', r->>'state' = 'claimed', r::text);
  r := public.claim_notification_email(pg_temp.ids('#f1')::uuid, pg_temp.ids('#0a')::uuid, 'k1');
  INSERT INTO t_results (name, ok, detail) VALUES ('same batch is a duplicate', r->>'state' = 'duplicate', r::text);
  r := public.claim_notification_email(pg_temp.ids('#f1')::uuid, pg_temp.ids('#0f')::uuid, 'k3');
  INSERT INTO t_results (name, ok, detail) VALUES ('non-member gets no email', r->>'state' = 'invalid', r::text);

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', CASE WHEN ok THEN '' ELSE left(detail, 300) END) ORDER BY ok, n) FROM t_results);
END $$;
