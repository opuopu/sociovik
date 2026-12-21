/*
  # Social inbox for Facebook and Instagram (ADR-008)

  - One access rule: can_use_inbox. Conversations and messages follow their account, not a workspace.
  - The browser only reads, through the functions below or the read policies. Every write goes through a function.
  - Webhook events wait in inbox_events. save_inbox_item stores one item once, in any order of arrival.
  - A reply is claimed before the network is called. No clear answer = 'unknown', never sent again by itself.
  - inbox_deletions remembers what was deleted, so a repeated event or a sync does not bring it back.

  Safe before the server functions are deployed: without an account in inbox_account_state nothing runs.
  inbox_conversations and inbox_messages are empty today.
*/
SET LOCAL lock_timeout = '5s';

-- ============================================================
-- TABLES
-- ============================================================
CREATE TABLE IF NOT EXISTS public.inbox_account_state (
  account_id uuid PRIMARY KEY REFERENCES public.social_accounts(id) ON DELETE CASCADE,
  is_enabled boolean NOT NULL DEFAULT false,
  missing_permissions text[] NOT NULL DEFAULT '{}',
  reply_window_hours int NOT NULL DEFAULT 24 CHECK (reply_window_hours IN (24, 168)),
  subscribed_at timestamptz,
  last_event_at timestamptz,
  last_synced_at timestamptz,
  sync_started_at timestamptz,
  next_sync_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.inbox_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_key text NOT NULL UNIQUE,
  social_account_id uuid NOT NULL REFERENCES public.social_accounts(id) ON DELETE CASCADE,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'done', 'failed')),
  attempts int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inbox_events_due_idx ON public.inbox_events (next_attempt_at, id) WHERE status IN ('pending', 'processing');
CREATE INDEX IF NOT EXISTS inbox_events_account_idx ON public.inbox_events (social_account_id);
CREATE INDEX IF NOT EXISTS inbox_events_created_idx ON public.inbox_events (created_at);

-- kind 'item' = one message or comment. For a whole conversation only items up to deleted_at stay away.
CREATE TABLE IF NOT EXISTS public.inbox_deletions (
  social_account_id uuid NOT NULL REFERENCES public.social_accounts(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('item', 'message', 'comment', 'mention')),
  external_id text NOT NULL,
  deleted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (social_account_id, kind, external_id)
);

ALTER TABLE public.inbox_account_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inbox_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inbox_deletions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inbox_account_state, public.inbox_events, public.inbox_deletions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.inbox_account_state, public.inbox_events, public.inbox_deletions TO service_role;

