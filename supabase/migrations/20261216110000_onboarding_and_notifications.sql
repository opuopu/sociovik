-- Saves the onboarding state and limits who can be sent a notification (extends ADR-003).

-- ── 1. Onboarding state ───────────────────────────────────────────────
-- The app reads and writes this column, but the table never had it.
-- Everyone who already has a profile counts as completed; new users start with false.
ALTER TABLE public.users_profile ADD COLUMN IF NOT EXISTS onboarding_completed boolean NOT NULL DEFAULT true;
ALTER TABLE public.users_profile ALTER COLUMN onboarding_completed SET DEFAULT false;
-- Harmless for a user to change. up_update_own limits it to their own row.
GRANT UPDATE (onboarding_completed) ON public.users_profile TO authenticated;

-- ── 2. Notifications ──────────────────────────────────────────────────
-- The old rule checked only the sender, so a member could notify any user.
-- True when the caller and the recipient are both active members of the workspace.
CREATE OR REPLACE FUNCTION public.can_notify_member(p_workspace_id uuid, p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM workspace_members WHERE workspace_id = p_workspace_id AND user_id = auth.uid() AND status = 'active')
     AND EXISTS (SELECT 1 FROM workspace_members WHERE workspace_id = p_workspace_id AND user_id = p_user_id AND status = 'active');
$$;
REVOKE ALL ON FUNCTION public.can_notify_member(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_notify_member(uuid, uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS notif_insert ON public.notifications;
CREATE POLICY notif_insert ON public.notifications FOR INSERT TO authenticated
  WITH CHECK ((workspace_id IS NULL AND user_id = auth.uid()) OR public.can_notify_member(workspace_id, user_id));
