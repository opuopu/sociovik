/*
# Review Generation + Engagement Inbox + Collaboration
Creates all tables for the three new modules, workspace-scoped with RLS.
*/

-- ═══════════════════════════════════════════════════════════
-- MODULE 1: REVIEW GENERATION
-- ═══════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS review_customers (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name         text NOT NULL,
  email        text,
  phone        text,
  source       text DEFAULT 'manual',        -- manual | csv | api | crm
  tags         text[] DEFAULT '{}',
  notes        text,
  review_count integer DEFAULT 0,
  last_review_at timestamptz,
  created_at   timestamptz DEFAULT now()
);
ALTER TABLE review_customers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rc_sel" ON review_customers FOR SELECT TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "rc_ins" ON review_customers FOR INSERT TO authenticated WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "rc_upd" ON review_customers FOR UPDATE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active')) WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "rc_del" ON review_customers FOR DELETE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE INDEX IF NOT EXISTS idx_rc_ws ON review_customers(workspace_id);

CREATE TABLE IF NOT EXISTS review_templates (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name          text NOT NULL,
  channel       text NOT NULL DEFAULT 'email' CHECK (channel IN ('email','whatsapp','sms')),
  subject       text,
  body          text NOT NULL,
  cta_text      text DEFAULT 'Leave a Review',
  cta_url       text,
  is_default    boolean DEFAULT false,
  created_at    timestamptz DEFAULT now()
);
ALTER TABLE review_templates ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rt_sel" ON review_templates FOR SELECT TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "rt_ins" ON review_templates FOR INSERT TO authenticated WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "rt_upd" ON review_templates FOR UPDATE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active')) WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "rt_del" ON review_templates FOR DELETE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE INDEX IF NOT EXISTS idx_rt_ws ON review_templates(workspace_id);

CREATE TABLE IF NOT EXISTS review_campaigns (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name          text NOT NULL,
  status        text DEFAULT 'draft' CHECK (status IN ('draft','active','paused','completed','scheduled')),
  channel       text DEFAULT 'email' CHECK (channel IN ('email','whatsapp','sms','multi')),
  template_id   uuid REFERENCES review_templates(id) ON DELETE SET NULL,
  scheduled_at  timestamptz,
  settings      jsonb DEFAULT '{}'::jsonb,
  sent_count    integer DEFAULT 0,
  delivered_count integer DEFAULT 0,
  opened_count  integer DEFAULT 0,
  clicked_count integer DEFAULT 0,
  reviewed_count integer DEFAULT 0,
  created_at    timestamptz DEFAULT now(),
  created_by    uuid REFERENCES auth.users(id)
);
ALTER TABLE review_campaigns ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rcm_sel" ON review_campaigns FOR SELECT TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "rcm_ins" ON review_campaigns FOR INSERT TO authenticated WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "rcm_upd" ON review_campaigns FOR UPDATE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active')) WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "rcm_del" ON review_campaigns FOR DELETE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE INDEX IF NOT EXISTS idx_rcm_ws ON review_campaigns(workspace_id);

CREATE TABLE IF NOT EXISTS review_requests (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  campaign_id   uuid REFERENCES review_campaigns(id) ON DELETE SET NULL,
  customer_id   uuid REFERENCES review_customers(id) ON DELETE CASCADE,
  channel       text NOT NULL DEFAULT 'email',
  status        text DEFAULT 'pending' CHECK (status IN ('pending','sent','delivered','opened','clicked','reviewed','bounced','failed')),
  sent_at       timestamptz,
  delivered_at  timestamptz,
  opened_at     timestamptz,
  clicked_at    timestamptz,
  reviewed_at   timestamptz,
  review_url    text,
  error_message text,
  created_at    timestamptz DEFAULT now()
);
ALTER TABLE review_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rr_sel" ON review_requests FOR SELECT TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "rr_ins" ON review_requests FOR INSERT TO authenticated WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "rr_upd" ON review_requests FOR UPDATE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active')) WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "rr_del" ON review_requests FOR DELETE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE INDEX IF NOT EXISTS idx_rr_ws ON review_requests(workspace_id);
CREATE INDEX IF NOT EXISTS idx_rr_campaign ON review_requests(campaign_id);

