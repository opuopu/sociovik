-- Tests for 20261222120000_notifications_and_post_list.sql.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
-- In the SQL texts #d1 stands for 00000000-0000-4000-8000-0000000000d1.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);

CREATE FUNCTION pg_temp.ids(p_sql text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(p_sql, '#([0-9a-f]{2})\M', '00000000-0000-4000-8000-0000000000\1', 'g') $$;
CREATE FUNCTION pg_temp.run(p_name text, p_role text, p_claims text, p_expect text, p_sql text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  PERFORM set_config('request.jwt.claims', p_claims, true);
  BEGIN
    EXECUTE format('SET LOCAL ROLE %I', p_role);
    EXECUTE pg_temp.ids(p_sql) INTO r;
  EXCEPTION WHEN OTHERS THEN
    r := CASE WHEN SQLERRM LIKE 'permission denied%' THEN 'no privilege' WHEN SQLERRM LIKE '%row-level security%' THEN 'rls' ELSE SQLERRM END;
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
CREATE FUNCTION pg_temp.server(p_name text, p_expect text, p_sql text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.run(p_name, 'service_role', '{"role":"service_role"}', p_expect, p_sql) $$;
-- Who got news since the last call: "0a:1 1a:1" is the end of the user id and the number of notifications. Then it is cleared.
CREATE FUNCTION pg_temp.told(p_name text, p_expect text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  SELECT coalesce(string_agg(u || ':' || c, ' ' ORDER BY u), '') INTO r
  FROM (SELECT right(user_id::text, 2) AS u, count(*) AS c FROM public.notifications WHERE user_id::text LIKE '00000000-0000-4000-8000-%' GROUP BY 1) q;
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, r = p_expect, CASE WHEN r <> p_expect THEN 'got ' || r ELSE '' END);
  DELETE FROM public.notifications WHERE user_id::text LIKE '00000000-0000-4000-8000-%';
END $$;
CREATE FUNCTION pg_temp.news(p_name text, p_user text, p_expect text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  SELECT string_agg(concat_ws(' | ', type, title, message, action_url), ' ## ' ORDER BY title) INTO r
  FROM public.notifications WHERE user_id = pg_temp.ids('#' || p_user)::uuid;
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, r IS NOT DISTINCT FROM p_expect, CASE WHEN r IS DISTINCT FROM p_expect THEN 'got ' || coalesce(r, 'null') ELSE '' END);
END $$;

-- 0a owner, 1a admin, 0b manager with d4, 2b manager without accounts, 0c scheduler, 2c scheduler with auto approve,
-- 0d client without options, 1d client with all options, 0e suspended manager, 0f outsider with an own workspace
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.ids('#' || x)::uuid, 'n' || x || '@note.example', now(), 'authenticated', 'authenticated'
FROM unnest(ARRAY['0a', '1a', '0b', '2b', '0c', '2c', '0d', '1d', '0e', '0f']) x;
DO $$
BEGIN
  EXECUTE pg_temp.ids($q$
    UPDATE public.users_profile SET full_name = 'Olga Owner' WHERE id = '#0a';
    UPDATE public.users_profile SET full_name = 'Cem Creator' WHERE id = '#0c';
    INSERT INTO public.workspaces (id, name, owner_id) VALUES ('#f1', 'Note WS', '#0a'), ('#f2', 'Other WS', '#0f');
    INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
      ('#f1', '#0a', 'admin', 'active', '{}'), ('#f1', '#1a', 'admin', 'active', '{}'),
      ('#f1', '#0b', 'manager', 'active', '{}'), ('#f1', '#2b', 'manager', 'active', '{}'),
      ('#f1', '#0c', 'content_creator', 'active', '{}'), ('#f1', '#2c', 'content_creator', 'active', '{auto_approve}'),
      ('#f1', '#0d', 'client', 'active', '{}'),
      ('#f1', '#1d', 'client', 'active', '{publish,connect_accounts,approve_posts,auto_approve}'),
      ('#f1', '#0e', 'manager', 'suspended', '{}');
    INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, account_display_name, external_id, is_active, connection_status) VALUES
      ('#d1', '#0a', '#f1', 'facebook', 'd1', 'Alpha', 'n1', true, 'connected'),
      ('#d3', '#0c', '#f1', 'instagram', 'd3', 'Charlie', 'n3', true, 'connected'),
      ('#d4', '#0a', '#f1', 'linkedin', 'd4', 'Delta', 'n4', true, 'connected'),
      ('#d5', '#0c', NULL, 'facebook', 'd5', 'Echo', 'n5', true, 'connected'),
      ('#d6', '#0f', '#f2', 'facebook', 'd6', 'Foxtrot', 'n6', true, 'connected');
    INSERT INTO public.account_groups (id, workspace_id, name, created_by) VALUES ('#91', '#f1', 'G one', '#0a'), ('#94', '#f2', 'G x', '#0f');
    INSERT INTO public.account_group_members (group_id, account_id, added_by) VALUES ('#91', '#d4', '#0a'), ('#94', '#d6', '#0f');
    INSERT INTO public.member_account_access (workspace_id, user_id, account_id)
      SELECT '#f1', u::uuid, '#d4' FROM unnest(ARRAY['#0b', '#0c', '#2c', '#0d', '#1d', '#0e']) u;
  $q$);
END $$;

DO $$
DECLARE
  t text; v text; w text; started timestamptz;
  lst text := 'SELECT coalesce(string_agg(right(x->>''id'', 2), '',''), '''') FROM jsonb_array_elements(list_workspace_posts(''#f1'', %L, %L, %L, %L, %L, NULL, NULL, %L, 50, 0)->''posts'') x';
BEGIN
  -- ==================== Accounts ====================
  PERFORM pg_temp.told('connected: owner, admins and who connected it; several at once are one', '0a:1 0c:2 0f:1 1a:1');
  PERFORM pg_temp.server('one more account', 'd9', 'INSERT INTO social_accounts (id, user_id, workspace_id, platform, account_username, external_id, last_connected_by) VALUES (''#d9'', ''#0b'', ''#f1'', ''twitter'', ''nine'', ''n9'', ''#0b'') RETURNING right(id::text, 2)');
  PERFORM pg_temp.news('connected: text', '1a', 'general | nine was connected | X account. | /dashboard/accounts');
  PERFORM pg_temp.told('connected: one account', '0a:1 0b:1 1a:1');
  PERFORM pg_temp.server('token expires', 'd4', 'UPDATE social_accounts SET connection_status = ''expired'' WHERE id = ''#d4'' RETURNING right(id::text, 2)');
  PERFORM pg_temp.news('expired: text', '0b', 'general | Delta needs to be reconnected | LinkedIn account. Posts to it will fail until it is connected again. | /dashboard/accounts');
  PERFORM pg_temp.told('expired: only who may use it and may connect', '0a:1 0b:1 1a:1 1d:1');
  PERFORM pg_temp.server('expired again and new numbers', 'd4', 'UPDATE social_accounts SET connection_status = ''error'', followers_count = 5 WHERE id = ''#d4'' RETURNING right(id::text, 2)');
  PERFORM pg_temp.told('still not connected: no second message', '');
  PERFORM pg_temp.server('reconnected', 'd4', 'UPDATE social_accounts SET connection_status = ''connected'' WHERE id = ''#d4'' RETURNING right(id::text, 2)');
  PERFORM pg_temp.told('reconnected', '0a:1 0b:1 1a:1 1d:1');
  PERFORM pg_temp.server('private account expires', 'd5', 'UPDATE social_accounts SET connection_status = ''expired'' WHERE id = ''#d5'' RETURNING right(id::text, 2)');
  PERFORM pg_temp.told('private account: only its owner', '0c:1');
  PERFORM pg_temp.server('disconnect', 'd1', 'UPDATE social_accounts SET connection_status = ''error'', is_active = false WHERE id = ''#d1'' RETURNING right(id::text, 2)');
  PERFORM pg_temp.news('disconnected: text', '0a', 'general | Alpha was disconnected | Facebook account. Scheduled posts to it will fail. | /dashboard/accounts');
  PERFORM pg_temp.told('disconnected', '0a:1 1a:1');
  PERFORM pg_temp.expect('remove an account that was already disconnected, and one more', '0a', '2', 'SELECT remove_accounts(''#f1'', ARRAY[''#d1'', ''#d9'']::uuid[])::text');
  PERFORM pg_temp.news('removed: only the one that was connected', '1a', 'general | nine was disconnected | X account. Scheduled posts to it will fail. | /dashboard/accounts');
  PERFORM pg_temp.told('removed: also who connected it', '0a:1 0b:1 1a:1');
  PERFORM pg_temp.server('back to normal', '1', 'WITH a AS (INSERT INTO social_accounts (id, user_id, workspace_id, platform, account_username, account_display_name, external_id) VALUES (''#d1'', ''#0a'', ''#f1'', ''facebook'', ''d1'', ''Alpha'', ''n1'') RETURNING id), b AS (UPDATE social_accounts SET connection_status = ''connected'' WHERE id = ''#d5'') SELECT count(*)::text FROM a');
  DELETE FROM public.notifications WHERE user_id::text LIKE '00000000-0000-4000-8000-%';

  -- ==================== Sent for approval, approved, rejected ====================
  EXECUTE pg_temp.ids($q$INSERT INTO public.publishing_posts (id, user_id, workspace_id, social_account_id, platform, content, status, scheduled_at)
    SELECT ('00000000-0000-4000-8000-000000001' || lpad(g::text, 3, '0'))::uuid, '#0c', '#f1', '#d4', 'linkedin', 'bulk ' || g, 'draft', now() + interval '1 day'
    FROM generate_series(1, 200) g$q$);
  started := clock_timestamp();
  PERFORM pg_temp.expect('200 posts are sent for approval', '0c', '200', 'SELECT submit_posts_for_approval(ARRAY(SELECT id FROM publishing_posts WHERE content LIKE ''bulk %''))::text');
  INSERT INTO t_results (name, ok, detail) SELECT '200 posts within 2 seconds', d < interval '2 seconds', d::text FROM (SELECT clock_timestamp() - started AS d) x;
  PERFORM pg_temp.news('waiting: 200 posts, one message', '0b', 'approval_request | Cem Creator sent 200 posts for approval | Open Approvals to read them. | /dashboard/approvals');
  SELECT string_agg(right(u.id::text, 2) || ':1', ' ' ORDER BY right(u.id::text, 2)) INTO v FROM auth.users u
  WHERE u.id::text LIKE '00000000-0000-4000-8000-%' AND u.id <> pg_temp.ids('#0c')::uuid
    AND public.can_review_post(u.id, pg_temp.ids('#f1')::uuid, pg_temp.ids('#0c')::uuid, pg_temp.ids('#d4')::uuid);
  INSERT INTO t_results (name, ok, detail) VALUES ('waiting: the approvers are as expected', v = '0a:1 0b:1 1a:1 1d:1', v);
  PERFORM pg_temp.told('waiting: the same people as can_review_post', v);
  EXECUTE pg_temp.ids($q$INSERT INTO public.publishing_posts (id, user_id, workspace_id, social_account_id, platform, content, status, scheduled_at) VALUES
    ('#a1', '#0c', '#f1', '#d3', 'instagram', 'hello', 'draft', now() + interval '1 day'),
    ('#a2', '#0c', '#f1', '#d3', 'instagram', 'hello', 'draft', now() + interval '1 day'),
    ('#a3', '#0c', '#f1', '#d4', 'linkedin', 'hello', 'draft', now() + interval '1 day')$q$);
  PERFORM pg_temp.expect('one post', '0c', '1', 'SELECT submit_posts_for_approval(ARRAY[''#a1'']::uuid[])::text');
  PERFORM pg_temp.news('waiting: one post', '1a', 'approval_request | Cem Creator sent a post for approval | Instagram, Charlie: hello | /dashboard/approvals');
  PERFORM pg_temp.expect('sent twice changes nothing', '0c', '0', 'SELECT submit_posts_for_approval(ARRAY[''#a1'']::uuid[])::text');
  PERFORM pg_temp.expect('one more a moment later', '0c', '1', 'SELECT submit_posts_for_approval(ARRAY[''#a2'']::uuid[])::text');
  PERFORM pg_temp.news('waiting: added to the unread message', '1a', 'approval_request | Cem Creator sent 2 posts for approval | Open Approvals to read them. | /dashboard/approvals');
  PERFORM pg_temp.told('waiting: a manager who may not use the account is not told', '0a:1 1a:1');
  PERFORM pg_temp.expect('approve', '0a', 'scheduled', 'SELECT review_post(''#a1'', ''approved'', NULL, (SELECT approval_requested_at FROM list_posts_to_review(''#f1'', 1000, 0) WHERE id = ''#a1''))');
  PERFORM pg_temp.news('approved: the author', '0c', 'approval_approved | Your post was approved | Instagram, Charlie. Approved by Olga Owner. It goes out at its planned time. | /dashboard/publish/scheduled');
  PERFORM pg_temp.told('approved: nobody else', '0c:1');
  PERFORM pg_temp.expect('reject', '0a', 'draft', 'SELECT review_post(''#a2'', ''rejected'', ''Fix it'', (SELECT approval_requested_at FROM list_posts_to_review(''#f1'', 1000, 0) WHERE id = ''#a2''))');
  PERFORM pg_temp.news('rejected: with the note', '0c', 'approval_rejected | Your post was rejected | Instagram, Charlie. Rejected by Olga Owner: Fix it | /dashboard/drafts');
  PERFORM pg_temp.told('rejected: nobody else', '0c:1');
  PERFORM pg_temp.expect('the author changes a waiting post', '0c', 'none', 'UPDATE publishing_posts SET content = ''new'' WHERE content = ''bulk 1'' RETURNING approval_status');
  PERFORM pg_temp.told('a change is no news', '');

  -- ==================== Failed ====================
  UPDATE public.publishing_posts SET status = 'publishing' WHERE id = pg_temp.ids('#a1')::uuid;
  UPDATE public.publishing_queue SET status = 'processing', attempts = 1 WHERE post_id = pg_temp.ids('#a1')::uuid;
  INSERT INTO public.publishing_queue (post_id, user_id, platform, process_after, status, attempts)
    SELECT pg_temp.ids('#a1')::uuid, pg_temp.ids('#0c')::uuid, 'instagram', now(), 'processing', 1
    WHERE NOT EXISTS (SELECT 1 FROM public.publishing_queue WHERE post_id = pg_temp.ids('#a1')::uuid AND status = 'processing');
  PERFORM pg_temp.server('the scheduler records a retry', 'scheduled', 'SELECT finish_publishing_job((SELECT id FROM publishing_queue WHERE post_id = ''#a1'' AND status = ''processing''), false, '''', '''', ''{}'', ''Busy'', now() + interval ''5 minutes'')');
  PERFORM pg_temp.told('a retry is no news', '');
  UPDATE public.publishing_queue SET status = 'processing' WHERE post_id = pg_temp.ids('#a1')::uuid AND status = 'pending';
  PERFORM pg_temp.server('the scheduler records a final failure', 'failed', 'SELECT finish_publishing_job((SELECT id FROM publishing_queue WHERE post_id = ''#a1'' AND status = ''processing''), false, '''', '''', ''{}'', ''Image too large'', NULL)');
  t := 'WITH n AS (INSERT INTO notifications (user_id, workspace_id, type, title, message, metadata) VALUES (''#0c'', ''#f1'', ''publish_failed'', ''t'', ''m'', ''{"post_id": "#%s", "platform": "instagram"}'') RETURNING 1) SELECT count(*)::text FROM n';
  PERFORM pg_temp.server('the message of the scheduler is dropped', '0', format(t, 'a1'));
  PERFORM pg_temp.server('the message about an unknown failure stays', '1', format(t, 'a9'));
  DELETE FROM public.notifications WHERE title = 't' AND user_id = pg_temp.ids('#0c')::uuid;
  PERFORM pg_temp.news('failed: one message with the reason', '0c', 'publish_failed | Your Instagram post was not published | Instagram, Charlie: Image too large | /dashboard/publish/failed');
  PERFORM pg_temp.server('"Publish now" fails', 'failed', 'UPDATE publishing_posts SET status = ''failed'', error_message = ''No access'' WHERE id = ''#a3'' RETURNING status');
  PERFORM pg_temp.news('failed: the second one is added', '0c', 'publish_failed | 2 posts were not published | Open Failed posts and read each reason before you try again. | /dashboard/publish/failed');
  UPDATE public.notifications SET is_read = true WHERE user_id = pg_temp.ids('#0c')::uuid;
  UPDATE public.publishing_posts SET status = 'publishing' WHERE id = pg_temp.ids('#a3')::uuid;
  UPDATE public.publishing_posts SET status = 'failed', error_message = 'x. The post may already be live. Check the account before you try again.' WHERE id = pg_temp.ids('#a3')::uuid;
  PERFORM pg_temp.told('failed: news after the first was read is a new message, only for the author', '0c:2');

  -- ==================== News never stops the work ====================
  PERFORM pg_temp.server('a wrong notification gives no error', '', 'SELECT push_notification(''#0c'', NULL, ''wrong type'', ''e'', NULL, ARRAY[''1''], ''t'', ''m'', ''t'', ''m'', ''/dashboard'')::text');
  PERFORM pg_temp.told('and writes nothing', '');

  -- ==================== Notifications of members ====================
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.ids('#1a'), 'role', 'authenticated')::text, true);
  EXECUTE pg_temp.ids('INSERT INTO notifications (user_id, workspace_id, type, title, metadata) VALUES (''#0c'', ''#f1'', ''task_assigned'', ''Task'', ''{"key": "post_failed:#f1", "items": ["#a3"], "event": "post_failed", "k": 1}'')');
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM pg_temp.server('it cannot pass for one of ours', '{"k": 1}', 'SELECT metadata::text FROM notifications WHERE user_id = ''#0c''');
  PERFORM pg_temp.told('it arrives once', '0c:1');

  -- ==================== Plan ====================
  EXECUTE pg_temp.ids($q$INSERT INTO public.subscriptions (id, user_id, plan, status) VALUES ('#51', '#0a', 'premium', 'pending')$q$);
  PERFORM pg_temp.server('first payment', 'active', 'UPDATE subscriptions SET status = ''active'', razorpay_payment_id = ''p1'', current_period_end = ''2027-01-21 00:00+00'' WHERE id = ''#51'' RETURNING status');
  PERFORM pg_temp.told('a purchase is not a renewal', '');
  PERFORM pg_temp.server('renewal', 'active', 'UPDATE subscriptions SET razorpay_payment_id = ''p2'', current_period_end = ''2027-02-21 00:00+00'' WHERE id = ''#51'' RETURNING status');
  PERFORM pg_temp.server('the same payment again', 'active', 'UPDATE subscriptions SET razorpay_payment_id = ''p2'', current_period_end = ''2027-02-21 00:00+00'' WHERE id = ''#51'' RETURNING status');
  PERFORM pg_temp.news('renewed: text', '0a', 'subscription_alert | Your plan was renewed | Your Premium plan now runs until 21 Feb 2027. | /billing');
  PERFORM pg_temp.told('renewed: only the person who pays', '0a:1');

  -- ==================== All posts: who sees what ====================
  DELETE FROM public.publishing_posts WHERE user_id::text LIKE '00000000-0000-4000-8000-%';
  EXECUTE pg_temp.ids($q$INSERT INTO public.publishing_posts (id, user_id, workspace_id, social_account_id, platform, content, status, approval_status, scheduled_at, published_at, created_at) VALUES
    ('#b1', '#0c', '#f1', '#d4', 'linkedin', 'Summer 100%', 'draft', 'none', NULL, NULL, '2026-01-01'),
    ('#b2', '#0c', '#f1', '#d4', 'linkedin', 'waits', 'draft', 'pending', '2026-01-02', NULL, '2026-01-01'),
    ('#b3', '#0c', '#f1', '#d3', 'instagram', 'no', 'draft', 'rejected', '2026-01-03', NULL, '2026-01-01'),
    ('#b4', '#0a', '#f1', '#d1', 'facebook', 'soon', 'scheduled', 'none', '2026-01-04', NULL, '2026-01-01'),
    ('#b5', '#2c', '#f1', '#d4', 'linkedin', 'later', 'queued', 'none', '2026-01-05', NULL, '2026-01-01'),
    ('#b6', '#0b', '#f1', '#d4', 'linkedin', 'done', 'published', 'none', '2026-01-02', '2026-01-06', '2026-01-01'),
    ('#b7', '#0c', NULL, '#d5', 'facebook', 'private', 'failed', 'none', '2026-01-07', NULL, '2026-01-01'),
    ('#b8', '#0c', '#f1', '#d5', 'facebook', 'private in the team', 'cancelled', 'none', '2026-01-08', NULL, '2026-01-01'),
    ('#b9', '#0f', '#f2', '#d6', 'facebook', 'other', 'published', 'none', NULL, '2026-01-09', '2026-01-01'),
    ('#ba', '#0a', '#f1', '#d1', 'facebook', 'own draft', 'draft', 'none', NULL, NULL, '2026-01-10')$q$);
  DELETE FROM public.notifications WHERE user_id::text LIKE '00000000-0000-4000-8000-%';
  FOR t, v, w IN SELECT * FROM (VALUES
    ('owner', '0a', 'ba,b6,b5,b4,b2'), ('admin', '1a', 'b6,b5,b4,b2'), ('manager, assigned d4', '0b', 'b6,b5,b2'),
    ('manager without accounts', '2b', ''), ('scheduler, own and assigned', '0c', 'b8,b7,b6,b5,b3,b2,b1'),
    ('scheduler does not see waiting posts of others', '2c', 'b6,b5'), ('client with options', '1d', 'b6,b5,b2'),
    ('client without the option', '0d', 'Not allowed'), ('suspended', '0e', 'Not allowed'), ('outsider', '0f', 'Not allowed')) q LOOP
    PERFORM pg_temp.expect('all posts: ' || t, v, w, format(lst, 'all', NULL, NULL, NULL, NULL, NULL));
  END LOOP;
  PERFORM pg_temp.expect('all posts: anon', '', 'no privilege', format(lst, 'all', NULL, NULL, NULL, NULL, NULL));
  PERFORM pg_temp.expect('all posts: the outsider sees the own workspace', '0f', 'b9', replace(format(lst, 'all', NULL, NULL, NULL, NULL, NULL), '#f1', '#f2'));
  PERFORM pg_temp.expect('all posts: no way into another workspace', '0a', 'Not allowed', replace(format(lst, 'all', NULL, NULL, NULL, NULL, NULL), '#f1', '#f2'));
  FOR t, w IN SELECT * FROM (VALUES ('draft', 'b1'), ('waiting', 'b2'), ('scheduled', 'b5'), ('published', 'b6'), ('failed', 'b7'), ('rejected', 'b3'), ('nonsense', 'Unknown status')) q LOOP
    PERFORM pg_temp.expect('tab: ' || t, '0c', w, format(lst, t, NULL, NULL, NULL, NULL, NULL));
  END LOOP;
  PERFORM pg_temp.expect('tab scheduled: the next one first', '0a', 'b4,b5', format(lst, 'scheduled', NULL, NULL, NULL, NULL, NULL));
  PERFORM pg_temp.expect('counts', '0c', '7 1 1 1 1 1 1', 'SELECT concat_ws('' '', c->>''all'', c->>''draft'', c->>''waiting'', c->>''scheduled'', c->>''published'', c->>''failed'', c->>''rejected'') FROM (SELECT list_workspace_posts(''#f1'', ''failed'', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 50, 0)->''counts'' AS c) q');
  PERFORM pg_temp.expect('the author rewrites a rejected post', '0c', 'rejected', 'UPDATE publishing_posts SET content = ''secret plan'' WHERE id = ''#b3'' RETURNING approval_status');
  FOR t, v, w IN SELECT * FROM (VALUES ('owner', '0a', ''), ('admin', '1a', ''), ('the author', '0c', 'b3')) q LOOP
    PERFORM pg_temp.expect('rejected and rewritten: search by ' || t, v, w, format(lst, 'all', NULL, NULL, NULL, NULL, 'secret'));
    PERFORM pg_temp.expect('rejected and rewritten: tab of ' || t, v, w, format(lst, 'rejected', NULL, NULL, NULL, NULL, NULL));
    PERFORM pg_temp.expect('rejected and rewritten: count of ' || t, v, CASE WHEN w = '' THEN '0' ELSE '1' END, 'SELECT list_workspace_posts(''#f1'', ''all'', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 50, 0)->''counts''->>''rejected''');
  END LOOP;
  EXECUTE pg_temp.ids($q$INSERT INTO public.publishing_posts (id, user_id, workspace_id, social_account_id, platform, content, status, approval_status) VALUES
    ('#bb', '#0c', '#f1', '#d4', 'linkedin', 'taken off the queue', 'cancelled', 'none'), ('#bc', '#0c', '#f1', '#d4', 'linkedin', 'taken off the queue', 'cancelled', 'pending')$q$);
  FOR t, v, w IN SELECT * FROM (VALUES ('owner', '0a', '0'), ('manager', '0b', '0'), ('teammate', '2c', '0'), ('the author', '0c', '2 bb,bc')) q LOOP
    PERFORM pg_temp.expect('cancelled: posts and count of ' || t, v, w, 'SELECT concat_ws('' '', r->''counts''->>''all'', (SELECT string_agg(right(x->>''id'', 2), '','') FROM jsonb_array_elements(r->''posts'') x)) FROM (SELECT list_workspace_posts(''#f1'', ''all'', NULL, NULL, NULL, NULL, NULL, NULL, ''taken off'', 50, 0) AS r) q');
  END LOOP;
  DELETE FROM public.publishing_posts WHERE id IN (pg_temp.ids('#bb')::uuid, pg_temp.ids('#bc')::uuid);
  PERFORM pg_temp.expect('filter: account', '0a', 'ba,b4', format(lst, 'all', pg_temp.ids('{#d1}'), NULL, NULL, NULL, NULL));
  PERFORM pg_temp.expect('filter: account the caller may not use', '0b', '', format(lst, 'all', pg_temp.ids('{#d1}'), NULL, NULL, NULL, NULL));
  PERFORM pg_temp.expect('filter: group', '0a', 'b6,b5,b2', format(lst, 'all', NULL, pg_temp.ids('{#91}'), NULL, NULL, NULL));
  PERFORM pg_temp.expect('filter: group of another workspace', '0a', '', format(lst, 'all', NULL, pg_temp.ids('{#94}'), NULL, NULL, NULL));
  PERFORM pg_temp.expect('filter: network', '0c', 'b3', format(lst, 'all', NULL, NULL, '{instagram}', NULL, NULL));
  PERFORM pg_temp.expect('filter: author', '0a', 'b5', format(lst, 'all', NULL, NULL, NULL, pg_temp.ids('#2c'), NULL));
  PERFORM pg_temp.expect('filter: text, % is an ordinary character', '0c', 'b1', format(lst, 'all', NULL, NULL, NULL, NULL, ' 100% '));
  PERFORM pg_temp.expect('filter: dates', '0a', 'b5,b4', 'SELECT string_agg(right(x->>''id'', 2), '','') FROM jsonb_array_elements(list_workspace_posts(''#f1'', ''all'', NULL, NULL, NULL, NULL, ''2026-01-04 00:00+00'', ''2026-01-06 00:00+00'', NULL, 50, 0)->''posts'') x');
  DELETE FROM public.member_account_access WHERE user_id = pg_temp.ids('#0c')::uuid;
  PERFORM pg_temp.expect('own post on an account that was taken away: no account data', '0c', 'none', 'SELECT coalesce(x->>''account_name'', x->>''account_id'', ''none'') FROM jsonb_array_elements(list_workspace_posts(''#f1'', ''draft'', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 50, 0)->''posts'') x');

  -- ==================== Paging, and changes with the rights of today ====================
  EXECUTE pg_temp.ids($q$INSERT INTO public.publishing_posts (user_id, workspace_id, social_account_id, platform, content, status, scheduled_at)
    SELECT '#0a', '#f1', '#d1', 'facebook', 'page ' || lpad(g::text, 4, '0'), 'scheduled', now() + g * interval '1 minute' FROM generate_series(1, 1120) g$q$);
  v := 'SELECT concat_ws('' '', r->''counts''->>''scheduled'', jsonb_array_length(r->''posts''), r->''posts''->0->>''content'', r->''posts''->-1->>''content'') FROM (SELECT list_workspace_posts(''#f1'', ''scheduled'', NULL, NULL, NULL, NULL, NULL, NULL, ''page'', %s, %s) AS r) q';
  PERFORM pg_temp.expect('paging: first page', '0a', '1120 50 page 0001 page 0050', format(v, 50, 0));
  PERFORM pg_temp.expect('paging: a late page', '0a', '1120 50 page 1051 page 1100', format(v, 50, 1050));
  PERFORM pg_temp.expect('paging: the last page', '0a', '1120 20 page 1101 page 1120', format(v, 50, 1100));
  PERFORM pg_temp.expect('paging: after the end the counts stay', '0a', '1120 0', format(v, 50, 2000));
  PERFORM pg_temp.expect('paging: at most 200', '0a', '1120 200 page 0001 page 0200', format(v, 5000, 0));
  PERFORM pg_temp.expect('an admin cannot delete the draft of a teammate', '1a', NULL, 'DELETE FROM publishing_posts WHERE id = ''#b2'' RETURNING status');
  PERFORM pg_temp.expect('an admin cannot cancel the post of a teammate', '1a', NULL, 'UPDATE publishing_posts SET status = ''cancelled'' WHERE id = ''#b5'' RETURNING status');
  PERFORM pg_temp.expect('the author cancels a scheduled post', '2c', 'cancelled', 'UPDATE publishing_posts SET status = ''cancelled'' WHERE id = ''#b5'' RETURNING status');

  -- Last, because it replaces the function: a broken notification must not stop a post.
  CREATE OR REPLACE FUNCTION public.push_notification(p_user_id uuid, p_workspace_id uuid, p_type text, p_event text, p_key text,
    p_items text[], p_title text, p_message text, p_titles text, p_messages text, p_url text)
  RETURNS void LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''boom''; END';
  PERFORM pg_temp.server('a broken notification: the post is still saved', 'failed', 'UPDATE publishing_posts SET status = ''failed'' WHERE id = ''#b4'' RETURNING status');
  PERFORM pg_temp.server('a broken notification: the account is still saved', 'expired', 'UPDATE social_accounts SET connection_status = ''expired'' WHERE id = ''#d4'' RETURNING connection_status');
  PERFORM pg_temp.server('a broken notification: the plan is still saved', 'p3', 'UPDATE subscriptions SET razorpay_payment_id = ''p3'', current_period_end = ''2027-03-21 00:00+00'' WHERE id = ''#51'' RETURNING razorpay_payment_id');

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(translate(detail, '[]{}', '()()'), 160)) ORDER BY ok, n) FROM t_results);
END $$;
