/*
  # Email sending: log, unsubscribe list, daily limits, claims, hourly cron

  - email_sends: one row per email. dedupe_key is unique and the row is written
    BEFORE the email is sent, so an email is never sent twice. A run that dies
    leaves the row as 'sending' and that email is not tried again.
  - email_unsubscribes: per workspace and address. Written only through the link.
  - workspaces.email_daily_limit: emails per workspace in any 24 hours. One person
    may start at most 1000 in 24 hours over all workspaces.
  - Only an owner, admin or manager can write campaigns and report schedules.
  - Hourly cron calls the send-email function. It uses the Vault secrets that the
    scheduler already has (cron_secret, scheduler_url); send_email_url is optional.

  Report schedules that exist today are paused: email did not exist when they were
  made, so an admin or manager must switch them on again.
  Apply this BEFORE deploying the send-email function.
*/

-- ── 1. Tables ─────────────────────────────────────────────────────────
ALTER TABLE public.workspaces
  ADD COLUMN IF NOT EXISTS email_daily_limit integer NOT NULL DEFAULT 200 CHECK (email_daily_limit >= 0);

CREATE TABLE IF NOT EXISTS public.email_sends (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id     uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  kind             text NOT NULL CHECK (kind IN ('invitation', 'review_campaign', 'scheduled_report')),
  dedupe_key       text NOT NULL UNIQUE,
  recipient        text NOT NULL,
  campaign_id      uuid REFERENCES public.review_campaigns(id) ON DELETE SET NULL,
  report_id        uuid REFERENCES public.scheduled_reports(id) ON DELETE SET NULL,
  requested_by     uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  status           text NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'sent', 'failed', 'unknown')),
  provider_id      text,
  error            text,
  unsubscribe_hash text UNIQUE,
  created_at       timestamptz NOT NULL DEFAULT now(),
  finished_at      timestamptz
);
CREATE INDEX IF NOT EXISTS email_sends_workspace_idx ON public.email_sends (workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS email_sends_requester_idx ON public.email_sends (requested_by, created_at DESC);
CREATE INDEX IF NOT EXISTS email_sends_recipient_idx ON public.email_sends (recipient, created_at DESC);
CREATE INDEX IF NOT EXISTS email_sends_campaign_idx ON public.email_sends (campaign_id);
CREATE INDEX IF NOT EXISTS email_sends_report_idx ON public.email_sends (report_id);

CREATE TABLE IF NOT EXISTS public.email_unsubscribes (
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  email        text NOT NULL CHECK (email = lower(btrim(email))),
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, email)
);

ALTER TABLE public.review_campaigns
  ADD COLUMN IF NOT EXISTS send_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS send_requested_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS send_snapshot jsonb;
ALTER TABLE public.scheduled_reports
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS run_claimed_at timestamptz;

UPDATE public.scheduled_reports SET is_active = false WHERE is_active AND approved_by IS NULL;

-- ── 2. Roles and small helpers ────────────────────────────────────────
-- The role of any user in a workspace. NULL means no access. Server only.
CREATE OR REPLACE FUNCTION public.email_actor_role(p_workspace_id uuid, p_user_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM workspaces WHERE id = p_workspace_id AND owner_id = p_user_id)
      OR EXISTS (SELECT 1 FROM users_profile WHERE id = p_user_id AND is_admin) THEN 'admin'
    ELSE (SELECT role FROM workspace_members
          WHERE workspace_id = p_workspace_id AND user_id = p_user_id AND status = 'active' LIMIT 1)
  END;
$$;

