/*
  # Extra network figures (ADR-033)

  Reach, impressions, page views, page likes and video plays per day; audience countries and cities;
  most active fans; reach per post; and the reason a figure is missing.

  - account_insights_daily, account_audience, account_fans, post_insights, account_insight_gaps:
    written by sync-metrics (service role) only. Not readable by users directly.
  - account_metrics.insights_synced_at: when the extra figures were last read (they are read every 6 h).
  - network_insights(workspace, account, start, end): the one way the page reads them. Same rights
    as network_follower_series (analytics option and account access, ADR-007).

  Additive and idempotent. One new nullable column; no existing data changes.
*/
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.account_metrics ADD COLUMN IF NOT EXISTS insights_synced_at timestamptz;

CREATE TABLE IF NOT EXISTS public.account_insights_daily (
  account_id uuid NOT NULL REFERENCES public.social_accounts(id) ON DELETE CASCADE,
  day date NOT NULL,
  reach bigint CHECK (reach >= 0),
  impressions bigint CHECK (impressions >= 0),
  page_views bigint CHECK (page_views >= 0),
  video_plays bigint CHECK (video_plays >= 0),
  page_likes bigint CHECK (page_likes >= 0),   -- lifetime count on that day
  PRIMARY KEY (account_id, day)
);

CREATE TABLE IF NOT EXISTS public.account_audience (
  account_id uuid NOT NULL REFERENCES public.social_accounts(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('country', 'city')),
  name text NOT NULL CHECK (char_length(name) <= 80),
  value bigint NOT NULL CHECK (value >= 0),
  unit text NOT NULL DEFAULT 'followers' CHECK (unit IN ('followers', 'views')),
  synced_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, kind, name)
);

CREATE TABLE IF NOT EXISTS public.account_fans (
  account_id uuid NOT NULL REFERENCES public.social_accounts(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('liker', 'commenter', 'sharer')),
  fan_key text NOT NULL CHECK (char_length(fan_key) <= 100),
  fan_name text NOT NULL CHECK (char_length(fan_name) <= 80),
  interactions integer NOT NULL CHECK (interactions > 0),
  synced_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, role, fan_key)
);

CREATE TABLE IF NOT EXISTS public.post_insights (
  post_id uuid PRIMARY KEY REFERENCES public.publishing_posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform text NOT NULL,
  reach bigint CHECK (reach >= 0),
  video_plays bigint CHECK (video_plays >= 0),
  synced_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.account_insight_gaps (
  account_id uuid NOT NULL REFERENCES public.social_accounts(id) ON DELETE CASCADE,
  metric text NOT NULL CHECK (char_length(metric) <= 40),
  reason text NOT NULL CHECK (reason IN ('permission', 'scope', 'not_offered', 'unavailable', 'too_small')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, metric)
);

ALTER TABLE public.account_insights_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_audience ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_fans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_insights ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_insight_gaps ENABLE ROW LEVEL SECURITY;

-- No policy and no grant for users: the figures leave only through network_insights.
REVOKE ALL ON public.account_insights_daily, public.account_audience, public.account_fans, public.post_insights, public.account_insight_gaps
  FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.account_insights_daily, public.account_audience, public.account_fans, public.post_insights, public.account_insight_gaps
  TO service_role;

-- One call for the whole page. Fans are names of people who interacted with the account's posts;
-- they are returned only to callers who may analyse this account.
CREATE OR REPLACE FUNCTION public.network_insights(p_workspace_id uuid, p_account_id uuid, p_start date, p_end date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_workspace_permission(p_workspace_id, auth.uid(), 'analytics')
     OR NOT EXISTS (SELECT 1 FROM public.visible_accounts(p_workspace_id, auth.uid()) v WHERE v.account_id = p_account_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN jsonb_build_object(
    'daily', coalesce((SELECT jsonb_agg(to_jsonb(d) ORDER BY d.day) FROM (
      SELECT day, reach, impressions, page_views, video_plays, page_likes FROM account_insights_daily
      WHERE account_id = p_account_id AND day BETWEEN p_start AND p_end ORDER BY day LIMIT 1000) d), '[]'::jsonb),
    'audience', coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.kind, a.value DESC, a.name) FROM (
      SELECT kind, name, value, unit FROM account_audience WHERE account_id = p_account_id LIMIT 60) a), '[]'::jsonb),
    'fans', coalesce((SELECT jsonb_agg(to_jsonb(f) ORDER BY f.role, f.interactions DESC, f.name) FROM (
      SELECT role, fan_name AS name, interactions FROM account_fans WHERE account_id = p_account_id LIMIT 60) f), '[]'::jsonb),
    'post_reach', coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM (
      SELECT i.post_id, i.reach, i.video_plays FROM post_insights i
      JOIN publishing_posts pp ON pp.id = i.post_id
      WHERE pp.social_account_id = p_account_id LIMIT 1000) p), '[]'::jsonb),
    'gaps', coalesce((SELECT jsonb_object_agg(metric, reason) FROM account_insight_gaps WHERE account_id = p_account_id), '{}'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.network_insights(uuid, uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.network_insights(uuid, uuid, date, date) TO authenticated, service_role;
