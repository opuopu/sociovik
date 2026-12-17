-- Client review links: the secret token is made by the database and only
-- admins and managers can fetch it. Otherwise the person who asked for the
-- review could open the link signed out and approve their own work.
ALTER TABLE public.collab_approvals
  ALTER COLUMN share_token SET DEFAULT encode(extensions.gen_random_bytes(32), 'hex');

REVOKE ALL ON public.collab_approvals FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, workspace_id, entity_type, entity_id, entity_title, status, requested_by, reviewed_by,
  notes, reviewer_notes, due_date, version, created_at, updated_at) ON public.collab_approvals TO authenticated;
-- requested_by is left out, so it is always the signed-in user (column default).
GRANT INSERT (workspace_id, entity_type, entity_id, entity_title, status, notes, due_date)
  ON public.collab_approvals TO authenticated;
GRANT UPDATE (status, reviewed_by, reviewer_notes, updated_at) ON public.collab_approvals TO authenticated;
GRANT DELETE ON public.collab_approvals TO authenticated;

CREATE OR REPLACE FUNCTION public.get_approval_link_token(p_approval_id uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_workspace uuid; v_token text;
BEGIN
  SELECT workspace_id, share_token INTO v_workspace, v_token FROM collab_approvals WHERE id = p_approval_id;
  IF v_workspace IS NULL OR NOT (public.can_manage_workspace(v_workspace)
     OR COALESCE(public.get_workspace_role(v_workspace), '') IN ('admin', 'manager')) THEN
    RAISE EXCEPTION 'Only an admin or manager can copy the client link' USING ERRCODE = '42501';
  END IF;
  RETURN v_token;
END $$;
REVOKE ALL ON FUNCTION public.get_approval_link_token(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_approval_link_token(uuid) TO authenticated, service_role;

-- A client who is signed in but not in this workspace may answer through the link.
-- Row security already stops people outside the workspace from updating rows directly.
CREATE OR REPLACE FUNCTION public.enforce_approver_role()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF; -- server, or a share link checked by respond_shared_approval
  IF NEW.status IN ('approved', 'rejected', 'changes_requested', 'needs_changes')
     AND (TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status)
     AND NOT public.can_manage_workspace(NEW.workspace_id)
     AND COALESCE(public.get_workspace_role(NEW.workspace_id), '') NOT IN ('admin', 'manager', 'client')
     AND NOT (TG_TABLE_NAME = 'collab_approvals' AND TG_OP = 'UPDATE' AND NOT EXISTS (
       SELECT 1 FROM workspace_members WHERE workspace_id = NEW.workspace_id AND user_id = auth.uid())) THEN
    RAISE EXCEPTION 'Your role cannot approve or reject content' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