CREATE OR REPLACE FUNCTION public.can_send_workspace_email(p_workspace_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT auth.uid() IS NOT NULL
    AND COALESCE(public.email_actor_role(p_workspace_id, auth.uid()), '') IN ('admin', 'manager');
$$;

CREATE OR REPLACE FUNCTION public.is_sendable_email(p_email text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT COALESCE(length(p_email) <= 254
    AND p_email ~ '^[a-z0-9.!#$%&*+/=?^_{|}~-]+@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$', false);
$$;

CREATE OR REPLACE FUNCTION public.report_frequency_step(p_frequency text)
RETURNS interval LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT CASE p_frequency
    WHEN 'daily' THEN interval '1 day' WHEN 'weekly' THEN interval '7 days'
    WHEN 'monthly' THEN interval '1 month' WHEN 'quarterly' THEN interval '3 months'
    WHEN 'half_yearly' THEN interval '6 months' WHEN 'yearly' THEN interval '1 year' END;
$$;

-- ── 3. Access rules ───────────────────────────────────────────────────
ALTER TABLE public.email_sends ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_unsubscribes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_sends, public.email_unsubscribes FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.email_sends, public.email_unsubscribes TO service_role;
GRANT SELECT (id, workspace_id, kind, recipient, campaign_id, report_id, requested_by, status, error, created_at, finished_at)
  ON public.email_sends TO authenticated;
GRANT SELECT ON public.email_unsubscribes TO authenticated;
DROP POLICY IF EXISTS es_select ON public.email_sends;
CREATE POLICY es_select ON public.email_sends FOR SELECT TO authenticated USING (public.can_send_workspace_email(workspace_id));
DROP POLICY IF EXISTS eu_select ON public.email_unsubscribes;
CREATE POLICY eu_select ON public.email_unsubscribes FOR SELECT TO authenticated USING (public.can_send_workspace_email(workspace_id));

-- Campaigns: people write drafts only. Everything after that is set by the server.
DROP POLICY IF EXISTS rcm_ins ON public.review_campaigns;
DROP POLICY IF EXISTS rcm_upd ON public.review_campaigns;
DROP POLICY IF EXISTS rcm_del ON public.review_campaigns;
CREATE POLICY rcm_ins ON public.review_campaigns FOR INSERT TO authenticated
  WITH CHECK (public.can_send_workspace_email(workspace_id) AND status = 'draft' AND created_by = auth.uid());
CREATE POLICY rcm_upd ON public.review_campaigns FOR UPDATE TO authenticated
  USING (public.can_send_workspace_email(workspace_id) AND status = 'draft')
  WITH CHECK (public.can_send_workspace_email(workspace_id) AND status = 'draft');
CREATE POLICY rcm_del ON public.review_campaigns FOR DELETE TO authenticated USING (public.can_send_workspace_email(workspace_id));
REVOKE INSERT, UPDATE, TRUNCATE ON public.review_campaigns FROM PUBLIC, anon, authenticated;
REVOKE DELETE ON public.review_campaigns FROM anon;
GRANT INSERT (workspace_id, name, channel, template_id, settings, status, created_by) ON public.review_campaigns TO authenticated;
GRANT UPDATE (name, channel, template_id, settings) ON public.review_campaigns TO authenticated;

-- Report schedules: the recipients get workspace data, so only admins and managers choose them.
DROP POLICY IF EXISTS sr_insert ON public.scheduled_reports;
DROP POLICY IF EXISTS sr_update ON public.scheduled_reports;
DROP POLICY IF EXISTS sr_delete ON public.scheduled_reports;
CREATE POLICY sr_insert ON public.scheduled_reports FOR INSERT TO authenticated
  WITH CHECK (public.can_send_workspace_email(workspace_id) AND created_by = auth.uid());
CREATE POLICY sr_update ON public.scheduled_reports FOR UPDATE TO authenticated
  USING (public.can_send_workspace_email(workspace_id)) WITH CHECK (public.can_send_workspace_email(workspace_id));
CREATE POLICY sr_delete ON public.scheduled_reports FOR DELETE TO authenticated USING (public.can_send_workspace_email(workspace_id));
REVOKE INSERT, UPDATE, TRUNCATE ON public.scheduled_reports FROM PUBLIC, anon, authenticated;
REVOKE DELETE ON public.scheduled_reports FROM anon;
GRANT INSERT (workspace_id, created_by, name, frequency, recipients, next_run_at, is_active) ON public.scheduled_reports TO authenticated;
GRANT UPDATE (name, frequency, recipients, next_run_at, is_active) ON public.scheduled_reports TO authenticated;

-- Checks an active schedule and records who stands behind it.
CREATE OR REPLACE FUNCTION public.check_scheduled_report()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF; -- server
  NEW.approved_by := auth.uid();
  NEW.updated_at := now();
  IF NOT COALESCE(NEW.is_active, false) THEN RETURN NEW; END IF;
  NEW.recipients := COALESCE((SELECT array_agg(DISTINCT lower(btrim(r))) FROM unnest(NEW.recipients) r WHERE btrim(r) <> ''), '{}');
  IF cardinality(NEW.recipients) NOT BETWEEN 1 AND 10 THEN RAISE EXCEPTION 'Add between 1 and 10 recipients'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(NEW.recipients) r WHERE NOT public.is_sendable_email(r)) THEN
    RAISE EXCEPTION 'One of the recipient addresses is not valid';
  END IF;
  IF NEW.next_run_at IS NULL THEN RAISE EXCEPTION 'Choose when the first report is sent'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.next_run_at <= now() THEN RAISE EXCEPTION 'The next report must be in the future'; END IF;
  ELSIF NEW.next_run_at IS DISTINCT FROM OLD.next_run_at OR NOT COALESCE(OLD.is_active, false) THEN
    IF NEW.next_run_at <= now() THEN RAISE EXCEPTION 'The next report must be in the future'; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS check_scheduled_report_trg ON public.scheduled_reports;
CREATE TRIGGER check_scheduled_report_trg BEFORE INSERT OR UPDATE ON public.scheduled_reports
  FOR EACH ROW EXECUTE FUNCTION public.check_scheduled_report();

-- ── 4. One claim for every email ──────────────────────────────────────
-- Returns state: claimed | duplicate | unsubscribed | invalid | limit.
CREATE OR REPLACE FUNCTION public.claim_email_send(
  p_workspace_id uuid, p_kind text, p_dedupe_key text, p_recipient text, p_requested_by uuid,
  p_campaign_id uuid DEFAULT NULL, p_report_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_email text := lower(btrim(p_recipient));
  v_since timestamptz := now() - interval '24 hours';
  v_limit integer; v_token text; v_id uuid;
BEGIN
  IF NOT public.is_sendable_email(v_email) THEN RETURN jsonb_build_object('state', 'invalid'); END IF;
  -- The locks make the counts below exact when two runs claim at the same moment.
  SELECT email_daily_limit INTO v_limit FROM workspaces WHERE id = p_workspace_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('state', 'invalid'); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('email_sends:' || COALESCE(p_requested_by::text, ''), 0));

  IF EXISTS (SELECT 1 FROM email_sends WHERE dedupe_key = p_dedupe_key) THEN RETURN jsonb_build_object('state', 'duplicate'); END IF;
  -- An invitation is a personal message from an admin, so the list does not apply to it.
  IF p_kind <> 'invitation' AND EXISTS (SELECT 1 FROM email_unsubscribes WHERE workspace_id = p_workspace_id AND email = v_email) THEN
    RETURN jsonb_build_object('state', 'unsubscribed');
  END IF;
  IF (SELECT count(*) FROM email_sends WHERE workspace_id = p_workspace_id AND created_at > v_since) >= v_limit
     OR (SELECT count(*) FROM email_sends WHERE requested_by = p_requested_by AND created_at > v_since) >= 1000
     OR (p_kind = 'invitation' AND (SELECT count(*) FROM email_sends
         WHERE kind = 'invitation' AND recipient = v_email AND created_at > v_since) >= 5) THEN
    RETURN jsonb_build_object('state', 'limit');
  END IF;

  IF p_kind <> 'invitation' THEN v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); END IF;
  INSERT INTO email_sends (workspace_id, kind, dedupe_key, recipient, campaign_id, report_id, requested_by, unsubscribe_hash)
  VALUES (p_workspace_id, p_kind, p_dedupe_key, v_email, p_campaign_id, p_report_id, p_requested_by,
    encode(sha256(convert_to(v_token, 'UTF8')), 'hex'))
  ON CONFLICT (dedupe_key) DO NOTHING RETURNING id INTO v_id;
  IF v_id IS NULL THEN RETURN jsonb_build_object('state', 'duplicate'); END IF;
  RETURN jsonb_build_object('state', 'claimed', 'id', v_id, 'recipient', v_email, 'unsubscribe_token', v_token);
