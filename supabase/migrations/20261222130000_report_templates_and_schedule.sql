/*
  # Report templates and scheduled performance reports

  - report_templates.settings holds the settings of the report builder. Only members with the analytics right
    read and make templates. Only the maker and an admin change or delete one.
  - A saved report can hold figures of accounts that a teammate may not use. So only its maker (while an active member
    with the analytics right), the owner and the admins read, change or delete it. Platform admins read it.
  - A schedule made from a template keeps its own copy of the settings in report_config, so a later change or
    delete of the template never changes what is emailed. Schedules without a template work as before.
  - The figures cover only accounts that both the maker of the schedule and the person who last switched it on
    may use at that moment. When no account is left, nothing is sent and the schedule is paused.
  - A failed post counts on the day it failed, the same rule as the dashboard (post_failed_at).
  - The period is the last closed week, month, quarter or year in the time zone of the workspace.

  Idempotent. No existing row is changed.
*/
SET LOCAL lock_timeout = '5s';

-- ============================================================
-- TEMPLATES
-- ============================================================
ALTER TABLE public.report_templates ADD COLUMN IF NOT EXISTS settings jsonb NOT NULL DEFAULT '{}';

CREATE OR REPLACE FUNCTION public.report_settings_valid(p_settings jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT coalesce(
    jsonb_typeof(p_settings) = 'object'
    AND octet_length(p_settings::text) <= 100000
    AND p_settings->>'kind' IN ('post', 'profile')
    AND p_settings->>'format' IN ('tabular', 'custom')
    AND p_settings->>'period' IN ('last_7_days', 'last_30_days', 'last_week', 'last_month', 'last_quarter', 'last_year', 'this_month')
    AND jsonb_typeof(p_settings->'columns') = 'array'
    AND p_settings->'columns' <@ '["date","platform","account","text","type","likes","comments","shares","views","engagement","link",
      "followersStart","followersEnd","change","posts","engagementPerPost"]'::jsonb
    AND jsonb_typeof(p_settings->'sections') = 'array'
    AND p_settings->'sections' <@ '["summary","engagement_over_time","platforms","top_posts","accounts","table"]'::jsonb
    AND p_settings #>> '{accounts,mode}' IN ('all', 'platform', 'groups', 'accounts')
    AND jsonb_typeof(p_settings #> '{accounts,platforms}') = 'array'
    AND jsonb_typeof(p_settings #> '{accounts,groupIds}') = 'array'
    AND jsonb_typeof(p_settings #> '{accounts,accountIds}') = 'array'
    AND NOT jsonb_path_exists(p_settings, '$.accounts.platforms[*] ? (@.type() != "string")')
    AND NOT jsonb_path_exists(p_settings, '$.accounts.groupIds[*] ? (@.type() != "string"
      || !(@ like_regex "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$" flag "i"))')
    AND NOT jsonb_path_exists(p_settings, '$.accounts.accountIds[*] ? (@.type() != "string"
      || !(@ like_regex "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$" flag "i"))'), false);
$$;

CREATE OR REPLACE FUNCTION public.check_report_template()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  NEW.name := btrim(NEW.name);
  IF length(NEW.name) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Enter a template name of at most 100 characters'; END IF;
  IF length(NEW.description) > 500 THEN RAISE EXCEPTION 'The description is too long'; END IF;
  IF NOT public.report_settings_valid(NEW.settings) THEN RAISE EXCEPTION 'The template settings are not valid'; END IF;
  IF TG_OP = 'INSERT' AND (SELECT count(*) FROM report_templates t WHERE t.workspace_id = NEW.workspace_id) >= 200 THEN
    RAISE EXCEPTION 'This workspace has 200 templates. Delete one first';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER check_report_template_trg BEFORE INSERT OR UPDATE ON public.report_templates
  FOR EACH ROW EXECUTE FUNCTION public.check_report_template();

DROP POLICY IF EXISTS rt_select ON public.report_templates;
DROP POLICY IF EXISTS rt_insert ON public.report_templates;
DROP POLICY IF EXISTS rt_update ON public.report_templates;
DROP POLICY IF EXISTS rt_delete ON public.report_templates;
CREATE POLICY rt_select ON public.report_templates FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT public.my_workspaces('analytics')));
CREATE POLICY rt_insert ON public.report_templates FOR INSERT TO authenticated
  WITH CHECK (workspace_id IN (SELECT public.my_workspaces('analytics')) AND created_by = auth.uid());
CREATE POLICY rt_update ON public.report_templates FOR UPDATE TO authenticated
  USING (workspace_id IN (SELECT public.my_workspaces('analytics'))
    AND (created_by = auth.uid() OR public.get_workspace_role(workspace_id) = 'admin'
      OR EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = workspace_id AND w.owner_id = auth.uid())));
CREATE POLICY rt_delete ON public.report_templates FOR DELETE TO authenticated
  USING (workspace_id IN (SELECT public.my_workspaces('analytics'))
    AND (created_by = auth.uid() OR public.get_workspace_role(workspace_id) = 'admin'
      OR EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = workspace_id AND w.owner_id = auth.uid())));
