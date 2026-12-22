/*
  # Notification settings (ADR-027, T-448)

  - notification_prefs: one row per person and workspace, the settings of five event groups (json, checked in code).
  - notification_route(): what happens to an event for a person: write the in-app row, and/or queue an email.
    Same rules as lib/notification-prefs.ts. Events that belong to no group keep the old behaviour (in-app row).
  - push_notification() asks notification_route() first. No row is written when the group is off.
  - notification_email_queue: emails waiting to go out. Only the server reads it. The hourly send-email job sends
    "instant" and "hourly" ones, and "daily" ones once per 23 hours per person and workspace, as one summary.
  - queue_approval_reminders(): once a day for people who turned the reminder on and have posts waiting.
  Additive. No existing row is changed. Defaults equal today's behaviour (in-app only), the daily reminder is off.
*/
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.notification_prefs (
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  prefs jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(prefs) = 'object' AND pg_column_size(prefs) < 4000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, workspace_id)
);
ALTER TABLE public.notification_prefs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS np_select ON public.notification_prefs;
DROP POLICY IF EXISTS np_insert ON public.notification_prefs;
DROP POLICY IF EXISTS np_update ON public.notification_prefs;
CREATE POLICY np_select ON public.notification_prefs FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY np_insert ON public.notification_prefs FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND workspace_id IN (SELECT public.my_workspaces(NULL)));
CREATE POLICY np_update ON public.notification_prefs FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid() AND workspace_id IN (SELECT public.my_workspaces(NULL)));
REVOKE ALL ON public.notification_prefs FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.notification_prefs TO authenticated;
GRANT ALL ON public.notification_prefs TO service_role;

CREATE OR REPLACE FUNCTION public.touch_notification_prefs()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
CREATE OR REPLACE TRIGGER notification_prefs_touch BEFORE UPDATE ON public.notification_prefs
  FOR EACH ROW EXECUTE FUNCTION public.touch_notification_prefs();

-- ============================================================
-- QUEUE OF EMAILS
-- ============================================================
CREATE TABLE IF NOT EXISTS public.notification_email_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  event text NOT NULL,
  title text NOT NULL,
  message text,
  url text,
  mode text NOT NULL CHECK (mode IN ('instant', 'hourly', 'daily')),
  created_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  ok boolean
);
CREATE INDEX IF NOT EXISTS notification_email_queue_open_idx ON public.notification_email_queue (user_id, workspace_id, mode) WHERE sent_at IS NULL;
ALTER TABLE public.notification_email_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_email_queue FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.notification_email_queue TO service_role;

ALTER TABLE public.email_sends DROP CONSTRAINT IF EXISTS email_sends_kind_check;
ALTER TABLE public.email_sends ADD CONSTRAINT email_sends_kind_check
  CHECK (kind IN ('invitation', 'review_campaign', 'scheduled_report', 'notification'));

