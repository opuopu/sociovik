/*
# Multi-Tenant Schema Extension - Part 2: Extend existing tables & create missing ones

## Changes to existing tables
- workspace_members: add status, invited_by, invite_email columns
- collections: add type column (content/media/template)
- approval_logs: add workflow_id, actor columns (post_id existing kept)

## New Tables
- clients, projects, campaigns, brand_kits, media_library,
  approval_workflows, notifications, audit_logs, activity_logs, reports

## Security
- RLS + helper functions on all new tables
*/

-- ==================== EXTEND WORKSPACE_MEMBERS ====================

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='workspace_members' AND column_name='status') THEN
    ALTER TABLE workspace_members ADD COLUMN status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','pending'));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='workspace_members' AND column_name='invited_by') THEN
    ALTER TABLE workspace_members ADD COLUMN invited_by uuid REFERENCES auth.users(id);
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='workspace_members' AND column_name='invite_email') THEN
    ALTER TABLE workspace_members ADD COLUMN invite_email text;
  END IF;
END $$;

-- ==================== EXTEND COLLECTIONS ====================

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='collections' AND column_name='type') THEN
    ALTER TABLE collections ADD COLUMN type text DEFAULT 'content' CHECK (type IN ('content','media','template'));
  END IF;
END $$;

-- ==================== EXTEND APPROVAL_LOGS ====================

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='approval_logs' AND column_name='workspace_id') THEN
    ALTER TABLE approval_logs ADD COLUMN workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='approval_logs' AND column_name='workflow_id') THEN
    ALTER TABLE approval_logs ADD COLUMN workflow_id uuid;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='approval_logs' AND column_name='actor_name') THEN
    ALTER TABLE approval_logs ADD COLUMN actor_name text;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='approval_logs' AND column_name='actor_role') THEN
    ALTER TABLE approval_logs ADD COLUMN actor_role text;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='approval_logs' AND column_name='from_status') THEN
    ALTER TABLE approval_logs ADD COLUMN from_status text;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='approval_logs' AND column_name='to_status') THEN
    ALTER TABLE approval_logs ADD COLUMN to_status text;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='approval_logs' AND column_name='comment') THEN
    ALTER TABLE approval_logs ADD COLUMN comment text;
  END IF;
END $$;

-- ==================== CLIENTS ====================

CREATE TABLE IF NOT EXISTS clients (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  company_name  text NOT NULL,
  website       text,
  industry      text,
  logo_url      text,
  brand_voice   text,
  contact_email text,
  contact_name  text,
  status        text DEFAULT 'active' CHECK (status IN ('active','inactive','archived')),
  notes         text,
  created_by    uuid REFERENCES auth.users(id),
  created_at    timestamptz DEFAULT now(),
  updated_at    timestamptz DEFAULT now()
);

-- ==================== PROJECTS ====================

CREATE TABLE IF NOT EXISTS projects (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  client_id     uuid REFERENCES clients(id) ON DELETE SET NULL,
  name          text NOT NULL,
  description   text,
  status        text DEFAULT 'active' CHECK (status IN ('active','paused','completed','archived')),
  due_date      date,
  color         text DEFAULT '#3B82F6',
  created_by    uuid REFERENCES auth.users(id),
  created_at    timestamptz DEFAULT now(),
  updated_at    timestamptz DEFAULT now()
);

-- ==================== CAMPAIGNS ====================

CREATE TABLE IF NOT EXISTS campaigns (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id    uuid REFERENCES projects(id) ON DELETE SET NULL,
  client_id     uuid REFERENCES clients(id) ON DELETE SET NULL,
  name          text NOT NULL,
  description   text,
  status        text DEFAULT 'draft' CHECK (status IN ('draft','active','paused','completed','archived')),
  start_date    date,
  end_date      date,
  budget        numeric(12,2),
  goals         text,
  created_by    uuid REFERENCES auth.users(id),
  created_at    timestamptz DEFAULT now(),
  updated_at    timestamptz DEFAULT now()
);

-- ==================== BRAND KITS ====================

