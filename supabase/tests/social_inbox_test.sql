-- Tests for 20261222100000_social_inbox.sql.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
-- In the SQL texts #d1 stands for 00000000-0000-4000-8000-0000000000d1.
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
    r := CASE WHEN SQLERRM LIKE 'permission denied%' THEN 'no privilege' ELSE SQLERRM END;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, r IS NOT DISTINCT FROM p_expect,
    CASE WHEN r IS DISTINCT FROM p_expect THEN 'got ' || coalesce(r, 'null') ELSE '' END);
END $$;
-- As a user ('' = anon), or as the server. Compares the single value or the error text.
CREATE FUNCTION pg_temp.expect(p_name text, p_uid text, p_expect text, p_sql text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.run(p_name, CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END,
    CASE WHEN p_uid = '' THEN '{"role":"anon"}' ELSE json_build_object('sub', pg_temp.ids('#' || p_uid), 'role', 'authenticated')::text END, p_expect, p_sql) $$;
CREATE FUNCTION pg_temp.server(p_name text, p_expect text, p_sql text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.run(p_name, 'service_role', '{"role":"service_role"}', p_expect, p_sql) $$;
-- The SQL that saves one item, written `p_minutes` ago.
CREATE FUNCTION pg_temp.item(p_acc text, p_kind text, p_thread text, p_ext text, p_dir text, p_text text, p_minutes numeric, p_more jsonb DEFAULT '{}', p_source text DEFAULT 'webhook')
RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT save_inbox_item(''#%s'', %L, %L)->>''result''', p_acc, jsonb_build_object('op', 'save', 'kind', p_kind, 'thread_id', p_thread, 'external_id', p_ext,
    'direction', p_dir, 'text', p_text, 'created_at', now() - p_minutes * interval '1 minute') || p_more, p_source) $$;
CREATE FUNCTION pg_temp.conv(p_acc text, p_thread text) RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM public.inbox_conversations WHERE social_account_id = pg_temp.ids('#' || p_acc)::uuid AND external_id = p_thread $$;
CREATE FUNCTION pg_temp.state(p_acc text, p_thread text) RETURNS text LANGUAGE sql AS $$
  SELECT concat_ws(' ', CASE WHEN c.is_read THEN 'read' ELSE 'unread' END, c.status, (SELECT count(*) FROM public.inbox_messages m WHERE m.conversation_id = c.id), c.last_message)
  FROM public.inbox_conversations c WHERE c.id = pg_temp.conv(p_acc, p_thread) $$;
CREATE FUNCTION pg_temp.same(p_name text, p_expect text, p_got text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, p_got IS NOT DISTINCT FROM p_expect, CASE WHEN p_got IS DISTINCT FROM p_expect THEN 'got ' || coalesce(p_got, 'null') ELSE '' END) $$;

-- 0a owner, 1a admin, 0b manager and 0d client with the inbox option, 2b manager with the option but without accounts,
-- 0c scheduler without the option, 0e suspended, 0f outsider with an own workspace
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.ids('#' || x)::uuid, 'u' || x || '@inbox.example', now(), 'authenticated', 'authenticated' FROM unnest(ARRAY['0a', '1a', '0b', '2b', '0c', '0d', '0e', '0f']) x;
DO $$
BEGIN
  EXECUTE pg_temp.ids($q$
    UPDATE public.users_profile SET full_name = 'Mia Manager' WHERE id = '#0b';
    INSERT INTO public.workspaces (id, name, owner_id) VALUES ('#f1', 'Inbox WS', '#0a'), ('#f2', 'Other WS', '#0f');
    INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
      ('#f1', '#0a', 'admin', 'active', '{}'), ('#f1', '#1a', 'admin', 'active', '{}'), ('#f1', '#0b', 'manager', 'active', '{inbox}'), ('#f1', '#2b', 'manager', 'active', '{inbox}'),
      ('#f1', '#0c', 'content_creator', 'active', '{}'), ('#f1', '#0d', 'client', 'active', '{inbox}'), ('#f1', '#0e', 'manager', 'suspended', '{inbox}');
    -- d1 and the private d5 are the same Page, connected by two people. d7 has no inbox. d8 is another network.
    INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, external_id, page_id, is_active, connection_status) VALUES
      ('#d1', '#0a', '#f1', 'facebook', 'Page one', 't200', 't200', true, 'connected'), ('#d2', '#0a', '#f1', 'instagram', 'shop', 't178', 't200', true, 'connected'),
      ('#d5', '#0b', NULL, 'facebook', 'Page private', 't200', 't200', true, 'connected'), ('#d6', '#0f', '#f2', 'facebook', 'Foreign', 't600', 't600', true, 'connected'),
      ('#d7', '#0a', '#f1', 'facebook', 'No inbox', 't700', 't700', true, 'connected'), ('#d8', '#0a', '#f1', 'youtube', 'Tube', 't800', '', true, 'connected');
    INSERT INTO public.member_account_access (workspace_id, user_id, account_id) SELECT '#f1', u::uuid, '#d1' FROM unnest(ARRAY['#0b', '#0c', '#0d', '#0e']) u;
  $q$);
END $$;

