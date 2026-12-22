/*
  # Per-network analytics (ADR-024)

  - network_analytics_prefs: the sections a user hid on a network's analytics page (one row per user and network).
  - network_follower_series: the daily follower counts of one account the caller may analyse.
  - network_report_target: service_role only; lets send-email check that a user may analyse an account.

  Additive. No existing table or function changes.
*/
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.network_analytics_prefs (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  network text NOT NULL CHECK (network IN ('facebook', 'instagram', 'youtube')),
  hidden_sections text[] NOT NULL DEFAULT '{}' CHECK (cardinality(hidden_sections) <= 30),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, network)
);

ALTER TABLE public.network_analytics_prefs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.network_analytics_prefs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.network_analytics_prefs TO authenticated;
GRANT ALL ON public.network_analytics_prefs TO service_role;

DROP POLICY IF EXISTS network_analytics_prefs_own ON public.network_analytics_prefs;
CREATE POLICY network_analytics_prefs_own ON public.network_analytics_prefs FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- Daily follower counts (one per UTC day, the last sync of the day).
CREATE OR REPLACE FUNCTION public.network_follower_series(p_workspace_id uuid, p_account_id uuid, p_start date, p_end date)
RETURNS TABLE (day date, followers bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_workspace_permission(p_workspace_id, auth.uid(), 'analytics')
     OR NOT EXISTS (SELECT 1 FROM public.visible_accounts(p_workspace_id, auth.uid()) v WHERE v.account_id = p_account_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN QUERY
  SELECT d.day, d.followers FROM account_metrics_daily d
  WHERE d.account_id = p_account_id AND d.day BETWEEN p_start AND p_end
  ORDER BY d.day
  LIMIT 1000;
END;
$$;

-- Used by the send-email function (service role) before it emails a link to a report.
CREATE OR REPLACE FUNCTION public.network_report_target(p_user_id uuid, p_account_id uuid)
RETURNS TABLE (platform text, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT a.platform, coalesce(nullif(a.account_display_name, ''), a.account_username, a.platform)
  FROM social_accounts a
  WHERE a.id = p_account_id AND a.workspace_id IS NOT NULL
    AND public.has_workspace_permission(a.workspace_id, p_user_id, 'analytics')
    AND EXISTS (SELECT 1 FROM public.visible_accounts(a.workspace_id, p_user_id) v WHERE v.account_id = a.id);
$$;

REVOKE ALL ON FUNCTION public.network_follower_series(uuid, uuid, date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.network_report_target(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.network_follower_series(uuid, uuid, date, date) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.network_report_target(uuid, uuid) TO service_role;
