/*
# Publish Hub Module — 6 new tables

## Summary
Creates the complete data layer for the Publish Hub & Scheduling module.

## New Tables
1. post_queues — named publishing queues per workspace with JSONB schedule_times
2. post_queue_items — ordered posts assigned to queues with scheduled_for timestamps
3. post_templates — reusable post/caption/hashtag/cta templates, multi-platform, tagged
4. post_collections — named groups of post IDs with optional cover image
5. post_approvals — approval workflow records per post (pending/approved/rejected)
6. post_versions — immutable content snapshots for version history

## Security
All tables: RLS enabled, workspace-scoped via workspace_members join.
*/

-- ─── 1. post_queues ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS post_queues (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id   uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name           text NOT NULL,
  description    text,
  schedule_times jsonb NOT NULL DEFAULT '[]',
  platform       text,
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  created_by     uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id)
);

ALTER TABLE post_queues ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pq_select" ON post_queues;
CREATE POLICY "pq_select" ON post_queues FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "pq_insert" ON post_queues;
CREATE POLICY "pq_insert" ON post_queues FOR INSERT TO authenticated
  WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "pq_update" ON post_queues;
CREATE POLICY "pq_update" ON post_queues FOR UPDATE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'))
  WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "pq_delete" ON post_queues;
CREATE POLICY "pq_delete" ON post_queues FOR DELETE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

CREATE INDEX IF NOT EXISTS idx_post_queues_workspace ON post_queues(workspace_id);

-- ─── 2. post_queue_items ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS post_queue_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_id      uuid NOT NULL REFERENCES post_queues(id) ON DELETE CASCADE,
  workspace_id  uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  post_id       uuid,
  content       text,
  platform      text,
  position      integer NOT NULL DEFAULT 0,
  scheduled_for timestamptz,
  status        text NOT NULL DEFAULT 'queued',
  created_at    timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE post_queue_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pqi_select" ON post_queue_items;
CREATE POLICY "pqi_select" ON post_queue_items FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "pqi_insert" ON post_queue_items;
CREATE POLICY "pqi_insert" ON post_queue_items FOR INSERT TO authenticated
  WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "pqi_update" ON post_queue_items;
CREATE POLICY "pqi_update" ON post_queue_items FOR UPDATE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'))
  WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "pqi_delete" ON post_queue_items;
CREATE POLICY "pqi_delete" ON post_queue_items FOR DELETE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

CREATE INDEX IF NOT EXISTS idx_pqi_queue     ON post_queue_items(queue_id, position);
CREATE INDEX IF NOT EXISTS idx_pqi_workspace ON post_queue_items(workspace_id);

-- ─── 3. post_templates ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS post_templates (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name          text NOT NULL,
  template_type text NOT NULL DEFAULT 'post' CHECK (template_type IN ('post','caption','hashtag','cta','campaign')),
  content       text NOT NULL,
  platforms     text[] NOT NULL DEFAULT '{}',
  tags          text[] NOT NULL DEFAULT '{}',
  use_count     integer NOT NULL DEFAULT 0,
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  created_by    uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id)
);

ALTER TABLE post_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pt_select" ON post_templates;
CREATE POLICY "pt_select" ON post_templates FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "pt_insert" ON post_templates;
CREATE POLICY "pt_insert" ON post_templates FOR INSERT TO authenticated
  WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "pt_update" ON post_templates;
CREATE POLICY "pt_update" ON post_templates FOR UPDATE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'))
  WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "pt_delete" ON post_templates;
CREATE POLICY "pt_delete" ON post_templates FOR DELETE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

CREATE INDEX IF NOT EXISTS idx_pt_workspace ON post_templates(workspace_id);
CREATE INDEX IF NOT EXISTS idx_pt_type      ON post_templates(workspace_id, template_type);

-- ─── 4. post_collections ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS post_collections (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name         text NOT NULL,
  description  text,
  post_ids     jsonb NOT NULL DEFAULT '[]',
  cover_image  text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  created_by   uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id)
);

ALTER TABLE post_collections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pc_select" ON post_collections;
CREATE POLICY "pc_select" ON post_collections FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "pc_insert" ON post_collections;
CREATE POLICY "pc_insert" ON post_collections FOR INSERT TO authenticated
  WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "pc_update" ON post_collections;
CREATE POLICY "pc_update" ON post_collections FOR UPDATE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'))
  WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "pc_delete" ON post_collections;
CREATE POLICY "pc_delete" ON post_collections FOR DELETE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

CREATE INDEX IF NOT EXISTS idx_pc_workspace ON post_collections(workspace_id);

-- ─── 5. post_approvals ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS post_approvals (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id      uuid NOT NULL,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  status       text NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending','approved','rejected','changes_requested')),
  requested_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id),
  reviewed_by  uuid REFERENCES auth.users(id),
  notes        text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE post_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pa_select" ON post_approvals;
CREATE POLICY "pa_select" ON post_approvals FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "pa_insert" ON post_approvals;
CREATE POLICY "pa_insert" ON post_approvals FOR INSERT TO authenticated
  WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "pa_update" ON post_approvals;
CREATE POLICY "pa_update" ON post_approvals FOR UPDATE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'))
  WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "pa_delete" ON post_approvals;
CREATE POLICY "pa_delete" ON post_approvals FOR DELETE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

CREATE INDEX IF NOT EXISTS idx_pa_post      ON post_approvals(post_id);
CREATE INDEX IF NOT EXISTS idx_pa_workspace ON post_approvals(workspace_id, status);

-- ─── 6. post_versions ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS post_versions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id          uuid NOT NULL,
  workspace_id     uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  content_snapshot jsonb NOT NULL,
  version_number   integer NOT NULL DEFAULT 1,
  created_by       uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id),
  created_at       timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE post_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pv_select" ON post_versions;
CREATE POLICY "pv_select" ON post_versions FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "pv_insert" ON post_versions;
CREATE POLICY "pv_insert" ON post_versions FOR INSERT TO authenticated
  WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "pv_update" ON post_versions;
CREATE POLICY "pv_update" ON post_versions FOR UPDATE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'))
  WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "pv_delete" ON post_versions;
CREATE POLICY "pv_delete" ON post_versions FOR DELETE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

CREATE INDEX IF NOT EXISTS idx_pv_post      ON post_versions(post_id);
CREATE INDEX IF NOT EXISTS idx_pv_workspace ON post_versions(workspace_id);