DO $$
DECLARE
  who text[]; t text; fn text; v text; c uuid; m uuid; k jsonb;
  rows_ text := 'SELECT coalesce(string_agg(contact_name || '':'' || right(account_id::text, 2), '','' ORDER BY last_message_at DESC, id DESC), '''') FROM list_inbox_conversations(''#f1'', %L, 50, NULL, NULL)';
  reply text := 'SELECT CASE WHEN queue_inbox_reply(%L, ''#%s'', %L, NULL) IS NOT NULL THEN ''ok'' END';
  claim text := 'SELECT concat_ws('' '', x->>''status'', x->>''attempt'', x->>''target_id'', x->>''error'') FROM claim_inbox_reply(%L, %L) x';
  ev text := 'SELECT store_inbox_events(''[{"key":"%s","platform":"%s","external_id":"%s","payload":{"field":"messaging","value":{}}}]'')';
BEGIN
  -- ==================== Before any account has the inbox ====================
  -- In a transaction, so accounts that really have the inbox are only switched off for the test.
  UPDATE public.inbox_account_state SET is_enabled = false;
  PERFORM pg_temp.server('cron: nothing runs without an inbox account', NULL, 'SELECT invoke_social_inbox()');
  PERFORM pg_temp.server('events: an account without the inbox is ignored', '0', format(ev, 'k0', 'facebook', 't200'));
  FOREACH t IN ARRAY ARRAY['d1', 'd2', 'd5', 'd6'] LOOP
    PERFORM pg_temp.server('setup ' || t, NULL, format('SELECT save_inbox_setup(''#%s'', true, ''{}'', 24, NULL)::text', t));
  END LOOP;

  -- ==================== Rights ====================
  FOREACH who SLICE 1 IN ARRAY ARRAY[['owner, shared', '0a', 'd1', 'true'], ['admin, shared', '1a', 'd2', 'true'], ['owner, private of a teammate', '0a', 'd5', 'false'],
    ['own private', '0b', 'd5', 'true'], ['manager, assigned', '0b', 'd1', 'true'], ['manager, not assigned', '0b', 'd2', 'false'], ['manager without accounts', '2b', 'd1', 'false'],
    ['scheduler without the option', '0c', 'd1', 'false'], ['client with the option', '0d', 'd1', 'true'], ['client, not assigned', '0d', 'd2', 'false'], ['suspended', '0e', 'd1', 'false'],
    ['outsider', '0f', 'd1', 'false'], ['owner, another workspace', '0a', 'd6', 'false'], ['unknown account', '0a', 'de', 'false']] LOOP
    PERFORM pg_temp.server('use: ' || who[1], who[4], format('SELECT can_use_inbox(''#%s'', ''#%s'')::text', who[2], who[3]));
  END LOOP;
  FOREACH fn IN ARRAY ARRAY['can_use_inbox(NULL,NULL)', 'inbox_accounts(NULL,NULL)', 'inbox_reply_refusal(NULL,NULL)', 'lock_my_inbox_conversation(NULL)', 'save_inbox_setup(NULL,NULL,NULL,NULL,NULL)',
    'set_inbox_reply_window(24)', 'store_inbox_events(''[]'')', 'claim_inbox_events(1)', 'finish_inbox_event(1,NULL)', 'save_inbox_item(NULL,NULL,NULL)', 'save_inbox_items(NULL,NULL,NULL)',
    'set_inbox_details(NULL,NULL)', 'claim_inbox_reply(NULL,NULL)', 'finish_inbox_reply(NULL,NULL,NULL,NULL,NULL)', 'claim_inbox_sync(NULL)', 'finish_inbox_sync(NULL,NULL,NULL)',
    'invoke_social_inbox()', 'cleanup_inbox()'] LOOP
    PERFORM pg_temp.expect('owner cannot call ' || fn, '0a', 'no privilege', 'SELECT count(*) FROM ' || fn);
    PERFORM pg_temp.expect('anon cannot call ' || fn, '', 'no privilege', 'SELECT count(*) FROM ' || fn);
  END LOOP;
  FOREACH fn IN ARRAY ARRAY['can_read_inbox(NULL)', 'list_inbox_accounts(NULL)', 'list_inbox_conversations(NULL,NULL,1,NULL,NULL)', 'list_inbox_messages(NULL,1,NULL,NULL)', 'update_inbox_conversation(NULL,NULL)',
    'add_inbox_note(NULL,NULL)', 'queue_inbox_reply(NULL,NULL,NULL,NULL)', 'resolve_inbox_reply(NULL,NULL)', 'delete_inbox_conversation(NULL)'] LOOP
    PERFORM pg_temp.expect('anon cannot call ' || fn, '', 'no privilege', 'SELECT count(*) FROM ' || fn);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['inbox_events', 'inbox_account_state', 'inbox_deletions'] LOOP
    PERFORM pg_temp.expect(t || ': server only', '0a', 'no privilege', 'SELECT count(*) FROM ' || t);
  END LOOP;

  -- ==================== Queue ====================
  PERFORM pg_temp.server('events: one row for each connection of the same page', '2', format(ev, 'k1', 'facebook', 't200'));
  PERFORM pg_temp.server('events: the same event again adds nothing', '0', format(ev, 'k1', 'facebook', 't200'));
  PERFORM pg_temp.server('events: unknown page', '0', format(ev, 'k2', 'facebook', 't999'));
  PERFORM pg_temp.server('events: the id of another network', '0', format(ev, 'k3', 'instagram', 't200'));
  PERFORM pg_temp.server('events: claimed once', '2 0', 'SELECT (SELECT count(*) FROM claim_inbox_events(10) WHERE external_id = ''t200'') || '' '' || (SELECT count(*) FROM claim_inbox_events(10))');
  PERFORM pg_temp.server('events: done removes the content, an error waits', NULL, 'SELECT string_agg(finish_inbox_event(id, CASE WHEN social_account_id = ''#d1'' THEN NULL ELSE ''late'' END)::text, '''') FROM inbox_events WHERE event_key LIKE ''k1%''');
  PERFORM pg_temp.server('events: result', 'done {} true,pending {"field": "messaging", "value": {}} true', 'SELECT string_agg(concat_ws('' '', status, payload, (next_attempt_at > now())::text), '','' ORDER BY status) FROM inbox_events WHERE event_key LIKE ''k1%''');
  UPDATE public.inbox_events SET attempts = 7, next_attempt_at = now() WHERE event_key LIKE 'k1%' AND status = 'pending';
  PERFORM pg_temp.server('events: last try', '1', 'SELECT count(*) FROM claim_inbox_events(10)');
  PERFORM pg_temp.server('events: that fails too', NULL, 'SELECT string_agg(finish_inbox_event(id, ''late'')::text, '''') FROM inbox_events WHERE status = ''processing'' AND event_key LIKE ''k1%''');
  PERFORM pg_temp.server('events: failed after 8 tries and kept', 'failed late', 'SELECT status || '' '' || last_error FROM inbox_events WHERE event_key LIKE ''k1%'' AND status <> ''done''');
  UPDATE public.inbox_events SET status = 'processing', attempts = 8, next_attempt_at = now() - interval '1 second' WHERE event_key LIKE 'k1%' AND status <> 'done';
  PERFORM pg_temp.server('events: a run that stopped at the last try', '0', 'SELECT count(*) FROM claim_inbox_events(10)');
  PERFORM pg_temp.server('events: is failed too', 'failed', 'SELECT status FROM inbox_events WHERE event_key LIKE ''k1%'' AND status <> ''done''');

  -- ==================== Saving: repeats, order, own copies ====================
  PERFORM pg_temp.server('save: first message', 'saved', pg_temp.item('d1', 'message', 'p1', 'm1', 'inbound', 'Hi', 60, '{"author_name":"Ann"}'));
  PERFORM pg_temp.server('save: the same again', 'duplicate', pg_temp.item('d1', 'message', 'p1', 'm1', 'inbound', 'Hi', 60));
  PERFORM pg_temp.server('save: the same page of another person is apart', 'saved', pg_temp.item('d5', 'message', 'p1', 'm1', 'inbound', 'Hi', 60, '{"author_name":"Ann"}'));
  PERFORM pg_temp.same('save: unread', 'unread open 1 Hi', pg_temp.state('d1', 'p1'));
  PERFORM pg_temp.same('save: reply time is 24 hours after the message', 'true', (SELECT (reply_until = now() + interval '23 hours')::text FROM public.inbox_conversations WHERE id = pg_temp.conv('d1', 'p1')));
  PERFORM pg_temp.server('save: answered in the Facebook app', 'saved', pg_temp.item('d1', 'message', 'p1', 'm3', 'outbound', 'Hello Ann', 40));
  PERFORM pg_temp.same('save: that makes it read', 'read open 2 Hello Ann', pg_temp.state('d1', 'p1'));
  UPDATE public.inbox_conversations SET status = 'done' WHERE id = pg_temp.conv('d1', 'p1');
  PERFORM pg_temp.server('save: a message from before our reply arrives late', 'saved', pg_temp.item('d1', 'message', 'p1', 'm2', 'inbound', 'Are you there?', 50));
  PERFORM pg_temp.same('save: it is unread and open, the preview stays', 'unread open 3 Hello Ann', pg_temp.state('d1', 'p1'));
  UPDATE public.inbox_conversations SET status = 'done' WHERE id = pg_temp.conv('d1', 'p1');
  PERFORM pg_temp.server('save: a new message', 'saved', pg_temp.item('d1', 'message', 'p1', 'm4', 'inbound', 'Thanks', 30));
  PERFORM pg_temp.same('save: opens it again', 'unread open 4 Thanks', pg_temp.state('d1', 'p1'));
  PERFORM pg_temp.server('save: sync with another id for the same message', 'duplicate', pg_temp.item('d1', 'message', 'p1', 'other-id', 'inbound', 'Thanks', 30, '{}', 'sync'));
  PERFORM pg_temp.server('save: older than 30 days', 'skipped', pg_temp.item('d1', 'message', 'p9', 'm-old', 'inbound', 'Old', 60 * 24 * 31));
  PERFORM pg_temp.server('save: without an id', 'skipped', pg_temp.item('d1', 'message', 'p9', '', 'inbound', 'x', 1));
  PERFORM pg_temp.server('save: unknown account', 'skipped', pg_temp.item('de', 'message', 'p9', 'm9', 'inbound', 'x', 1));
  PERFORM pg_temp.server('edit: newer text', 'updated', pg_temp.item('d1', 'message', 'p1', 'm4', 'inbound', 'Thank you', 30, jsonb_build_object('op', 'edit', 'changed_at', now() - interval '10 minutes')));
  PERFORM pg_temp.server('edit: an older edit arrives late', 'duplicate', pg_temp.item('d1', 'message', 'p1', 'm4', 'inbound', 'Thanx', 30, jsonb_build_object('op', 'edit', 'changed_at', now() - interval '20 minutes')));
  PERFORM pg_temp.same('edit: preview', 'unread open 4 Thank you', pg_temp.state('d1', 'p1'));
  PERFORM pg_temp.server('delete: a message', 'deleted', pg_temp.item('d1', 'message', 'p1', 'm4', 'inbound', '', 0, '{"op":"delete"}'));
  PERFORM pg_temp.server('delete: the message comes again', 'skipped', pg_temp.item('d1', 'message', 'p1', 'm4', 'inbound', 'Thanks', 30));
  PERFORM pg_temp.same('delete: preview of the one before', 'unread open 3 Hello Ann', pg_temp.state('d1', 'p1'));
  PERFORM pg_temp.server('delete: before the message itself', 'deleted', pg_temp.item('d1', 'message', 'p2', 'm8', 'inbound', '', 0, '{"op":"delete"}'));
  PERFORM pg_temp.server('delete: then it is not stored', 'skipped', pg_temp.item('d1', 'message', 'p2', 'm8', 'inbound', 'x', 1));

  PERFORM pg_temp.server('comment: our own first comment is no conversation', 'skipped', pg_temp.item('d1', 'comment', 'c0', 'c0', 'outbound', 'First!', 20));
  PERFORM pg_temp.server('comment: first', 'saved', pg_temp.item('d1', 'comment', 'c1', 'c1', 'inbound', 'Price?', 20, '{"author_name":"Bob","post_id":"po1"}'));
  PERFORM pg_temp.server('comment: answer', 'saved', pg_temp.item('d1', 'comment', 'c1', 'c2', 'inbound', 'Me too', 19, '{"author_name":"Cy","parent_id":"c1"}'));
  PERFORM pg_temp.server('comment: answer to the answer', 'saved', pg_temp.item('d1', 'comment', 'c2', 'c3', 'inbound', 'And me', 18, '{"parent_id":"c2"}'));
  PERFORM pg_temp.same('comment: one thread, first person is the contact', 'unread open 3 And me Bob', pg_temp.state('d1', 'c1') || ' ' || (SELECT contact_name FROM public.inbox_conversations WHERE id = pg_temp.conv('d1', 'c1')));
  PERFORM pg_temp.server('comment: hidden', 'updated', pg_temp.item('d1', 'comment', 'c1', 'c2', 'inbound', '', 19, jsonb_build_object('op', 'hide', 'is_hidden', true, 'changed_at', now())));
  PERFORM pg_temp.same('comment: hidden keeps the text', 'Me too true', (SELECT content || ' ' || is_hidden FROM public.inbox_messages WHERE external_id = 'c2'));
  PERFORM pg_temp.server('instagram comment', 'saved', pg_temp.item('d2', 'comment', 'ic1', 'ic1', 'inbound', 'Nice', 15, '{"author_handle":"dee"}'));
  PERFORM pg_temp.server('mention', 'saved', pg_temp.item('d1', 'mention', 'x1', 'x1', 'inbound', 'With you', 10, '{"author_name":"Eve"}'));

  -- ==================== Lists ====================
  PERFORM pg_temp.expect('list: owner sees shared accounts, not the private one', '0a', 'Eve:d1,dee:d2,Bob:d1,Ann:d1', format(rows_, '{}'));
  PERFORM pg_temp.expect('list: manager sees assigned and own private', '0b', 'Eve:d1,Bob:d1,Ann:d1,Ann:d5', format(rows_, '{}'));
  PERFORM pg_temp.expect('list: client', '0d', 'Eve:d1,Bob:d1,Ann:d1', format(rows_, '{}'));
  PERFORM pg_temp.expect('list: scheduler without the option', '0c', '', format(rows_, '{}'));
  PERFORM pg_temp.expect('list: manager without accounts', '2b', '', format(rows_, '{}'));
  PERFORM pg_temp.expect('list: suspended', '0e', 'Not allowed', format(rows_, '{}'));
  PERFORM pg_temp.expect('list: outsider', '0f', 'Not allowed', format(rows_, '{}'));
  PERFORM pg_temp.expect('list: an account that is not assigned stays out of the filter', '0d', '', format(rows_, '{"account_ids":["#d2"]}'));
  FOR k, v IN SELECT * FROM (VALUES ('{"account_ids":["#d2"]}'::jsonb, 'dee:d2'), ('{"platform":"instagram"}', 'dee:d2'), ('{"kind":"mention"}', 'Eve:d1'), ('{"status":"done"}', ''), ('{"unread":true,"kind":"message"}', 'Ann:d1'),
    ('{"starred":true}', ''), ('{"search":" ME TOO "}', 'Bob:d1'), ('{"search":"%"}', ''), ('{"search":"DEE"}', 'dee:d2'), ('{"tag":"vip"}', ''), ('{"assigned_to":"#0b"}', '')) q LOOP
    PERFORM pg_temp.expect('filter: ' || k::text, '0a', v, format(rows_, k));
  END LOOP;
  PERFORM pg_temp.expect('filter: dates', '0a', 'dee:d2', format(rows_, jsonb_build_object('from', now() - interval '16 minutes', 'to', now() - interval '14 minutes')));
  PERFORM pg_temp.expect('list: pages do not overlap', '0a', 'Eve,dee|Bob,Ann', 'WITH a AS (SELECT * FROM list_inbox_conversations(''#f1'', ''{}'', 2, NULL, NULL)), l AS (SELECT * FROM a ORDER BY last_message_at, id LIMIT 1)
    SELECT (SELECT string_agg(contact_name, '','' ORDER BY last_message_at DESC) FROM a) || ''|'' || (SELECT string_agg(b.contact_name, '','' ORDER BY b.last_message_at DESC) FROM l, list_inbox_conversations(''#f1'', ''{}'', 2, l.last_message_at, l.id) b)');
  PERFORM pg_temp.expect('accounts: networks with an inbox, reason and unread', '0a', 'No inbox f Connect this account again to use the inbox 0|Page one t 3|shop t 1',
    'SELECT string_agg(concat_ws('' '', name, is_enabled, reason, unread_count), ''|'' ORDER BY name) FROM list_inbox_accounts(''#f1'')');
  PERFORM pg_temp.expect('accounts: client', '0d', 'Page one', 'SELECT string_agg(name, '','') FROM list_inbox_accounts(''#f1'')');
  PERFORM pg_temp.expect('accounts: outsider', '0f', 'Not allowed', 'SELECT count(*) FROM list_inbox_accounts(''#f1'')');
  c := pg_temp.conv('d1', 'p1');
  PERFORM pg_temp.expect('messages: newest first', '0d', 'm3 m2 m1', format('SELECT string_agg(CASE content WHEN ''Hi'' THEN ''m1'' WHEN ''Hello Ann'' THEN ''m3'' ELSE ''m2'' END, '' '') FROM list_inbox_messages(%L, 50, NULL, NULL)', c));
  PERFORM pg_temp.expect('messages: page', '0d', 'Are you there?', format('SELECT b.content FROM (SELECT * FROM list_inbox_messages(%L, 1, NULL, NULL)) a, list_inbox_messages(%1$L, 1, a.created_at, a.id) b', c));
  FOREACH t IN ARRAY ARRAY['0c', '2b', '0e', '0f'] LOOP
    PERFORM pg_temp.expect('messages: not for ' || t, t, 'Not allowed', format('SELECT count(*) FROM list_inbox_messages(%L, 50, NULL, NULL)', c));
    PERFORM pg_temp.expect('reply: not for ' || t, t, 'Not allowed', format(reply, c, 'b0', 'Hi'));
    PERFORM pg_temp.expect('change: not for ' || t, t, 'Not allowed', format('SELECT update_inbox_conversation(%L, ''{"is_read":true}'')::text', c));
    PERFORM pg_temp.expect('note: not for ' || t, t, 'Not allowed', format('SELECT add_inbox_note(%L, ''x'')::text', c));
    PERFORM pg_temp.expect('direct read: nothing for ' || t, t, '0 0', 'SELECT (SELECT count(*) FROM inbox_conversations WHERE social_account_id = ''#d1'') || '' '' || (SELECT count(*) FROM inbox_messages WHERE social_account_id = ''#d1'')');
  END LOOP;
  PERFORM pg_temp.expect('direct read: only usable accounts', '0d', 'd1', 'SELECT string_agg(DISTINCT right(social_account_id::text, 2), '','') FROM inbox_conversations WHERE social_account_id IS NOT NULL');
  PERFORM pg_temp.expect('direct write: conversations', '0a', 'no privilege', 'UPDATE inbox_conversations SET is_read = true');
  PERFORM pg_temp.expect('direct write: messages', '0a', 'no privilege', 'INSERT INTO inbox_messages (conversation_id, content) VALUES (''#a1'', ''x'')');
  PERFORM pg_temp.expect('direct write: delete', '0a', 'no privilege', 'DELETE FROM inbox_messages');
  PERFORM pg_temp.expect('direct write: labels', '0a', 'no privilege', 'DELETE FROM inbox_labels');
  PERFORM pg_temp.expect('saved replies stay', '0b', 'ok', 'INSERT INTO inbox_saved_replies (workspace_id, name, content) VALUES (''#f1'', ''a'', ''b'') RETURNING ''ok''');

  -- ==================== Changes and notes ====================
  PERFORM pg_temp.expect('change: several', '0d', '', format('SELECT update_inbox_conversation(%L, ''{"is_read":true,"is_starred":true,"status":"done","assigned_to":"#0b","tags":[" VIP ","vip","","new"]}'')::text', c));
  PERFORM pg_temp.expect('change: result', '0a', 't t done 0b VIP,new', format('SELECT concat_ws('' '', is_read, is_starred, status, right(assigned_to::text, 2), array_to_string(tags, '','')) FROM list_inbox_conversations(''#f1'', ''{"tag":"vip"}'', 5, NULL, NULL) WHERE id = %L', c));
  FOREACH t IN ARRAY ARRAY['2b', '0c', '0e', '0f'] LOOP
    PERFORM pg_temp.expect('assign: refused for ' || t, '0a', 'This person cannot use the inbox of this account', format('SELECT update_inbox_conversation(%L, ''{"assigned_to":"#%s"}'')::text', c, t));
  END LOOP;
  PERFORM pg_temp.expect('assign: nobody', '0a', '', format('SELECT update_inbox_conversation(%L, ''{"assigned_to":null}'')::text', c));
  PERFORM pg_temp.expect('change: another column', '0a', 'Unknown change: reply_until', format('SELECT update_inbox_conversation(%L, ''{"reply_until":"2030-01-01"}'')::text', c));
  PERFORM pg_temp.expect('change: wrong status', '0a', 'Unknown change: status', format('SELECT update_inbox_conversation(%L, ''{"status":"x"}'')::text', c));
  PERFORM pg_temp.expect('note: saved', '0b', 'true', format('SELECT (add_inbox_note(%L, '' Call her '') IS NOT NULL)::text', c));
  PERFORM pg_temp.expect('note: shown with its author, never in the queue', '0a', 'Call her Mia Manager -', format('SELECT concat_ws('' '', content, sent_by_name, coalesce(send_status, ''-'')) FROM list_inbox_messages(%L, 50, NULL, NULL) WHERE is_internal_note', c));
  PERFORM pg_temp.expect('note: too long', '0b', 'A note can have up to 5000 characters', format('SELECT add_inbox_note(%L, repeat(''x'', 5001))::text', c));

  -- ==================== Replies ====================
  PERFORM pg_temp.expect('reply: empty', '0b', 'Write a text first', format(reply, c, 'b0', E' \n '));
  PERFORM pg_temp.expect('reply: too long', '0b', 'A Facebook message can have up to 2000 characters', format(reply, c, 'b0', repeat('x', 2001)));
  FOR t, v, fn IN SELECT * FROM (VALUES ('instagram message', repeat('x', 1000), 'ok'), ('instagram message', repeat('ä', 501), 'long'), ('facebook message', repeat('ä', 2000), 'ok'),
    ('instagram comment', repeat('x', 2200), 'ok'), ('instagram mention', repeat('x', 2201), 'long'), ('facebook comment', repeat('x', 8000), 'ok'), ('facebook mention', repeat('x', 8001), 'long')) q LOOP
    PERFORM pg_temp.same(format('limit: %s with %s bytes', t, octet_length(v)), fn, CASE WHEN public.inbox_text_refusal(split_part(t, ' ', 1), split_part(t, ' ', 2), v) IS NULL THEN 'ok' ELSE 'long' END);
  END LOOP;
  PERFORM pg_temp.expect('reply: queued', '0b', 'ok', format(reply, c, 'b1', 'On my way'));
  PERFORM pg_temp.expect('reply: the same request again', '0b', 'ok', format(reply, c, 'b1', 'On my way'));
  SELECT id INTO m FROM public.inbox_messages WHERE request_id = pg_temp.ids('#b1')::uuid;
  PERFORM pg_temp.same('reply: stored once', '1 queued', (SELECT count(*) || ' ' || min(send_status) FROM public.inbox_messages WHERE conversation_id = c AND request_id IS NOT NULL));
  PERFORM pg_temp.server('claim: by a person without rights', 'Not allowed', format(claim, m, pg_temp.ids('#0c')));
  PERFORM pg_temp.server('claim: first', 'claimed 1', format(claim, m, pg_temp.ids('#0b')));
  PERFORM pg_temp.server('claim: second gets nothing', 'sending', format(claim, m, pg_temp.ids('#0b')));
  PERFORM pg_temp.server('claim: the cron job gets nothing', '', format(claim, NULL, NULL));
  PERFORM pg_temp.expect('delete: not while a reply is being sent', '0a', 'A reply is being sent. Try again in a few minutes.', format('SELECT delete_inbox_conversation(%L)::text', c));
  PERFORM pg_temp.expect('reply: the next one waits', '0b', 'ok', format(reply, c, 'b2', 'Second'));
  PERFORM pg_temp.server('claim: the next one waits for the first', '', format(claim, NULL, NULL));
  PERFORM pg_temp.server('finish: sent', 'sent', format('SELECT finish_inbox_reply(%L, 1, ''sent'', ''s1'', NULL)', m));
  PERFORM pg_temp.server('own copy after the answer', 'duplicate', pg_temp.item('d1', 'message', 'p1', 's1', 'outbound', 'On my way', 0));
  PERFORM pg_temp.server('claim: now the next one', 'claimed 1', format(claim, NULL, NULL));
  SELECT id INTO m FROM public.inbox_messages WHERE request_id = pg_temp.ids('#b2')::uuid;
  PERFORM pg_temp.server('finish: no clear answer', 'unknown', format('SELECT finish_inbox_reply(%L, 1, ''unknown'', NULL, ''No clear answer'')', m));
  PERFORM pg_temp.server('unknown is never claimed again by itself', '', format(claim, NULL, NULL));
  PERFORM pg_temp.server('own copy with other text by our reference', 'matched', pg_temp.item('d1', 'message', 'p1', 's2', 'outbound', 'Second.', 0, jsonb_build_object('reply_ref', m)));
  PERFORM pg_temp.same('unknown becomes sent', 'sent s2', (SELECT send_status || ' ' || external_id FROM public.inbox_messages WHERE id = m));
  PERFORM pg_temp.server('finish: a late failure changes nothing', 'sent', format('SELECT finish_inbox_reply(%L, 1, ''failed'', NULL, ''x'')', m));

  PERFORM pg_temp.expect('reply: third', '0d', 'ok', format(reply, c, 'b3', 'Third'));
  SELECT id INTO m FROM public.inbox_messages WHERE request_id = pg_temp.ids('#b3')::uuid;
  PERFORM pg_temp.server('claim: third', 'claimed 1', format(claim, NULL, NULL));
  PERFORM pg_temp.server('own copy while it is being sent, by text', 'matched', pg_temp.item('d1', 'message', 'p1', 's3', 'outbound', 'Third', 0));
  PERFORM pg_temp.server('finish: after the copy', 'sent', format('SELECT finish_inbox_reply(%L, 1, ''sent'', ''s3'', NULL)', m));
  PERFORM pg_temp.expect('reply: fourth', '0d', 'ok', format(reply, c, 'b4', 'Fourth'));
  SELECT id INTO m FROM public.inbox_messages WHERE request_id = pg_temp.ids('#b4')::uuid;
  PERFORM pg_temp.server('claim: fourth', 'claimed 1', format(claim, NULL, NULL));
  PERFORM pg_temp.server('own copy that could not be matched', 'saved', pg_temp.item('d1', 'message', 'p1', 's4', 'outbound', 'Fourth (changed)', 0));
  PERFORM pg_temp.server('finish: joins the two', 'sent', format('SELECT finish_inbox_reply(%L, 1, ''sent'', ''s4'', NULL)', m));
  PERFORM pg_temp.same('replies: each is stored once', '4', (SELECT count(*)::text FROM public.inbox_messages WHERE conversation_id = c AND external_id LIKE 's_'));

  PERFORM pg_temp.expect('reply: fifth', '0b', 'ok', format(reply, c, 'b5', 'Fifth'));
  SELECT id INTO m FROM public.inbox_messages WHERE request_id = pg_temp.ids('#b5')::uuid;
  PERFORM pg_temp.server('claim: fifth', 'claimed 1', format(claim, NULL, NULL));
  UPDATE public.inbox_messages SET send_claimed_at = now() - interval '4 minutes' WHERE id = m;
  -- The result is a request id once the Vault secrets are set, and null before: only that it runs matters here.
  PERFORM pg_temp.server('cron: runs while something waits', 'ran', 'SELECT ''ran'' FROM (SELECT public.invoke_social_inbox()) x');
  PERFORM pg_temp.same('a sender that stopped leaves it unknown', 'unknown', (SELECT send_status FROM public.inbox_messages WHERE id = m));
  PERFORM pg_temp.expect('retry: not for a person without rights', '0c', 'Not allowed', format('SELECT resolve_inbox_reply(%L, ''retry'')::text', m));
  PERFORM pg_temp.expect('retry: another action', '0b', 'Unknown action', format('SELECT resolve_inbox_reply(%L, ''x'')::text', m));
  PERFORM pg_temp.expect('retry: by a person', '0a', '', format('SELECT resolve_inbox_reply(%L, ''retry'')::text', m));
  PERFORM pg_temp.expect('retry: only once', '0a', 'This reply cannot be changed now', format('SELECT resolve_inbox_reply(%L, ''retry'')::text', m));
  PERFORM pg_temp.server('claim: second try', 'claimed 2', format(claim, NULL, NULL));
  PERFORM pg_temp.server('finish: a late result of the first try is not used', 'sending', format('SELECT finish_inbox_reply(%L, 1, ''failed'', NULL, ''x'')', m));
  PERFORM pg_temp.server('finish: failed', 'failed', format('SELECT finish_inbox_reply(%L, 2, ''failed'', NULL, ''Refused'')', m));
  PERFORM pg_temp.expect('mark as sent', '0b', '', format('SELECT resolve_inbox_reply(%L, ''mark_sent'')::text', m));
  PERFORM pg_temp.server('mark as sent: the copy in the sync is the same reply', '1', format('SELECT save_inbox_items(''#d1'', %L, ''sync'')', jsonb_build_array(
    jsonb_build_object('kind', 'message', 'thread_id', 'p1', 'external_id', 's5', 'direction', 'outbound', 'text', 'Fifth', 'created_at', now()))));
  PERFORM pg_temp.same('mark as sent: stored once', '1 s5', (SELECT count(*) || ' ' || min(external_id) FROM public.inbox_messages WHERE conversation_id = c AND content = 'Fifth'));

  -- Rights and time, once more just before sending
  PERFORM pg_temp.expect('gate: queued', '0b', 'ok', format(reply, c, 'b6', 'Six'));
  UPDATE public.workspace_members SET status = 'suspended' WHERE user_id = pg_temp.ids('#0b')::uuid;
  PERFORM pg_temp.server('gate: the sender was suspended', 'failed Not allowed', format(claim, NULL, NULL));
  UPDATE public.workspace_members SET status = 'active' WHERE user_id = pg_temp.ids('#0b')::uuid;
  SELECT id INTO m FROM public.inbox_messages WHERE request_id = pg_temp.ids('#b6')::uuid;
  PERFORM pg_temp.server('mark as sent: written in the Facebook app instead', 'saved', pg_temp.item('d1', 'message', 'p1', 's6', 'outbound', 'Six', 0));
  PERFORM pg_temp.expect('mark as sent: after that copy', '0b', '', format('SELECT resolve_inbox_reply(%L, ''mark_sent'')::text', m));
  PERFORM pg_temp.same('mark as sent: the two become one', '1 s6 sent', (SELECT count(*) || ' ' || min(external_id) || ' ' || min(send_status) FROM public.inbox_messages WHERE conversation_id = c AND content = 'Six'));
  PERFORM pg_temp.expect('gate: queued in time', '0b', 'ok', format(reply, c, 'b7', 'Seven'));
  UPDATE public.inbox_conversations SET last_inbound_at = now() - interval '25 hours', reply_until = now() - interval '1 hour' WHERE id = c;
  PERFORM pg_temp.server('gate: the time ended meanwhile', 'failed The time to reply here is over. Reply on Facebook instead.', format(claim, NULL, NULL));
  PERFORM pg_temp.expect('gate: too late to queue', '0b', 'The time to reply here is over. Reply on Facebook instead.', format(reply, c, 'b8', 'Eight'));
  PERFORM pg_temp.expect('gate: shown in the list', '0b', 'f The time to reply here is over. Reply on Facebook instead.', format('SELECT concat_ws('' '', can_reply, reply_block_reason) FROM list_inbox_conversations(''#f1'', ''{}'', 50, NULL, NULL) WHERE id = %L', c));
  PERFORM pg_temp.server('window: 7 days with the Human Agent approval', NULL, 'SELECT set_inbox_reply_window(168)::text');
  PERFORM pg_temp.expect('window: open again', '0b', 'ok', format(reply, c, 'b8', 'Eight'));
  PERFORM pg_temp.server('window: sent with the tag', 'true', 'SELECT claim_inbox_reply(NULL, NULL)->>''human_agent''');
  PERFORM pg_temp.server('window: back to 24 hours', NULL, 'SELECT set_inbox_reply_window(24)::text');
  PERFORM pg_temp.server('only written by us', 'saved', pg_temp.item('d1', 'message', 'p3', 'o1', 'outbound', 'Offer', 5));
  PERFORM pg_temp.expect('gate: nobody wrote yet', '0a', 'This person has not written to you yet', format(reply, pg_temp.conv('d1', 'p3'), 'b9', 'x'));

  c := pg_temp.conv('d1', 'c1');
  PERFORM pg_temp.expect('comment reply: queued without a time limit', '0d', 'ok', format(reply, c, 'c5', 'Ten dollars'));
  PERFORM pg_temp.server('comment reply: goes to the newest comment of a customer', 'claimed 1 c3', format(claim, NULL, NULL));
  PERFORM pg_temp.server('comment reply: own copy', 'matched', pg_temp.item('d1', 'comment', 'c1', 'c4', 'outbound', 'Ten dollars', 0, '{"parent_id":"c3"}'));
  PERFORM pg_temp.expect('comment reply: to a message of another conversation', '0a', 'You cannot reply to this message', format('SELECT queue_inbox_reply(%L, ''#c6'', ''x'', %L)::text', c, m));
  UPDATE public.inbox_messages SET is_hidden = true WHERE external_id = 'ic1';
  PERFORM pg_temp.expect('instagram: hidden comment', '0a', 'Instagram does not allow a reply to a hidden comment', format(reply, pg_temp.conv('d2', 'ic1'), 'c7', 'x'));
  UPDATE public.inbox_account_state SET missing_permissions = '{pages_manage_engagement}' WHERE account_id = pg_temp.ids('#d1')::uuid;
  PERFORM pg_temp.expect('missing permission: comments are closed', '0a', 'Connect this account again to reply', format(reply, c, 'c8', 'x'));
  UPDATE public.inbox_account_state SET missing_permissions = '{}' WHERE account_id = pg_temp.ids('#d1')::uuid;
  UPDATE public.social_accounts SET connection_status = 'expired' WHERE id = pg_temp.ids('#d1')::uuid;
  PERFORM pg_temp.expect('expired connection: closed', '0a', 'Connect this account again to reply', format(reply, c, 'c8', 'x'));
  UPDATE public.social_accounts SET connection_status = 'connected' WHERE id = pg_temp.ids('#d1')::uuid;
  PERFORM pg_temp.server('comment: the first one is removed', 'deleted', pg_temp.item('d1', 'comment', 'c1', 'c1', 'inbound', '', 0, '{"op":"delete"}'));
  PERFORM pg_temp.same('comment: its thread goes too', NULL, pg_temp.conv('d1', 'c1')::text);
  PERFORM pg_temp.server('comment: and an answer does not bring it back', 'skipped', pg_temp.item('d1', 'comment', 'c1', 'c2', 'inbound', 'Me too', 19, '{"parent_id":"c1"}'));

  -- ==================== Sync ====================
  PERFORM pg_temp.server('sync: one account, then not again for a minute', '1 0', 'SELECT (SELECT count(*) FROM claim_inbox_sync(''#d1'')) || '' '' || (SELECT count(*) FROM claim_inbox_sync(''#d1''))');
  PERFORM pg_temp.server('sync: an account without the inbox', '0', 'SELECT count(*) FROM claim_inbox_sync(''#d7'')');
  PERFORM pg_temp.server('sync: the cron job takes the others, one each time', '1 1 1 0', 'SELECT concat_ws('' '', (SELECT count(*) FROM claim_inbox_sync(NULL)), (SELECT count(*) FROM claim_inbox_sync(NULL)), (SELECT count(*) FROM claim_inbox_sync(NULL)), (SELECT count(*) FROM claim_inbox_sync(NULL)))');
  PERFORM pg_temp.server('sync: a failure keeps the last time', NULL, 'SELECT finish_inbox_sync(''#d1'', ''Too many requests'', 60)::text');
  PERFORM pg_temp.server('sync: and waits', '- true', 'SELECT coalesce(last_synced_at::text, ''-'') || '' '' || (next_sync_at > now()) FROM inbox_account_state WHERE account_id = ''#d1''');
  PERFORM pg_temp.server('sync: several items at once', '1', format('SELECT save_inbox_items(''#d2'', %L, ''sync'')', jsonb_build_array(
    jsonb_build_object('kind', 'message', 'thread_id', 'i1', 'external_id', 'im1', 'direction', 'inbound', 'text', 'Hi', 'created_at', now()),
    jsonb_build_object('kind', 'message', 'thread_id', 'i1', 'external_id', 'im1', 'direction', 'inbound', 'text', 'Hi', 'created_at', now()))));

  PERFORM pg_temp.server('sync: old history that was answered', '3', format('SELECT save_inbox_items(''#d5'', %L, ''sync'')', jsonb_build_array(
    jsonb_build_object('kind', 'message', 'thread_id', 'q1', 'external_id', 'q1a', 'direction', 'inbound', 'text', 'One', 'created_at', now() - interval '60 minutes'),
    jsonb_build_object('kind', 'message', 'thread_id', 'q1', 'external_id', 'q1c', 'direction', 'outbound', 'text', 'Three', 'created_at', now() - interval '40 minutes'),
    jsonb_build_object('kind', 'message', 'thread_id', 'q1', 'external_id', 'q1b', 'direction', 'inbound', 'text', 'Two', 'created_at', now() - interval '50 minutes'))));
  PERFORM pg_temp.same('sync: stays read', 'read open 3 Three', pg_temp.state('d5', 'q1'));
  k := (SELECT jsonb_agg(jsonb_build_object('kind', 'message', 'thread_id', 'q2', 'external_id', 'q2' || i, 'direction', 'inbound', 'text', CASE WHEN i < 3 THEN '' ELSE 'ok' END,
    'attachments', CASE WHEN i < 3 THEN '[{"type":"image","url":"https://cdn.test/i"}]' ELSE '[]' END::jsonb, 'created_at', now() - interval '5 minutes')) FROM generate_series(1, 4) i);
  PERFORM pg_temp.server('sync: two photos and two equal texts in the same second are four messages', '4', format('SELECT save_inbox_items(''#d5'', %L, ''sync'')', k));
  PERFORM pg_temp.server('sync: the same answer again adds nothing', '0', format('SELECT save_inbox_items(''#d5'', %L, ''sync'')', k));
  PERFORM pg_temp.server('sync: one of two equal texts came by webhook with another id', 'saved', pg_temp.item('d5', 'message', 'q3', 'w1', 'inbound', 'ok', 5));
  k := (SELECT jsonb_agg(jsonb_build_object('kind', 'message', 'thread_id', 'q3', 'external_id', 'q3' || i, 'direction', 'inbound', 'text', 'ok', 'created_at', now() - interval '5 minutes')) FROM generate_series(1, 2) i);
  PERFORM pg_temp.server('sync: only the missing one is added', '1', format('SELECT save_inbox_items(''#d5'', %L, ''sync'')', k));
  PERFORM pg_temp.server('sync: and nothing the next time', '0', format('SELECT save_inbox_items(''#d5'', %L, ''sync'')', k));

  -- ==================== Deleting ====================
  c := pg_temp.conv('d1', 'p1');
  UPDATE public.inbox_messages SET send_status = 'failed' WHERE conversation_id = c AND send_status = 'sending';
  PERFORM pg_temp.expect('delete: a manager cannot', '0b', 'Not allowed', format('SELECT delete_inbox_conversation(%L)::text', c));
  PERFORM pg_temp.expect('delete: a client cannot', '0d', 'Not allowed', format('SELECT delete_inbox_conversation(%L)::text', c));
  PERFORM pg_temp.expect('delete: an admin can', '1a', '', format('SELECT delete_inbox_conversation(%L)::text', c));
  PERFORM pg_temp.server('delete: old messages do not come back', 'skipped', pg_temp.item('d1', 'message', 'p1', 'm1', 'inbound', 'Hi', 60, '{}', 'sync'));
  PERFORM pg_temp.expect('delete: the own private one', '0b', '', format('SELECT delete_inbox_conversation(%L)::text', pg_temp.conv('d5', 'p1')));
  UPDATE public.inbox_deletions SET deleted_at = now() - interval '1 minute' WHERE social_account_id = pg_temp.ids('#d5')::uuid; -- now() stands still in this test
  PERFORM pg_temp.server('delete: a new message starts again', 'saved', pg_temp.item('d5', 'message', 'p1', 'm20', 'inbound', 'New', 0));

  PERFORM pg_temp.server('30 days: two conversations', 'saved', pg_temp.item('d2', 'message', 'i2', 'im2', 'inbound', 'a', 100));
  PERFORM pg_temp.server('30 days: with a newer message', 'saved', pg_temp.item('d2', 'message', 'i2', 'im3', 'inbound', 'b', 10));
  UPDATE public.inbox_messages SET created_at = now() - interval '31 days' WHERE external_id IN ('im1', 'im2');
  UPDATE public.inbox_conversations SET last_message_at = now() - interval '31 days' WHERE external_id = 'i1';
  UPDATE public.inbox_events SET created_at = now() - interval '4 days' WHERE event_key LIKE 'k1%';
  PERFORM pg_temp.server('30 days: cleanup', NULL, 'SELECT cleanup_inbox()::text');
  PERFORM pg_temp.same('30 days: old ones are gone, the rest stays', 'im3 -', (SELECT string_agg(external_id, ',') FROM public.inbox_messages WHERE external_id LIKE 'im%') || ' ' || coalesce(pg_temp.conv('d2', 'i1')::text, '-'));
  PERFORM pg_temp.same('30 days: finished events go after 3 days, failed ones stay', 'failed', (SELECT string_agg(status, ',') FROM public.inbox_events WHERE event_key LIKE 'k1%'));

  UPDATE public.social_accounts SET workspace_id = NULL, user_id = pg_temp.ids('#0b')::uuid WHERE id = pg_temp.ids('#d2')::uuid;
  PERFORM pg_temp.expect('private now: the admin sees nothing', '1a', 'Facebook user:d1,Eve:d1', format(rows_, '{}'));
  PERFORM pg_temp.expect('private now: the person who connected it does', '0b', 'true', format('SELECT (count(*) >= 2)::text FROM list_inbox_conversations(''#f1'', ''{"account_ids":["#d2"]}'', 50, NULL, NULL)'));
  DELETE FROM public.social_accounts WHERE id IN (pg_temp.ids('#d1')::uuid, pg_temp.ids('#d2')::uuid, pg_temp.ids('#d5')::uuid);
  PERFORM pg_temp.same('account removed: all its data goes', '0 0 0 0 0', (SELECT concat_ws(' ', (SELECT count(*) FROM public.inbox_conversations WHERE social_account_id::text LIKE '00000000-0000-4000-8000-0000000000d%'),
    (SELECT count(*) FROM public.inbox_messages WHERE social_account_id::text LIKE '00000000-0000-4000-8000-0000000000d%'), (SELECT count(*) FROM public.inbox_events WHERE event_key LIKE 'k1%'),
    (SELECT count(*) FROM public.inbox_deletions WHERE social_account_id::text LIKE '00000000-0000-4000-8000-0000000000d%'), (SELECT count(*) FROM public.inbox_account_state WHERE account_id IN (pg_temp.ids('#d1')::uuid, pg_temp.ids('#d2')::uuid, pg_temp.ids('#d5')::uuid)))));
  PERFORM pg_temp.same('cron: two jobs', 'sociovik-inbox * * * * *,sociovik-inbox-cleanup 23 * * * *', (SELECT string_agg(jobname || ' ' || schedule, ',' ORDER BY jobname) FROM cron.job WHERE jobname LIKE 'sociovik-inbox%'));

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(translate(detail, '[]{}', '()()'), 120)) ORDER BY ok, n) FROM t_results);
END $$;
