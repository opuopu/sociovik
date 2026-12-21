/*
  # Dashboard figures and analytics with shared accounts

  - workspace_visible_posts (server only): the posts of a workspace that one member may see figures of. It uses the
    account rule of ADR-007 (visible_accounts) and the author rule of report_posts.
  - dashboard_figures: everything the dashboard shows, in one call. Days are counted in the caller's time zone.
  - analytics_posts, analytics_accounts: the rows behind the analytics pages, in pages of at most 1000.
  - can_read_post_metrics: counts of a workspace post need the analytics option and an account the reader may use.
    Before, every active member could read the counts of every post of the workspace.

  The analytics option is required for every figure of posts. Without it dashboard_figures returns only what the
  member can already see elsewhere: accounts to reconnect and posts waiting for approval.

  Idempotent. No existing row is changed.
*/
SET LOCAL lock_timeout = '5s';

-- ============================================================
-- RULES (server only)
-- ============================================================
-- A shared account counts every author, a private one only its owner. A post whose account was removed is shown
-- to its author only: nobody can tell any more whether that account was private.
CREATE OR REPLACE FUNCTION public.workspace_visible_posts(p_workspace_id uuid, p_user_id uuid)
RETURNS TABLE (post_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT p.id
  FROM publishing_posts p
  LEFT JOIN social_accounts a ON a.id = p.social_account_id
  WHERE p.workspace_id = p_workspace_id
    AND public.workspace_role(p_workspace_id, p_user_id) IS NOT NULL
    AND CASE WHEN a.id IS NULL THEN p.user_id = p_user_id
        ELSE (a.workspace_id IS NOT NULL OR p.user_id = a.user_id)
          AND a.id IN (SELECT v.account_id FROM public.visible_accounts(p_workspace_id, p_user_id) v) END;
$$;

-- When a post failed: the last try, else the time it was due.
CREATE OR REPLACE FUNCTION public.post_failed_at(p_last_try timestamptz, p_scheduled_at timestamptz, p_created_at timestamptz)
RETURNS timestamptz LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT coalesce(p_last_try, p_scheduled_at, p_created_at);
$$;

-- ============================================================
-- DASHBOARD
-- ============================================================
CREATE OR REPLACE FUNCTION public.dashboard_figures(p_workspace_id uuid, p_days int, p_timezone text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_analytics boolean;
  v_today date;
  v_first date;
  v_start timestamptz;
  v_end timestamptz;
  v_due timestamptz;
  v_out jsonb;
BEGIN
  IF v_uid IS NULL OR public.workspace_role(p_workspace_id, v_uid) IS NULL THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF p_days IS NULL OR p_days NOT IN (7, 30, 90) THEN
    RAISE EXCEPTION 'Choose 7, 30 or 90 days';
  END IF;
  -- Names only (Asia/Dhaka, UTC). The database also accepts free text such as "ABC+99", so the shape is checked first.
  IF p_timezone IS NULL OR length(p_timezone) > 64
     OR p_timezone !~ '^(UTC|GMT|[A-Za-z_]+(/[A-Za-z0-9_+-]+){1,2})$' THEN
    RAISE EXCEPTION 'Unknown time zone';
  END IF;
  BEGIN
    v_today := (now() AT TIME ZONE p_timezone)::date;
  EXCEPTION WHEN invalid_parameter_value THEN
    RAISE EXCEPTION 'Unknown time zone';
  END;
  v_first := v_today - (p_days - 1);
  v_start := v_first::timestamp AT TIME ZONE p_timezone;
  v_end := (v_today + 1)::timestamp AT TIME ZONE p_timezone;
  v_due := (v_today + p_days)::timestamp AT TIME ZONE p_timezone;
  v_analytics := public.has_workspace_permission(p_workspace_id, v_uid, 'analytics');

  WITH broken AS MATERIALIZED (
    SELECT a.id, a.platform, coalesce(nullif(a.account_display_name, ''), a.account_username) AS name
    FROM social_accounts a
    WHERE a.id IN (SELECT v.account_id FROM public.visible_accounts(p_workspace_id, v_uid) v)
      AND a.connection_status IN ('expired', 'error')
  )
  SELECT jsonb_build_object(
    'analytics', v_analytics,
    'days', p_days,
    'waiting', (SELECT count(*) FROM publishing_posts p
      WHERE p.workspace_id = p_workspace_id AND p.status = 'draft' AND p.approval_status = 'pending'
        AND (p.user_id = v_uid OR public.can_review_post(v_uid, p.workspace_id, p.user_id, p.social_account_id))),
    'reconnect_total', (SELECT count(*) FROM broken),
    'reconnect', coalesce((SELECT jsonb_agg(jsonb_build_object('id', b.id, 'platform', b.platform, 'name', b.name) ORDER BY lower(b.name), b.id)
      FROM (SELECT * FROM broken ORDER BY lower(name), id LIMIT 10) b), '[]'::jsonb))
  INTO v_out;

  IF NOT v_analytics THEN
    RETURN v_out;
  END IF;

  RETURN v_out || (
    WITH posts AS MATERIALIZED (
      SELECT p.social_account_id AS account_id, p.status,
        CASE p.status WHEN 'published' THEN coalesce(p.published_at, p.created_at)
          WHEN 'failed' THEN public.post_failed_at(p.last_retry_at, p.scheduled_at, p.created_at)
          ELSE coalesce(p.scheduled_at, p.created_at) END AS event_at
      FROM publishing_posts p
      WHERE p.workspace_id = p_workspace_id AND p.status IN ('published', 'failed', 'scheduled', 'queued')
        AND p.id IN (SELECT v.post_id FROM public.workspace_visible_posts(p_workspace_id, v_uid) v)
    ), sent AS MATERIALIZED (
      SELECT x.account_id, x.status = 'published' AS ok, (x.event_at AT TIME ZONE p_timezone)::date AS day
      FROM posts x WHERE x.status IN ('published', 'failed') AND x.event_at >= v_start AND x.event_at < v_end
    ), per_day AS (
      SELECT s.day, count(*) FILTER (WHERE s.ok) AS delivered, count(*) FILTER (WHERE NOT s.ok) AS failed FROM sent s GROUP BY s.day
    ), per_account AS MATERIALIZED (
      SELECT s.account_id, count(*) FILTER (WHERE s.ok) AS delivered, count(*) FILTER (WHERE NOT s.ok) AS failed
      FROM sent s WHERE s.account_id IS NOT NULL GROUP BY s.account_id
    ), per_group AS MATERIALIZED (  -- an account in two groups counts in both
      SELECT g.id, g.name, g.color, sum(c.delivered)::bigint AS delivered, sum(c.failed)::bigint AS failed
      FROM account_groups g
      JOIN account_group_members gm ON gm.group_id = g.id
      JOIN per_account c ON c.account_id = gm.account_id
      WHERE g.id IN (SELECT r.group_id FROM public.reachable_groups(p_workspace_id, v_uid) r)
      GROUP BY g.id
    )
    SELECT jsonb_build_object(
      'delivered', (SELECT count(*) FROM sent s WHERE s.ok),
      'failed', (SELECT count(*) FROM sent s WHERE NOT s.ok),
      -- Late ones are included: they are still waiting to go out.
      'scheduled', (SELECT count(*) FROM posts x WHERE x.status IN ('scheduled', 'queued') AND x.event_at < v_due),
      'by_day', (SELECT jsonb_agg(jsonb_build_object('day', d.day, 'delivered', coalesce(c.delivered, 0), 'failed', coalesce(c.failed, 0)) ORDER BY d.day)
        FROM (SELECT v_first + n AS day FROM generate_series(0, p_days - 1) n) d LEFT JOIN per_day c ON c.day = d.day),
      'account_total', (SELECT count(*) FROM per_account),
      'by_account', coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.delivered DESC, t.failed DESC, lower(t.name), t.id) FROM (
        SELECT a.id, a.platform, coalesce(nullif(a.account_display_name, ''), a.account_username) AS name, c.delivered, c.failed
        FROM per_account c JOIN social_accounts a ON a.id = c.account_id
        ORDER BY c.delivered DESC, c.failed DESC, lower(coalesce(nullif(a.account_display_name, ''), a.account_username)), a.id LIMIT 10) t), '[]'::jsonb),
      'group_total', (SELECT count(*) FROM per_group),
      'by_group', coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.delivered DESC, t.failed DESC, lower(t.name), t.id) FROM (
        SELECT * FROM per_group g ORDER BY g.delivered DESC, g.failed DESC, lower(g.name), g.id LIMIT 10) t), '[]'::jsonb))
  );