ALTER TABLE public.inbox_conversations
  ADD COLUMN IF NOT EXISTS social_account_id uuid REFERENCES public.social_accounts(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'message',
  ADD COLUMN IF NOT EXISTS contact_external_id text,
  ADD COLUMN IF NOT EXISTS post_external_id text,
  ADD COLUMN IF NOT EXISTS post_permalink text,
  ADD COLUMN IF NOT EXISTS last_inbound_at timestamptz,
  ADD COLUMN IF NOT EXISTS reply_until timestamptz,
  ALTER COLUMN workspace_id DROP NOT NULL,
  ALTER COLUMN contact_name DROP NOT NULL;
ALTER TABLE public.inbox_messages
  ADD COLUMN IF NOT EXISTS social_account_id uuid REFERENCES public.social_accounts(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS external_id text,
  ADD COLUMN IF NOT EXISTS external_created_at timestamptz,
  ADD COLUMN IF NOT EXISTS external_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS author_name text,
  ADD COLUMN IF NOT EXISTS parent_external_id text,
  ADD COLUMN IF NOT EXISTS is_hidden boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS request_id uuid,
  ADD COLUMN IF NOT EXISTS send_status text,
  ADD COLUMN IF NOT EXISTS send_error text,
  ADD COLUMN IF NOT EXISTS send_claimed_at timestamptz,
  ADD COLUMN IF NOT EXISTS send_attempts int NOT NULL DEFAULT 0,
  ALTER COLUMN workspace_id DROP NOT NULL;

ALTER TABLE public.inbox_conversations
  DROP CONSTRAINT IF EXISTS inbox_conversations_status_check,
  DROP CONSTRAINT IF EXISTS inbox_conversations_kind_check,
  DROP CONSTRAINT IF EXISTS inbox_conversations_external_key,
  DROP CONSTRAINT IF EXISTS inbox_conversations_assigned_to_fkey;
ALTER TABLE public.inbox_conversations
  ADD CONSTRAINT inbox_conversations_status_check CHECK (status IN ('open', 'done')),
  ADD CONSTRAINT inbox_conversations_kind_check CHECK (kind IN ('message', 'comment', 'mention')),
  ADD CONSTRAINT inbox_conversations_external_key UNIQUE (social_account_id, kind, external_id),
  ADD CONSTRAINT inbox_conversations_assigned_to_fkey FOREIGN KEY (assigned_to) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.inbox_messages
  DROP CONSTRAINT IF EXISTS inbox_messages_send_status_check,
  DROP CONSTRAINT IF EXISTS inbox_messages_external_key,
  DROP CONSTRAINT IF EXISTS inbox_messages_request_key,
  DROP CONSTRAINT IF EXISTS inbox_messages_sent_by_fkey;
ALTER TABLE public.inbox_messages
  ADD CONSTRAINT inbox_messages_send_status_check CHECK (send_status IN ('queued', 'sending', 'sent', 'failed', 'unknown')),
  ADD CONSTRAINT inbox_messages_external_key UNIQUE (social_account_id, external_id),
  ADD CONSTRAINT inbox_messages_request_key UNIQUE (conversation_id, request_id),
  ADD CONSTRAINT inbox_messages_sent_by_fkey FOREIGN KEY (sent_by) REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS inbox_conversations_list_idx ON public.inbox_conversations (social_account_id, last_message_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS inbox_conversations_unread_idx ON public.inbox_conversations (social_account_id) WHERE NOT is_read;
CREATE INDEX IF NOT EXISTS inbox_conversations_age_idx ON public.inbox_conversations (last_message_at);
CREATE INDEX IF NOT EXISTS inbox_messages_list_idx ON public.inbox_messages (conversation_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS inbox_messages_age_idx ON public.inbox_messages (created_at);
CREATE INDEX IF NOT EXISTS inbox_messages_sending_idx ON public.inbox_messages (conversation_id) WHERE send_status IN ('queued', 'sending');
CREATE INDEX IF NOT EXISTS social_accounts_platform_external_idx ON public.social_accounts (platform, external_id);

-- ============================================================
-- RULES
-- ============================================================
CREATE OR REPLACE FUNCTION public.can_use_inbox(p_user_id uuid, p_account_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce((
    SELECT CASE
      WHEN a.workspace_id IS NULL THEN a.user_id = p_user_id
      ELSE public.has_workspace_permission(a.workspace_id, p_user_id, 'inbox')
           AND EXISTS (SELECT 1 FROM public.usable_shared_accounts(a.workspace_id, p_user_id, a.id))
    END
    FROM social_accounts a WHERE a.id = p_account_id), false);
$$;

-- The accounts of the inbox page of a workspace, by the same rule: usable shared ones and the own private ones.
CREATE OR REPLACE FUNCTION public.inbox_accounts(p_workspace_id uuid, p_user_id uuid)
RETURNS TABLE (account_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT s.account_id FROM public.usable_shared_accounts(p_workspace_id, p_user_id, NULL) s
  WHERE public.has_workspace_permission(p_workspace_id, p_user_id, 'inbox')
  UNION ALL
  SELECT a.id FROM social_accounts a WHERE a.workspace_id IS NULL AND a.user_id = p_user_id;
$$;

-- For the read policies: answers only about the caller.
CREATE OR REPLACE FUNCTION public.can_read_inbox(p_account_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT auth.uid() IS NOT NULL AND public.can_use_inbox(auth.uid(), p_account_id);
$$;

-- Why a reply cannot be sent now. NULL = it can. With p_user_id also the rights of that person.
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
  v_network := CASE c.platform WHEN 'instagram' THEN 'Instagram' ELSE 'Facebook' END;
  IF NOT c.ready OR (CASE WHEN c.kind = 'message' THEN c.missing && ARRAY['pages_messaging', 'instagram_manage_messages']
                         ELSE c.missing && ARRAY['pages_manage_engagement', 'instagram_manage_comments'] END) THEN
    RETURN 'Connect this account again to reply';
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

-- Longest text. Meta counts an Instagram message in bytes, a Facebook message in characters.
-- Meta's docs give no number for comments: these are the known limits of the networks themselves.
CREATE OR REPLACE FUNCTION public.inbox_text_refusal(p_platform text, p_kind text, p_content text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN btrim(coalesce(p_content, ''), E' \t\r\n') = '' THEN 'Write a text first'
    WHEN p_kind = 'note' THEN CASE WHEN char_length(p_content) > 5000 THEN 'A note can have up to 5000 characters' END
    WHEN p_kind = 'message' AND p_platform = 'instagram' THEN CASE WHEN octet_length(p_content) > 1000
      THEN 'This message is too long for Instagram: up to 1000 characters, and emoji or special letters count as 2 to 4' END
    WHEN p_kind = 'message' THEN CASE WHEN char_length(p_content) > 2000 THEN 'A Facebook message can have up to 2000 characters' END
    WHEN p_platform = 'instagram' THEN CASE WHEN char_length(p_content) > 2200 THEN 'An Instagram comment can have up to 2200 characters' END
    WHEN char_length(p_content) > 8000 THEN 'A Facebook comment can have up to 8000 characters'
  END;
$$;

-- ============================================================
-- ACCESS RULES: read only, and only what can_use_inbox allows
-- ============================================================
DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT tablename, policyname FROM pg_policies
           WHERE schemaname = 'public' AND tablename IN ('inbox_conversations', 'inbox_messages') LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
  END LOOP;
END $$;
REVOKE ALL ON public.inbox_conversations, public.inbox_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.inbox_conversations, public.inbox_messages TO authenticated;
GRANT ALL ON public.inbox_conversations, public.inbox_messages TO service_role;
CREATE POLICY inbox_conversations_read ON public.inbox_conversations FOR SELECT TO authenticated USING (public.can_read_inbox(social_account_id));
CREATE POLICY inbox_messages_read ON public.inbox_messages FOR SELECT TO authenticated USING (public.can_read_inbox(social_account_id));

-- Labels are replaced by the tags of a conversation. Saved replies stay as they are.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.inbox_labels FROM PUBLIC, anon, authenticated;

-- ============================================================
-- FUNCTIONS FOR THE BROWSER
-- ============================================================
-- The conversation, locked, when the caller may use it. Otherwise 'Not allowed', also for an unknown id.
CREATE OR REPLACE FUNCTION public.lock_my_inbox_conversation(p_conversation_id uuid)
RETURNS public.inbox_conversations LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c public.inbox_conversations;
BEGIN
  SELECT * INTO c FROM inbox_conversations WHERE id = p_conversation_id FOR UPDATE;
  IF c.id IS NULL OR auth.uid() IS NULL OR NOT public.can_use_inbox(auth.uid(), c.social_account_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN c;
END;
$$;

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
  WHERE a.platform IN ('facebook', 'instagram')
    AND a.id IN (SELECT i.account_id FROM public.inbox_accounts(p_workspace_id, auth.uid()) i)
  ORDER BY 2, 1
  LIMIT 1000;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_inbox_conversations(
  p_workspace_id uuid, p_filters jsonb DEFAULT '{}', p_limit int DEFAULT 30, p_before timestamptz DEFAULT NULL, p_before_id uuid DEFAULT NULL)
RETURNS TABLE (id uuid, account_id uuid, account_name text, platform text, kind text, contact_name text, contact_handle text,
  contact_avatar text, last_message text, last_message_at timestamptz, is_read boolean, is_starred boolean, status text, assigned_to uuid,
  tags text[], reply_until timestamptz, can_reply boolean, reply_block_reason text, permalink text, post_permalink text)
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
    coalesce(p.contact_name, p.contact_handle, CASE p.network WHEN 'instagram' THEN 'Instagram user' ELSE 'Facebook user' END),
    p.contact_handle, p.contact_avatar, p.last_message, p.last_message_at, p.is_read, p.is_starred, p.status, p.assigned_to,
    coalesce(p.labels, '{}'), p.reply_until, r.refusal IS NULL, r.refusal,
    CASE
      WHEN p.kind = 'message' AND p.network = 'instagram' THEN 'https://www.instagram.com/direct/inbox/'
      WHEN p.kind = 'message' THEN 'https://business.facebook.com/latest/inbox/all?asset_id=' || coalesce(p.page_id, '')
      WHEN p.network = 'instagram' THEN p.post_permalink
      ELSE 'https://www.facebook.com/' || p.external_id
    END,
    p.post_permalink
  FROM page p CROSS JOIN LATERAL (SELECT public.inbox_reply_refusal(p.id, NULL) AS refusal) r
  ORDER BY p.last_message_at DESC, p.id DESC;
END;
$$;

-- Newest first.
CREATE OR REPLACE FUNCTION public.list_inbox_messages(
  p_conversation_id uuid, p_limit int DEFAULT 40, p_before timestamptz DEFAULT NULL, p_before_id uuid DEFAULT NULL)
RETURNS TABLE (id uuid, direction text, is_internal_note boolean, content text, attachments jsonb, author_name text, sent_by uuid,
  sent_by_name text, created_at timestamptz, send_status text, send_error text, is_hidden boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM inbox_conversations c
      WHERE c.id = p_conversation_id AND public.can_use_inbox(auth.uid(), c.social_account_id)) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN QUERY
  SELECT m.id, m.direction, m.is_internal_note, m.content, m.attachments, m.author_name, m.sent_by, u.full_name, m.created_at,
         m.send_status, m.send_error, m.is_hidden
  FROM inbox_messages m LEFT JOIN users_profile u ON u.id = m.sent_by
  WHERE m.conversation_id = p_conversation_id
    AND (p_before IS NULL OR (CASE WHEN p_before_id IS NULL THEN m.created_at < p_before
                                   ELSE (m.created_at, m.id) < (p_before, p_before_id) END))
  ORDER BY m.created_at DESC, m.id DESC
  LIMIT greatest(1, least(coalesce(p_limit, 40), 100));
END;
$$;

CREATE OR REPLACE FUNCTION public.update_inbox_conversation(p_conversation_id uuid, p_changes jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  c public.inbox_conversations := public.lock_my_inbox_conversation(p_conversation_id);
  k text;
  v jsonb;
BEGIN
  IF jsonb_typeof(p_changes) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Nothing to change'; END IF;
  FOR k, v IN SELECT * FROM jsonb_each(p_changes) LOOP
    IF k IN ('is_read', 'is_starred') AND jsonb_typeof(v) = 'boolean' THEN
      IF k = 'is_read' THEN c.is_read := v::boolean; ELSE c.is_starred := v::boolean; END IF;
    ELSIF k = 'status' AND v IN ('"open"', '"done"') THEN
      c.status := v #>> '{}';
    ELSIF k = 'assigned_to' AND jsonb_typeof(v) IN ('string', 'null') THEN
      c.assigned_to := nullif(v #>> '{}', '')::uuid;
      IF c.assigned_to IS NOT NULL AND NOT public.can_use_inbox(c.assigned_to, c.social_account_id) THEN
        RAISE EXCEPTION 'This person cannot use the inbox of this account';
      END IF;
    ELSIF k = 'tags' AND jsonb_typeof(v) = 'array' THEN
      c.labels := ARRAY(SELECT (array_agg(btrim(t) ORDER BY n))[1] FROM jsonb_array_elements_text(v) WITH ORDINALITY x(t, n)
                        WHERE btrim(t) <> '' GROUP BY lower(btrim(t)) ORDER BY min(n));
      IF cardinality(c.labels) > 20 OR EXISTS (SELECT 1 FROM unnest(c.labels) t WHERE char_length(t) > 40) THEN
        RAISE EXCEPTION 'Use up to 20 tags of 40 characters';
      END IF;
    ELSE
      RAISE EXCEPTION 'Unknown change: %', k;
    END IF;
  END LOOP;
  UPDATE inbox_conversations SET is_read = c.is_read, is_starred = c.is_starred, status = c.status,
    assigned_to = c.assigned_to, labels = c.labels, updated_at = now() WHERE id = c.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.add_inbox_note(p_conversation_id uuid, p_content text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  c public.inbox_conversations := public.lock_my_inbox_conversation(p_conversation_id);
  v_text text := btrim(p_content, E' \t\r\n');
  v_refusal text := public.inbox_text_refusal(NULL, 'note', v_text);
  v_id uuid;
BEGIN
  IF v_refusal IS NOT NULL THEN RAISE EXCEPTION '%', v_refusal; END IF;
  INSERT INTO inbox_messages (conversation_id, social_account_id, content, direction, is_internal_note, sent_by)
  VALUES (c.id, c.social_account_id, v_text, 'outbound', true, auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- Without p_reply_to a comment or mention is answered under the newest comment of a customer.
CREATE OR REPLACE FUNCTION public.queue_inbox_reply(p_conversation_id uuid, p_request_id uuid, p_content text, p_reply_to uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  c public.inbox_conversations := public.lock_my_inbox_conversation(p_conversation_id);
  v_text text := btrim(p_content, E' \t\r\n');
  v_refusal text;
  v_target text;
  v_id uuid;
BEGIN
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'The request id is missing'; END IF;
  SELECT id INTO v_id FROM inbox_messages WHERE conversation_id = c.id AND request_id = p_request_id;
  IF FOUND THEN RETURN v_id; END IF;

  v_refusal := coalesce(
    public.inbox_text_refusal((SELECT a.platform FROM social_accounts a WHERE a.id = c.social_account_id), c.kind, v_text),
    public.inbox_reply_refusal(c.id, auth.uid()));
  IF v_refusal IS NOT NULL THEN RAISE EXCEPTION '%', v_refusal; END IF;

  IF p_reply_to IS NOT NULL THEN
    SELECT external_id INTO v_target FROM inbox_messages
    WHERE id = p_reply_to AND conversation_id = c.id AND external_id IS NOT NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'You cannot reply to this message'; END IF;
  ELSIF c.kind <> 'message' THEN
    SELECT external_id INTO v_target FROM inbox_messages
    WHERE conversation_id = c.id AND direction = 'inbound' AND external_id IS NOT NULL
    ORDER BY created_at DESC, id DESC LIMIT 1;
    v_target := coalesce(v_target, c.external_id);
  END IF;

  INSERT INTO inbox_messages (conversation_id, social_account_id, content, direction, sent_by, request_id, parent_external_id, send_status, created_at)
  VALUES (c.id, c.social_account_id, v_text, 'outbound', auth.uid(), p_request_id, v_target, 'queued', clock_timestamp()) RETURNING id INTO v_id;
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
    v_refusal := public.inbox_reply_refusal(c.id, auth.uid());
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

CREATE OR REPLACE FUNCTION public.delete_inbox_conversation(p_conversation_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c public.inbox_conversations := public.lock_my_inbox_conversation(p_conversation_id);
BEGIN
  IF EXISTS (SELECT 1 FROM social_accounts a WHERE a.id = c.social_account_id AND a.workspace_id IS NOT NULL
             AND coalesce(public.workspace_role(a.workspace_id, auth.uid()), '') NOT IN ('owner', 'admin')) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF EXISTS (SELECT 1 FROM inbox_messages m WHERE m.conversation_id = c.id AND m.send_status = 'sending') THEN
    RAISE EXCEPTION 'A reply is being sent. Try again in a few minutes.';
  END IF;
  INSERT INTO inbox_deletions (social_account_id, kind, external_id) VALUES (c.social_account_id, c.kind, c.external_id)
  ON CONFLICT (social_account_id, kind, external_id) DO UPDATE SET deleted_at = now();
  DELETE FROM inbox_conversations WHERE id = c.id;
END;
$$;

-- ============================================================
-- SETUP OF AN ACCOUNT (server)
-- ============================================================
CREATE OR REPLACE FUNCTION public.save_inbox_setup(p_account_id uuid, p_enabled boolean, p_missing text[], p_window_hours int, p_error text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  INSERT INTO inbox_account_state AS s (account_id, is_enabled, missing_permissions, reply_window_hours, subscribed_at, last_error)
  VALUES (p_account_id, p_enabled, coalesce(p_missing, '{}'), p_window_hours, CASE WHEN p_enabled THEN now() END, p_error)
  ON CONFLICT (account_id) DO UPDATE SET is_enabled = excluded.is_enabled, missing_permissions = excluded.missing_permissions,
    reply_window_hours = excluded.reply_window_hours, subscribed_at = coalesce(excluded.subscribed_at, s.subscribed_at),
    last_error = excluded.last_error, sync_started_at = NULL, next_sync_at = NULL;
  UPDATE inbox_conversations SET reply_until = last_inbound_at + make_interval(hours => p_window_hours)
  WHERE social_account_id = p_account_id AND kind = 'message';
$$;

-- Meta's Human Agent approval gives 7 days (168) in place of 24 hours. The server passes the present setting.
CREATE OR REPLACE FUNCTION public.set_inbox_reply_window(p_hours int)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH changed AS (
    UPDATE inbox_account_state SET reply_window_hours = p_hours WHERE reply_window_hours <> p_hours RETURNING account_id
  )
  UPDATE inbox_conversations c SET reply_until = c.last_inbound_at + make_interval(hours => p_hours)
  FROM changed WHERE c.social_account_id = changed.account_id AND c.kind = 'message';
$$;

-- ============================================================
-- EVENTS (server)
-- ============================================================
-- p_events: [{key, platform, external_id, payload}]. One row per connected account of that page, because two people can
-- each have connected it. Unknown accounts and accounts without the inbox are ignored.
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
    WHERE a.is_active AND a.connection_status = 'connected' AND e.platform IN ('facebook', 'instagram')
    ON CONFLICT (event_key) DO NOTHING
    RETURNING social_account_id
  )
  SELECT array_agg(social_account_id) INTO v_accounts FROM stored;
  UPDATE inbox_account_state SET last_event_at = now() WHERE account_id = ANY (v_accounts);
  RETURN coalesce(cardinality(v_accounts), 0);
END;
$$;

-- An event that is not finished within 5 minutes can be claimed again. After 8 tries it stays as 'failed'.
CREATE OR REPLACE FUNCTION public.claim_inbox_events(p_limit int)
RETURNS TABLE (id bigint, account_id uuid, platform text, external_id text, username text, payload jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  UPDATE inbox_events e SET status = 'failed', last_error = coalesce(e.last_error, 'No result')
  WHERE e.status = 'processing' AND e.attempts >= 8 AND e.next_attempt_at <= now();
  RETURN QUERY
  WITH due AS (
    SELECT e.id FROM inbox_events e WHERE e.status IN ('pending', 'processing') AND e.next_attempt_at <= now()
    ORDER BY e.next_attempt_at, e.id LIMIT greatest(1, least(coalesce(p_limit, 50), 200)) FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE inbox_events e SET status = 'processing', attempts = e.attempts + 1, next_attempt_at = now() + interval '5 minutes'
    FROM due WHERE e.id = due.id RETURNING e.id, e.social_account_id, e.payload
  )
  SELECT c.id, a.id, a.platform, a.external_id, a.account_username, c.payload
  FROM claimed c JOIN social_accounts a ON a.id = c.social_account_id ORDER BY c.id;
END;
$$;

-- p_error NULL = done; the content is removed from the queue then.
CREATE OR REPLACE FUNCTION public.finish_inbox_event(p_event_id bigint, p_error text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE inbox_events SET
    status = CASE WHEN p_error IS NULL THEN 'done' WHEN attempts >= 8 THEN 'failed' ELSE 'pending' END,
    payload = CASE WHEN p_error IS NULL THEN '{}' ELSE payload END,
    last_error = left(p_error, 300),
    next_attempt_at = now() + least(60, 2 ^ least(attempts, 6)) * interval '1 minute'
  WHERE id = p_event_id AND status = 'processing';
$$;

-- ============================================================
-- SAVING ONE ITEM (server)
-- p_item: op (save, edit, hide, delete), kind, thread_id, external_id, parent_id, direction, text, attachments, author_id,
--   author_name, author_handle, created_at, changed_at, is_hidden, post_id, post_permalink, reply_ref, other_ids (sync: ids that are other messages)
-- ============================================================
CREATE OR REPLACE FUNCTION public.save_inbox_item(p_account_id uuid, p_item jsonb, p_source text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_op text := coalesce(p_item->>'op', 'save');
  v_kind text := p_item->>'kind';
  v_ext text := nullif(p_item->>'external_id', '');
  v_parent text := nullif(p_item->>'parent_id', '');
  v_thread text := nullif(p_item->>'thread_id', '');
  v_text text := coalesce(p_item->>'text', '');
  v_files jsonb := CASE WHEN jsonb_typeof(p_item->'attachments') = 'array' THEN p_item->'attachments' ELSE '[]' END;
  v_preview text := left(coalesce(nullif(p_item->>'text', ''), 'Attachment'), 200);
  v_at timestamptz := least(coalesce((p_item->>'created_at')::timestamptz, now()), now());
  v_changed timestamptz := coalesce((p_item->>'changed_at')::timestamptz, v_at);
  v_hidden boolean := coalesce((p_item->>'is_hidden')::boolean, false);
  v_out boolean := p_item->>'direction' IS NOT DISTINCT FROM 'outbound';
  v_window int;
  v_result text;
  v_unread boolean;
  m public.inbox_messages;
  c public.inbox_conversations;
BEGIN
  IF v_ext IS NULL OR v_kind IS NULL OR NOT EXISTS (SELECT 1 FROM social_accounts WHERE id = p_account_id) THEN
    RETURN '{"result": "skipped"}';
  END IF;
  -- The same item from the webhook and the sync, or its deletion, one after the other.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_account_id || ':' || v_ext, 0));

  IF v_op = 'delete' THEN
    INSERT INTO inbox_deletions (social_account_id, kind, external_id) VALUES (p_account_id, 'item', v_ext) ON CONFLICT DO NOTHING;
    -- With the first comment of a thread the network removes the answers too.
    DELETE FROM inbox_conversations WHERE social_account_id = p_account_id AND kind <> 'message' AND external_id = v_ext;
    DELETE FROM inbox_messages WHERE social_account_id = p_account_id AND external_id = v_ext RETURNING * INTO m;
    IF m.id IS NOT NULL THEN
      SELECT * INTO c FROM inbox_conversations WHERE id = m.conversation_id FOR UPDATE;
      SELECT x.* INTO m FROM inbox_messages x WHERE x.conversation_id = c.id AND NOT x.is_internal_note ORDER BY x.created_at DESC, x.id DESC LIMIT 1;
      IF m.id IS NULL THEN
        DELETE FROM inbox_conversations WHERE id = c.id;
      ELSE
        UPDATE inbox_conversations SET last_message = left(coalesce(nullif(m.content, ''), 'Attachment'), 200), last_message_at = m.created_at WHERE id = c.id;
      END IF;
    END IF;
    RETURN '{"result": "deleted"}';
  END IF;

  SELECT * INTO m FROM inbox_messages WHERE social_account_id = p_account_id AND external_id = v_ext;
  IF m.id IS NOT NULL THEN
    v_result := 'duplicate';
    IF (v_op IN ('edit', 'hide') AND v_changed > coalesce(m.external_updated_at, '-infinity'))
       OR (p_source = 'sync' AND v_kind <> 'message' AND (m.is_hidden, m.content) IS DISTINCT FROM (v_hidden, v_text)) THEN
      UPDATE inbox_messages SET is_hidden = CASE WHEN v_op = 'edit' THEN is_hidden ELSE v_hidden END,
        content = CASE WHEN v_op = 'hide' THEN content ELSE v_text END, external_updated_at = greatest(v_changed, external_updated_at)
      WHERE id = m.id;
      UPDATE inbox_conversations SET last_message = v_preview
      WHERE id = m.conversation_id AND v_op <> 'hide' AND last_message_at = m.created_at;
      v_result := 'updated';
    END IF;
    SELECT * INTO c FROM inbox_conversations WHERE id = m.conversation_id;
  ELSE
    IF v_op = 'hide' OR v_at < now() - interval '30 days' OR EXISTS (SELECT 1 FROM inbox_deletions d
        WHERE d.social_account_id = p_account_id AND (
          (d.kind = 'item' AND (d.external_id = v_ext OR (v_kind <> 'message' AND d.external_id = v_parent)))
          OR (d.kind = v_kind AND d.external_id = v_thread AND d.deleted_at >= v_at))) THEN
      RETURN '{"result": "skipped"}';
    END IF;

    -- An answer to an answer belongs to the thread of that answer.
    IF v_kind = 'comment' AND v_parent IS NOT NULL THEN
      SELECT x.external_id, x.kind INTO v_thread, v_kind FROM inbox_messages y JOIN inbox_conversations x ON x.id = y.conversation_id
      WHERE y.social_account_id = p_account_id AND y.external_id = v_parent AND x.kind <> 'message';
      v_thread := coalesce(v_thread, nullif(p_item->>'thread_id', ''));
      v_kind := coalesce(v_kind, 'comment');
    END IF;
    IF v_thread IS NULL THEN RETURN '{"result": "skipped"}'; END IF;
    SELECT * INTO c FROM inbox_conversations WHERE social_account_id = p_account_id AND kind = v_kind AND external_id = v_thread FOR UPDATE;

    IF v_out AND c.id IS NOT NULL THEN
      -- The copy of a reply that was sent from here: by our own reference, or by the same text at the same time.
      -- A reply marked as sent by a person: any time between writing it and marking it.
      SELECT * INTO m FROM inbox_messages x
      WHERE x.conversation_id = c.id AND x.external_id IS NULL AND NOT x.is_internal_note
        AND ((x.send_attempts > 0 AND x.send_status IN ('queued', 'sending', 'unknown') AND (x.id::text = p_item->>'reply_ref'
            OR (btrim(x.content) = btrim(v_text) AND x.send_claimed_at BETWEEN v_at - interval '10 minutes' AND v_at + interval '2 minutes')))
          OR (x.send_status = 'sent' AND (x.id::text = p_item->>'reply_ref'
            OR (btrim(x.content) = btrim(v_text) AND v_at BETWEEN x.created_at - interval '2 minutes' AND x.external_created_at + interval '2 minutes'))))
      ORDER BY (x.id::text IS NOT DISTINCT FROM p_item->>'reply_ref') DESC, x.send_claimed_at LIMIT 1;
      IF m.id IS NOT NULL THEN
        UPDATE inbox_messages SET external_id = v_ext, external_created_at = v_at, send_status = 'sent', send_error = NULL WHERE id = m.id;
        RETURN jsonb_build_object('result', 'matched', 'conversation_id', c.id);
      END IF;
    ELSIF v_out AND v_kind = 'comment' AND v_thread = v_ext THEN
      RETURN '{"result": "skipped"}';  -- our own comment under our own post, nobody answered yet
    END IF;
    -- The network can use another id for the same message in the sync. A stored message whose own id is in this answer, or that
    -- was the other copy of an earlier item of it, is another message (save_inbox_items). Without a text nothing can be compared.
    IF p_source = 'sync' AND v_kind = 'message' AND btrim(v_text) <> '' THEN
      SELECT * INTO m FROM inbox_messages x
      WHERE x.conversation_id = c.id AND (x.direction = 'outbound') = v_out AND x.external_id IS NOT NULL AND x.content = v_text
        AND x.external_created_at BETWEEN v_at - interval '2 seconds' AND v_at + interval '2 seconds'
        AND NOT coalesce(p_item->'other_ids', '[]') ? x.external_id
      ORDER BY x.external_created_at, x.id LIMIT 1;
      IF m.id IS NOT NULL THEN RETURN jsonb_build_object('result', 'duplicate', 'conversation_id', c.id, 'copy_of', m.external_id); END IF;
    END IF;

    v_window := coalesce((SELECT s.reply_window_hours FROM inbox_account_state s WHERE s.account_id = p_account_id), 24);
    INSERT INTO inbox_conversations AS x (social_account_id, platform, kind, external_id, last_message, last_message_at, is_read, contact_external_id)
    SELECT p_account_id, a.platform, v_kind, v_thread, v_preview, v_at, true, CASE WHEN v_kind = 'message' THEN v_thread END
    FROM social_accounts a WHERE a.id = p_account_id
    ON CONFLICT ON CONSTRAINT inbox_conversations_external_key DO UPDATE SET updated_at = now()
    RETURNING * INTO c;

    INSERT INTO inbox_messages (conversation_id, social_account_id, external_id, parent_external_id, content, attachments, direction, author_name,
      created_at, external_created_at, external_updated_at, is_hidden, send_status)
    VALUES (c.id, p_account_id, v_ext, v_parent, v_text, v_files, CASE WHEN v_out THEN 'outbound' ELSE 'inbound' END,
      coalesce(p_item->>'author_name', p_item->>'author_handle'), v_at, v_at, v_changed, v_hidden, CASE WHEN v_out THEN 'sent' END);

    -- A webhook message is always unread: a reply after it can be an answer to an older message. The sync also reads old history,
    -- where a message that was answered later is done.
    v_unread := NOT v_out AND NOT (p_source = 'sync' AND EXISTS (SELECT 1 FROM inbox_messages x WHERE x.conversation_id = c.id AND x.direction = 'outbound'
      AND NOT x.is_internal_note AND x.send_status = 'sent' AND x.created_at > v_at));
    UPDATE inbox_conversations SET
      last_message = CASE WHEN v_at >= last_message_at THEN v_preview ELSE last_message END,
      last_message_at = greatest(last_message_at, v_at),
      last_inbound_at = CASE WHEN v_out THEN last_inbound_at ELSE greatest(last_inbound_at, v_at) END,
      reply_until = CASE WHEN kind <> 'message' THEN NULL WHEN v_out THEN reply_until
                         ELSE greatest(last_inbound_at, v_at) + make_interval(hours => v_window) END,
      is_read = CASE WHEN v_unread THEN false WHEN v_out AND v_at >= coalesce(last_inbound_at, '-infinity') THEN true ELSE is_read END,
      status = CASE WHEN v_unread THEN 'open' ELSE status END,
      contact_external_id = CASE WHEN v_out THEN contact_external_id ELSE coalesce(contact_external_id, p_item->>'author_id') END,
      contact_name = CASE WHEN v_out THEN contact_name ELSE coalesce(contact_name, p_item->>'author_name') END,
      contact_handle = CASE WHEN v_out THEN contact_handle ELSE coalesce(contact_handle, p_item->>'author_handle') END,
      post_external_id = coalesce(post_external_id, p_item->>'post_id'),
      post_permalink = coalesce(post_permalink, p_item->>'post_permalink'),
      updated_at = now()
    WHERE id = c.id RETURNING * INTO c;
    v_result := 'saved';
  END IF;
  RETURN jsonb_build_object('result', v_result, 'conversation_id', c.id, 'contact_external_id', c.contact_external_id, 'post_external_id', c.post_external_id,
    'needs_contact', c.kind = 'message' AND c.contact_name IS NULL AND c.contact_handle IS NULL,
    'needs_post', c.kind = 'comment' AND c.post_external_id IS NOT NULL AND c.post_permalink IS NULL);
END;
$$;

-- Items of one conversation or post, for the sync. Returns how many were new or changed.
CREATE OR REPLACE FUNCTION public.save_inbox_items(p_account_id uuid, p_items jsonb, p_source text)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_item jsonb;
  v_saved jsonb;
  v_count int := 0;
  v_ids jsonb := coalesce((SELECT jsonb_agg(i->>'external_id') FROM jsonb_array_elements(p_items) i), '[]');
BEGIN
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_saved := public.save_inbox_item(p_account_id, v_item || jsonb_build_object('other_ids', v_ids), p_source);
    IF v_saved ? 'copy_of' THEN v_ids := v_ids || (v_saved->'copy_of'); END IF;
    IF v_saved->>'result' IN ('saved', 'matched', 'updated') THEN v_count := v_count + 1; END IF;
  END LOOP;
  RETURN v_count;
END;
$$;

-- Name, picture or link that had to be asked for. A value that is there stays.
CREATE OR REPLACE FUNCTION public.set_inbox_details(p_conversation_id uuid, p_details jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE inbox_conversations SET contact_name = coalesce(contact_name, nullif(p_details->>'name', '')),
    contact_handle = coalesce(contact_handle, nullif(p_details->>'handle', '')), contact_avatar = coalesce(contact_avatar, nullif(p_details->>'avatar', '')),
    post_permalink = coalesce(post_permalink, nullif(p_details->>'post_permalink', ''))
  WHERE id = p_conversation_id;
$$;

-- ============================================================
-- SENDING (server)
-- ============================================================
-- With p_message_id that one, asked for by p_user_id. Without it the next waiting reply. One at a time per conversation, oldest first.
-- NULL = nothing to do. status 'claimed' = call the network now and then finish_inbox_reply. Any other status: do not call it.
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

  v_refusal := CASE WHEN m.sent_by IS NULL THEN 'Not allowed' ELSE public.inbox_reply_refusal(c.id, m.sent_by) END;
  IF v_refusal IS NOT NULL THEN
    UPDATE inbox_messages SET send_status = 'failed', send_error = v_refusal WHERE id = m.id;
    RETURN jsonb_build_object('status', 'failed', 'error', v_refusal);
  END IF;
  UPDATE inbox_messages SET send_status = 'sending', send_error = NULL, send_claimed_at = clock_timestamp(), send_attempts = send_attempts + 1
  WHERE id = m.id RETURNING * INTO m;
  UPDATE inbox_conversations SET updated_at = clock_timestamp() WHERE id = c.id;
  RETURN jsonb_build_object('status', 'claimed', 'message_id', m.id, 'attempt', m.send_attempts, 'account_id', c.social_account_id,
    'platform', c.platform, 'kind', c.kind, 'content', m.content, 'target_id', m.parent_external_id, 'thread_id', c.external_id,
    'post_id', c.post_external_id, 'human_agent', c.kind = 'message' AND c.last_inbound_at <= now() - interval '24 hours');
END;
$$;

-- p_status: sent, failed or unknown. A late 'sent' always counts; the other two only for the attempt that is running.
CREATE OR REPLACE FUNCTION public.finish_inbox_reply(p_message_id uuid, p_attempt int, p_status text, p_external_id text, p_error text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE m public.inbox_messages;
BEGIN
  SELECT * INTO m FROM inbox_messages WHERE id = p_message_id;
  IF m.id IS NULL THEN RETURN NULL; END IF;
  IF p_status = 'sent' AND p_external_id <> '' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(m.social_account_id || ':' || p_external_id, 0));
    PERFORM 1 FROM inbox_conversations WHERE id = m.conversation_id FOR UPDATE;
    -- The copy from the network was faster and could not be matched.
    DELETE FROM inbox_messages WHERE social_account_id = m.social_account_id AND external_id = p_external_id AND id <> m.id;
    UPDATE inbox_messages SET send_status = 'sent', send_error = NULL, external_id = coalesce(external_id, p_external_id),
      external_created_at = coalesce(external_created_at, now()) WHERE id = m.id;
  ELSIF p_status IN ('failed', 'unknown') THEN
    UPDATE inbox_messages SET send_status = p_status, send_error = left(p_error, 300)
    WHERE id = m.id AND send_status = 'sending' AND send_attempts = p_attempt;
  ELSE
    RAISE EXCEPTION 'Unknown result';
  END IF;
  RETURN (SELECT x.send_status FROM inbox_messages x WHERE x.id = m.id);
END;
$$;

-- ============================================================
-- SYNC (server): reads recent conversations and comments, for missed events and the first history
-- ============================================================
-- With p_account_id that one, at most once a minute. Without it the account that waited longest, every hour.
CREATE OR REPLACE FUNCTION public.claim_inbox_sync(p_account_id uuid)
RETURNS TABLE (account_id uuid, last_synced_at timestamptz, missing_permissions text[])
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE inbox_account_state t SET sync_started_at = now()
  WHERE t.account_id = (
    SELECT s.account_id FROM inbox_account_state s JOIN social_accounts a ON a.id = s.account_id
    WHERE s.is_enabled AND a.is_active AND a.connection_status = 'connected'
      AND (s.next_sync_at IS NULL OR s.next_sync_at <= now())
      AND CASE WHEN p_account_id IS NULL THEN s.sync_started_at IS NULL OR s.sync_started_at < now() - interval '1 hour'
               ELSE s.account_id = p_account_id AND (s.sync_started_at IS NULL OR s.sync_started_at < now() - interval '1 minute') END
    ORDER BY s.sync_started_at NULLS FIRST LIMIT 1 FOR UPDATE OF s SKIP LOCKED)
  RETURNING t.account_id, t.last_synced_at, t.missing_permissions;
$$;

CREATE OR REPLACE FUNCTION public.finish_inbox_sync(p_account_id uuid, p_error text, p_wait_minutes int)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE inbox_account_state SET last_error = left(p_error, 300),
    last_synced_at = CASE WHEN p_error IS NULL THEN coalesce(sync_started_at, now()) ELSE last_synced_at END,
    next_sync_at = CASE WHEN p_wait_minutes > 0 THEN now() + make_interval(mins => p_wait_minutes) END
  WHERE account_id = p_account_id;
$$;

-- ============================================================
-- CRON
-- ============================================================
CREATE OR REPLACE FUNCTION public.invoke_social_inbox()
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_url text;
  v_secret text;
  v_request_id bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM inbox_account_state WHERE is_enabled) THEN RETURN NULL; END IF;

  -- The function that sent it has stopped: nobody knows if the network got it.
  UPDATE inbox_messages SET send_status = 'unknown', send_error = 'No clear answer from the network. Check there if it was sent.'
  WHERE send_status = 'sending' AND send_claimed_at < now() - interval '3 minutes';

  IF NOT EXISTS (SELECT 1 FROM inbox_events WHERE status IN ('pending', 'processing') AND next_attempt_at <= now())
    AND NOT EXISTS (SELECT 1 FROM inbox_messages WHERE send_status = 'queued')
    AND NOT EXISTS (SELECT 1 FROM inbox_account_state s JOIN social_accounts a ON a.id = s.account_id
      WHERE s.is_enabled AND a.is_active AND a.connection_status = 'connected'
        AND (s.next_sync_at IS NULL OR s.next_sync_at <= now()) AND (s.sync_started_at IS NULL OR s.sync_started_at < now() - interval '1 hour')) THEN
    RETURN NULL;
  END IF;

  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'social_inbox_url' LIMIT 1;
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;
  IF coalesce(v_url, '') = '' OR coalesce(v_secret, '') = '' THEN
    RAISE WARNING 'invoke_social_inbox: Vault secrets social_inbox_url and cron_secret must be set';
    RETURN NULL;
  END IF;
  SELECT net.http_post(
    url := v_url,
    body := '{"action": "work"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    timeout_milliseconds := 150000
  ) INTO v_request_id;
  RETURN v_request_id;
END;
$$;

-- Messages are kept for 30 days. Runs in the database, so it also works when the functions are down.
CREATE OR REPLACE FUNCTION public.cleanup_inbox()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  DELETE FROM inbox_conversations WHERE last_message_at < now() - interval '30 days';
  DELETE FROM inbox_messages WHERE created_at < now() - interval '30 days';
  DELETE FROM inbox_events WHERE created_at < now() - interval '30 days' OR (status = 'done' AND created_at < now() - interval '3 days');
  DELETE FROM inbox_deletions WHERE deleted_at < now() - interval '31 days';
$$;

-- ============================================================
-- PRIVILEGES
-- ============================================================
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'can_use_inbox(uuid, uuid)', 'inbox_accounts(uuid, uuid)', 'inbox_reply_refusal(uuid, uuid)', 'inbox_text_refusal(text, text, text)',
    'lock_my_inbox_conversation(uuid)', 'save_inbox_setup(uuid, boolean, text[], int, text)', 'set_inbox_reply_window(int)',
    'store_inbox_events(jsonb)', 'claim_inbox_events(int)', 'finish_inbox_event(bigint, text)', 'save_inbox_item(uuid, jsonb, text)', 'save_inbox_items(uuid, jsonb, text)',
    'set_inbox_details(uuid, jsonb)', 'claim_inbox_reply(uuid, uuid)', 'finish_inbox_reply(uuid, int, text, text, text)',
    'claim_inbox_sync(uuid)', 'finish_inbox_sync(uuid, text, int)', 'invoke_social_inbox()', 'cleanup_inbox()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY[
    'can_read_inbox(uuid)', 'list_inbox_accounts(uuid)', 'list_inbox_conversations(uuid, jsonb, int, timestamptz, uuid)',
    'list_inbox_messages(uuid, int, timestamptz, uuid)', 'update_inbox_conversation(uuid, jsonb)', 'add_inbox_note(uuid, text)',
    'queue_inbox_reply(uuid, uuid, text, uuid)', 'resolve_inbox_reply(uuid, text)', 'delete_inbox_conversation(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', f);
  END LOOP;
END $$;

DO $$
DECLARE j text;
BEGIN
  FOREACH j IN ARRAY ARRAY['sociovik-inbox', 'sociovik-inbox-cleanup'] LOOP
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = j) THEN PERFORM cron.unschedule(j); END IF;
  END LOOP;
  PERFORM cron.schedule('sociovik-inbox', '* * * * *', 'SELECT public.invoke_social_inbox();');
  PERFORM cron.schedule('sociovik-inbox-cleanup', '23 * * * *', 'SELECT public.cleanup_inbox();');
END $$;
