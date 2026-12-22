SET LOCAL lock_timeout = '5s';
/*
  Shared library (ADR-017): people who may edit a workspace library may also delete its captions,
  the same rule as ai_content_library_team_update. Additive: the owner-only policy stays.
*/
DROP POLICY IF EXISTS ai_content_library_team_delete ON public.ai_content_library;
CREATE POLICY ai_content_library_team_delete ON public.ai_content_library FOR DELETE TO authenticated
  USING (workspace_id IS NOT NULL AND public.library_can(workspace_id, auth.uid(), true));
