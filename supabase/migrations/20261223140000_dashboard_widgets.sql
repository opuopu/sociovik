/*
  # Dashboard widgets (ADR-020)

  - dashboard_layouts: one row per user. Order and visibility of the dashboard widgets, and whether the
    "Explore SocioVik" checklist was dismissed. A user reads and writes only their own row.
  - dashboard_summary: queued, delivered (30 days), unscheduled drafts and errors (30 days).
  - dashboard_trends: delivered and failed per day for the period and the one before it, for one network or all.
  - dashboard_publishing_table: planned, errors and "planned until" per account or per client (a member with the role client and the accounts assigned to them), in pages.
  - dashboard_onboarding: which steps of the checklist are done.

  Post figures need the analytics option and use the same account rule as dashboard_figures (ADR-007, ADR-009).
  Everything is counted in the database. Additive; no existing row is changed. Not applied by this task.
*/
SET LOCAL lock_timeout = '5s';

-- ============================================================
-- LAYOUT (one row per user)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.dashboard_layouts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  widgets jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(widgets) = 'array' AND jsonb_array_length(widgets) <= 30),
  onboarding_dismissed boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.dashboard_layouts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS dashboard_layouts_select ON public.dashboard_layouts;
CREATE POLICY dashboard_layouts_select ON public.dashboard_layouts FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS dashboard_layouts_insert ON public.dashboard_layouts;
CREATE POLICY dashboard_layouts_insert ON public.dashboard_layouts FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS dashboard_layouts_update ON public.dashboard_layouts;
CREATE POLICY dashboard_layouts_update ON public.dashboard_layouts FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

REVOKE ALL ON public.dashboard_layouts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.dashboard_layouts TO authenticated;
GRANT ALL ON public.dashboard_layouts TO service_role;