-- ═══════════════════════════════════════════════════════════
-- MODULE 2: ENGAGEMENT INBOX
-- ═══════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS inbox_labels (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name         text NOT NULL,
  color        text DEFAULT '#3b82f6',
  created_at   timestamptz DEFAULT now()
);
ALTER TABLE inbox_labels ENABLE ROW LEVEL SECURITY;
CREATE POLICY "il_sel" ON inbox_labels FOR SELECT TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "il_ins" ON inbox_labels FOR INSERT TO authenticated WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "il_upd" ON inbox_labels FOR UPDATE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active')) WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "il_del" ON inbox_labels FOR DELETE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));

CREATE TABLE IF NOT EXISTS inbox_saved_replies (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name         text NOT NULL,
  content      text NOT NULL,
  shortcut     text,
  use_count    integer DEFAULT 0,
  created_at   timestamptz DEFAULT now()
);
ALTER TABLE inbox_saved_replies ENABLE ROW LEVEL SECURITY;
CREATE POLICY "isr_sel" ON inbox_saved_replies FOR SELECT TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "isr_ins" ON inbox_saved_replies FOR INSERT TO authenticated WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "isr_upd" ON inbox_saved_replies FOR UPDATE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active')) WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "isr_del" ON inbox_saved_replies FOR DELETE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE INDEX IF NOT EXISTS idx_isr_ws ON inbox_saved_replies(workspace_id);

CREATE TABLE IF NOT EXISTS inbox_conversations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id     uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  platform         text NOT NULL,                          -- instagram | facebook | twitter | linkedin | ...
  external_id      text,
  contact_name     text NOT NULL,
  contact_handle   text,
  contact_avatar   text,
  last_message     text,
  last_message_at  timestamptz DEFAULT now(),
  message_type     text DEFAULT 'message' CHECK (message_type IN ('message','comment','mention','review','dm')),
  status           text DEFAULT 'open' CHECK (status IN ('open','closed','pending','snoozed')),
  is_starred       boolean DEFAULT false,
  is_read          boolean DEFAULT false,
  priority         text DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  sentiment        text CHECK (sentiment IN ('positive','neutral','negative')),
  assigned_to      uuid REFERENCES auth.users(id),
  labels           text[] DEFAULT '{}',
  created_at       timestamptz DEFAULT now(),
  updated_at       timestamptz DEFAULT now()
);
ALTER TABLE inbox_conversations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "ic_sel" ON inbox_conversations FOR SELECT TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "ic_ins" ON inbox_conversations FOR INSERT TO authenticated WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "ic_upd" ON inbox_conversations FOR UPDATE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active')) WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "ic_del" ON inbox_conversations FOR DELETE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE INDEX IF NOT EXISTS idx_ic_ws ON inbox_conversations(workspace_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_ic_platform ON inbox_conversations(workspace_id, platform);

CREATE TABLE IF NOT EXISTS inbox_messages (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id  uuid NOT NULL REFERENCES inbox_conversations(id) ON DELETE CASCADE,
  workspace_id     uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  content          text NOT NULL,
  direction        text DEFAULT 'inbound' CHECK (direction IN ('inbound','outbound')),
  is_internal_note boolean DEFAULT false,
  sent_by          uuid REFERENCES auth.users(id),
  attachments      jsonb DEFAULT '[]'::jsonb,
  created_at       timestamptz DEFAULT now()
);
ALTER TABLE inbox_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "im_sel" ON inbox_messages FOR SELECT TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "im_ins" ON inbox_messages FOR INSERT TO authenticated WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "im_upd" ON inbox_messages FOR UPDATE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active')) WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "im_del" ON inbox_messages FOR DELETE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE INDEX IF NOT EXISTS idx_im_conv ON inbox_messages(conversation_id, created_at);