CREATE TABLE IF NOT EXISTS brand_kits (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id     uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  client_id        uuid REFERENCES clients(id) ON DELETE SET NULL,
  name             text NOT NULL,
  primary_color    text DEFAULT '#3B82F6',
  secondary_color  text DEFAULT '#1E40AF',
  accent_color     text DEFAULT '#F59E0B',
  font_primary     text DEFAULT 'Inter',
  font_secondary   text DEFAULT 'Georgia',
  logo_url         text,
  guidelines       text,
  tone_of_voice    text,
  is_default       boolean DEFAULT false,
  created_by       uuid REFERENCES auth.users(id),
  created_at       timestamptz DEFAULT now(),
  updated_at       timestamptz DEFAULT now()
);

-- ==================== MEDIA LIBRARY ====================

CREATE TABLE IF NOT EXISTS media_library (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id     uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  collection_id    uuid REFERENCES collections(id) ON DELETE SET NULL,
  project_id       uuid REFERENCES projects(id) ON DELETE SET NULL,
  campaign_id      uuid REFERENCES campaigns(id) ON DELETE SET NULL,
  client_id        uuid REFERENCES clients(id) ON DELETE SET NULL,
  name             text NOT NULL,
  file_url         text NOT NULL,
  file_type        text CHECK (file_type IN ('image','video','document','audio','other')),
  mime_type        text,
  file_size_bytes  bigint,
  width            int,
  height           int,
  duration_sec     numeric,
  tags             text[] DEFAULT '{}',
  alt_text         text,
  is_ai_generated  boolean DEFAULT false,
  metadata         jsonb DEFAULT '{}'::jsonb,
  uploaded_by      uuid REFERENCES auth.users(id),
  created_at       timestamptz DEFAULT now()
);

-- ==================== APPROVAL WORKFLOWS ====================

CREATE TABLE IF NOT EXISTS approval_workflows (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id     uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title            text NOT NULL,
  content          text,
  platform         text,
  media_url        text,
  status           text DEFAULT 'draft'
                   CHECK (status IN ('draft','pending_review','needs_changes','approved','rejected','scheduled','published','failed')),
  created_by       uuid REFERENCES auth.users(id),
  assigned_to      uuid REFERENCES auth.users(id),
  client_id        uuid REFERENCES clients(id) ON DELETE SET NULL,
  project_id       uuid REFERENCES projects(id) ON DELETE SET NULL,
  campaign_id      uuid REFERENCES campaigns(id) ON DELETE SET NULL,
  scheduled_at     timestamptz,
  published_at     timestamptz,
  notes            text,
  rejection_reason text,
  version          int DEFAULT 1,
  created_at       timestamptz DEFAULT now(),
  updated_at       timestamptz DEFAULT now()
);

-- ==================== NOTIFICATIONS ====================

CREATE TABLE IF NOT EXISTS notifications (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workspace_id  uuid REFERENCES workspaces(id) ON DELETE CASCADE,
  type          text NOT NULL CHECK (type IN (
                  'approval_request','approval_approved','approval_rejected','approval_changes',
                  'publish_success','publish_failed','task_assigned','mentioned',
                  'subscription_alert','storage_alert','ai_credit_alert','member_joined','member_removed','general'
                )),
  title         text NOT NULL,
  message       text,
  is_read       boolean DEFAULT false,
  action_url    text,
  metadata      jsonb DEFAULT '{}'::jsonb,
  created_at    timestamptz DEFAULT now()
);

-- ==================== AUDIT LOGS ====================

CREATE TABLE IF NOT EXISTS audit_logs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id   uuid REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id        uuid REFERENCES auth.users(id),
  action         text NOT NULL,
  resource_type  text,
  resource_id    text,
  old_data       jsonb,
  new_data       jsonb,
  metadata       jsonb DEFAULT '{}'::jsonb,
  ip_address     text,
  created_at     timestamptz DEFAULT now()
);

-- ==================== ACTIVITY LOGS ====================

CREATE TABLE IF NOT EXISTS activity_logs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id       uuid REFERENCES auth.users(id),
  action        text NOT NULL,
  details       text,
  entity_type   text,
  entity_id     text,
  metadata      jsonb DEFAULT '{}'::jsonb,
  created_at    timestamptz DEFAULT now()
);

-- ==================== REPORTS ====================

CREATE TABLE IF NOT EXISTS reports (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name          text NOT NULL,
  type          text DEFAULT 'monthly'
                CHECK (type IN ('weekly','monthly','campaign','workspace','publishing','ai_usage')),
  status        text DEFAULT 'ready'
                CHECK (status IN ('generating','ready','failed')),
  data          jsonb DEFAULT '{}'::jsonb,
  file_url      text,
  period_start  date,
  period_end    date,
  created_by    uuid REFERENCES auth.users(id),
  created_at    timestamptz DEFAULT now()
);

