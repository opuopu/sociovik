/*
  # WhatsApp Business in the social inbox (ADR-013)

  - A WhatsApp account is a social_accounts row: external_id = phone number id, page_id = WhatsApp Business account id.
  - Its customer messages are inbox conversations of kind 'message', thread = the customer's WhatsApp id.
  - Free text only within 24 hours of the customer's last message, checked here. Outside of it only an approved
    template (inbox_messages.template). Meta's Human Agent 7 days do not apply to WhatsApp.
  - Delivery updates from Meta (sent, delivered, read, failed) are kept in inbox_messages.delivery_status.
  - Access is unchanged: can_use_inbox decides, as for Facebook and Instagram.
*/
SET LOCAL lock_timeout = '5s';

-- ============================================================
-- COLUMNS
-- ============================================================
ALTER TABLE public.inbox_messages
  ADD COLUMN IF NOT EXISTS template jsonb,
  ADD COLUMN IF NOT EXISTS delivery_status text;
ALTER TABLE public.inbox_messages DROP CONSTRAINT IF EXISTS inbox_messages_delivery_status_check;
ALTER TABLE public.inbox_messages
  ADD CONSTRAINT inbox_messages_delivery_status_check CHECK (delivery_status IN ('sent', 'delivered', 'read', 'failed'));