-- ═══════════════════════════════════════════════════════════
-- MODULE 3: COLLABORATION
-- ═══════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS collab_comments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  entity_type  text NOT NULL DEFAULT 'post',              -- post | draft | asset | campaign
  entity_id    text NOT NULL,
  content      text NOT NULL,
  user_id      uuid NOT NULL REFERENCES auth.users(id),
  parent_id    uuid REFERENCES collab_comments(id) ON DELETE CASCADE,
  is_resolved  boolean DEFAULT false,
  is_internal  boolean DEFAULT false,
  mentions     text[] DEFAULT '{}',
  created_at   timestamptz DEFAULT now(),
  updated_at   timestamptz DEFAULT now()
);
ALTER TABLE collab_comments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "cc_sel" ON collab_comments FOR SELECT TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "cc_ins" ON collab_comments FOR INSERT TO authenticated WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "cc_upd" ON collab_comments FOR UPDATE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active')) WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "cc_del" ON collab_comments FOR DELETE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE INDEX IF NOT EXISTS idx_cc_entity ON collab_comments(workspace_id, entity_type, entity_id);

CREATE TABLE IF NOT EXISTS collab_tasks (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id    uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title           text NOT NULL,
  description     text,
  status          text DEFAULT 'todo' CHECK (status IN ('todo','in_progress','review','done','cancelled')),
  priority        text DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  assigned_to     uuid REFERENCES auth.users(id),
  created_by      uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id),
  due_date        date,
  entity_type     text,                                   -- post | campaign | asset | null
  entity_id       text,
  tags            text[] DEFAULT '{}',
  completed_at    timestamptz,
  created_at      timestamptz DEFAULT now(),
  updated_at      timestamptz DEFAULT now()
);
ALTER TABLE collab_tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "ct_sel" ON collab_tasks FOR SELECT TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "ct_ins" ON collab_tasks FOR INSERT TO authenticated WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "ct_upd" ON collab_tasks FOR UPDATE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active')) WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "ct_del" ON collab_tasks FOR DELETE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE INDEX IF NOT EXISTS idx_ct_ws ON collab_tasks(workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_ct_assigned ON collab_tasks(assigned_to, status);

CREATE TABLE IF NOT EXISTS collab_approvals (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  entity_type  text NOT NULL DEFAULT 'post',
  entity_id    text NOT NULL,
  entity_title text,
  status       text DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','changes_requested')),
  requested_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id),
  reviewed_by  uuid REFERENCES auth.users(id),
  share_token  text UNIQUE DEFAULT encode(gen_random_bytes(24), 'base64'),
  notes        text,
  reviewer_notes text,
  due_date     timestamptz,
  version      integer DEFAULT 1,
  created_at   timestamptz DEFAULT now(),
  updated_at   timestamptz DEFAULT now()
);
ALTER TABLE collab_approvals ENABLE ROW LEVEL SECURITY;
CREATE POLICY "ca_sel" ON collab_approvals FOR SELECT TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "ca_ins" ON collab_approvals FOR INSERT TO authenticated WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "ca_upd" ON collab_approvals FOR UPDATE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active')) WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "ca_del" ON collab_approvals FOR DELETE TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
-- Public approval link (no auth required)
CREATE POLICY "ca_public_sel" ON collab_approvals FOR SELECT TO anon USING (share_token IS NOT NULL);
CREATE POLICY "ca_public_upd" ON collab_approvals FOR UPDATE TO anon USING (share_token IS NOT NULL) WITH CHECK (share_token IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ca_ws ON collab_approvals(workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_ca_token ON collab_approvals(share_token);

CREATE TABLE IF NOT EXISTS collab_activity (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id      uuid REFERENCES auth.users(id),
  action       text NOT NULL,                             -- commented | approved | rejected | assigned | created | updated | ...
  entity_type  text,
  entity_id    text,
  entity_title text,
  metadata     jsonb DEFAULT '{}'::jsonb,
  created_at   timestamptz DEFAULT now()
);
ALTER TABLE collab_activity ENABLE ROW LEVEL SECURITY;
CREATE POLICY "cact_sel" ON collab_activity FOR SELECT TO authenticated USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE POLICY "cact_ins" ON collab_activity FOR INSERT TO authenticated WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status='active'));
CREATE INDEX IF NOT EXISTS idx_cact_ws ON collab_activity(workspace_id, created_at DESC);
