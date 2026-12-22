-- Tests for 20261223120000_queue_templates.sql. Ends by raising an exception with the results: nothing is saved.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);
CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-0000000000' || p)::uuid $$;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
END $$;
CREATE FUNCTION pg_temp.check_(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, coalesce(p_ok, false), CASE WHEN p_ok THEN '' ELSE p_detail END) $$;

-- 0a owner/admin, 0b manager, 0c content creator (account d1 only), 0f outsider
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.u(x), 'q' || x || '@queue.example', now(), 'authenticated', 'authenticated' FROM unnest(ARRAY['0a','0b','0c','0f']) x;
INSERT INTO public.workspaces (id, name, owner_id, timezone) VALUES (pg_temp.u('f1'), 'Queue WS', pg_temp.u('0a'), 'America/New_York');
INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
  (pg_temp.u('f1'), pg_temp.u('0a'), 'admin', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0b'), 'manager', 'active', '{analytics,inbox,library}'),
  (pg_temp.u('f1'), pg_temp.u('0c'), 'content_creator', 'active', '{}');
INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, external_id, access_token, is_active, connection_status) VALUES
  (pg_temp.u('d1'), pg_temp.u('0a'), pg_temp.u('f1'), 'facebook', 'd1', 'x1', 'T', true, 'connected'),
  (pg_temp.u('d2'), pg_temp.u('0a'), pg_temp.u('f1'), 'facebook', 'd2', 'x2', 'T', true, 'connected'),
  (pg_temp.u('d3'), pg_temp.u('0a'), pg_temp.u('f1'), 'facebook', 'd3', 'x3', 'T', true, 'connected');
INSERT INTO public.member_account_access (workspace_id, user_id, account_id) VALUES (pg_temp.u('f1'), pg_temp.u('0c'), pg_temp.u('d1'));