END $$;

-- 'released' is used only when the email service clearly refused the request, so nothing was sent.
CREATE OR REPLACE FUNCTION public.finish_email_send(p_id uuid, p_status text, p_provider_id text DEFAULT NULL, p_error text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_campaign uuid;
BEGIN
  IF p_status = 'released' THEN DELETE FROM email_sends WHERE id = p_id AND status = 'sending'; RETURN; END IF;
  UPDATE email_sends SET status = p_status, provider_id = p_provider_id, error = left(p_error, 300), finished_at = now()
  WHERE id = p_id AND status = 'sending' RETURNING campaign_id INTO v_campaign;
  IF v_campaign IS NOT NULL AND p_status = 'sent' THEN
    UPDATE review_campaigns SET sent_count = COALESCE(sent_count, 0) + 1 WHERE id = v_campaign;
  END IF;
END $$;

-- ── 5. Team invitations ───────────────────────────────────────────────
-- The address comes from the saved invitation. The token proves the caller made it.
CREATE OR REPLACE FUNCTION public.claim_invitation_email(p_invitation_id uuid, p_token text, p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_inv workspace_invitations%ROWTYPE;
BEGIN
  SELECT * INTO v_inv FROM workspace_invitations WHERE id = p_invitation_id;
  IF NOT FOUND OR v_inv.status <> 'pending' OR v_inv.expires_at < now()
     OR v_inv.token_hash IS DISTINCT FROM encode(sha256(convert_to(p_token, 'UTF8')), 'hex') THEN
    RETURN jsonb_build_object('state', 'invalid');
  END IF;
  IF public.email_actor_role(v_inv.workspace_id, p_user_id) IS DISTINCT FROM 'admin' THEN
    RETURN jsonb_build_object('state', 'forbidden');
  END IF;
  RETURN public.claim_email_send(v_inv.workspace_id, 'invitation', 'invitation:' || v_inv.id, v_inv.invite_email, p_user_id);
END $$;

-- ── 6. Review campaigns ───────────────────────────────────────────────
-- Checks a campaign and returns the exact content to send, so later edits to the
-- template cannot change what the admin or manager agreed to.
CREATE OR REPLACE FUNCTION public.prepare_review_campaign(p_campaign_id uuid, p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c review_campaigns%ROWTYPE; t review_templates%ROWTYPE; v_url text;
BEGIN
  SELECT * INTO c FROM review_campaigns WHERE id = p_campaign_id FOR UPDATE;
  IF NOT FOUND OR COALESCE(public.email_actor_role(c.workspace_id, p_user_id), '') NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'Only an admin or manager can send this campaign' USING ERRCODE = '42501';
  END IF;
  IF c.send_started_at IS NOT NULL OR c.status NOT IN ('draft', 'scheduled') THEN RAISE EXCEPTION 'This campaign was already sent'; END IF;
  IF c.channel IS DISTINCT FROM 'email' THEN RAISE EXCEPTION 'Only email campaigns can be sent'; END IF;
  IF c.template_id IS NOT NULL THEN
    SELECT * INTO t FROM review_templates WHERE id = c.template_id AND workspace_id = c.workspace_id;
    IF NOT FOUND OR t.channel <> 'email' THEN RAISE EXCEPTION 'This campaign needs an email template'; END IF;
  END IF;
  v_url := btrim(COALESCE(NULLIF(btrim(c.settings->>'review_url'), ''), t.cta_url, ''));
  IF v_url !~ '^https://[^\s"''<>\\]+$' OR length(v_url) > 1000 THEN
    RAISE EXCEPTION 'This campaign has no review link. Create it again with a link that starts with https://';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM review_customers r WHERE r.workspace_id = c.workspace_id AND public.is_sendable_email(lower(btrim(r.email)))
      AND NOT EXISTS (SELECT 1 FROM email_unsubscribes u WHERE u.workspace_id = c.workspace_id AND u.email = lower(btrim(r.email)))) THEN
    RAISE EXCEPTION 'No customer with an email address can receive this campaign';
  END IF;
  RETURN jsonb_build_object('subject', t.subject, 'body', t.body, 'cta_text', t.cta_text, 'review_url', v_url);
END $$;

-- Called by the app. p_at NULL takes a scheduled campaign back to draft.
CREATE OR REPLACE FUNCTION public.schedule_review_campaign(p_campaign_id uuid, p_at timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_snapshot jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Log in first' USING ERRCODE = '42501'; END IF;
  IF p_at IS NULL THEN
    UPDATE review_campaigns SET status = 'draft', scheduled_at = NULL, send_requested_by = NULL, send_snapshot = NULL
    WHERE id = p_campaign_id AND status = 'scheduled' AND send_started_at IS NULL AND public.can_send_workspace_email(workspace_id);
    IF NOT FOUND THEN RAISE EXCEPTION 'This campaign is not scheduled or you cannot change it'; END IF;
    RETURN;
  END IF;
  v_snapshot := public.prepare_review_campaign(p_campaign_id, auth.uid());
  IF p_at <= now() OR p_at > now() + interval '1 year' THEN RAISE EXCEPTION 'Choose a time in the future, within one year'; END IF;
  UPDATE review_campaigns SET status = 'scheduled', scheduled_at = p_at, send_requested_by = auth.uid(), send_snapshot = v_snapshot
  WHERE id = p_campaign_id;
END $$;

-- Send Now. The row lock and send_started_at let only one call start a campaign.
CREATE OR REPLACE FUNCTION public.start_review_campaign(p_campaign_id uuid, p_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_snapshot jsonb;
BEGIN
  v_snapshot := public.prepare_review_campaign(p_campaign_id, p_user_id);
  UPDATE review_campaigns SET status = 'active', send_started_at = now(), send_requested_by = p_user_id,
    send_snapshot = v_snapshot, sent_count = 0
  WHERE id = p_campaign_id;
END $$;

-- Starts due campaigns and returns every campaign that still has emails to send.
CREATE OR REPLACE FUNCTION public.due_review_campaigns()
RETURNS SETOF uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  UPDATE review_campaigns SET status = 'active', send_started_at = now(), sent_count = 0
  WHERE status = 'scheduled' AND scheduled_at <= now() AND send_started_at IS NULL
    AND send_requested_by IS NOT NULL AND send_snapshot IS NOT NULL;
  RETURN QUERY SELECT id FROM review_campaigns
    WHERE status = 'active' AND send_started_at IS NOT NULL ORDER BY send_started_at LIMIT 50;
END $$;

-- Claims the next customer of the campaign's own workspace.
-- Extra states: done (nobody left), stopped (not running any more).
CREATE OR REPLACE FUNCTION public.claim_campaign_email(p_campaign_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c review_campaigns%ROWTYPE; v_email text; v_name text; v_claim jsonb;
BEGIN
  SELECT * INTO c FROM review_campaigns WHERE id = p_campaign_id AND status = 'active' AND send_started_at IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('state', 'stopped'); END IF;
  IF COALESCE(public.email_actor_role(c.workspace_id, c.send_requested_by), '') NOT IN ('admin', 'manager') THEN
    UPDATE review_campaigns SET status = 'paused' WHERE id = c.id;
    RETURN jsonb_build_object('state', 'stopped');
  END IF;
  SELECT lower(btrim(r.email)), r.name INTO v_email, v_name FROM review_customers r
  WHERE r.workspace_id = c.workspace_id AND public.is_sendable_email(lower(btrim(r.email)))
    AND COALESCE(r.created_at, c.send_started_at) <= c.send_started_at
    AND NOT EXISTS (SELECT 1 FROM email_unsubscribes u WHERE u.workspace_id = c.workspace_id AND u.email = lower(btrim(r.email)))
    AND NOT EXISTS (SELECT 1 FROM email_sends s WHERE s.dedupe_key = 'campaign:' || c.id || ':' || lower(btrim(r.email)))
  ORDER BY r.id LIMIT 1;
  IF NOT FOUND THEN
    UPDATE review_campaigns SET status = 'completed' WHERE id = c.id;
    RETURN jsonb_build_object('state', 'done');
  END IF;
  v_claim := public.claim_email_send(c.workspace_id, 'review_campaign', 'campaign:' || c.id || ':' || v_email, v_email,
    c.send_requested_by, c.id);
  RETURN v_claim || jsonb_build_object('customer_name', v_name);
END $$;

-- ── 7. Scheduled reports ──────────────────────────────────────────────
-- Counts of the workspace's own posts. A post counts on the day it was published,
-- is due, or was created: the same rule as the Reports page.
CREATE OR REPLACE FUNCTION public.workspace_report_figures(p_workspace_id uuid, p_start timestamptz, p_end timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH dated AS (
    SELECT platform, CASE status WHEN 'queued' THEN 'scheduled' ELSE status END AS status,
      CASE WHEN status = 'published' THEN COALESCE(published_at, created_at)
           WHEN status IN ('scheduled', 'queued') THEN COALESCE(scheduled_at, created_at)
           ELSE created_at END AS event_at
    FROM publishing_posts WHERE workspace_id = p_workspace_id
  ), p AS (SELECT platform, status FROM dated WHERE event_at >= p_start AND event_at < p_end)
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM p),
    'by_status', COALESCE((SELECT jsonb_object_agg(status, n) FROM (SELECT status, count(*) AS n FROM p WHERE status IS NOT NULL GROUP BY status) s), '{}'::jsonb),
    'by_platform', COALESCE((SELECT jsonb_agg(jsonb_build_object('platform', platform, 'total', n, 'published', ok, 'failed', bad) ORDER BY n DESC, platform)
      FROM (SELECT platform, count(*) AS n, count(*) FILTER (WHERE status = 'published') AS ok, count(*) FILTER (WHERE status = 'failed') AS bad
            FROM p GROUP BY platform) x), '[]'::jsonb));
$$;

-- Claims one due schedule. A run that died is free again after 15 minutes, and the
-- dedupe keys stop people who already got the email from getting it again.
CREATE OR REPLACE FUNCTION public.claim_due_report()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r scheduled_reports%ROWTYPE; v_start timestamptz;
BEGIN
  LOOP
    SELECT * INTO r FROM scheduled_reports
    WHERE is_active AND next_run_at <= now() AND (run_claimed_at IS NULL OR run_claimed_at < now() - interval '15 minutes')
    ORDER BY next_run_at LIMIT 1 FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN RETURN NULL; END IF;
    -- The person who switched it on must still be allowed to share this data.
    IF COALESCE(public.email_actor_role(r.workspace_id, r.approved_by), '') NOT IN ('admin', 'manager') THEN
      UPDATE scheduled_reports SET is_active = false WHERE id = r.id;
      CONTINUE;
    END IF;
    UPDATE scheduled_reports SET run_claimed_at = now() WHERE id = r.id;
    v_start := r.next_run_at - public.report_frequency_step(r.frequency);
    RETURN jsonb_build_object('id', r.id, 'workspace_id', r.workspace_id, 'name', r.name, 'frequency', r.frequency,
      'recipients', r.recipients, 'run_at', r.next_run_at, 'period_start', v_start, 'period_end', r.next_run_at,
      'figures', public.workspace_report_figures(r.workspace_id, v_start, r.next_run_at));
  END LOOP;
END $$;

-- Only an address in the saved schedule can be claimed, once per run.
CREATE OR REPLACE FUNCTION public.claim_report_email(p_report_id uuid, p_run_at timestamptz, p_recipient text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r scheduled_reports%ROWTYPE;
BEGIN
  SELECT * INTO r FROM scheduled_reports WHERE id = p_report_id AND is_active AND next_run_at = p_run_at;
  IF NOT FOUND OR (p_recipient = ANY (r.recipients)) IS NOT TRUE THEN RETURN jsonb_build_object('state', 'invalid'); END IF;
  RETURN public.claim_email_send(r.workspace_id, 'scheduled_report',
    'report:' || r.id || ':' || extract(epoch FROM p_run_at) || ':' || lower(btrim(p_recipient)),
    p_recipient, r.approved_by, NULL, r.id);
END $$;

-- Moves the schedule to its next future run.
CREATE OR REPLACE FUNCTION public.finish_report_run(p_report_id uuid, p_run_at timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_step interval; v_next timestamptz := p_run_at; n integer := 0;
BEGIN
  SELECT public.report_frequency_step(frequency) INTO v_step FROM scheduled_reports WHERE id = p_report_id AND next_run_at = p_run_at FOR UPDATE;
  IF v_step IS NULL THEN RETURN; END IF;
  WHILE v_next <= now() LOOP n := n + 1; v_next := p_run_at + n * v_step; END LOOP;
  UPDATE scheduled_reports SET next_run_at = v_next, run_claimed_at = NULL,
    last_sent_at = CASE WHEN EXISTS (SELECT 1 FROM email_sends WHERE report_id = p_report_id AND status = 'sent'
      AND dedupe_key LIKE 'report:' || p_report_id || ':' || extract(epoch FROM p_run_at) || ':%') THEN now() ELSE last_sent_at END
  WHERE id = p_report_id;
END $$;

-- ── 8. Unsubscribe link ───────────────────────────────────────────────
-- Returns the name of the workspace whose emails were stopped.
CREATE OR REPLACE FUNCTION public.unsubscribe_email(p_token text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_workspace uuid; v_email text; v_name text;
BEGIN
  IF p_token ~ '^[0-9a-f]{64}$' THEN
    SELECT s.workspace_id, s.recipient, w.name INTO v_workspace, v_email, v_name
    FROM email_sends s JOIN workspaces w ON w.id = s.workspace_id
    WHERE s.unsubscribe_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  END IF;
  IF v_workspace IS NULL THEN RAISE EXCEPTION 'This unsubscribe link is not valid'; END IF;
  INSERT INTO email_unsubscribes (workspace_id, email) VALUES (v_workspace, v_email) ON CONFLICT DO NOTHING;
  RETURN v_name;
END $$;

-- ── 9. Hourly cron ────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.invoke_email_jobs()
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_url text; v_secret text; v_request_id bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM scheduled_reports WHERE is_active AND next_run_at <= now())
     AND NOT EXISTS (SELECT 1 FROM review_campaigns WHERE send_requested_by IS NOT NULL
       AND ((status = 'scheduled' AND scheduled_at <= now()) OR (status = 'active' AND send_started_at IS NOT NULL))) THEN
    RETURN NULL;
  END IF;
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'send_email_url' LIMIT 1;
  IF COALESCE(v_url, '') = '' THEN
    SELECT regexp_replace(decrypted_secret, '/scheduler/?$', '/send-email') INTO v_url
    FROM vault.decrypted_secrets WHERE name = 'scheduler_url' AND decrypted_secret ~ '/scheduler/?$' LIMIT 1;
  END IF;
  IF COALESCE(v_url, '') = '' OR COALESCE(v_secret, '') = '' THEN
    RAISE WARNING 'invoke_email_jobs: Vault secrets scheduler_url and cron_secret must be set';
    RETURN NULL;
  END IF;
  SELECT net.http_post(
    url := v_url,
    body := '{"action":"run-due"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    timeout_milliseconds := 150000
  ) INTO v_request_id;
  RETURN v_request_id;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'sociovik-email') THEN PERFORM cron.unschedule('sociovik-email'); END IF;
  PERFORM cron.schedule('sociovik-email', '5 * * * *', 'SELECT public.invoke_email_jobs();');
END $$;

-- ── 10. Who may call what ─────────────────────────────────────────────
REVOKE ALL ON FUNCTION
  public.email_actor_role(uuid, uuid), public.check_scheduled_report(),
  public.claim_email_send(uuid, text, text, text, uuid, uuid, uuid), public.finish_email_send(uuid, text, text, text),
  public.claim_invitation_email(uuid, text, uuid), public.prepare_review_campaign(uuid, uuid),
  public.start_review_campaign(uuid, uuid), public.due_review_campaigns(), public.claim_campaign_email(uuid),
  public.claim_due_report(), public.workspace_report_figures(uuid, timestamptz, timestamptz),
  public.claim_report_email(uuid, timestamptz, text), public.finish_report_run(uuid, timestamptz), public.invoke_email_jobs()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.email_actor_role(uuid, uuid), public.claim_email_send(uuid, text, text, text, uuid, uuid, uuid),
  public.finish_email_send(uuid, text, text, text), public.claim_invitation_email(uuid, text, uuid),
  public.prepare_review_campaign(uuid, uuid), public.start_review_campaign(uuid, uuid), public.due_review_campaigns(),
  public.claim_campaign_email(uuid), public.claim_due_report(), public.workspace_report_figures(uuid, timestamptz, timestamptz),
  public.claim_report_email(uuid, timestamptz, text), public.finish_report_run(uuid, timestamptz), public.invoke_email_jobs()
  TO service_role;
REVOKE ALL ON FUNCTION public.can_send_workspace_email(uuid), public.schedule_review_campaign(uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_send_workspace_email(uuid), public.schedule_review_campaign(uuid, timestamptz) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.unsubscribe_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.unsubscribe_email(text) TO anon, authenticated;
