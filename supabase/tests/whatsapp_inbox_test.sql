-- Tests for 20261222160000_whatsapp_inbox.sql.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
-- In the SQL texts #e1 stands for 00000000-0000-4000-8000-0000000000e1.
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
CREATE FUNCTION pg_temp.expect(p_name text, p_uid text, p_expect text, p_sql text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.run(p_name, CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END,
    CASE WHEN p_uid = '' THEN '{"role":"anon"}' ELSE json_build_object('sub', pg_temp.ids('#' || p_uid), 'role', 'authenticated')::text END, p_expect, p_sql) $$;
CREATE FUNCTION pg_temp.server(p_name text, p_expect text, p_sql text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.run(p_name, 'service_role', '{"role":"service_role"}', p_expect, p_sql) $$;
CREATE FUNCTION pg_temp.item(p_acc text, p_thread text, p_ext text, p_text text, p_minutes numeric) RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT save_inbox_item(''#%s'', %L, ''webhook'')->>''result''', p_acc, jsonb_build_object('op', 'save', 'kind', 'message', 'thread_id', p_thread,
    'external_id', p_ext, 'direction', 'inbound', 'text', p_text, 'author_id', p_thread, 'author_name', 'Ann', 'author_handle', '+' || p_thread,
    'created_at', now() - p_minutes * interval '1 minute')) $$;
CREATE FUNCTION pg_temp.conv(p_acc text, p_thread text) RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM public.inbox_conversations WHERE social_account_id = pg_temp.ids('#' || p_acc)::uuid AND external_id = p_thread $$;
CREATE FUNCTION pg_temp.same(p_name text, p_expect text, p_got text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, p_got IS NOT DISTINCT FROM p_expect, CASE WHEN p_got IS DISTINCT FROM p_expect THEN 'got ' || coalesce(p_got, 'null') ELSE '' END) $$;
CREATE FUNCTION pg_temp.status(p_ext text, p_status text) RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT save_inbox_status(''#e1'', %L)', jsonb_build_object('external_id', p_ext, 'status', p_status, 'error', 'Not delivered')) $$;

-- 0a owner, 0b manager with the inbox option and e1 assigned, 0c scheduler without the option, 0d client with the option
-- but without e1, 0e suspended, 0f outsider. e1 is shared, e2 is 0b's private number, d1 is a Facebook Page.
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.ids('#' || x)::uuid, 'u' || x || '@wa.example', now(), 'authenticated', 'authenticated' FROM unnest(ARRAY['0a', '0b', '0c', '0d', '0e', '0f']) x;
DO $$
BEGIN
  EXECUTE pg_temp.ids($q$
    INSERT INTO public.workspaces (id, name, owner_id) VALUES ('#f1', 'WA WS', '#0a'), ('#f2', 'Other WS', '#0f');
    INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
      ('#f1', '#0a', 'admin', 'active', '{}'), ('#f1', '#0b', 'manager', 'active', '{inbox}'), ('#f1', '#0c', 'content_creator', 'active', '{}'),
      ('#f1', '#0d', 'client', 'active', '{inbox}'), ('#f1', '#0e', 'manager', 'suspended', '{inbox}');
    INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, external_id, page_id, is_active, connection_status) VALUES
      ('#e1', '#0a', '#f1', 'whatsapp', '+91 98000 00000', 'wp100', 'wb100', true, 'connected'),
      ('#e2', '#0b', NULL, 'whatsapp', '+91 98000 00002', 'wp200', 'wb200', true, 'connected'),
      ('#d1', '#0a', '#f1', 'facebook', 'Page one', 'tp100', 'tp100', true, 'connected');
    INSERT INTO public.member_account_access (workspace_id, user_id, account_id) SELECT '#f1', u::uuid, '#e1' FROM unnest(ARRAY['#0b', '#0c', '#0e']) u;
  $q$);
END $$;

DO $$
DECLARE
  who text[]; t text; fn text; c uuid; f uuid; m uuid;
  rows_ text := 'SELECT coalesce(string_agg(contact_name || '':'' || right(account_id::text, 2), '','' ORDER BY last_message_at DESC, id DESC), '''') FROM list_inbox_conversations(''#f1'', %L, 50, NULL, NULL)';
  reply text := 'SELECT CASE WHEN queue_inbox_reply(%L, ''#%s'', %L, NULL) IS NOT NULL THEN ''ok'' END';
  tpl text := 'SELECT CASE WHEN queue_inbox_template(%L, ''#%s'', %L, %L) IS NOT NULL THEN ''ok'' END';
  good jsonb := '{"name":"order_update","language":"en_US","named":false,"params":[{"name":"1","text":"Ann"},{"name":"2","text":" A-17 "}]}';
  claim text := 'SELECT concat_ws('' '', x->>''status'', x->''template''->>''name'', x->>''human_agent'', x->>''error'') FROM claim_inbox_reply(%L, %L) x';
  ev text := 'SELECT store_inbox_events(''[{"key":"%s","platform":"%s","external_id":"%s","payload":{"field":"whatsapp_message","value":{}}}]'')';
BEGIN
  UPDATE public.inbox_account_state SET is_enabled = false;
  FOREACH t IN ARRAY ARRAY['e1', 'e2', 'd1'] LOOP
    PERFORM pg_temp.server('setup ' || t, NULL, format('SELECT save_inbox_setup(''#%s'', true, ''{}'', 24, NULL)::text', t));
  END LOOP;

  -- ==================== Rights: the same rule as Facebook and Instagram ====================
  FOREACH who SLICE 1 IN ARRAY ARRAY[['owner, shared', '0a', 'e1', 'true'], ['manager, assigned', '0b', 'e1', 'true'], ['scheduler without the option', '0c', 'e1', 'false'],
    ['client, not assigned', '0d', 'e1', 'false'], ['suspended', '0e', 'e1', 'false'], ['outsider', '0f', 'e1', 'false'],
    ['own private number', '0b', 'e2', 'true'], ['owner, private number of a teammate', '0a', 'e2', 'false']] LOOP
    PERFORM pg_temp.server('use: ' || who[1], who[4], format('SELECT can_use_inbox(''#%s'', ''#%s'')::text', who[2], who[3]));
  END LOOP;
  FOREACH fn IN ARRAY ARRAY['inbox_template_refusal(NULL,NULL)', 'inbox_template_problem(NULL)', 'save_inbox_status(NULL,NULL)', 'store_inbox_events(''[]'')',
    'claim_inbox_reply(NULL,NULL)', 'set_inbox_reply_window(24)', 'inbox_reply_refusal(NULL,NULL)'] LOOP
    PERFORM pg_temp.expect('owner cannot call ' || fn, '0a', 'no privilege', 'SELECT count(*) FROM ' || fn);
    PERFORM pg_temp.expect('anon cannot call ' || fn, '', 'no privilege', 'SELECT count(*) FROM ' || fn);
  END LOOP;
  FOREACH fn IN ARRAY ARRAY['queue_inbox_template(NULL,NULL,NULL,NULL)', 'list_inbox_conversations(NULL,NULL,1,NULL,NULL)', 'list_inbox_messages(NULL,1,NULL,NULL)', 'list_inbox_accounts(NULL)'] LOOP
    PERFORM pg_temp.expect('anon cannot call ' || fn, '', 'no privilege', 'SELECT count(*) FROM ' || fn);
  END LOOP;

  -- ==================== Events ====================
  PERFORM pg_temp.server('events: a WhatsApp number', '1', format(ev, 'wa:wp100:m:wamid.1', 'whatsapp', 'wp100'));
  PERFORM pg_temp.server('events: the same message id again adds nothing', '0', format(ev, 'wa:wp100:m:wamid.1', 'whatsapp', 'wp100'));
  PERFORM pg_temp.server('events: the number id under another network', '0', format(ev, 'wa:wp100:m:wamid.2', 'facebook', 'wp100'));
  PERFORM pg_temp.server('events: unknown number', '0', format(ev, 'wa:wp999:m:wamid.3', 'whatsapp', 'wp999'));

  -- ==================== Saving ====================
  PERFORM pg_temp.server('save: customer message', 'saved', pg_temp.item('e1', '919800000001', 'wamid.1', 'Hi there', 60));
  PERFORM pg_temp.server('save: the same message id again', 'duplicate', pg_temp.item('e1', '919800000001', 'wamid.1', 'Hi there', 60));
  PERFORM pg_temp.server('save: on the private number', 'saved', pg_temp.item('e2', '919800000009', 'wamid.9', 'Hello', 50));
  PERFORM pg_temp.server('save: on the Facebook Page', 'saved', format('SELECT save_inbox_item(''#d1'', %L, ''webhook'')->>''result''',
    jsonb_build_object('op', 'save', 'kind', 'message', 'thread_id', 'fb1', 'external_id', 'mid.1', 'direction', 'inbound', 'text', 'Yo', 'author_name', 'Bob', 'created_at', now() - interval '40 minutes')));
  c := pg_temp.conv('e1', '919800000001');
  f := pg_temp.conv('d1', 'fb1');
  PERFORM pg_temp.same('save: contact name, handle and window', 'Ann +919800000001 true',
    (SELECT concat_ws(' ', contact_name, contact_handle, (reply_until = last_inbound_at + interval '24 hours')::text) FROM public.inbox_conversations WHERE id = c));

  -- ==================== Lists ====================
  PERFORM pg_temp.expect('list: owner sees the shared number, not the private one', '0a', 'Bob:d1,Ann:e1', format(rows_, '{}'));
  PERFORM pg_temp.expect('list: manager sees the assigned and the own private number', '0b', 'Ann:e2,Ann:e1', format(rows_, '{}'));
  PERFORM pg_temp.expect('list: client without the number', '0d', '', format(rows_, '{}'));
  PERFORM pg_temp.expect('list: scheduler without the option', '0c', '', format(rows_, '{}'));
  PERFORM pg_temp.expect('list: suspended', '0e', 'Not allowed', format(rows_, '{}'));
  PERFORM pg_temp.expect('list: outsider', '0f', 'Not allowed', format(rows_, '{}'));
  PERFORM pg_temp.expect('list: WhatsApp filter', '0a', 'Ann:e1', format(rows_, '{"platform":"whatsapp"}'));
  PERFORM pg_temp.expect('list: window open, template possible, link', '0a', 't t t https://wa.me/919800000001',
    format('SELECT concat_ws('' '', can_reply, can_send_template, reply_until > now() + interval ''22 hours'', permalink) FROM list_inbox_conversations(''#f1'', ''{}'', 50, NULL, NULL) WHERE id = %L', c));
  PERFORM pg_temp.expect('list: no template on Facebook', '0a', 'false', format('SELECT can_send_template::text FROM list_inbox_conversations(''#f1'', ''{}'', 50, NULL, NULL) WHERE id = %L', f));
  PERFORM pg_temp.expect('accounts: the WhatsApp number is in the inbox', '0a', 'WA:+91 98000 00000 t|FB:Page one t',
    'SELECT string_agg(CASE platform WHEN ''whatsapp'' THEN ''WA:'' ELSE ''FB:'' END || concat_ws('' '', name, is_enabled), ''|'' ORDER BY platform DESC) FROM list_inbox_accounts(''#f1'')');
  FOREACH t IN ARRAY ARRAY['0c', '0d', '0e', '0f'] LOOP
    PERFORM pg_temp.expect('messages: not for ' || t, t, 'Not allowed', format('SELECT count(*) FROM list_inbox_messages(%L, 50, NULL, NULL)', c));
    PERFORM pg_temp.expect('reply: not for ' || t, t, 'Not allowed', format(reply, c, 'b0', 'Hi'));
    PERFORM pg_temp.expect('template: not for ' || t, t, 'Not allowed', format(tpl, c, 'b0', good, 'Hi Ann'));
  END LOOP;
  PERFORM pg_temp.expect('direct read: nothing for the client', '0d', '0', 'SELECT count(*) FROM inbox_messages WHERE social_account_id = ''#e1''');

  -- ==================== Text reply inside 24 hours ====================
  PERFORM pg_temp.expect('reply: inside the window', '0b', 'ok', format(reply, c, 'b1', 'We are on it'));
  PERFORM pg_temp.expect('reply: up to 4096 characters', '0b', 'A WhatsApp message can have up to 4096 characters', format(reply, c, 'b2', repeat('a', 4097)));
  m := (SELECT id FROM public.inbox_messages WHERE conversation_id = c AND request_id = pg_temp.ids('#b1')::uuid);
  PERFORM pg_temp.server('send: claimed, no template, no Human Agent tag', 'claimed false', format(claim, m, pg_temp.ids('#0b')));
  PERFORM pg_temp.server('send: sent', 'sent', format('SELECT finish_inbox_reply(%L, 1, ''sent'', ''wamid.out1'', NULL)', m));

  -- ==================== Delivery updates ====================
  PERFORM pg_temp.server('status: delivered', 'updated', pg_temp.status('wamid.out1', 'delivered'));
  PERFORM pg_temp.server('status: a late sent changes nothing', 'duplicate', pg_temp.status('wamid.out1', 'sent'));
  PERFORM pg_temp.server('status: read', 'updated', pg_temp.status('wamid.out1', 'read'));
  PERFORM pg_temp.server('status: a late delivered changes nothing', 'duplicate', pg_temp.status('wamid.out1', 'delivered'));
  PERFORM pg_temp.server('status: unknown message', 'skipped', pg_temp.status('wamid.other', 'read'));
  PERFORM pg_temp.server('status: unknown status', 'skipped', pg_temp.status('wamid.out1', 'deleted'));
  PERFORM pg_temp.server('status: of a customer message', 'skipped', pg_temp.status('wamid.1', 'read'));
  PERFORM pg_temp.expect('status: in the thread', '0b', 'read f sent', format('SELECT concat_ws('' '', delivery_status, is_template, send_status) FROM list_inbox_messages(%L, 50, NULL, NULL) WHERE direction = ''outbound''', c));

  -- ==================== Outside 24 hours ====================
  PERFORM pg_temp.expect('reply: queued inside the window', '0b', 'ok', format(reply, c, 'b3', 'One more thing'));
  -- reply_until is set far ahead on purpose: WhatsApp counts only from the last customer message.
  UPDATE public.inbox_conversations SET last_inbound_at = now() - interval '25 hours', reply_until = now() + interval '100 hours' WHERE id = c;
  m := (SELECT id FROM public.inbox_messages WHERE conversation_id = c AND request_id = pg_temp.ids('#b3')::uuid);
  PERFORM pg_temp.server('send: a reply queued before the window closed is refused', 'failed The 24-hour window is closed. Send an approved template instead.',
    format('SELECT concat_ws('' '', x->>''status'', x->>''error'') FROM claim_inbox_reply(%L, %L) x', m, pg_temp.ids('#0b')));
  PERFORM pg_temp.expect('reply: refused after 24 hours', '0b', 'The 24-hour window is closed. Send an approved template instead.', format(reply, c, 'b4', 'Hello?'));
  PERFORM pg_temp.expect('retry: refused after 24 hours', '0b', 'The 24-hour window is closed. Send an approved template instead.', format('SELECT resolve_inbox_reply(%L, ''retry'')::text', m));
  PERFORM pg_temp.expect('list: window closed, template possible', '0a', 'f t The 24-hour window is closed. Send an approved template instead. t',
    format('SELECT concat_ws('' '', can_reply, can_send_template, reply_block_reason, reply_until < now()) FROM list_inbox_conversations(''#f1'', ''{}'', 50, NULL, NULL) WHERE id = %L', c));
  PERFORM pg_temp.server('Human Agent setting on', NULL, 'SELECT set_inbox_reply_window(168)::text');
  PERFORM pg_temp.server('Human Agent setting does not change WhatsApp', '24 168', 'SELECT string_agg(reply_window_hours::text, '' '' ORDER BY account_id DESC) FROM inbox_account_state WHERE account_id IN (''#e1'', ''#d1'')');
  PERFORM pg_temp.server('Human Agent setting back', NULL, 'SELECT set_inbox_reply_window(24)::text');

  -- ==================== Templates ====================
  PERFORM pg_temp.expect('template: outside the window', '0b', 'ok', format(tpl, c, 'b5', good, 'Hi Ann, order A-17 is on its way'));
  PERFORM pg_temp.expect('template: same request id, same message', '0b', 'true', format('SELECT (queue_inbox_template(%L, ''#b5'', %L, ''x'') = (SELECT id FROM inbox_messages WHERE request_id = ''#b5''))::text', c, good));
  PERFORM pg_temp.same('template: stored clean', '{"name": "order_update", "named": false, "params": [{"name": "1", "text": "Ann"}, {"name": "2", "text": "A-17"}], "language": "en_US"}',
    (SELECT template::text FROM public.inbox_messages WHERE request_id = pg_temp.ids('#b5')::uuid));
  FOR t, fn IN SELECT * FROM (VALUES
    ('{"name":"Order Update","language":"en_US","named":false,"params":[]}', 'Choose a template'),
    ('{"name":"order_update","language":"en_US","params":[]}', 'Choose a template'),
    ('{"name":"order_update","language":"en_US","named":false,"params":[],"to":"123"}', 'Choose a template'),
    ('{"name":"order_update","language":"english!","named":false,"params":[]}', 'The language of this template is not valid'),
    ('{"name":"order_update","language":"en","named":false,"params":[{"name":"1","text":"  "}]}', 'Fill in every value of the template'),
    ('{"name":"order_update","language":"en","named":true,"params":[{"name":"bad name","text":"x"}]}', 'Fill in every value of the template'),
    ('{"name":"order_update","language":"en","named":false,"params":[{"name":"1","text":"a\nb"}]}', 'A value can have up to 1024 characters, no line breaks or tabs, and at most 4 spaces in a row'),
    ('{"name":"order_update","language":"en","named":false,"params":[{"name":"1","text":"a     b"}]}', 'A value can have up to 1024 characters, no line breaks or tabs, and at most 4 spaces in a row')) q LOOP
    PERFORM pg_temp.expect('template refused: ' || t, '0b', fn, format(tpl, c, 'b6', t::jsonb, 'x'));
  END LOOP;
  PERFORM pg_temp.expect('template: needs a preview text', '0b', 'Write a text first', format(tpl, c, 'b7', good, '  '));
  PERFORM pg_temp.expect('template: not on Facebook', '0a', 'Templates can only be sent on WhatsApp', format(tpl, f, 'b8', good, 'x'));
  -- The refused text reply (b3) is first in line and failed already, so the template is next.
  m := (SELECT id FROM public.inbox_messages WHERE request_id = pg_temp.ids('#b5')::uuid);
  PERFORM pg_temp.server('send: a template is claimed outside the window', 'claimed order_update false', format(claim, m, pg_temp.ids('#0b')));
  PERFORM pg_temp.server('send: template sent', 'sent', format('SELECT finish_inbox_reply(%L, 1, ''sent'', ''wamid.out2'', NULL)', m));
  PERFORM pg_temp.server('status: failed', 'updated', pg_temp.status('wamid.out2', 'failed'));
  PERFORM pg_temp.server('status: read after failed changes nothing', 'duplicate', pg_temp.status('wamid.out2', 'read'));
  PERFORM pg_temp.expect('status: failed in the thread', '0b', 'failed t Not delivered', format('SELECT concat_ws('' '', delivery_status, is_template, send_error) FROM list_inbox_messages(%L, 50, NULL, NULL) WHERE content LIKE ''Hi Ann%%''', c));
  UPDATE public.inbox_messages SET send_status = 'sending', send_claimed_at = now() WHERE request_id = pg_temp.ids('#b3')::uuid;
  PERFORM pg_temp.server('status: waits while a reply is being sent', 'A reply is still being sent', pg_temp.status('wamid.later', 'sent'));

  -- ==================== Account access changes at once ====================
  UPDATE public.social_accounts SET workspace_id = NULL, user_id = pg_temp.ids('#0f')::uuid WHERE id = pg_temp.ids('#e1')::uuid;
  PERFORM pg_temp.expect('moved away: the manager loses it', '0b', 'Not allowed', format(tpl, c, 'b9', good, 'x'));
  PERFORM pg_temp.expect('moved away: the list', '0a', 'Bob:d1', format(rows_, '{}'));

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', translate(name, '[]{}', '()()'), 'ok', ok, 'd', left(translate(detail, '[]{}', '()()'), 160)) ORDER BY ok, n) FROM t_results);
END $$;
