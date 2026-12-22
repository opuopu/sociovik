SET LOCAL lock_timeout = '5s';
/*
  Feature requests (ADR-030, task T-453). Additive.
  - feature_requests: one row per request from a signed-in user. No direct table rights.
  - submit_feature_request: any signed-in user, at most 10 a day.
  - list_feature_requests / set_feature_request_status: platform admins only (is_admin()).
*/
CREATE TABLE IF NOT EXISTS public.feature_requests (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workspace_id uuid REFERENCES public.workspaces(id) ON DELETE SET NULL,
  title        text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 120),
  details      text NOT NULL DEFAULT '' CHECK (char_length(details) <= 2000),
  area         text NOT NULL DEFAULT 'other'
               CHECK (area IN ('accounts','compose','calendar','queue','analytics','inbox','team','billing','other')),
  status       text NOT NULL DEFAULT 'new' CHECK (status IN ('new','planned','done','declined')),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS feature_requests_created_idx ON public.feature_requests (created_at DESC);
CREATE INDEX IF NOT EXISTS feature_requests_user_idx ON public.feature_requests (user_id, created_at DESC);
ALTER TABLE public.feature_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.feature_requests FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.submit_feature_request(
  p_title text, p_details text, p_area text, p_workspace_id uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid uuid := auth.uid(); ws uuid := NULL; new_id uuid;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '28000'; END IF;
  IF (SELECT count(*) FROM feature_requests WHERE user_id = uid AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'Too many requests today. Try again tomorrow.' USING ERRCODE = '54000';
  END IF;
  -- The workspace is only kept when the user belongs to it.
  IF p_workspace_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM workspace_members m WHERE m.workspace_id = p_workspace_id AND m.user_id = uid AND m.status = 'active'
  ) THEN ws := p_workspace_id; END IF;
  INSERT INTO feature_requests (user_id, workspace_id, title, details, area)
  VALUES (uid, ws, btrim(p_title), btrim(coalesce(p_details, '')), coalesce(p_area, 'other'))
  RETURNING id INTO new_id;
  RETURN new_id;
END $$;

CREATE OR REPLACE FUNCTION public.list_feature_requests(p_status text DEFAULT NULL, p_limit int DEFAULT 200)
RETURNS TABLE (id uuid, title text, details text, area text, status text, created_at timestamptz,
               user_email text, user_name text, workspace_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
    SELECT f.id, f.title, f.details, f.area, f.status, f.created_at,
           u.email::text, p.full_name::text, w.name::text
    FROM feature_requests f
    LEFT JOIN auth.users u ON u.id = f.user_id
    LEFT JOIN users_profile p ON p.id = f.user_id
    LEFT JOIN workspaces w ON w.id = f.workspace_id
    WHERE p_status IS NULL OR f.status = p_status
    ORDER BY f.created_at DESC
    LIMIT least(greatest(coalesce(p_limit, 200), 1), 500);
END $$;

CREATE OR REPLACE FUNCTION public.set_feature_request_status(p_id uuid, p_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  UPDATE feature_requests SET status = p_status WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found' USING ERRCODE = 'P0002'; END IF;
END $$;

REVOKE ALL ON FUNCTION public.submit_feature_request(text, text, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_feature_requests(text, int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_feature_request_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_feature_request(text, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_feature_requests(text, int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_feature_request_status(uuid, text) TO authenticated;