-- ============================================================
-- RULES
-- ============================================================
-- As before, plus WhatsApp: 24 hours after the customer's last message, never longer.
CREATE OR REPLACE FUNCTION public.inbox_reply_refusal(p_conversation_id uuid, p_user_id uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c record; v_network text;
BEGIN
  SELECT x.social_account_id, x.kind, x.external_id, x.last_inbound_at, x.reply_until, a.platform,
         coalesce(s.is_enabled AND a.is_active AND a.connection_status = 'connected', false) AS ready,
         coalesce(s.missing_permissions, '{}') AS missing
  INTO c
  FROM inbox_conversations x JOIN social_accounts a ON a.id = x.social_account_id
  LEFT JOIN inbox_account_state s ON s.account_id = a.id
  WHERE x.id = p_conversation_id;
  IF NOT FOUND THEN RETURN 'Conversation not found'; END IF;
  IF p_user_id IS NOT NULL AND NOT public.can_use_inbox(p_user_id, c.social_account_id) THEN RETURN 'Not allowed'; END IF;
  v_network := CASE c.platform WHEN 'instagram' THEN 'Instagram' WHEN 'whatsapp' THEN 'WhatsApp' ELSE 'Facebook' END;
  IF NOT c.ready OR (CASE WHEN c.kind = 'message' THEN c.missing && ARRAY['pages_messaging', 'instagram_manage_messages']
                         ELSE c.missing && ARRAY['pages_manage_engagement', 'instagram_manage_comments'] END) THEN
    RETURN 'Connect this account again to reply';
  END IF;
  IF c.platform = 'whatsapp' THEN
    IF c.kind <> 'message' OR c.last_inbound_at IS NULL THEN RETURN 'This person has not written to you yet'; END IF;
    IF c.last_inbound_at + interval '24 hours' <= now() THEN
      RETURN 'The 24-hour window is closed. Send an approved template instead.';
    END IF;
    RETURN NULL;
  END IF;
  IF c.kind = 'message' THEN
    IF c.last_inbound_at IS NULL OR c.reply_until IS NULL THEN RETURN 'This person has not written to you yet'; END IF;
    IF c.reply_until <= now() THEN RETURN format('The time to reply here is over. Reply on %s instead.', v_network); END IF;
  ELSIF c.platform = 'instagram' AND EXISTS (SELECT 1 FROM inbox_messages m
      WHERE m.conversation_id = p_conversation_id AND m.external_id = c.external_id AND m.is_hidden) THEN
    RETURN 'Instagram does not allow a reply to a hidden comment';
  END IF;
  RETURN NULL;
END;
$$;

-- Why a template cannot be sent now. NULL = it can. Templates have no time limit.
CREATE OR REPLACE FUNCTION public.inbox_template_refusal(p_conversation_id uuid, p_user_id uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c record;
BEGIN
  SELECT x.social_account_id, x.kind, x.contact_external_id, a.platform,
         coalesce(s.is_enabled AND a.is_active AND a.connection_status = 'connected', false) AS ready
  INTO c
  FROM inbox_conversations x JOIN social_accounts a ON a.id = x.social_account_id
  LEFT JOIN inbox_account_state s ON s.account_id = a.id
  WHERE x.id = p_conversation_id;
  IF NOT FOUND THEN RETURN 'Conversation not found'; END IF;
  IF p_user_id IS NOT NULL AND NOT public.can_use_inbox(p_user_id, c.social_account_id) THEN RETURN 'Not allowed'; END IF;
  IF c.platform <> 'whatsapp' OR c.kind <> 'message' THEN RETURN 'Templates can only be sent on WhatsApp'; END IF;
  IF NOT c.ready THEN RETURN 'Connect this account again to reply'; END IF;
  IF coalesce(c.contact_external_id, '') = '' THEN RETURN 'This person has not written to you yet'; END IF;
  RETURN NULL;
END;
$$;

-- p_template: {name, language, named, params: [{name, text}]}. NULL = fine.
-- Meta refuses values with line breaks, tabs or more than 4 spaces in a row.
CREATE OR REPLACE FUNCTION public.inbox_template_problem(p_template jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN jsonb_typeof(p_template) IS DISTINCT FROM 'object'
      OR coalesce(p_template->>'name', '') !~ '^[a-z0-9_]+$' OR char_length(p_template->>'name') > 512
      OR jsonb_typeof(p_template->'named') IS DISTINCT FROM 'boolean' THEN 'Choose a template'
    WHEN EXISTS (SELECT 1 FROM jsonb_object_keys(p_template) k WHERE k NOT IN ('name', 'language', 'named', 'params')) THEN 'Choose a template'
    WHEN coalesce(p_template->>'language', '') !~ '^[A-Za-z]{2,3}(_[A-Za-z0-9]{2,8})?$' THEN 'The language of this template is not valid'
    WHEN jsonb_typeof(coalesce(p_template->'params', '[]')) <> 'array' OR jsonb_array_length(coalesce(p_template->'params', '[]')) > 30
      THEN 'A template can have up to 30 values'
    WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(p_template->'params', '[]')) p
                 WHERE jsonb_typeof(p) <> 'object' OR coalesce(p->>'name', '') !~ '^[A-Za-z0-9_]{1,60}$'
                    OR jsonb_typeof(p->'text') IS DISTINCT FROM 'string' OR btrim(p->>'text') = '') THEN 'Fill in every value of the template'
    WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(p_template->'params', '[]')) p
                 WHERE char_length(p->>'text') > 1024 OR p->>'text' ~ '[\n\r\t]' OR p->>'text' ~ ' {5,}')
      THEN 'A value can have up to 1024 characters, no line breaks or tabs, and at most 4 spaces in a row'
  END;
$$;