REVOKE ALL ON public.report_templates FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.report_templates TO authenticated;
GRANT INSERT (workspace_id, created_by, name, description, settings) ON public.report_templates TO authenticated;
GRANT UPDATE (name, description, settings) ON public.report_templates TO authenticated;

-- ============================================================
-- SAVED REPORTS
-- ============================================================
DROP POLICY IF EXISTS reports_select ON public.reports;
DROP POLICY IF EXISTS reports_insert ON public.reports;
DROP POLICY IF EXISTS reports_update ON public.reports;
DROP POLICY IF EXISTS reports_delete ON public.reports;
CREATE POLICY reports_select ON public.reports FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT public.my_workspaces('analytics'))
    AND (created_by = auth.uid() OR public.get_workspace_role(workspace_id) = 'admin'
      OR EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = workspace_id AND w.owner_id = auth.uid()))
    OR EXISTS (SELECT 1 FROM public.users_profile u WHERE u.id = auth.uid() AND u.is_admin));
CREATE POLICY reports_insert ON public.reports FOR INSERT TO authenticated
  WITH CHECK (workspace_id IN (SELECT public.my_workspaces('analytics')) AND created_by = auth.uid());
CREATE POLICY reports_update ON public.reports FOR UPDATE TO authenticated
  USING (workspace_id IN (SELECT public.my_workspaces('analytics'))
    AND (created_by = auth.uid() OR public.get_workspace_role(workspace_id) = 'admin'
      OR EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = workspace_id AND w.owner_id = auth.uid())));
CREATE POLICY reports_delete ON public.reports FOR DELETE TO authenticated
  USING (workspace_id IN (SELECT public.my_workspaces('analytics'))
    AND (created_by = auth.uid() OR public.get_workspace_role(workspace_id) = 'admin'
      OR EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = workspace_id AND w.owner_id = auth.uid())));
REVOKE ALL ON public.reports FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.reports TO authenticated;
GRANT INSERT (workspace_id, created_by, name, type, status, data, file_url, period_start, period_end) ON public.reports TO authenticated;
GRANT UPDATE (name, type, status, data, file_url, period_start, period_end) ON public.reports TO authenticated;

-- ============================================================
-- PERIODS
-- ============================================================
-- An unknown time zone falls back to UTC, so one bad workspace cannot stop the hourly job.
CREATE OR REPLACE FUNCTION public.report_valid_timezone(p_timezone text)
RETURNS text LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $$
DECLARE v text := nullif(btrim(p_timezone), '');
BEGIN
  PERFORM now() AT TIME ZONE v;
  RETURN coalesce(v, 'UTC');
EXCEPTION WHEN OTHERS THEN
  RETURN 'UTC';