DO $$
DECLARE r text; n int; a uuid; b uuid; c uuid; s timestamptz[]; p1 uuid := pg_temp.u('b1'); p2 uuid := pg_temp.u('b2');
BEGIN
  -- every old named queue has a template with the same id
  PERFORM pg_temp.check_('old queues were copied',
    NOT EXISTS (SELECT 1 FROM post_queues q WHERE btrim(q.name) <> '' AND NOT EXISTS (SELECT 1 FROM queue_templates t WHERE t.id = q.id)));

  -- rights to manage
  PERFORM pg_temp.as_user('0c');
  BEGIN PERFORM save_queue_template(NULL, pg_temp.u('f1'), 'X', '[]', false); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('content creator cannot save a template', r = 'Not allowed', r);
  PERFORM pg_temp.as_user('0f');
  BEGIN PERFORM save_queue_template(NULL, pg_temp.u('f1'), 'X', '[]', false); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('outsider cannot save a template', r = 'Not allowed', r);

  -- create: first template becomes the default
  PERFORM pg_temp.as_user('0a');
  a := save_queue_template(NULL, pg_temp.u('f1'), 'Weekdays', '[{"weekday":1,"time":"09:00"},{"weekday":3,"time":"09:00"},{"weekday":1,"time":"09:00"}]', false);
  RESET ROLE;
  PERFORM pg_temp.check_('first template is the default', (SELECT is_default FROM queue_templates WHERE id = a));
  PERFORM pg_temp.check_('duplicate times are stored once', (SELECT count(*) = 2 FROM queue_template_slots WHERE template_id = a));

  -- validation
  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM save_queue_template(NULL, pg_temp.u('f1'), ' weekdays ', '[]', false); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('same name is refused', r = 'A template with this name exists', r);
  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM save_queue_template(NULL, pg_temp.u('f1'), 'Bad', '[{"weekday":8,"time":"09:00"}]', false); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('weekday 8 is refused', r = 'Times are not valid', r);
  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM save_queue_template(NULL, pg_temp.u('f1'), 'Bad', '[{"weekday":1,"time":"25:00"}]', false); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('time 25:00 is refused', r = 'Times are not valid', r);
  PERFORM pg_temp.as_user('0b');
  -- manager may create. B: Sunday 02:30 and Monday 09:00
  b := save_queue_template(NULL, pg_temp.u('f1'), 'Sunday night', '[{"weekday":7,"time":"02:30"},{"weekday":1,"time":"09:00"}]', false);
  RESET ROLE;
  PERFORM pg_temp.check_('manager can create, not default', (SELECT NOT is_default FROM queue_templates WHERE id = b));

  -- next slot: default template for account d1, Monday 2 March 2026 07:00 New York (12:00 UTC)
  PERFORM pg_temp.as_user('0c');
  SELECT array_agg(x ORDER BY x) INTO s FROM next_queue_slots(pg_temp.u('d1'), pg_temp.u('f1'), 3, '2026-03-02 12:00:00+00') x;
  RESET ROLE;
  PERFORM pg_temp.check_('next slots follow the grid in workspace time (EST)',
    s = ARRAY['2026-03-02 14:00:00+00', '2026-03-04 14:00:00+00', '2026-03-09 13:00:00+00']::timestamptz[], s::text);
  -- the last one is after the change to summer time: 09:00 is 13:00 UTC

  -- a taken slot is skipped; a cancelled post does not hold its slot
  INSERT INTO publishing_posts (id, user_id, workspace_id, social_account_id, platform, content, status, scheduled_at) VALUES
    (p1, pg_temp.u('0a'), pg_temp.u('f1'), pg_temp.u('d1'), 'facebook', 'x', 'scheduled', '2026-03-02 14:00:00+00'),
    (pg_temp.u('b3'), pg_temp.u('0a'), pg_temp.u('f1'), pg_temp.u('d1'), 'facebook', 'x', 'cancelled', '2026-03-04 14:00:00+00');
  PERFORM pg_temp.as_user('0c');
  SELECT array_agg(x ORDER BY x) INTO s FROM next_queue_slots(pg_temp.u('d1'), pg_temp.u('f1'), 1, '2026-03-02 12:00:00+00') x;
  RESET ROLE;
  PERFORM pg_temp.check_('taken slot skipped, cancelled post frees its slot', s = ARRAY['2026-03-04 14:00:00+00']::timestamptz[], s::text);
  -- another account with the same template is not affected by that post
  PERFORM pg_temp.as_user('0a');
  SELECT array_agg(x ORDER BY x) INTO s FROM next_queue_slots(pg_temp.u('d2'), pg_temp.u('f1'), 1, '2026-03-02 12:00:00+00') x;
  RESET ROLE;
  PERFORM pg_temp.check_('slots are per account', s = ARRAY['2026-03-02 14:00:00+00']::timestamptz[], s::text);

  -- assign template B to d2: its own grid, spring-forward gap (Sunday 8 March 02:30 does not exist)
  PERFORM pg_temp.as_user('0b');
  PERFORM set_template_accounts(b, ARRAY[pg_temp.u('d2')]);
  RESET ROLE;
  PERFORM pg_temp.check_('manager cannot assign an account they may not view', NOT EXISTS (SELECT 1 FROM queue_template_accounts WHERE account_id = pg_temp.u('d2')));
  PERFORM pg_temp.as_user('0a');
  PERFORM set_template_accounts(b, ARRAY[pg_temp.u('d2')]);
  RESET ROLE;
  PERFORM pg_temp.check_('admin assigns an account', EXISTS (SELECT 1 FROM queue_template_accounts WHERE account_id = pg_temp.u('d2') AND template_id = b));
  PERFORM pg_temp.as_user('0a');
  SELECT array_agg(x ORDER BY x) INTO s FROM next_queue_slots(pg_temp.u('d2'), pg_temp.u('f1'), 2, '2026-03-07 12:00:00+00') x;
  RESET ROLE;
  PERFORM pg_temp.check_('time inside the spring gap moves after the gap, Monday uses summer time',
    s = ARRAY['2026-03-08 07:30:00+00', '2026-03-09 13:00:00+00']::timestamptz[], s::text);
  -- autumn: Sunday 1 November 02:30 exists once (EST), slot after 1 Nov 00:00 local
  PERFORM pg_temp.as_user('0a');
  SELECT array_agg(x ORDER BY x) INTO s FROM next_queue_slots(pg_temp.u('d2'), pg_temp.u('f1'), 1, '2026-10-31 12:00:00+00') x;
  RESET ROLE;
  PERFORM pg_temp.check_('autumn change gives one slot at 02:30 local (07:30 UTC)', s = ARRAY['2026-11-01 07:30:00+00']::timestamptz[], s::text);

  -- rights on slots
  PERFORM pg_temp.as_user('0f');
  BEGIN PERFORM next_queue_slots(pg_temp.u('d1'), pg_temp.u('f1'), 1, now()); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('outsider cannot ask for slots', r = 'Not allowed', r);
  PERFORM pg_temp.as_user('0c');
  BEGIN PERFORM next_queue_slots(pg_temp.u('d2'), pg_temp.u('f1'), 1, now()); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('member cannot ask for slots of an account not assigned', r = 'Not allowed', r);
  PERFORM pg_temp.as_user('0a');
  BEGIN PERFORM queue_slots_internal(pg_temp.u('d1'), pg_temp.u('f1'), 1, now(), false); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('internal slot function is not callable by members', r = 'denied', r);

  -- members see assignments only of accounts they may view
  PERFORM pg_temp.as_user('0c');
  SELECT count(*) INTO n FROM queue_template_accounts;
  RESET ROLE;
  PERFORM pg_temp.check_('member does not see assignments of other accounts', n = 0, n::text);
  PERFORM pg_temp.as_user('0f');
  SELECT count(*) INTO n FROM queue_templates WHERE workspace_id = pg_temp.u('f1');
  RESET ROLE;
  PERFORM pg_temp.check_('outsider does not see templates', n = 0, n::text);

  -- default and delete
  PERFORM pg_temp.as_user('0a');
  BEGIN PERFORM delete_queue_template(a); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  PERFORM set_default_queue_template(b);
  RESET ROLE;
  PERFORM pg_temp.check_('default cannot be deleted while others exist', r = 'Make another template the default first', r);
  PERFORM pg_temp.check_('default moves to the other template', (SELECT is_default FROM queue_templates WHERE id = b) AND NOT (SELECT is_default FROM queue_templates WHERE id = a));
  PERFORM pg_temp.as_user('0a');
  PERFORM set_default_queue_template(a);
  PERFORM delete_queue_template(b);
  RESET ROLE;
  PERFORM pg_temp.check_('deleting a template removes its assignments', NOT EXISTS (SELECT 1 FROM queue_template_accounts WHERE account_id = pg_temp.u('d2')));
  PERFORM pg_temp.check_('default stays after deleting another template', (SELECT is_default FROM queue_templates WHERE id = a));
  PERFORM pg_temp.check_('account without assignment uses the default again', account_queue_template(pg_temp.u('d2'), pg_temp.u('f1')) = a);

  -- requeue: template C runs every day at 09:00 for d3
  PERFORM pg_temp.as_user('0a');
  c := save_queue_template(NULL, pg_temp.u('f1'), 'Daily', '[{"weekday":1,"time":"09:00"},{"weekday":2,"time":"09:00"},{"weekday":3,"time":"09:00"},{"weekday":4,"time":"09:00"},{"weekday":5,"time":"09:00"},{"weekday":6,"time":"09:00"},{"weekday":7,"time":"09:00"}]', false);
  PERFORM set_template_accounts(c, ARRAY[pg_temp.u('d3')]);
  SELECT array_agg(x ORDER BY x) INTO s FROM next_queue_slots(pg_temp.u('d3'), pg_temp.u('f1'), 4, now()) x;
  RESET ROLE;
  -- posts in slots 2 and 4 (slot 1 and 3 empty, as if their posts were deleted)
  INSERT INTO publishing_posts (id, user_id, workspace_id, social_account_id, platform, content, status, scheduled_at) VALUES
    (p2, pg_temp.u('0a'), pg_temp.u('f1'), pg_temp.u('d3'), 'facebook', 'x', 'scheduled', s[2]),
    (pg_temp.u('b4'), pg_temp.u('0a'), pg_temp.u('f1'), pg_temp.u('d3'), 'facebook', 'y', 'scheduled', s[4]);
  PERFORM pg_temp.as_user('0a');
  PERFORM mark_posts_queued(ARRAY[p2, pg_temp.u('b4')]);
  RESET ROLE;
  PERFORM pg_temp.check_('queued posts are marked with the template', (SELECT count(*) = 2 FROM publishing_posts WHERE queue_template_id = c));
  PERFORM pg_temp.check_('nothing shifted by itself', (SELECT scheduled_at = s[2] FROM publishing_posts WHERE id = p2));
  PERFORM pg_temp.as_user('0a');
  n := requeue_account_posts(pg_temp.u('d3'), pg_temp.u('f1'));
  RESET ROLE;
  PERFORM pg_temp.check_('requeue moves posts to the earliest slots in their order', n = 2
    AND (SELECT scheduled_at = s[1] FROM publishing_posts WHERE id = p2)
    AND (SELECT scheduled_at = s[2] FROM publishing_posts WHERE id = pg_temp.u('b4')), n::text);
  PERFORM pg_temp.as_user('0f');
  BEGIN PERFORM requeue_account_posts(pg_temp.u('d3'), pg_temp.u('f1')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('outsider cannot requeue', r = 'Not allowed', r);

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', detail) ORDER BY ok, t_results.name) FROM t_results);
END $$;
