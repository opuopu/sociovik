-- Access tests for 20261216090000_post_metrics.sql.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
CREATE TEMP TABLE t_results (name text, ok boolean, detail text);
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role) VALUES
 ('00000000-0000-4000-8000-00000000000a', 'owner@sec.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000000b', 'attacker@sec.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000000c', 'creator@sec.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000000d', 'member@sec.example', now(), 'authenticated', 'authenticated');
INSERT INTO public.workspaces (id, name, owner_id) VALUES
 ('00000000-0000-4000-8000-0000000000f1', 'Sec WS', '00000000-0000-4000-8000-00000000000a');
INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES
 ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000a', 'admin', 'active'),
 ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000c', 'content_creator', 'active'),
 ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000d', 'content_creator', 'active');
-- d1 belongs to the creator, d2 to the attacker.
INSERT INTO public.social_accounts (id, user_id, platform, account_username, external_id, is_active, connection_status) VALUES
 ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-00000000000c', 'facebook', 'c', '1', true, 'connected'),
 ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-00000000000b', 'facebook', 'b', '2', true, 'connected');
-- The creator's account is shared, and only the creator and the owner have the analytics right (ADR-007).
UPDATE public.workspace_members SET permissions = ARRAY['analytics'] WHERE user_id = '00000000-0000-4000-8000-00000000000c';
UPDATE public.social_accounts SET workspace_id = '00000000-0000-4000-8000-0000000000f1' WHERE id = '00000000-0000-4000-8000-0000000000d1';
-- e1: creator's post in the workspace. e2: creator's post outside it. e3: attacker's post that points at
-- the creator's account. e4: too old. e5: not published. e6: no id from the network.
INSERT INTO public.publishing_posts (id, user_id, workspace_id, social_account_id, platform, content, status, published_at, external_post_id) VALUES
 ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000c', '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000d1', 'facebook', 'x', 'published', now(), '1_1'),
 ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-00000000000c', NULL, '00000000-0000-4000-8000-0000000000d1', 'facebook', 'x', 'published', now(), '1_2'),
 ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-00000000000b', NULL, '00000000-0000-4000-8000-0000000000d1', 'facebook', 'x', 'published', now(), '1_3'),
 ('00000000-0000-4000-8000-0000000000e4', '00000000-0000-4000-8000-00000000000c', NULL, '00000000-0000-4000-8000-0000000000d1', 'facebook', 'x', 'published', now() - interval '31 days', '1_4'),
 ('00000000-0000-4000-8000-0000000000e5', '00000000-0000-4000-8000-00000000000c', NULL, '00000000-0000-4000-8000-0000000000d1', 'facebook', 'x', 'draft', NULL, '1_5'),
 ('00000000-0000-4000-8000-0000000000e6', '00000000-0000-4000-8000-00000000000c', NULL, '00000000-0000-4000-8000-0000000000d1', 'facebook', 'x', 'published', now(), '');
INSERT INTO public.post_metrics (post_id, user_id, platform, likes, synced_at) VALUES
 ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000c', 'facebook', 5, now()),
 ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-00000000000c', 'facebook', 6, now());
INSERT INTO public.post_metrics_daily (post_id, day, likes) VALUES
 ('00000000-0000-4000-8000-0000000000e1', current_date, 5),
 ('00000000-0000-4000-8000-0000000000e2', current_date, 6);
INSERT INTO public.account_metrics (account_id, user_id, platform, followers, attempted_at) VALUES
 ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-00000000000c', 'facebook', 10, now() - interval '2 hours');
INSERT INTO public.account_metrics_daily (account_id, day, followers) VALUES
 ('00000000-0000-4000-8000-0000000000d1', current_date, 10);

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
  e1 text := '00000000-0000-4000-8000-0000000000e1';
  e2 text := '00000000-0000-4000-8000-0000000000e2';
  d1 text := '00000000-0000-4000-8000-0000000000d1';
  d2 text := '00000000-0000-4000-8000-0000000000d2';
  t text;
  got uuid;