-- ============================================================
-- ROUTE
-- ============================================================
-- Returns {"in_app": bool, "email": null | "instant" | "hourly" | "daily"}.
CREATE OR REPLACE FUNCTION public.notification_route(p_user_id uuid, p_workspace_id uuid, p_event text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_group text;
  v_switch text;
  v_all jsonb;
  g jsonb;
  v_channel text;
  v_freq text;
  v_on boolean;
  v_in boolean;
  v_mail boolean;
BEGIN
  v_group := CASE p_event WHEN 'post_failed' THEN 'posting_errors' WHEN 'account_disconnected' THEN 'account_disconnected'
    WHEN 'account_reconnect' THEN 'account_disconnected' WHEN 'post_waiting' THEN 'pending_review'
    WHEN 'post_rejected' THEN 'pending_review' WHEN 'mention' THEN 'pending_review'
    WHEN 'approval_reminder' THEN 'pending_approval' WHEN 'inbox_message' THEN 'inbox_messages' END;
  IF v_group IS NULL THEN RETURN jsonb_build_object('in_app', true, 'email', NULL); END IF;
  v_switch := CASE p_event WHEN 'post_waiting' THEN 'seeking_approval' WHEN 'post_rejected' THEN 'sent_back' WHEN 'mention' THEN 'mentions' END;

  SELECT np.prefs INTO v_all FROM notification_prefs np WHERE np.user_id = p_user_id AND np.workspace_id = p_workspace_id;
  g := coalesce(v_all -> v_group, '{}'::jsonb);
  IF jsonb_typeof(g) <> 'object' THEN g := '{}'::jsonb; END IF;

  v_on := CASE WHEN g->>'on' IN ('true', 'false') THEN (g->>'on')::boolean ELSE v_group <> 'pending_approval' END;
  IF NOT v_on THEN RETURN jsonb_build_object('in_app', false, 'email', NULL); END IF;
  IF v_switch IS NOT NULL AND g->>v_switch = 'false' THEN RETURN jsonb_build_object('in_app', false, 'email', NULL); END IF;

  v_channel := CASE WHEN g->>'channel' IN ('in_app', 'email', 'both') THEN g->>'channel' ELSE 'in_app' END;
  v_freq := g->>'frequency';
  IF v_group = 'inbox_messages' THEN v_freq := CASE WHEN v_freq = 'daily' THEN 'daily' ELSE 'hourly' END;
  ELSIF v_group = 'pending_approval' THEN v_freq := 'daily';
  ELSE v_freq := CASE WHEN v_freq = 'daily' THEN 'daily' ELSE 'immediately' END; END IF;

  v_in := v_channel IN ('in_app', 'both');
  v_mail := v_channel IN ('email', 'both');
  IF p_event = 'account_reconnect' THEN
    IF g->>'reconnect_reminder' = 'email' THEN v_mail := true; END IF;
    IF g->>'reconnect_reminder' IS DISTINCT FROM 'email' AND v_channel = 'email' THEN v_in := false; END IF;
  END IF;
  RETURN jsonb_build_object('in_app', v_in,
    'email', CASE WHEN NOT v_mail THEN NULL WHEN v_freq = 'daily' THEN 'daily' WHEN v_freq = 'hourly' THEN 'hourly' ELSE 'instant' END);
END $$;
REVOKE ALL ON FUNCTION public.notification_route(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notification_route(uuid, uuid, text) TO service_role;

-- ============================================================
-- WRITING ONE NOTIFICATION (same as before, with the route)
-- ============================================================
CREATE OR REPLACE FUNCTION public.push_notification(p_user_id uuid, p_workspace_id uuid, p_type text, p_event text, p_key text,
  p_items text[], p_title text, p_message text, p_titles text, p_messages text, p_url text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '1s' AS $$
DECLARE
  v_key text := concat_ws(':', p_event, coalesce(p_workspace_id::text, 'private'), p_key);
  v_old record;
  v_items text[];
  v_title text;
  v_message text;
  v_metadata jsonb;
  v_route jsonb := public.notification_route(p_user_id, p_workspace_id, p_event);
BEGIN
  IF (v_route->>'in_app')::boolean IS NOT TRUE AND v_route->>'email' IS NULL THEN RETURN; END IF;

  SELECT n.id, n.metadata INTO v_old FROM notifications n
  WHERE n.user_id = p_user_id AND n.created_at > now() - interval '1 hour' AND n.is_read IS NOT TRUE AND n.metadata->>'key' = v_key
  ORDER BY n.created_at DESC LIMIT 1 FOR UPDATE SKIP LOCKED;

  v_items := ARRAY(SELECT jsonb_array_elements_text(coalesce(v_old.metadata->'items', '[]'::jsonb)) UNION SELECT unnest(p_items));
  IF cardinality(v_items) = 0 THEN RETURN; END IF;
  v_title := left(CASE WHEN cardinality(v_items) = 1 THEN p_title ELSE replace(p_titles, '%s', cardinality(v_items)::text) END, 200);
  v_message := left(CASE WHEN cardinality(v_items) = 1 THEN p_message ELSE p_messages END, 500);
  v_metadata := jsonb_build_object('event', p_event, 'key', v_key, 'items', to_jsonb(v_items));

  IF (v_route->>'in_app')::boolean IS TRUE THEN
    IF v_old.id IS NOT NULL THEN
      UPDATE notifications n SET title = v_title, message = v_message, metadata = v_metadata WHERE n.id = v_old.id;
    ELSE
      INSERT INTO notifications (user_id, workspace_id, type, title, message, action_url, metadata)
      VALUES (p_user_id, p_workspace_id, p_type, v_title, v_message, p_url, v_metadata);
    END IF;
  END IF;

  IF v_route->>'email' IS NOT NULL AND p_workspace_id IS NOT NULL THEN
    INSERT INTO notification_email_queue (user_id, workspace_id, event, title, message, url, mode)
    VALUES (p_user_id, p_workspace_id, p_event, v_title, v_message, p_url, v_route->>'email');
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'notification % not written: %', p_event, SQLERRM;
END;
$$;

-- ============================================================
-- DAILY REMINDER FOR POSTS WAITING FOR APPROVAL
-- ============================================================
CREATE OR REPLACE FUNCTION public.queue_approval_reminders()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; v_n integer; v_done integer := 0;
BEGIN
  FOR r IN SELECT np.user_id, np.workspace_id FROM notification_prefs np
           WHERE np.prefs -> 'pending_approval' ->> 'on' = 'true' LIMIT 2000 LOOP
    CONTINUE WHEN public.workspace_role(r.workspace_id, r.user_id) IS NULL;
    CONTINUE WHEN EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = r.user_id AND n.workspace_id = r.workspace_id
      AND n.metadata->>'event' = 'approval_reminder' AND n.created_at > now() - interval '20 hours')
      OR EXISTS (SELECT 1 FROM notification_email_queue q WHERE q.user_id = r.user_id AND q.workspace_id = r.workspace_id
      AND q.event = 'approval_reminder' AND q.created_at > now() - interval '20 hours');
    SELECT count(*) INTO v_n FROM publishing_posts p
    WHERE p.workspace_id = r.workspace_id AND p.approval_status = 'pending'
      AND public.can_review_post(r.user_id, p.workspace_id, p.user_id, p.social_account_id);
    CONTINUE WHEN v_n = 0;
    PERFORM public.push_notification(r.user_id, r.workspace_id, 'approval_request', 'approval_reminder', to_char(now(), 'YYYYMMDD'),
      ARRAY['reminder'],
      v_n || CASE WHEN v_n = 1 THEN ' post is' ELSE ' posts are' END || ' waiting for your approval',
      'Open Approvals to review it.',
      v_n || CASE WHEN v_n = 1 THEN ' post is' ELSE ' posts are' END || ' waiting for your approval',
      'Open Approvals to review them.', '/dashboard/approvals');
    v_done := v_done + 1;
  END LOOP;
  RETURN v_done;
END $$;
REVOKE ALL ON FUNCTION public.queue_approval_reminders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queue_approval_reminders() TO service_role;

-- ============================================================
-- SENDING: batches for the hourly job
-- ============================================================
-- Takes the waiting emails of up to p_limit people and workspaces, as one batch each, and marks them taken for 30 minutes.
-- A daily batch is only taken when none was sent to that person and workspace in the last 23 hours.
CREATE OR REPLACE FUNCTION public.claim_notification_batches(p_limit integer DEFAULT 50)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; v_out jsonb := '[]'::jsonb; v_batch jsonb;
BEGIN
  FOR r IN
    SELECT q.user_id, q.workspace_id, q.mode FROM notification_email_queue q
    WHERE q.sent_at IS NULL AND (q.claimed_at IS NULL OR q.claimed_at < now() - interval '30 minutes')
    GROUP BY q.user_id, q.workspace_id, q.mode
    HAVING q.mode <> 'daily' OR NOT EXISTS (SELECT 1 FROM notification_email_queue d
      WHERE d.user_id = q.user_id AND d.workspace_id = q.workspace_id AND d.mode = 'daily' AND d.ok IS TRUE AND d.sent_at > now() - interval '23 hours')
    LIMIT greatest(1, least(coalesce(p_limit, 50), 200))
  LOOP
    WITH taken AS (
      UPDATE notification_email_queue q SET claimed_at = now()
      WHERE q.user_id = r.user_id AND q.workspace_id = r.workspace_id AND q.mode = r.mode AND q.sent_at IS NULL
        AND (q.claimed_at IS NULL OR q.claimed_at < now() - interval '30 minutes')
      RETURNING q.id, q.title, q.message, q.url, q.created_at)
    SELECT jsonb_build_object('user_id', r.user_id, 'workspace_id', r.workspace_id, 'mode', r.mode,
             'email', (SELECT u.email FROM auth.users u WHERE u.id = r.user_id),
             'key', min(t.id::text), 'count', count(*), 'ids', jsonb_agg(t.id),
             'items', (SELECT coalesce(jsonb_agg(jsonb_build_object('title', x.title, 'message', x.message, 'url', x.url) ORDER BY x.created_at), '[]'::jsonb)
                       FROM (SELECT * FROM taken ORDER BY created_at LIMIT 20) x))
    INTO v_batch FROM taken t HAVING count(*) > 0;
    IF v_batch IS NOT NULL THEN v_out := v_out || jsonb_build_array(v_batch); END IF;
  END LOOP;
  RETURN v_out;
END $$;

-- p_status: sent | failed (not tried again) | retry (the email service refused every request: try next hour)
CREATE OR REPLACE FUNCTION public.finish_notification_batch(p_ids uuid[], p_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF p_status = 'retry' THEN
    UPDATE notification_email_queue SET claimed_at = NULL WHERE id = ANY (p_ids) AND sent_at IS NULL;
  ELSE
    UPDATE notification_email_queue SET sent_at = now(), ok = (p_status = 'sent') WHERE id = ANY (p_ids) AND sent_at IS NULL;
  END IF;
END $$;

-- One claim in email_sends per batch, so a batch is never mailed twice. Returns the same state as claim_email_send.
CREATE OR REPLACE FUNCTION public.claim_notification_email(p_workspace_id uuid, p_user_id uuid, p_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_email text;
BEGIN
  SELECT u.email INTO v_email FROM auth.users u WHERE u.id = p_user_id;
  IF v_email IS NULL OR public.workspace_role(p_workspace_id, p_user_id) IS NULL THEN RETURN jsonb_build_object('state', 'invalid'); END IF;
  RETURN public.claim_email_send(p_workspace_id, 'notification', 'notification:' || p_key, v_email, p_user_id);
END $$;

REVOKE ALL ON FUNCTION public.claim_notification_batches(integer), public.finish_notification_batch(uuid[], text),
  public.claim_notification_email(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_batches(integer), public.finish_notification_batch(uuid[], text),
  public.claim_notification_email(uuid, uuid, text) TO service_role;
