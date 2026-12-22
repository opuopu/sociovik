/*
  Inbox views (ADR-023, task T-446).

  - inbox_views: a named set of accounts of a workspace ("an inbox" in the left column).
  - inbox_conversations.contact_note: one note per conversation, written by the team.
  - list_inbox_views / save_inbox_view / delete_inbox_view: several inboxes with unread counts.
  - list_inbox_tags: tags in use, with counts.
  - get_inbox_note / set_inbox_note: the note of the contact panel.
  Members change data only through the functions. A view never gives access: every list is cut to the accounts
  the caller may use (can_use_inbox). Additive and safe to run on live data. Not applied by this task.
*/
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.inbox_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 60),
  account_ids uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(account_ids) <= 200),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS inbox_views_name_key ON public.inbox_views (workspace_id, lower(btrim(name)));

ALTER TABLE public.inbox_views ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inbox_views FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.inbox_views TO service_role;   -- the browser reads only through list_inbox_views

ALTER TABLE public.inbox_conversations
  ADD COLUMN IF NOT EXISTS contact_note text CHECK (contact_note IS NULL OR char_length(contact_note) <= 2000);

-- Who may create, rename and delete views: owner, admin and manager.
CREATE OR REPLACE FUNCTION public.can_manage_inbox_views(p_workspace_id uuid, p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(public.workspace_role(p_workspace_id, p_user_id) IN ('owner', 'admin', 'master_admin', 'manager'), false);
$$;

-- The views of a workspace. account_ids holds only accounts the caller may use; unread_count counts only those.
CREATE OR REPLACE FUNCTION public.list_inbox_views(p_workspace_id uuid)
RETURNS TABLE (id uuid, name text, account_ids uuid[], unread_count bigint, can_manage boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF auth.uid() IS NULL OR public.workspace_role(p_workspace_id, auth.uid()) IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  RETURN QUERY
  WITH mine AS (SELECT i.account_id FROM public.inbox_accounts(p_workspace_id, auth.uid()) i),
  v AS (
    SELECT w.id, w.name, ARRAY(SELECT a FROM unnest(w.account_ids) a WHERE a IN (SELECT m.account_id FROM mine m)) AS ids
    FROM inbox_views w WHERE w.workspace_id = p_workspace_id
  )
  SELECT v.id, v.name, v.ids,
    (SELECT count(*) FROM inbox_conversations c WHERE c.social_account_id = ANY (v.ids) AND NOT c.is_read AND c.status = 'open'),
    public.can_manage_inbox_views(p_workspace_id, auth.uid())
  FROM v ORDER BY lower(v.name), v.id LIMIT 200;
END;
$$;

-- Create (p_view_id NULL) or change a view. Only accounts the caller may use can be put in it.
CREATE OR REPLACE FUNCTION public.save_inbox_view(p_workspace_id uuid, p_view_id uuid, p_name text, p_account_ids uuid[])
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid; v_name text := btrim(coalesce(p_name, '')); v_ids uuid[];
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_manage_inbox_views(p_workspace_id, auth.uid()) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF v_name = '' OR char_length(v_name) > 60 THEN RAISE EXCEPTION 'Give the inbox a name of up to 60 characters'; END IF;
  v_ids := ARRAY(SELECT DISTINCT a FROM unnest(coalesce(p_account_ids, '{}')) a);
  IF cardinality(v_ids) > 200 THEN RAISE EXCEPTION 'An inbox can have up to 200 accounts'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(v_ids) a WHERE a NOT IN (SELECT i.account_id FROM public.inbox_accounts(p_workspace_id, auth.uid()) i)) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF EXISTS (SELECT 1 FROM inbox_views w WHERE w.workspace_id = p_workspace_id AND lower(btrim(w.name)) = lower(v_name)
             AND w.id IS DISTINCT FROM p_view_id) THEN
    RAISE EXCEPTION 'An inbox with this name already exists';
  END IF;
  IF p_view_id IS NULL THEN
    INSERT INTO inbox_views (workspace_id, name, account_ids, created_by) VALUES (p_workspace_id, v_name, v_ids, auth.uid())
    RETURNING id INTO v_id;
  ELSE
    UPDATE inbox_views SET name = v_name, account_ids = v_ids, updated_at = now()
    WHERE id = p_view_id AND workspace_id = p_workspace_id RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  END IF;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_inbox_view(p_view_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_ws uuid;
BEGIN
  SELECT workspace_id INTO v_ws FROM inbox_views WHERE id = p_view_id;
  IF v_ws IS NULL OR auth.uid() IS NULL OR NOT public.can_manage_inbox_views(v_ws, auth.uid()) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  DELETE FROM inbox_views WHERE id = p_view_id;
END;
$$;

-- Tags in use on conversations the caller may use.
CREATE OR REPLACE FUNCTION public.list_inbox_tags(p_workspace_id uuid)
RETURNS TABLE (tag text, conversation_count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF auth.uid() IS NULL OR public.workspace_role(p_workspace_id, auth.uid()) IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  RETURN QUERY
  SELECT (array_agg(t ORDER BY t))[1], count(DISTINCT c.id)
  FROM inbox_conversations c CROSS JOIN LATERAL unnest(c.labels) t
  WHERE c.social_account_id IN (SELECT i.account_id FROM public.inbox_accounts(p_workspace_id, auth.uid()) i)
  GROUP BY lower(t) ORDER BY 2 DESC, 1 LIMIT 200;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_inbox_note(p_conversation_id uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_note text; v_acc uuid;
BEGIN
  SELECT contact_note, social_account_id INTO v_note, v_acc FROM inbox_conversations WHERE id = p_conversation_id;
  IF v_acc IS NULL OR auth.uid() IS NULL OR NOT public.can_use_inbox(auth.uid(), v_acc) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  RETURN v_note;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_inbox_note(p_conversation_id uuid, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c public.inbox_conversations := public.lock_my_inbox_conversation(p_conversation_id);
BEGIN
  IF char_length(coalesce(p_note, '')) > 2000 THEN RAISE EXCEPTION 'A note can have up to 2000 characters'; END IF;
  UPDATE inbox_conversations SET contact_note = nullif(btrim(p_note), '') WHERE id = c.id;
END;
$$;

DO $$
DECLARE f text;
BEGIN
  REVOKE ALL ON FUNCTION public.can_manage_inbox_views(uuid, uuid) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.can_manage_inbox_views(uuid, uuid) TO service_role;
  FOREACH f IN ARRAY ARRAY['list_inbox_views(uuid)', 'save_inbox_view(uuid, uuid, text, uuid[])', 'delete_inbox_view(uuid)',
    'list_inbox_tags(uuid)', 'get_inbox_note(uuid)', 'set_inbox_note(uuid, text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', f);
  END LOOP;
END $$;