END;
$$;
CREATE OR REPLACE FUNCTION public.report_timezone(p_workspace_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.report_valid_timezone((SELECT w.timezone FROM workspaces w WHERE w.id = p_workspace_id));
$$;

CREATE OR REPLACE FUNCTION public.report_period_unit(p_frequency text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE p_frequency WHEN 'weekly' THEN 'week' WHEN 'monthly' THEN 'month' WHEN 'quarterly' THEN 'quarter' WHEN 'yearly' THEN 'year' END;
$$;

-- The last week (Monday to Sunday), month, quarter or year that was over at p_at. No row for other frequencies.
CREATE OR REPLACE FUNCTION public.report_closed_period(p_frequency text, p_timezone text, p_at timestamptz)
RETURNS TABLE (start_day date, end_day date, start_at timestamptz, end_at timestamptz)
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT s::date, (e - interval '1 day')::date, s AT TIME ZONE p_timezone, e AT TIME ZONE p_timezone
  FROM (SELECT date_trunc(public.report_period_unit(p_frequency), p_at AT TIME ZONE p_timezone) AS e) a,
    LATERAL (SELECT e - public.report_frequency_step(p_frequency) AS s) b
  WHERE e IS NOT NULL;
$$;

-- 08:00 on the first day after the running period, in the time zone of the workspace.
CREATE OR REPLACE FUNCTION public.report_next_run(p_frequency text, p_timezone text, p_from timestamptz)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT (date_trunc(public.report_period_unit(p_frequency), p_from AT TIME ZONE p_timezone)
    + public.report_frequency_step(p_frequency) + interval '8 hours') AT TIME ZONE p_timezone;
$$;

-- ============================================================
-- SCHEDULES
-- ============================================================
GRANT INSERT (template_id) ON public.scheduled_reports TO authenticated;
-- The last day of the newest period that was claimed for sending. An older one is never sent after it.
ALTER TABLE public.scheduled_reports ADD COLUMN IF NOT EXISTS last_period_end date;

-- A new time zone moves the next run to 08:00 there, for the same period. A run that is being sent stays as it is, and
-- claim_due_report keeps its period from being sent again. Saving the workspace never waits for this or fails because of it.
CREATE OR REPLACE FUNCTION public.move_report_runs()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE scheduled_reports s
  SET next_run_at = (d.end_day + 1 + time '08:00') AT TIME ZONE public.report_valid_timezone(NEW.timezone)
  FROM (SELECT x.id, x.frequency, x.next_run_at FROM scheduled_reports x
        WHERE x.workspace_id = NEW.id AND x.is_active AND x.run_claimed_at IS NULL AND x.report_config ? 'kind'
        FOR UPDATE SKIP LOCKED) x
    CROSS JOIN LATERAL public.report_closed_period(x.frequency, public.report_valid_timezone(OLD.timezone), x.next_run_at) d
  WHERE s.id = x.id;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'move_report_runs: %', SQLERRM;
  RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER move_report_runs_trg AFTER UPDATE OF timezone ON public.workspaces
  FOR EACH ROW WHEN (OLD.timezone IS DISTINCT FROM NEW.timezone) EXECUTE FUNCTION public.move_report_runs();

-- Post counts of a schedule without a template. As before, but a failed post counts on the day it failed.
CREATE OR REPLACE FUNCTION public.workspace_report_figures(p_workspace_id uuid, p_start timestamptz, p_end timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH dated AS (
    SELECT platform, CASE status WHEN 'queued' THEN 'scheduled' ELSE status END AS status,
      CASE WHEN status = 'published' THEN COALESCE(published_at, created_at)
           WHEN status = 'failed' THEN public.post_failed_at(last_retry_at, scheduled_at, created_at)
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

-- The chosen accounts that both people may use now. Each needs the analytics right.
CREATE OR REPLACE FUNCTION public.scheduled_report_accounts(p_workspace_id uuid, p_maker uuid, p_approver uuid, p_settings jsonb)
RETURNS TABLE (account_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_mode text := p_settings #>> '{accounts,mode}';
BEGIN
  IF NOT public.has_workspace_permission(p_workspace_id, p_maker, 'analytics')
    OR NOT public.has_workspace_permission(p_workspace_id, p_approver, 'analytics') THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT a.id FROM social_accounts a
  WHERE a.id IN (SELECT v.account_id FROM public.visible_accounts(p_workspace_id, p_maker) v)
    AND a.id IN (SELECT v.account_id FROM public.visible_accounts(p_workspace_id, p_approver) v)
    AND CASE v_mode
      WHEN 'all' THEN true
      WHEN 'platform' THEN p_settings #> '{accounts,platforms}' ? a.platform
      WHEN 'accounts' THEN p_settings #> '{accounts,accountIds}' ? a.id::text
      WHEN 'groups' THEN EXISTS (
        SELECT 1 FROM account_group_members gm JOIN account_groups g ON g.id = gm.group_id
        WHERE gm.account_id = a.id AND g.workspace_id = p_workspace_id AND p_settings #> '{accounts,groupIds}' ? g.id::text)
      ELSE false END;
END;
$$;

-- Totals over every post, and the first rows of the table. NULL when no account may be shown.
-- The same posts as report_posts: a shared account counts every author, a private one only its owner.
CREATE OR REPLACE FUNCTION public.scheduled_report_figures(p_report_id uuid, p_run_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r scheduled_reports%ROWTYPE; v_ids uuid[]; v_tz text; d record; v jsonb;
BEGIN
  SELECT * INTO r FROM scheduled_reports s WHERE s.id = p_report_id;
  SELECT array_agg(x.account_id) INTO v_ids
  FROM public.scheduled_report_accounts(r.workspace_id, r.created_by, r.approved_by, r.report_config) x;
  v_tz := public.report_timezone(r.workspace_id);
  SELECT * INTO d FROM public.report_closed_period(r.frequency, v_tz, p_run_at);
  IF v_ids IS NULL OR d.start_day IS NULL THEN RETURN NULL; END IF;

  WITH posts AS MATERIALIZED (
    SELECT p.id, a.id AS account_id, p.platform, p.published_at,
      left(coalesce(nullif(btrim(p.title), ''), btrim(p.content), ''), 200) AS body,
      pm.likes, pm.comments, pm.shares, pm.views,
      CASE WHEN num_nonnulls(pm.likes, pm.comments, pm.shares) > 0
        THEN coalesce(pm.likes, 0) + coalesce(pm.comments, 0) + coalesce(pm.shares, 0) END AS engagement
    FROM social_accounts a
    JOIN publishing_posts p ON p.social_account_id = a.id AND (a.workspace_id IS NOT NULL OR p.user_id = a.user_id)
    LEFT JOIN post_metrics pm ON pm.post_id = p.id
    WHERE a.id = ANY (v_ids) AND p.workspace_id = r.workspace_id AND p.status = 'published'
      AND p.published_at >= d.start_at AND p.published_at < d.end_at
  ), accounts AS MATERIALIZED (
    SELECT a.id, a.platform, coalesce(nullif(a.account_display_name, ''), nullif(a.account_username, ''), a.platform) AS name,
      f.followers AS f_start, l.followers AS f_end
    FROM social_accounts a
    LEFT JOIN LATERAL (SELECT m.followers FROM account_metrics_daily m
      WHERE m.account_id = a.id AND m.day BETWEEN d.start_day AND d.end_day ORDER BY m.day LIMIT 1) f ON true
    LEFT JOIN LATERAL (SELECT m.followers FROM account_metrics_daily m
      WHERE m.account_id = a.id AND m.day BETWEEN d.start_day AND d.end_day ORDER BY m.day DESC LIMIT 1) l ON true
    WHERE a.id = ANY (v_ids)
  ), by_account AS (
    SELECT a.platform, a.name, a.f_start, a.f_end, count(p.id) AS n, sum(p.likes) AS likes, sum(p.comments) AS comments,
      sum(p.shares) AS shares, sum(p.views) AS views, sum(p.engagement) AS engagement, round(avg(p.engagement), 1) AS per_post
    FROM accounts a LEFT JOIN posts p ON p.account_id = a.id
    GROUP BY a.id, a.platform, a.name, a.f_start, a.f_end
  )
  SELECT jsonb_build_object(
    'kind', r.report_config->>'kind',
    'columns', r.report_config->'columns',
    'timezone', v_tz,
    'start_day', d.start_day,
    'end_day', d.end_day,
    'accounts', cardinality(v_ids),
    'posts', (SELECT count(*) FROM posts),
    'failed', (SELECT count(*) FROM social_accounts a
      JOIN publishing_posts p ON p.social_account_id = a.id AND (a.workspace_id IS NOT NULL OR p.user_id = a.user_id)
      WHERE a.id = ANY (v_ids) AND p.workspace_id = r.workspace_id AND p.status = 'failed'
        AND public.post_failed_at(p.last_retry_at, p.scheduled_at, p.created_at) >= d.start_at
        AND public.post_failed_at(p.last_retry_at, p.scheduled_at, p.created_at) < d.end_at),
    'totals', (SELECT jsonb_build_object(
        'likes', jsonb_build_array(sum(likes), count(likes)), 'comments', jsonb_build_array(sum(comments), count(comments)),
        'shares', jsonb_build_array(sum(shares), count(shares)), 'views', jsonb_build_array(sum(views), count(views)),
        'engagement', jsonb_build_array(sum(engagement), count(engagement))) FROM posts)
      || (SELECT jsonb_build_object(
        'followersStart', jsonb_build_array(sum(f_start), count(f_start)), 'followersEnd', jsonb_build_array(sum(f_end), count(f_end)),
        'change', jsonb_build_array(sum(f_end - f_start), count(f_end - f_start))) FROM accounts),
    'rows', CASE r.report_config->>'kind' WHEN 'post' THEN (
        SELECT jsonb_agg(jsonb_build_object('date', to_char(t.published_at AT TIME ZONE v_tz, 'YYYY-MM-DD'), 'platform', t.platform,
          'account', a.name, 'text', t.body, 'likes', t.likes, 'comments', t.comments, 'shares', t.shares, 'views', t.views,
          'engagement', t.engagement) ORDER BY t.engagement DESC NULLS LAST, t.published_at DESC, t.id)
        FROM (SELECT * FROM posts ORDER BY engagement DESC NULLS LAST, published_at DESC, id LIMIT 10) t
        JOIN accounts a ON a.id = t.account_id)
      ELSE (
        SELECT jsonb_agg(jsonb_build_object('platform', t.platform, 'account', t.name, 'followersStart', t.f_start, 'followersEnd', t.f_end,
          'change', t.f_end - t.f_start, 'posts', t.n, 'likes', t.likes, 'comments', t.comments, 'shares', t.shares, 'views', t.views,
          'engagement', t.engagement, 'engagementPerPost', t.per_post) ORDER BY t.engagement DESC NULLS LAST, t.name)
        FROM (SELECT * FROM by_account ORDER BY engagement DESC NULLS LAST, name LIMIT 20) t) END)
  INTO v;
  RETURN v || jsonb_build_object('rows', CASE WHEN jsonb_typeof(v->'rows') = 'array' THEN v->'rows' ELSE '[]'::jsonb END);
END;
$$;

-- Checks a schedule and records who stands behind it.
CREATE OR REPLACE FUNCTION public.check_scheduled_report()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_new_run boolean;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF; -- server
  -- Written by another trigger: a deleted template, or a new time zone. That is not an approval by this person.
  IF pg_trigger_depth() > 1 THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.template_id IS DISTINCT FROM OLD.template_id THEN RETURN NEW; END IF;
  NEW.approved_by := auth.uid();
  NEW.updated_at := now();
  IF TG_OP = 'INSERT' THEN
    NEW.report_config := '{}';
    IF NEW.template_id IS NOT NULL THEN
      SELECT t.settings - 'branding' INTO NEW.report_config FROM report_templates t
      WHERE t.id = NEW.template_id AND t.workspace_id = NEW.workspace_id
        AND public.has_workspace_permission(NEW.workspace_id, auth.uid(), 'analytics');
      IF NOT FOUND THEN RAISE EXCEPTION 'This template is not available'; END IF;
    END IF;
  END IF;
  IF NOT COALESCE(NEW.is_active, false) THEN RETURN NEW; END IF;
  NEW.recipients := COALESCE((SELECT array_agg(DISTINCT lower(btrim(r))) FROM unnest(NEW.recipients) r WHERE btrim(r) <> ''), '{}');
  IF cardinality(NEW.recipients) NOT BETWEEN 1 AND 10 THEN RAISE EXCEPTION 'Add between 1 and 10 recipients'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(NEW.recipients) r WHERE NOT public.is_sendable_email(r)) THEN
    RAISE EXCEPTION 'One of the recipient addresses is not valid';
  END IF;
  v_new_run := TG_OP = 'INSERT';
  IF NOT v_new_run THEN
    v_new_run := NEW.next_run_at IS DISTINCT FROM OLD.next_run_at OR NOT COALESCE(OLD.is_active, false);
  END IF;
  IF NEW.report_config ? 'kind' THEN
    IF public.report_period_unit(NEW.frequency) IS NULL THEN
      RAISE EXCEPTION 'A performance report is sent every week, month, quarter or year';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.scheduled_report_accounts(NEW.workspace_id, NEW.created_by, NEW.approved_by, NEW.report_config)) THEN
      RAISE EXCEPTION 'This report has no account that you and its maker can both see';
    END IF;
    IF TG_OP = 'UPDATE' THEN v_new_run := v_new_run OR NEW.frequency IS DISTINCT FROM OLD.frequency; END IF;
    -- The server picks the day, so the period is always closed.
    IF v_new_run THEN NEW.next_run_at := public.report_next_run(NEW.frequency, public.report_timezone(NEW.workspace_id), now()); END IF;
    RETURN NEW;
  END IF;
  IF NEW.next_run_at IS NULL THEN RAISE EXCEPTION 'Choose when the first report is sent'; END IF;
  IF v_new_run AND NEW.next_run_at <= now() THEN RAISE EXCEPTION 'The next report must be in the future'; END IF;
  RETURN NEW;
END $$;

-- Claims one due schedule. A run that died is free again after 15 minutes, and the
-- dedupe keys stop people who already got the email from getting it again.
CREATE OR REPLACE FUNCTION public.claim_due_report()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r scheduled_reports%ROWTYPE; v_start timestamptz; v_performance jsonb; v_end date; v_tz text; v_next timestamptz;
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
    IF r.report_config ? 'kind' THEN
      v_performance := public.scheduled_report_figures(r.id, r.next_run_at);
      IF v_performance IS NULL THEN
        UPDATE scheduled_reports SET is_active = false WHERE id = r.id;
        CONTINUE;
      END IF;
      v_end := (v_performance->>'end_day')::date;
      IF v_end < r.last_period_end THEN
        -- The time zone changed during a run. Go on with the period of that run, else with the next one.
        v_tz := public.report_timezone(r.workspace_id);
        v_next := (r.last_period_end + 1 + time '08:00') AT TIME ZONE v_tz;
        IF (SELECT d.end_day FROM public.report_closed_period(r.frequency, v_tz, v_next) d) IS DISTINCT FROM r.last_period_end THEN
          v_next := public.report_next_run(r.frequency, v_tz, now());
        END IF;
        UPDATE scheduled_reports SET next_run_at = v_next, run_claimed_at = NULL WHERE id = r.id;
        CONTINUE;
      END IF;
      UPDATE scheduled_reports SET run_claimed_at = now(), last_period_end = v_end WHERE id = r.id;
      RETURN jsonb_build_object('id', r.id, 'workspace_id', r.workspace_id, 'name', r.name, 'frequency', r.frequency,
        'recipients', r.recipients, 'run_at', r.next_run_at, 'performance', v_performance);
    END IF;
    UPDATE scheduled_reports SET run_claimed_at = now() WHERE id = r.id;
    v_start := r.next_run_at - public.report_frequency_step(r.frequency);
    RETURN jsonb_build_object('id', r.id, 'workspace_id', r.workspace_id, 'name', r.name, 'frequency', r.frequency,
      'recipients', r.recipients, 'run_at', r.next_run_at, 'period_start', v_start, 'period_end', r.next_run_at,
      'figures', public.workspace_report_figures(r.workspace_id, v_start, r.next_run_at));
  END LOOP;
END $$;

-- Only an address in the saved schedule can be claimed, once per run. The rights are checked again for every email.
CREATE OR REPLACE FUNCTION public.claim_report_email(p_report_id uuid, p_run_at timestamptz, p_recipient text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r scheduled_reports%ROWTYPE;
BEGIN
  SELECT * INTO r FROM scheduled_reports WHERE id = p_report_id AND is_active AND next_run_at = p_run_at;
  IF NOT FOUND OR (p_recipient = ANY (r.recipients)) IS NOT TRUE THEN RETURN jsonb_build_object('state', 'invalid'); END IF;
  IF r.report_config ? 'kind' AND NOT EXISTS (
    SELECT 1 FROM public.scheduled_report_accounts(r.workspace_id, r.created_by, r.approved_by, r.report_config)) THEN
    RETURN jsonb_build_object('state', 'invalid');
  END IF;
  -- Performance: once per address and period, whatever happens to the time of the run.
  RETURN public.claim_email_send(r.workspace_id, 'scheduled_report',
    'report:' || r.id || ':' || CASE WHEN r.report_config ? 'kind' THEN 'period:' || r.last_period_end ELSE extract(epoch FROM p_run_at)::text END || ':' || lower(btrim(p_recipient)),
    p_recipient, r.approved_by, NULL, r.id);
END $$;

-- Moves the schedule to its next future run.
CREATE OR REPLACE FUNCTION public.finish_report_run(p_report_id uuid, p_run_at timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r scheduled_reports%ROWTYPE; v_step interval; v_next timestamptz := p_run_at; n integer := 0;
BEGIN
  SELECT * INTO r FROM scheduled_reports WHERE id = p_report_id AND next_run_at = p_run_at FOR UPDATE;
  v_step := public.report_frequency_step(r.frequency);
  IF v_step IS NULL THEN RETURN; END IF;
  IF r.report_config ? 'kind' THEN
    v_next := public.report_next_run(r.frequency, public.report_timezone(r.workspace_id), greatest(now(), p_run_at));
    UPDATE scheduled_reports SET next_run_at = v_next, run_claimed_at = NULL, last_sent_at = greatest(last_sent_at,
      (SELECT max(e.finished_at) FROM email_sends e WHERE e.report_id = r.id AND e.status = 'sent'
        AND e.dedupe_key LIKE 'report:' || r.id || ':period:' || r.last_period_end || ':%'))
    WHERE id = r.id;
    RETURN;
  ELSE
    WHILE v_next <= now() LOOP n := n + 1; v_next := p_run_at + n * v_step; END LOOP;
  END IF;
  UPDATE scheduled_reports SET next_run_at = v_next, run_claimed_at = NULL,
    last_sent_at = CASE WHEN EXISTS (SELECT 1 FROM email_sends WHERE report_id = p_report_id AND status = 'sent'
      AND dedupe_key LIKE 'report:' || p_report_id || ':' || extract(epoch FROM p_run_at) || ':%') THEN now() ELSE last_sent_at END
  WHERE id = p_report_id;
END $$;

-- ============================================================
-- WHO MAY CALL WHAT
-- ============================================================
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'report_settings_valid(jsonb)', 'check_report_template()', 'report_valid_timezone(text)', 'report_timezone(uuid)', 'move_report_runs()', 'report_period_unit(text)',
    'report_closed_period(text, text, timestamptz)', 'report_next_run(text, text, timestamptz)',
    'scheduled_report_accounts(uuid, uuid, uuid, jsonb)', 'scheduled_report_figures(uuid, timestamptz)',
    'workspace_report_figures(uuid, timestamptz, timestamptz)', 'check_scheduled_report()', 'claim_due_report()', 'claim_report_email(uuid, timestamptz, text)',
    'finish_report_run(uuid, timestamptz)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;