BEGIN
  FOREACH t IN ARRAY ARRAY['post_metrics', 'post_metrics_daily'] LOOP
    PERFORM pg_temp.attempt(t || ': author reads workspace post', c, 'allowed', format('SELECT 1 FROM %I WHERE post_id=%L', t, e1));
    PERFORM pg_temp.attempt(t || ': author reads other post', c, 'allowed', format('SELECT 1 FROM %I WHERE post_id=%L', t, e2));
    PERFORM pg_temp.attempt(t || ': workspace owner reads workspace post', o, 'allowed', format('SELECT 1 FROM %I WHERE post_id=%L', t, e1));
    PERFORM pg_temp.attempt(t || ': member without the analytics option reads nothing', m, 'denied', format('SELECT 1 FROM %I WHERE post_id=%L', t, e1));
    PERFORM pg_temp.attempt(t || ': member cannot read post outside it', m, 'denied', format('SELECT 1 FROM %I WHERE post_id=%L', t, e2));
    PERFORM pg_temp.attempt(t || ': outsider reads nothing', a, 'denied', format('SELECT 1 FROM %I WHERE post_id IN (%L,%L)', t, e1, e2));
    PERFORM pg_temp.attempt(t || ': anon reads nothing', '', 'denied', format('SELECT 1 FROM %I', t));
    PERFORM pg_temp.attempt(t || ': author cannot update', c, 'denied', format('UPDATE %I SET likes=999 WHERE post_id=%L', t, e1));
    PERFORM pg_temp.attempt(t || ': author cannot delete', c, 'denied', format('DELETE FROM %I WHERE post_id=%L', t, e1));
  END LOOP;
  PERFORM pg_temp.attempt('author cannot insert post counts', c, 'denied',
    format('INSERT INTO post_metrics(post_id,user_id,platform,likes) VALUES (''00000000-0000-4000-8000-0000000000e6'',%L,''facebook'',999)', c));
  PERFORM pg_temp.attempt('author cannot insert a snapshot', c, 'denied',
    format('INSERT INTO post_metrics_daily(post_id,day,likes) VALUES (%L,''2020-01-01'',999)', e1));

  FOREACH t IN ARRAY ARRAY['account_metrics', 'account_metrics_daily'] LOOP
    PERFORM pg_temp.attempt(t || ': account owner reads', c, 'allowed', format('SELECT 1 FROM %I WHERE account_id=%L', t, d1));
    PERFORM pg_temp.attempt(t || ': others read nothing', a, 'denied', format('SELECT 1 FROM %I WHERE account_id=%L', t, d1));
    PERFORM pg_temp.attempt(t || ': anon reads nothing', '', 'denied', format('SELECT 1 FROM %I', t));
    PERFORM pg_temp.attempt(t || ': account owner cannot update', c, 'denied', format('UPDATE %I SET followers=999 WHERE account_id=%L', t, d1));
    PERFORM pg_temp.attempt(t || ': account owner cannot delete', c, 'denied', format('DELETE FROM %I WHERE account_id=%L', t, d1));
  END LOOP;
  PERFORM pg_temp.attempt('account owner cannot insert a follower snapshot', c, 'denied',
    format('INSERT INTO account_metrics_daily(account_id,day,followers) VALUES (%L,''2020-01-01'',999)', d1));

  PERFORM pg_temp.attempt('user cannot claim accounts', a, 'denied', 'SELECT * FROM claim_metric_account(ARRAY[''facebook''])');
  PERFORM pg_temp.attempt('user cannot list posts of an account', a, 'denied', format('SELECT * FROM metric_posts_for_account(%L)', d1));
  PERFORM pg_temp.attempt('user cannot start the sync', a, 'denied', 'SELECT invoke_sync_metrics()');
  PERFORM pg_temp.attempt('anon cannot start the sync', '', 'denied', 'SELECT invoke_sync_metrics()');
  PERFORM pg_temp.attempt('anon cannot call the access check', '', 'denied', format('SELECT can_read_post_metrics(%L)', e1));

  UPDATE public.workspace_members SET status = 'suspended' WHERE user_id = m::uuid;
  PERFORM pg_temp.attempt('suspended member reads nothing', m, 'denied', format('SELECT 1 FROM post_metrics WHERE post_id=%L', e1));

  INSERT INTO t_results SELECT 'only own, recent, published posts are read',
    (SELECT array_agg(external_id ORDER BY external_id) FROM public.metric_posts_for_account(d1::uuid)) IS NOT DISTINCT FROM ARRAY['1_1', '1_2'], '';

  -- Other accounts are taken out of the way; the final exception brings them back.
  UPDATE public.social_accounts SET is_active = false WHERE id NOT IN (d1::uuid, d2::uuid);
  SELECT account_id INTO got FROM public.claim_metric_account(ARRAY['facebook']);
  INSERT INTO t_results VALUES ('an account that was never read comes first', got IS NOT DISTINCT FROM d2::uuid, got::text);
  SELECT account_id INTO got FROM public.claim_metric_account(ARRAY['facebook']);
  INSERT INTO t_results VALUES ('then the one that waited longest', got IS NOT DISTINCT FROM d1::uuid, got::text);
  SELECT account_id INTO got FROM public.claim_metric_account(ARRAY['facebook']);
  INSERT INTO t_results VALUES ('no account is read twice in an hour', got IS NULL, got::text);
  UPDATE public.account_metrics SET attempted_at = now() - interval '2 hours', next_sync_at = now() + interval '1 hour';
  SELECT account_id INTO got FROM public.claim_metric_account(ARRAY['facebook']);
  INSERT INTO t_results VALUES ('an account that backs off is skipped', got IS NULL, got::text);

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(detail, 90)) ORDER BY ok, name) FROM t_results);
END $$;