-- ============================================================
-- SUMMARY
-- ============================================================
CREATE OR REPLACE FUNCTION public.dashboard_summary(p_workspace_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_since timestamptz := now() - interval '30 days';
BEGIN
  IF v_uid IS NULL OR public.workspace_role(p_workspace_id, v_uid) IS NULL THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF NOT public.has_workspace_permission(p_workspace_id, v_uid, 'analytics') THEN
    RETURN jsonb_build_object('analytics', false);
  END IF;

  RETURN (
    WITH posts AS MATERIALIZED (
      SELECT p.status, p.user_id, p.scheduled_at,
        CASE p.status WHEN 'published' THEN coalesce(p.published_at, p.created_at)
          WHEN 'failed' THEN public.post_failed_at(p.last_retry_at, p.scheduled_at, p.created_at) END AS event_at
      FROM publishing_posts p
      WHERE p.workspace_id = p_workspace_id
        AND p.id IN (SELECT v.post_id FROM public.workspace_visible_posts(p_workspace_id, v_uid) v)
    )
    SELECT jsonb_build_object(
      'analytics', true,
      'queued', count(*) FILTER (WHERE x.status IN ('scheduled', 'queued')),
      'delivered', count(*) FILTER (WHERE x.status = 'published' AND x.event_at >= v_since),
      -- a draft without a date; teammates' drafts stay private
      'drafts', count(*) FILTER (WHERE x.status = 'draft' AND x.scheduled_at IS NULL AND x.user_id = v_uid),
      'errors', count(*) FILTER (WHERE x.status = 'failed' AND x.event_at >= v_since))
    FROM posts x
  );
END;
$$;

-- ============================================================
-- TRENDS
-- ============================================================
CREATE OR REPLACE FUNCTION public.dashboard_trends(p_workspace_id uuid, p_days int, p_timezone text, p_network text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date;
  v_first date;
  v_prev_first date;
  v_start timestamptz;
  v_prev_start timestamptz;
  v_end timestamptz;
BEGIN
  IF v_uid IS NULL OR public.workspace_role(p_workspace_id, v_uid) IS NULL THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF p_days IS NULL OR p_days NOT IN (7, 30, 90) THEN
    RAISE EXCEPTION 'Choose 7, 30 or 90 days';
  END IF;
  IF p_timezone IS NULL OR length(p_timezone) > 64
     OR p_timezone !~ '^(UTC|GMT|[A-Za-z_]+(/[A-Za-z0-9_+-]+){1,2})$' THEN
    RAISE EXCEPTION 'Unknown time zone';
  END IF;
  IF p_network IS NOT NULL AND p_network !~ '^[a-z_]{2,30}$' THEN
    RAISE EXCEPTION 'Unknown network';
  END IF;
  IF NOT public.has_workspace_permission(p_workspace_id, v_uid, 'analytics') THEN
    RETURN jsonb_build_object('analytics', false);
  END IF;
  BEGIN
    v_today := (now() AT TIME ZONE p_timezone)::date;
  EXCEPTION WHEN invalid_parameter_value THEN
    RAISE EXCEPTION 'Unknown time zone';
  END;
  v_first := v_today - (p_days - 1);
  v_prev_first := v_first - p_days;
  v_start := v_first::timestamp AT TIME ZONE p_timezone;
  v_prev_start := v_prev_first::timestamp AT TIME ZONE p_timezone;
  v_end := (v_today + 1)::timestamp AT TIME ZONE p_timezone;

  RETURN (
    WITH sent AS MATERIALIZED (
      SELECT p.platform, p.status = 'published' AS ok,
        (CASE p.status WHEN 'published' THEN coalesce(p.published_at, p.created_at)
          ELSE public.post_failed_at(p.last_retry_at, p.scheduled_at, p.created_at) END) AS event_at
      FROM publishing_posts p
      WHERE p.workspace_id = p_workspace_id AND p.status IN ('published', 'failed')
        AND p.id IN (SELECT v.post_id FROM public.workspace_visible_posts(p_workspace_id, v_uid) v)
    ), win AS MATERIALIZED (
      SELECT s.platform, s.ok, (s.event_at AT TIME ZONE p_timezone)::date AS day
      FROM sent s WHERE s.event_at >= v_prev_start AND s.event_at < v_end
    ), picked AS MATERIALIZED (
      SELECT w.ok, w.day FROM win w WHERE p_network IS NULL OR w.platform = p_network
    ), cur AS (
      SELECT d.day, count(*) FILTER (WHERE x.ok) AS delivered, count(*) FILTER (WHERE NOT x.ok) AS failed
      FROM (SELECT v_first + n AS day FROM generate_series(0, p_days - 1) n) d LEFT JOIN picked x ON x.day = d.day GROUP BY d.day
    ), prev AS (
      SELECT d.day, count(*) FILTER (WHERE x.ok) AS delivered, count(*) FILTER (WHERE NOT x.ok) AS failed
      FROM (SELECT v_prev_first + n AS day FROM generate_series(0, p_days - 1) n) d LEFT JOIN picked x ON x.day = d.day GROUP BY d.day
    )
    SELECT jsonb_build_object(
      'analytics', true,
      'days', p_days,
      'network', p_network,
      'networks', coalesce((SELECT jsonb_agg(t.platform ORDER BY t.platform) FROM (SELECT DISTINCT w.platform FROM win w WHERE w.platform IS NOT NULL) t), '[]'::jsonb),
      'current', (SELECT jsonb_agg(jsonb_build_object('day', c.day, 'delivered', c.delivered, 'failed', c.failed) ORDER BY c.day) FROM cur c),
      'previous', (SELECT jsonb_agg(jsonb_build_object('day', c.day, 'delivered', c.delivered, 'failed', c.failed) ORDER BY c.day) FROM prev c),
      'current_total', (SELECT coalesce(sum(c.delivered + c.failed), 0) FROM cur c),
      'previous_total', (SELECT coalesce(sum(c.delivered + c.failed), 0) FROM prev c))
  );
END;
$$;

-- ============================================================
-- PUBLISHING BY ACCOUNT OR BY GROUP
-- ============================================================
CREATE OR REPLACE FUNCTION public.dashboard_publishing_table(p_workspace_id uuid, p_kind text, p_limit int, p_offset int)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_limit int := greatest(1, least(coalesce(p_limit, 10), 50));
  v_offset int := greatest(0, coalesce(p_offset, 0));
  v_since timestamptz := now() - interval '30 days';
BEGIN
  IF v_uid IS NULL OR public.workspace_role(p_workspace_id, v_uid) IS NULL THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('account', 'client') THEN
    RAISE EXCEPTION 'Choose account or client';
  END IF;
  IF NOT public.has_workspace_permission(p_workspace_id, v_uid, 'analytics') THEN
    RETURN jsonb_build_object('analytics', false);
  END IF;

  RETURN (
    WITH posts AS MATERIALIZED (
      SELECT p.social_account_id AS account_id, p.status, p.scheduled_at,
        public.post_failed_at(p.last_retry_at, p.scheduled_at, p.created_at) AS failed_at
      FROM publishing_posts p
      WHERE p.workspace_id = p_workspace_id AND p.status IN ('scheduled', 'queued', 'failed')
        AND p.social_account_id IS NOT NULL
        AND p.id IN (SELECT v.post_id FROM public.workspace_visible_posts(p_workspace_id, v_uid) v)
    ), per_account AS MATERIALIZED (
      SELECT x.account_id,
        count(*) FILTER (WHERE x.status IN ('scheduled', 'queued')) AS planned,
        count(*) FILTER (WHERE x.status = 'failed' AND x.failed_at >= v_since) AS errors,
        max(x.scheduled_at) FILTER (WHERE x.status IN ('scheduled', 'queued')) AS planned_until
      FROM posts x GROUP BY x.account_id
    ), items AS MATERIALIZED (
      SELECT a.id, coalesce(nullif(a.account_display_name, ''), a.account_username, a.platform) AS name, a.platform,
        coalesce(c.planned, 0) AS planned, coalesce(c.errors, 0) AS errors, NULL::bigint AS idle, c.planned_until
      FROM social_accounts a
      LEFT JOIN per_account c ON c.account_id = a.id
      WHERE p_kind = 'account' AND a.id IN (SELECT v.account_id FROM public.visible_accounts(p_workspace_id, v_uid) v)
      UNION ALL
      -- a client is a member with the role client; only accounts the caller may see are counted
      SELECT m.user_id, coalesce(nullif(u.full_name, ''), u.email), NULL::text,
        coalesce(sum(c.planned), 0)::bigint, coalesce(sum(c.errors), 0)::bigint,
        count(a.id) FILTER (WHERE coalesce(c.planned, 0) = 0), max(c.planned_until)
      FROM workspace_members m
      JOIN users_profile u ON u.id = m.user_id
      LEFT JOIN member_account_access x ON x.workspace_id = m.workspace_id AND x.user_id = m.user_id
      LEFT JOIN social_accounts a ON a.id = x.account_id
        AND a.id IN (SELECT v.account_id FROM public.visible_accounts(p_workspace_id, v_uid) v)
      LEFT JOIN per_account c ON c.account_id = a.id
      WHERE p_kind = 'client' AND m.workspace_id = p_workspace_id AND m.role = 'client' AND m.status = 'active'
        AND public.workspace_role(p_workspace_id, v_uid) <> 'client'
      GROUP BY m.user_id, u.full_name, u.email
    )
    SELECT jsonb_build_object(
      'analytics', true,
      'total', (SELECT count(*) FROM items),
      'rows', coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY lower(t.name), t.id) FROM (
        SELECT * FROM items i ORDER BY lower(i.name), i.id LIMIT v_limit OFFSET v_offset) t), '[]'::jsonb))
  );