END;
$$;

-- ============================================================
-- ANALYTICS
-- ============================================================
-- Newest first. Unfinished drafts of teammates are left out.
CREATE OR REPLACE FUNCTION public.analytics_posts(p_workspace_id uuid, p_limit int, p_offset int)
RETURNS TABLE (id uuid, social_account_id uuid, platform text, content text, title text, content_type text, hashtags text[],
  status text, scheduled_at timestamptz, published_at timestamptz, failed_at timestamptz, created_at timestamptz,
  external_permalink text, likes bigint, comments bigint, shares bigint, views bigint, synced_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF NOT public.has_workspace_permission(p_workspace_id, auth.uid(), 'analytics') THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  RETURN QUERY
  SELECT p.id, p.social_account_id, p.platform, p.content, p.title, p.content_type, p.hashtags,
    p.status, p.scheduled_at, p.published_at,
    CASE WHEN p.status = 'failed' THEN public.post_failed_at(p.last_retry_at, p.scheduled_at, p.created_at) END,
    p.created_at, p.external_permalink, pm.likes, pm.comments, pm.shares, pm.views, pm.synced_at
  FROM publishing_posts p
  LEFT JOIN post_metrics pm ON pm.post_id = p.id
  WHERE p.workspace_id = p_workspace_id
    AND p.id IN (SELECT v.post_id FROM public.workspace_visible_posts(p_workspace_id, auth.uid()) v)
    AND (p.user_id = auth.uid() OR coalesce(p.status, 'draft') <> 'draft')
  ORDER BY p.created_at DESC NULLS LAST, p.id
  LIMIT greatest(1, least(coalesce(p_limit, 1000), 1000)) OFFSET greatest(0, coalesce(p_offset, 0));
END;
$$;

-- Followers of the last sync. Before the first sync the count saved while connecting, except 0: connecting saves 0
-- when the network gave no count.
CREATE OR REPLACE FUNCTION public.analytics_accounts(p_workspace_id uuid, p_limit int, p_offset int)
RETURNS TABLE (id uuid, platform text, account_display_name text, account_username text, followers_count bigint,
  connection_status text, is_active boolean, last_synced_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF NOT public.has_workspace_permission(p_workspace_id, auth.uid(), 'analytics') THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  RETURN QUERY
  SELECT a.id, a.platform, a.account_display_name, a.account_username,
    CASE WHEN am.synced_at IS NOT NULL THEN am.followers ELSE nullif(a.followers_count, 0)::bigint END,
    a.connection_status, a.is_active, coalesce(am.synced_at, a.last_synced_at)
  FROM social_accounts a
  LEFT JOIN account_metrics am ON am.account_id = a.id
  WHERE a.id IN (SELECT v.account_id FROM public.visible_accounts(p_workspace_id, auth.uid()) v)
  ORDER BY a.id
  LIMIT greatest(1, least(coalesce(p_limit, 1000), 1000)) OFFSET greatest(0, coalesce(p_offset, 0));
END;
$$;

-- Direct reads of post_metrics and post_metrics_daily. A post without a workspace belongs to its author.
CREATE OR REPLACE FUNCTION public.can_read_post_metrics(p_post_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM publishing_posts p
    LEFT JOIN social_accounts a ON a.id = p.social_account_id
    WHERE p.id = p_post_id AND CASE
      WHEN p.workspace_id IS NULL THEN p.user_id = auth.uid()
      WHEN NOT public.has_workspace_permission(p.workspace_id, auth.uid(), 'analytics') THEN false
      WHEN a.id IS NULL THEN p.user_id = auth.uid()
      ELSE (a.workspace_id = p.workspace_id OR (a.workspace_id IS NULL AND p.user_id = a.user_id))
        AND public.can_use_account(auth.uid(), a.id, 'view')
    END
  );
$$;

-- ============================================================
-- PRIVILEGES
-- ============================================================
REVOKE ALL ON FUNCTION public.workspace_visible_posts(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.post_failed_at(timestamptz, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dashboard_figures(uuid, int, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.analytics_posts(uuid, int, int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.analytics_accounts(uuid, int, int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_read_post_metrics(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_visible_posts(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.post_failed_at(timestamptz, timestamptz, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.dashboard_figures(uuid, int, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.analytics_posts(uuid, int, int) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.analytics_accounts(uuid, int, int) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_read_post_metrics(uuid) TO authenticated, service_role;
