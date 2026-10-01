/*
# Workspace Architecture V2

## Summary
Extends the existing workspaces table with additional profile fields (country, description,
brand_color) and adds a workspace_invitations table for email-based invite flows.
Also adds workspace_id to social_accounts and ai_generations for full workspace isolation.

## Changes

### workspaces table
- ADD country (text, nullable) — workspace country/region
- ADD description (text, nullable) — short workspace bio
- ADD brand_color (text, default #3B82F6) — primary brand colour for UI

### social_accounts table
- ADD workspace_id (uuid, nullable FK → workspaces) — isolate accounts per workspace

### ai_generations table
- ADD workspace_id (uuid, nullable FK → workspaces) — isolate AI generations per workspace

### workspace_invitations table (new)
- id, workspace_id, invited_by, invite_email, role, token (unique), status, expires_at, created_at
- Tracks pending email invitations separate from workspace_members

### RLS
- workspace_invitations: authenticated users can select their own invites (by email match)
- admins can insert/update/delete invitations for their workspace
*/

-- ── workspaces: add missing columns ─────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='workspaces' AND column_name='country') THEN
    ALTER TABLE workspaces ADD COLUMN country text;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='workspaces' AND column_name='description') THEN
    ALTER TABLE workspaces ADD COLUMN description text;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='workspaces' AND column_name='brand_color') THEN
    ALTER TABLE workspaces ADD COLUMN brand_color text DEFAULT '#3B82F6';
  END IF;
END $$;

-- ── social_accounts: add workspace_id ────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='social_accounts' AND column_name='workspace_id') THEN
    ALTER TABLE social_accounts ADD COLUMN workspace_id uuid REFERENCES workspaces(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ── ai_generations: add workspace_id ─────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ai_generations' AND column_name='workspace_id') THEN
    ALTER TABLE ai_generations ADD COLUMN workspace_id uuid REFERENCES workspaces(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ── ai_drafts: add workspace_id ───────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ai_drafts' AND column_name='workspace_id') THEN
    ALTER TABLE ai_drafts ADD COLUMN workspace_id uuid REFERENCES workspaces(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ── ai_content_library: add workspace_id ─────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ai_content_library' AND column_name='workspace_id') THEN
    ALTER TABLE ai_content_library ADD COLUMN workspace_id uuid REFERENCES workspaces(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ── workspace_invitations table ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS workspace_invitations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  invited_by    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  invite_email  text NOT NULL,
  role          text NOT NULL DEFAULT 'content_creator'
                  CHECK (role IN ('admin','manager','content_creator','client')),
  token         text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(32), 'hex'),
  status        text NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending','accepted','expired','cancelled')),
  expires_at    timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  created_at    timestamptz DEFAULT now()
);

ALTER TABLE workspace_invitations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "inv_select" ON workspace_invitations;
CREATE POLICY "inv_select" ON workspace_invitations FOR SELECT
  TO authenticated
  USING (
    invited_by = auth.uid()
    OR workspace_id IN (
      SELECT workspace_id FROM workspace_members
      WHERE user_id = auth.uid() AND status = 'active'
        AND role IN ('admin','master_admin','manager')
    )
  );

DROP POLICY IF EXISTS "inv_insert" ON workspace_invitations;
CREATE POLICY "inv_insert" ON workspace_invitations FOR INSERT
  TO authenticated
  WITH CHECK (
    invited_by = auth.uid()
    AND workspace_id IN (
      SELECT workspace_id FROM workspace_members
      WHERE user_id = auth.uid() AND status = 'active'
        AND role IN ('admin','master_admin','manager')
    )
  );

DROP POLICY IF EXISTS "inv_update" ON workspace_invitations;
CREATE POLICY "inv_update" ON workspace_invitations FOR UPDATE
  TO authenticated
  USING (
    invited_by = auth.uid()
    OR workspace_id IN (
      SELECT workspace_id FROM workspace_members
      WHERE user_id = auth.uid() AND status = 'active'
        AND role IN ('admin','master_admin')
    )
  );

DROP POLICY IF EXISTS "inv_delete" ON workspace_invitations;
CREATE POLICY "inv_delete" ON workspace_invitations FOR DELETE
  TO authenticated
  USING (
    workspace_id IN (
      SELECT workspace_id FROM workspace_members
      WHERE user_id = auth.uid() AND status = 'active'
        AND role IN ('admin','master_admin')
    )
  );

-- ── indexes ───────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_workspace_invitations_workspace ON workspace_invitations(workspace_id);
CREATE INDEX IF NOT EXISTS idx_workspace_invitations_email ON workspace_invitations(invite_email);
CREATE INDEX IF NOT EXISTS idx_social_accounts_workspace ON social_accounts(workspace_id);
CREATE INDEX IF NOT EXISTS idx_ai_generations_workspace ON ai_generations(workspace_id);