CREATE OR REPLACE FUNCTION public.inbox_text_refusal(p_platform text, p_kind text, p_content text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN btrim(coalesce(p_content, ''), E' \t\r\n') = '' THEN 'Write a text first'
    WHEN p_kind = 'note' THEN CASE WHEN char_length(p_content) > 5000 THEN 'A note can have up to 5000 characters' END
    WHEN p_platform = 'whatsapp' THEN CASE WHEN char_length(p_content) > 4096 THEN 'A WhatsApp message can have up to 4096 characters' END
    WHEN p_kind = 'message' AND p_platform = 'instagram' THEN CASE WHEN octet_length(p_content) > 1000
      THEN 'This message is too long for Instagram: up to 1000 characters, and emoji or special letters count as 2 to 4' END
    WHEN p_kind = 'message' THEN CASE WHEN char_length(p_content) > 2000 THEN 'A Facebook message can have up to 2000 characters' END
    WHEN p_platform = 'instagram' THEN CASE WHEN char_length(p_content) > 2200 THEN 'An Instagram comment can have up to 2200 characters' END
    WHEN char_length(p_content) > 8000 THEN 'A Facebook comment can have up to 8000 characters'
  END;
$$;

-- ============================================================
-- FUNCTIONS FOR THE BROWSER
-- ============================================================
CREATE OR REPLACE FUNCTION public.list_inbox_accounts(p_workspace_id uuid)
RETURNS TABLE (account_id uuid, name text, username text, platform text, is_enabled boolean, reason text, last_event_at timestamptz, unread_count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF auth.uid() IS NULL OR public.workspace_role(p_workspace_id, auth.uid()) IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  RETURN QUERY
  SELECT a.id, coalesce(nullif(a.account_display_name, ''), a.account_username), a.account_username, a.platform, r.ready,
    CASE
      WHEN a.connection_status IS DISTINCT FROM 'connected' OR a.is_active IS NOT TRUE THEN 'This account is not connected'
      WHEN NOT r.ready THEN 'Connect this account again to use the inbox'
      WHEN cardinality(s.missing_permissions) > 0 THEN 'Some permissions are missing. Connect this account again.'
      ELSE s.last_error
    END,
    s.last_event_at,
    (SELECT count(*) FROM inbox_conversations c WHERE c.social_account_id = a.id AND NOT c.is_read)
  FROM social_accounts a
  LEFT JOIN inbox_account_state s ON s.account_id = a.id
  CROSS JOIN LATERAL (SELECT coalesce(s.is_enabled AND a.is_active AND a.connection_status = 'connected', false) AS ready) r
  WHERE a.platform IN ('facebook', 'instagram', 'whatsapp')
    AND a.id IN (SELECT i.account_id FROM public.inbox_accounts(p_workspace_id, auth.uid()) i)
  ORDER BY 2, 1
  LIMIT 1000;
END;
$$;

-- New column can_send_template. For WhatsApp reply_until is always 24 hours after the customer's last message.
DROP FUNCTION IF EXISTS public.list_inbox_conversations(uuid, jsonb, int, timestamptz, uuid);
CREATE FUNCTION public.list_inbox_conversations(
  p_workspace_id uuid, p_filters jsonb DEFAULT '{}', p_limit int DEFAULT 30, p_before timestamptz DEFAULT NULL, p_before_id uuid DEFAULT NULL)
RETURNS TABLE (id uuid, account_id uuid, account_name text, platform text, kind text, contact_name text, contact_handle text,
  contact_avatar text, last_message text, last_message_at timestamptz, is_read boolean, is_starred boolean, status text, assigned_to uuid,
  tags text[], reply_until timestamptz, can_reply boolean, reply_block_reason text, permalink text, post_permalink text, can_send_template boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  f jsonb := coalesce(p_filters, '{}');
  v_accounts uuid[] := ARRAY(SELECT x::uuid FROM jsonb_array_elements_text(
    CASE WHEN jsonb_typeof(f->'account_ids') = 'array' THEN f->'account_ids' ELSE '[]' END) x);
  v_search text := lower(btrim(coalesce(f->>'search', '')));
  v_from timestamptz := nullif(f->>'from', '')::timestamptz;
  v_to timestamptz := nullif(f->>'to', '')::timestamptz;
  v_assigned uuid := nullif(f->>'assigned_to', '')::uuid;
BEGIN
  IF auth.uid() IS NULL OR public.workspace_role(p_workspace_id, auth.uid()) IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  RETURN QUERY
  WITH page AS MATERIALIZED (
    SELECT c.*, a.platform AS network, a.page_id,
           coalesce(nullif(a.account_display_name, ''), a.account_username) AS label
    FROM inbox_conversations c JOIN social_accounts a ON a.id = c.social_account_id
    WHERE c.social_account_id IN (SELECT i.account_id FROM public.inbox_accounts(p_workspace_id, auth.uid()) i)
      AND (cardinality(v_accounts) = 0 OR c.social_account_id = ANY (v_accounts))
      AND (nullif(f->>'platform', '') IS NULL OR a.platform = f->>'platform')
      AND (nullif(f->>'kind', '') IS NULL OR c.kind = f->>'kind')
      AND (nullif(f->>'status', '') IS NULL OR c.status = f->>'status')
      AND (f->>'unread' IS DISTINCT FROM 'true' OR NOT c.is_read)
      AND (f->>'starred' IS DISTINCT FROM 'true' OR c.is_starred)
      AND (v_assigned IS NULL OR c.assigned_to = v_assigned)
      AND (nullif(f->>'tag', '') IS NULL OR EXISTS (SELECT 1 FROM unnest(c.labels) t WHERE lower(t) = lower(f->>'tag')))
      AND (v_from IS NULL OR c.last_message_at >= v_from)
      AND (v_to IS NULL OR c.last_message_at <= v_to)
      AND (p_before IS NULL OR (CASE WHEN p_before_id IS NULL THEN c.last_message_at < p_before
                                     ELSE (c.last_message_at, c.id) < (p_before, p_before_id) END))
      -- strpos has no wildcards, so % and _ in the search are ordinary characters.
      AND (v_search = '' OR strpos(lower(c.contact_name), v_search) > 0 OR strpos(lower(c.contact_handle), v_search) > 0
        OR EXISTS (SELECT 1 FROM inbox_messages m WHERE m.conversation_id = c.id AND strpos(lower(m.content), v_search) > 0))
    ORDER BY c.last_message_at DESC, c.id DESC
    LIMIT greatest(1, least(coalesce(p_limit, 30), 100))
  )
  SELECT p.id, p.social_account_id, p.label, p.network, p.kind,
    coalesce(p.contact_name, p.contact_handle, CASE p.network WHEN 'instagram' THEN 'Instagram user' WHEN 'whatsapp' THEN 'WhatsApp user' ELSE 'Facebook user' END),
    p.contact_handle, p.contact_avatar, p.last_message, p.last_message_at, p.is_read, p.is_starred, p.status, p.assigned_to,
    coalesce(p.labels, '{}'),
    CASE WHEN p.network = 'whatsapp' THEN p.last_inbound_at + interval '24 hours' ELSE p.reply_until END,
    r.refusal IS NULL, r.refusal,
    CASE
      WHEN p.network = 'whatsapp' THEN CASE WHEN p.contact_external_id ~ '^\d{5,20}$' THEN 'https://wa.me/' || p.contact_external_id END
      WHEN p.kind = 'message' AND p.network = 'instagram' THEN 'https://www.instagram.com/direct/inbox/'
      WHEN p.kind = 'message' THEN 'https://business.facebook.com/latest/inbox/all?asset_id=' || coalesce(p.page_id, '')
      WHEN p.network = 'instagram' THEN p.post_permalink
      ELSE 'https://www.facebook.com/' || p.external_id
    END,
    p.post_permalink,
    p.network = 'whatsapp' AND public.inbox_template_refusal(p.id, NULL) IS NULL
  FROM page p CROSS JOIN LATERAL (SELECT public.inbox_reply_refusal(p.id, NULL) AS refusal) r
  ORDER BY p.last_message_at DESC, p.id DESC;
END;
$$;

-- New columns delivery_status and is_template.
DROP FUNCTION IF EXISTS public.list_inbox_messages(uuid, int, timestamptz, uuid);
CREATE FUNCTION public.list_inbox_messages(
  p_conversation_id uuid, p_limit int DEFAULT 40, p_before timestamptz DEFAULT NULL, p_before_id uuid DEFAULT NULL)
RETURNS TABLE (id uuid, direction text, is_internal_note boolean, content text, attachments jsonb, author_name text, sent_by uuid,
  sent_by_name text, created_at timestamptz, send_status text, send_error text, is_hidden boolean, delivery_status text, is_template boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM inbox_conversations c
      WHERE c.id = p_conversation_id AND public.can_use_inbox(auth.uid(), c.social_account_id)) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN QUERY
  SELECT m.id, m.direction, m.is_internal_note, m.content, m.attachments, m.author_name, m.sent_by, u.full_name, m.created_at,
         m.send_status, m.send_error, m.is_hidden, m.delivery_status, m.template IS NOT NULL
  FROM inbox_messages m LEFT JOIN users_profile u ON u.id = m.sent_by
  WHERE m.conversation_id = p_conversation_id
    AND (p_before IS NULL OR (CASE WHEN p_before_id IS NULL THEN m.created_at < p_before
                                   ELSE (m.created_at, m.id) < (p_before, p_before_id) END))
  ORDER BY m.created_at DESC, m.id DESC
  LIMIT greatest(1, least(coalesce(p_limit, 40), 100));
END;
$$;

-- An approved WhatsApp template, also outside the 24 hours. p_preview is the text the team sees in the thread.
-- The same request id gives the same message.
CREATE OR REPLACE FUNCTION public.queue_inbox_template(p_conversation_id uuid, p_request_id uuid, p_template jsonb, p_preview text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  c public.inbox_conversations := public.lock_my_inbox_conversation(p_conversation_id);
  v_text text := btrim(coalesce(p_preview, ''), E' \t\r\n');
  v_refusal text;
  v_id uuid;
BEGIN
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'The request id is missing'; END IF;
  SELECT id INTO v_id FROM inbox_messages WHERE conversation_id = c.id AND request_id = p_request_id;
  IF FOUND THEN RETURN v_id; END IF;

  v_refusal := coalesce(public.inbox_template_refusal(c.id, auth.uid()), public.inbox_template_problem(p_template),
    public.inbox_text_refusal('whatsapp', 'message', v_text));
  IF v_refusal IS NOT NULL THEN RAISE EXCEPTION '%', v_refusal; END IF;

  INSERT INTO inbox_messages (conversation_id, social_account_id, content, direction, sent_by, request_id, send_status, created_at, template)
  VALUES (c.id, c.social_account_id, v_text, 'outbound', auth.uid(), p_request_id, 'queued', clock_timestamp(),
    jsonb_build_object('name', p_template->>'name', 'language', p_template->>'language', 'named', (p_template->>'named')::boolean,
      'params', coalesce((SELECT jsonb_agg(jsonb_build_object('name', p->>'name', 'text', btrim(p->>'text')) ORDER BY n)
                          FROM jsonb_array_elements(coalesce(p_template->'params', '[]')) WITH ORDINALITY x(p, n)), '[]')))
  RETURNING id INTO v_id;
  UPDATE inbox_conversations SET last_message = left(v_text, 200), last_message_at = greatest(last_message_at, now()),
    is_read = true, updated_at = now() WHERE id = c.id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.resolve_inbox_reply(p_message_id uuid, p_action text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  c public.inbox_conversations := public.lock_my_inbox_conversation((SELECT m.conversation_id FROM inbox_messages m WHERE m.id = p_message_id));
  v_refusal text;
  v_copy public.inbox_messages;
BEGIN
  IF p_action = 'retry' THEN
    v_refusal := CASE WHEN (SELECT m.template FROM inbox_messages m WHERE m.id = p_message_id) IS NOT NULL
      THEN public.inbox_template_refusal(c.id, auth.uid()) ELSE public.inbox_reply_refusal(c.id, auth.uid()) END;
    IF v_refusal IS NOT NULL THEN RAISE EXCEPTION '%', v_refusal; END IF;
    -- The person who tries again is now the sender: the rights are checked for them just before sending.
    UPDATE inbox_messages SET send_status = 'queued', send_error = NULL, sent_by = auth.uid()
    WHERE id = p_message_id AND send_status IN ('failed', 'unknown');
  ELSIF p_action = 'mark_sent' THEN
    -- external_created_at = now: the copy from the network can still come and must be older than this (save_inbox_item).
    UPDATE inbox_messages SET send_status = 'sent', send_error = NULL, external_created_at = now()
    WHERE id = p_message_id AND send_status IN ('failed', 'unknown') AND external_id IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'This reply cannot be changed now'; END IF;
    -- Written again in the app of the network: that copy is here already, so the two become one.
    DELETE FROM inbox_messages WHERE id = (
      SELECT x.id FROM inbox_messages x JOIN inbox_messages r ON r.id = p_message_id
      WHERE x.conversation_id = c.id AND x.direction = 'outbound' AND x.external_id IS NOT NULL AND x.request_id IS NULL
        AND btrim(x.content) = btrim(r.content) AND x.external_created_at >= r.created_at - interval '2 minutes'
      ORDER BY x.external_created_at LIMIT 1) RETURNING * INTO v_copy;
    UPDATE inbox_messages SET external_id = v_copy.external_id, external_created_at = v_copy.external_created_at
    WHERE id = p_message_id AND v_copy.id IS NOT NULL;
    RETURN;
  ELSE
    RAISE EXCEPTION 'Unknown action';
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'This reply cannot be changed now'; END IF;
END;
$$;

-- ============================================================
-- SERVER
-- ============================================================
-- WhatsApp keeps 24 hours when the Human Agent setting changes.
CREATE OR REPLACE FUNCTION public.set_inbox_reply_window(p_hours int)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH changed AS (
    UPDATE inbox_account_state s SET reply_window_hours = p_hours FROM social_accounts a
    WHERE a.id = s.account_id AND a.platform <> 'whatsapp' AND s.reply_window_hours <> p_hours RETURNING s.account_id
  )
  UPDATE inbox_conversations c SET reply_until = c.last_inbound_at + make_interval(hours => p_hours)
  FROM changed WHERE c.social_account_id = changed.account_id AND c.kind = 'message';
$$;

CREATE OR REPLACE FUNCTION public.store_inbox_events(p_events jsonb)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_accounts uuid[];
BEGIN
  WITH stored AS (
    INSERT INTO inbox_events (event_key, social_account_id, payload)
    SELECT e.key || ':' || a.id, a.id, e.payload
    FROM jsonb_to_recordset(p_events) AS e(key text, platform text, external_id text, payload jsonb)
    JOIN social_accounts a ON a.platform = e.platform AND a.external_id = e.external_id AND a.external_id <> ''
    JOIN inbox_account_state s ON s.account_id = a.id AND s.is_enabled
    WHERE a.is_active AND a.connection_status = 'connected' AND e.platform IN ('facebook', 'instagram', 'whatsapp')
    ON CONFLICT (event_key) DO NOTHING
    RETURNING social_account_id
  )
  SELECT array_agg(social_account_id) INTO v_accounts FROM stored;
  UPDATE inbox_account_state SET last_event_at = now() WHERE account_id = ANY (v_accounts);
  RETURN coalesce(cardinality(v_accounts), 0);
END;
$$;

-- A delivery update of a sent message: {external_id, status (sent, delivered, read, failed), error}.
-- Only forward: a late 'delivered' does not undo 'read'. Raises while a reply of the account is being sent,
-- because its id may not be stored yet; the event is tried again then.
CREATE OR REPLACE FUNCTION public.save_inbox_status(p_account_id uuid, p_item jsonb)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_ext text := nullif(p_item->>'external_id', '');
  v_status text := p_item->>'status';
  v_order text[] := ARRAY['sent', 'delivered', 'read'];
  m public.inbox_messages;
BEGIN
  IF v_ext IS NULL OR v_status IS NULL OR v_status NOT IN ('sent', 'delivered', 'read', 'failed') THEN RETURN 'skipped'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_account_id || ':' || v_ext, 0));
  SELECT * INTO m FROM inbox_messages WHERE social_account_id = p_account_id AND external_id = v_ext AND direction = 'outbound' FOR UPDATE;
  IF m.id IS NULL THEN
    IF EXISTS (SELECT 1 FROM inbox_messages x WHERE x.social_account_id = p_account_id AND x.send_status = 'sending') THEN
      RAISE EXCEPTION 'A reply is still being sent';
    END IF;
    RETURN 'skipped';  -- sent by another tool, or deleted
  END IF;
  IF v_status = 'failed' THEN
    IF m.delivery_status = 'failed' THEN RETURN 'duplicate'; END IF;
    UPDATE inbox_messages SET delivery_status = 'failed',
      send_error = left(coalesce(nullif(p_item->>'error', ''), 'WhatsApp could not deliver this message.'), 300)
    WHERE id = m.id;
    RETURN 'updated';
  END IF;
  IF m.delivery_status = 'failed' OR coalesce(array_position(v_order, m.delivery_status), 0) >= array_position(v_order, v_status) THEN
    RETURN 'duplicate';
  END IF;
  UPDATE inbox_messages SET delivery_status = v_status WHERE id = m.id;
  RETURN 'updated';
END;
$$;

-- As before, plus templates: their own check, no time limit. Returns the template and the time of the last customer message.
CREATE OR REPLACE FUNCTION public.claim_inbox_reply(p_message_id uuid, p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  c public.inbox_conversations;
  m public.inbox_messages;
  v_refusal text;
BEGIN
  IF p_message_id IS NOT NULL THEN
    SELECT x.* INTO c FROM inbox_conversations x WHERE x.id = (SELECT y.conversation_id FROM inbox_messages y WHERE y.id = p_message_id) FOR UPDATE;
    IF c.id IS NULL OR p_user_id IS NULL OR NOT public.can_use_inbox(p_user_id, c.social_account_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
    SELECT * INTO m FROM inbox_messages WHERE id = p_message_id;
    IF m.send_status IS DISTINCT FROM 'queued' THEN RETURN jsonb_build_object('status', m.send_status, 'error', m.send_error); END IF;
  ELSE
    SELECT x.* INTO c FROM inbox_conversations x
    WHERE x.id IN (SELECT y.conversation_id FROM inbox_messages y WHERE y.send_status = 'queued')
      AND NOT EXISTS (SELECT 1 FROM inbox_messages y WHERE y.conversation_id = x.id AND y.send_status = 'sending')
    ORDER BY x.updated_at, x.id LIMIT 1 FOR UPDATE SKIP LOCKED;
    IF c.id IS NULL THEN RETURN NULL; END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM inbox_messages y WHERE y.conversation_id = c.id AND y.send_status = 'sending') THEN
    RETURN '{"status": "queued"}';
  END IF;
  SELECT * INTO m FROM inbox_messages y WHERE y.conversation_id = c.id AND y.send_status = 'queued' ORDER BY y.created_at, y.id LIMIT 1;
  IF m.id IS NULL OR m.id <> coalesce(p_message_id, m.id) THEN RETURN '{"status": "queued"}'; END IF;

  v_refusal := CASE WHEN m.sent_by IS NULL THEN 'Not allowed'
                    WHEN m.template IS NOT NULL THEN public.inbox_template_refusal(c.id, m.sent_by)
                    ELSE public.inbox_reply_refusal(c.id, m.sent_by) END;
  IF v_refusal IS NOT NULL THEN
    UPDATE inbox_messages SET send_status = 'failed', send_error = v_refusal WHERE id = m.id;
    RETURN jsonb_build_object('status', 'failed', 'error', v_refusal);
  END IF;
  UPDATE inbox_messages SET send_status = 'sending', send_error = NULL, send_claimed_at = clock_timestamp(), send_attempts = send_attempts + 1
  WHERE id = m.id RETURNING * INTO m;
  UPDATE inbox_conversations SET updated_at = clock_timestamp() WHERE id = c.id;
  RETURN jsonb_build_object('status', 'claimed', 'message_id', m.id, 'attempt', m.send_attempts, 'account_id', c.social_account_id,
    'platform', c.platform, 'kind', c.kind, 'content', m.content, 'target_id', m.parent_external_id, 'thread_id', c.external_id,
    'post_id', c.post_external_id, 'human_agent', c.kind = 'message' AND c.platform <> 'whatsapp' AND c.last_inbound_at <= now() - interval '24 hours',
    'template', m.template, 'last_inbound_at', c.last_inbound_at);
END;
$$;

-- ============================================================
-- PRIVILEGES
-- ============================================================
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'inbox_reply_refusal(uuid, uuid)', 'inbox_template_refusal(uuid, uuid)', 'inbox_template_problem(jsonb)', 'inbox_text_refusal(text, text, text)',
    'set_inbox_reply_window(int)', 'store_inbox_events(jsonb)', 'save_inbox_status(uuid, jsonb)', 'claim_inbox_reply(uuid, uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY[
    'list_inbox_accounts(uuid)', 'list_inbox_conversations(uuid, jsonb, int, timestamptz, uuid)', 'list_inbox_messages(uuid, int, timestamptz, uuid)',
    'queue_inbox_template(uuid, uuid, jsonb, text)', 'resolve_inbox_reply(uuid, text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', f);
  END LOOP;
END $$;