-- ==================== HELPER FUNCTIONS ====================

CREATE OR REPLACE FUNCTION is_workspace_member(workspace_uuid uuid)
RETURNS boolean
LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM workspace_members
    WHERE workspace_id = workspace_uuid
      AND user_id = auth.uid()
      AND status = 'active'
  )
$$;

CREATE OR REPLACE FUNCTION get_workspace_role(workspace_uuid uuid)
RETURNS text
LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public
AS $$
  SELECT role FROM workspace_members
  WHERE workspace_id = workspace_uuid
    AND user_id = auth.uid()
    AND status = 'active'
  LIMIT 1
$$;

-- ==================== RLS ====================

ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE brand_kits ENABLE ROW LEVEL SECURITY;
ALTER TABLE collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE media_library ENABLE ROW LEVEL SECURITY;
ALTER TABLE approval_workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE approval_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE reports ENABLE ROW LEVEL SECURITY;

-- Workspaces
DROP POLICY IF EXISTS "workspace_select" ON workspaces;
CREATE POLICY "workspace_select" ON workspaces FOR SELECT TO authenticated
  USING (owner_id = auth.uid() OR is_workspace_member(id) OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

DROP POLICY IF EXISTS "workspace_insert" ON workspaces;
CREATE POLICY "workspace_insert" ON workspaces FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "workspace_update" ON workspaces;
CREATE POLICY "workspace_update" ON workspaces FOR UPDATE TO authenticated
  USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "workspace_delete" ON workspaces;
CREATE POLICY "workspace_delete" ON workspaces FOR DELETE TO authenticated
  USING (owner_id = auth.uid() OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

-- Workspace Members
DROP POLICY IF EXISTS "wm_select" ON workspace_members;
CREATE POLICY "wm_select" ON workspace_members FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR is_workspace_member(workspace_id) OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

DROP POLICY IF EXISTS "wm_insert" ON workspace_members;
CREATE POLICY "wm_insert" ON workspace_members FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (SELECT 1 FROM workspaces WHERE id = workspace_id AND owner_id = auth.uid())
    OR EXISTS (SELECT 1 FROM workspace_members wm WHERE wm.workspace_id = workspace_id AND wm.user_id = auth.uid() AND wm.role IN ('admin','manager') AND wm.status = 'active')
    OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true)
  );

DROP POLICY IF EXISTS "wm_update" ON workspace_members;
CREATE POLICY "wm_update" ON workspace_members FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM workspaces WHERE id = workspace_id AND owner_id = auth.uid()) OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true))
  WITH CHECK (user_id = auth.uid() OR EXISTS (SELECT 1 FROM workspaces WHERE id = workspace_id AND owner_id = auth.uid()) OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

DROP POLICY IF EXISTS "wm_delete" ON workspace_members;
CREATE POLICY "wm_delete" ON workspace_members FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM workspaces WHERE id = workspace_id AND owner_id = auth.uid()) OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

