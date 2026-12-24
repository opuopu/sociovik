/*
  Demo requests. Additive.
  - demo_requests: one row per "Request a demo", written by the demo-request function (service role)
    before it emails the team, so a failed email does not lose the request.
  - No anon access. Signed-in users only see rows through RLS: platform admins (is_admin())
    can read them and change the status.
*/
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.demo_requests (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  name         text NOT NULL,
  email        text NOT NULL,
  company      text NOT NULL DEFAULT '',
  phone        text NOT NULL DEFAULT '',
  team_size    text,
  message      text NOT NULL DEFAULT '',
  slot_start   timestamptz,
  timezone     text,
  status       text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted')),
  email_status text NOT NULL DEFAULT 'pending' CHECK (email_status IN ('pending', 'sent', 'failed')),
  email_error  text
);
CREATE INDEX IF NOT EXISTS demo_requests_created_idx ON public.demo_requests (created_at DESC);

ALTER TABLE public.demo_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.demo_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE (status) ON public.demo_requests TO authenticated;
GRANT ALL ON public.demo_requests TO service_role;

DROP POLICY IF EXISTS dr_admin_select ON public.demo_requests;
DROP POLICY IF EXISTS dr_admin_update ON public.demo_requests;
CREATE POLICY dr_admin_select ON public.demo_requests FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY dr_admin_update ON public.demo_requests FOR UPDATE TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());
