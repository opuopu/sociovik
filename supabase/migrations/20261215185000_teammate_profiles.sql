-- Members can see the names of people in their own workspaces.
-- Email addresses are returned only for the caller and to people who manage a shared workspace.
CREATE OR REPLACE FUNCTION public.get_teammate_profiles(p_user_ids uuid[])
RETURNS TABLE (id uuid, full_name text, avatar_url text, email text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH mine AS (
    SELECT w.id AS workspace_id, w.owner_id FROM workspaces w
    WHERE auth.uid() IS NOT NULL AND (
      w.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM workspace_members m
                 WHERE m.workspace_id = w.id AND m.user_id = auth.uid() AND m.status = 'active')
    )
  ), shared AS (
    SELECT m.user_id, mine.workspace_id FROM mine JOIN workspace_members m ON m.workspace_id = mine.workspace_id
    UNION
    SELECT mine.owner_id, mine.workspace_id FROM mine
  )
  SELECT p.id, p.full_name, p.avatar_url,
    CASE WHEN p.id = auth.uid()
      OR EXISTS (SELECT 1 FROM shared s WHERE s.user_id = p.id AND public.can_manage_workspace(s.workspace_id))
    THEN p.email END
  FROM users_profile p
  WHERE p.id = ANY (p_user_ids) AND auth.uid() IS NOT NULL
    AND (p.id = auth.uid() OR EXISTS (SELECT 1 FROM shared s WHERE s.user_id = p.id));
$$;
REVOKE ALL ON FUNCTION public.get_teammate_profiles(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_teammate_profiles(uuid[]) TO authenticated, service_role;