END;
$$;

-- ============================================================
-- CHECKLIST
-- ============================================================
CREATE OR REPLACE FUNCTION public.dashboard_onboarding(p_workspace_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR public.workspace_role(p_workspace_id, v_uid) IS NULL THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN jsonb_build_object(
    'account', EXISTS (SELECT 1 FROM public.visible_accounts(p_workspace_id, v_uid)),
    'post', EXISTS (SELECT 1 FROM publishing_posts p WHERE p.workspace_id = p_workspace_id AND p.user_id = v_uid),
    'scheduled', EXISTS (SELECT 1 FROM publishing_posts p WHERE p.workspace_id = p_workspace_id AND p.user_id = v_uid
      AND p.status IN ('scheduled', 'queued', 'publishing', 'published')),
    'group', EXISTS (SELECT 1 FROM account_groups g WHERE g.id IN (SELECT r.group_id FROM public.reachable_groups(p_workspace_id, v_uid) r)),
    'queue', EXISTS (SELECT 1 FROM queue_templates t WHERE t.workspace_id = p_workspace_id),
    'team', (SELECT count(*) FROM workspace_members m WHERE m.workspace_id = p_workspace_id AND m.status = 'active') > 1,
    'inbox', EXISTS (SELECT 1 FROM inbox_account_state s WHERE s.is_enabled
      AND s.account_id IN (SELECT v.account_id FROM public.visible_accounts(p_workspace_id, v_uid) v)));
END;
$$;

-- ============================================================
-- PRIVILEGES
-- ============================================================
REVOKE ALL ON FUNCTION public.dashboard_summary(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.dashboard_trends(uuid, int, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.dashboard_publishing_table(uuid, text, int, int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.dashboard_onboarding(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dashboard_summary(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.dashboard_trends(uuid, int, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.dashboard_publishing_table(uuid, text, int, int) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.dashboard_onboarding(uuid) TO authenticated, service_role;