-- Clients
DROP POLICY IF EXISTS "clients_select" ON clients;
CREATE POLICY "clients_select" ON clients FOR SELECT TO authenticated
  USING (is_workspace_member(workspace_id) OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

DROP POLICY IF EXISTS "clients_insert" ON clients;
CREATE POLICY "clients_insert" ON clients FOR INSERT TO authenticated
  WITH CHECK (is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "clients_update" ON clients;
CREATE POLICY "clients_update" ON clients FOR UPDATE TO authenticated
  USING (is_workspace_member(workspace_id)) WITH CHECK (is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "clients_delete" ON clients;
CREATE POLICY "clients_delete" ON clients FOR DELETE TO authenticated
  USING (get_workspace_role(workspace_id) IN ('admin','manager') OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

-- Projects
DROP POLICY IF EXISTS "projects_select" ON projects;
CREATE POLICY "projects_select" ON projects FOR SELECT TO authenticated
  USING (is_workspace_member(workspace_id) OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

DROP POLICY IF EXISTS "projects_insert" ON projects;
CREATE POLICY "projects_insert" ON projects FOR INSERT TO authenticated
  WITH CHECK (is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "projects_update" ON projects;
CREATE POLICY "projects_update" ON projects FOR UPDATE TO authenticated
  USING (is_workspace_member(workspace_id)) WITH CHECK (is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "projects_delete" ON projects;
CREATE POLICY "projects_delete" ON projects FOR DELETE TO authenticated
  USING (get_workspace_role(workspace_id) IN ('admin','manager') OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

-- Campaigns
DROP POLICY IF EXISTS "campaigns_select" ON campaigns;
CREATE POLICY "campaigns_select" ON campaigns FOR SELECT TO authenticated
  USING (is_workspace_member(workspace_id) OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

DROP POLICY IF EXISTS "campaigns_insert" ON campaigns;
CREATE POLICY "campaigns_insert" ON campaigns FOR INSERT TO authenticated
  WITH CHECK (is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "campaigns_update" ON campaigns;
CREATE POLICY "campaigns_update" ON campaigns FOR UPDATE TO authenticated
  USING (is_workspace_member(workspace_id)) WITH CHECK (is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "campaigns_delete" ON campaigns;
CREATE POLICY "campaigns_delete" ON campaigns FOR DELETE TO authenticated
  USING (get_workspace_role(workspace_id) IN ('admin','manager') OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

-- Brand Kits
DROP POLICY IF EXISTS "bk_select" ON brand_kits;
CREATE POLICY "bk_select" ON brand_kits FOR SELECT TO authenticated
  USING (is_workspace_member(workspace_id) OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

DROP POLICY IF EXISTS "bk_insert" ON brand_kits;
CREATE POLICY "bk_insert" ON brand_kits FOR INSERT TO authenticated
  WITH CHECK (is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "bk_update" ON brand_kits;
CREATE POLICY "bk_update" ON brand_kits FOR UPDATE TO authenticated
  USING (is_workspace_member(workspace_id)) WITH CHECK (is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "bk_delete" ON brand_kits;
CREATE POLICY "bk_delete" ON brand_kits FOR DELETE TO authenticated
  USING (get_workspace_role(workspace_id) IN ('admin','manager') OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

-- Collections (extend existing RLS)
DROP POLICY IF EXISTS "collections_select" ON collections;
CREATE POLICY "collections_select" ON collections FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR is_workspace_member(workspace_id) OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

DROP POLICY IF EXISTS "collections_insert" ON collections;
CREATE POLICY "collections_insert" ON collections FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "collections_update" ON collections;
CREATE POLICY "collections_update" ON collections FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR is_workspace_member(workspace_id)) WITH CHECK (user_id = auth.uid() OR is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "collections_delete" ON collections;
CREATE POLICY "collections_delete" ON collections FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR get_workspace_role(workspace_id) IN ('admin','manager'));

-- Media Library
DROP POLICY IF EXISTS "media_select" ON media_library;
CREATE POLICY "media_select" ON media_library FOR SELECT TO authenticated
  USING (is_workspace_member(workspace_id) OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

DROP POLICY IF EXISTS "media_insert" ON media_library;
CREATE POLICY "media_insert" ON media_library FOR INSERT TO authenticated
  WITH CHECK (is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "media_update" ON media_library;
CREATE POLICY "media_update" ON media_library FOR UPDATE TO authenticated
  USING (is_workspace_member(workspace_id)) WITH CHECK (is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "media_delete" ON media_library;
CREATE POLICY "media_delete" ON media_library FOR DELETE TO authenticated
  USING (uploaded_by = auth.uid() OR get_workspace_role(workspace_id) IN ('admin','manager'));

-- Approval Workflows
DROP POLICY IF EXISTS "apwf_select" ON approval_workflows;
CREATE POLICY "apwf_select" ON approval_workflows FOR SELECT TO authenticated
  USING (is_workspace_member(workspace_id) OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

DROP POLICY IF EXISTS "apwf_insert" ON approval_workflows;
CREATE POLICY "apwf_insert" ON approval_workflows FOR INSERT TO authenticated
  WITH CHECK (is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "apwf_update" ON approval_workflows;
CREATE POLICY "apwf_update" ON approval_workflows FOR UPDATE TO authenticated
  USING (is_workspace_member(workspace_id)) WITH CHECK (is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "apwf_delete" ON approval_workflows;
CREATE POLICY "apwf_delete" ON approval_workflows FOR DELETE TO authenticated
  USING (created_by = auth.uid() OR get_workspace_role(workspace_id) IN ('admin','manager'));

-- Approval Logs
DROP POLICY IF EXISTS "apl_select" ON approval_logs;
CREATE POLICY "apl_select" ON approval_logs FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR (workspace_id IS NOT NULL AND is_workspace_member(workspace_id)) OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

DROP POLICY IF EXISTS "apl_insert" ON approval_logs;
CREATE POLICY "apl_insert" ON approval_logs FOR INSERT TO authenticated
  WITH CHECK (true);

-- Notifications
DROP POLICY IF EXISTS "notif_select" ON notifications;
CREATE POLICY "notif_select" ON notifications FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "notif_insert" ON notifications;
CREATE POLICY "notif_insert" ON notifications FOR INSERT TO authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "notif_update" ON notifications;
CREATE POLICY "notif_update" ON notifications FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "notif_delete" ON notifications;
CREATE POLICY "notif_delete" ON notifications FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- Audit Logs
DROP POLICY IF EXISTS "audit_select" ON audit_logs;
CREATE POLICY "audit_select" ON audit_logs FOR SELECT TO authenticated
  USING ((workspace_id IS NOT NULL AND get_workspace_role(workspace_id) IN ('admin','master_admin')) OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

DROP POLICY IF EXISTS "audit_insert" ON audit_logs;
CREATE POLICY "audit_insert" ON audit_logs FOR INSERT TO authenticated
  WITH CHECK (true);

-- Activity Logs
DROP POLICY IF EXISTS "activity_select" ON activity_logs;
CREATE POLICY "activity_select" ON activity_logs FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR (workspace_id IS NOT NULL AND is_workspace_member(workspace_id)));

DROP POLICY IF EXISTS "activity_insert" ON activity_logs;
CREATE POLICY "activity_insert" ON activity_logs FOR INSERT TO authenticated
  WITH CHECK (true);

-- Reports
DROP POLICY IF EXISTS "reports_select" ON reports;
CREATE POLICY "reports_select" ON reports FOR SELECT TO authenticated
  USING (is_workspace_member(workspace_id) OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

DROP POLICY IF EXISTS "reports_insert" ON reports;
CREATE POLICY "reports_insert" ON reports FOR INSERT TO authenticated
  WITH CHECK (is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "reports_update" ON reports;
CREATE POLICY "reports_update" ON reports FOR UPDATE TO authenticated
  USING (is_workspace_member(workspace_id)) WITH CHECK (is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "reports_delete" ON reports;
CREATE POLICY "reports_delete" ON reports FOR DELETE TO authenticated
  USING (created_by = auth.uid() OR get_workspace_role(workspace_id) IN ('admin','manager'));

-- ==================== INDEXES ====================

CREATE INDEX IF NOT EXISTS idx_workspace_members_user ON workspace_members(user_id);
CREATE INDEX IF NOT EXISTS idx_workspace_members_workspace ON workspace_members(workspace_id);
CREATE INDEX IF NOT EXISTS idx_workspace_members_user_workspace ON workspace_members(user_id, workspace_id);
CREATE INDEX IF NOT EXISTS idx_clients_workspace ON clients(workspace_id);
CREATE INDEX IF NOT EXISTS idx_projects_workspace ON projects(workspace_id);
CREATE INDEX IF NOT EXISTS idx_campaigns_workspace ON campaigns(workspace_id);
CREATE INDEX IF NOT EXISTS idx_brand_kits_workspace ON brand_kits(workspace_id);
CREATE INDEX IF NOT EXISTS idx_collections_workspace ON collections(workspace_id);
CREATE INDEX IF NOT EXISTS idx_media_workspace ON media_library(workspace_id);
CREATE INDEX IF NOT EXISTS idx_approval_workspace ON approval_workflows(workspace_id);
CREATE INDEX IF NOT EXISTS idx_approval_status ON approval_workflows(status);
CREATE INDEX IF NOT EXISTS idx_approval_logs_workflow ON approval_logs(workflow_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(user_id, is_read) WHERE is_read = false;
CREATE INDEX IF NOT EXISTS idx_audit_workspace ON audit_logs(workspace_id);
CREATE INDEX IF NOT EXISTS idx_activity_workspace ON activity_logs(workspace_id);
CREATE INDEX IF NOT EXISTS idx_reports_workspace ON reports(workspace_id);
