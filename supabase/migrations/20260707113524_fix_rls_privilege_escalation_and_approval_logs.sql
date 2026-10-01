-- Fix privilege escalation: managers cannot invite admins/master_admins
DROP POLICY IF EXISTS "wm_insert" ON workspace_members;

CREATE POLICY "wm_insert" ON workspace_members FOR INSERT TO authenticated
  WITH CHECK (
    is_workspace_member(workspace_id)
    AND get_workspace_role(workspace_id) IN ('admin', 'master_admin', 'manager')
    AND (
      get_workspace_role(workspace_id) IN ('admin', 'master_admin')
      OR
      (get_workspace_role(workspace_id) = 'manager' AND role IN ('content_creator', 'client'))
    )
  );

-- Add actor_id column alias: approval_logs uses user_id as primary actor
-- The approvals page inserts actor_id; rename to match schema
ALTER TABLE approval_logs ADD COLUMN IF NOT EXISTS actor_id uuid REFERENCES auth.users(id);

-- Fix approval_logs insert policy
DROP POLICY IF EXISTS "al_insert" ON approval_logs;

CREATE POLICY "al_insert" ON approval_logs FOR INSERT TO authenticated
  WITH CHECK (
    workspace_id IN (
      SELECT workspace_id FROM workspace_members
      WHERE user_id = auth.uid() AND status = 'active'
    )
    AND (actor_id = auth.uid() OR user_id = auth.uid())
  );
