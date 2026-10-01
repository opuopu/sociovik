/*
# Analytics & Reporting Module Schema

## Summary
Creates the full analytics and reporting infrastructure for SocioVik.
All tables are workspace-scoped and use RLS so members can only access their workspace data.

## New Tables

### analytics_account_snapshots
Daily metric snapshots per social account — followers, reach, impressions, engagement etc.
Stores one row per (account_id, snapshot_date) with a JSONB metrics blob.

### analytics_post_metrics
Per-post performance data — likes, comments, shares, saves, reach, impressions, video views.
Linked to social_accounts and optional ai_generations.

### analytics_audience
Periodic audience demographic snapshots — age ranges, gender, top countries/cities,
device breakdown, active hours heatmap (stored as JSONB).

### competitor_accounts
Competitor social profiles tracked by a workspace — platform, handle, display name,
follower count snapshot.

### competitor_snapshots
Daily snapshots of competitor metrics — followers, posts published, estimated engagement.

### custom_dashboards
User-defined analytics dashboards — name, layout config stored as JSONB widgets array.
Supports share tokens for external sharing.

### report_templates
Saved report configurations — sections to include, branding (logo, colors), scheduling.

### scheduled_reports
Scheduled report jobs — frequency, next_run_at, recipients list, last_sent_at.

## Security
- RLS enabled on all tables
- SELECT/INSERT/UPDATE/DELETE policies scoped to workspace membership via workspace_members join
- No cross-workspace data leakage
*/

-- ── analytics_account_snapshots ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS analytics_account_snapshots (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id     uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  social_account_id uuid REFERENCES social_accounts(id) ON DELETE SET NULL,
  platform         text NOT NULL,
  account_handle   text,
  snapshot_date    date NOT NULL DEFAULT CURRENT_DATE,
  followers        bigint DEFAULT 0,
  following        bigint DEFAULT 0,
  posts_count      bigint DEFAULT 0,
  reach            bigint DEFAULT 0,
  impressions      bigint DEFAULT 0,
  profile_visits   bigint DEFAULT 0,
  engagement       bigint DEFAULT 0,
  engagement_rate  numeric(6,4) DEFAULT 0,
  likes            bigint DEFAULT 0,
  comments         bigint DEFAULT 0,
  shares           bigint DEFAULT 0,
  saves            bigint DEFAULT 0,
  video_views      bigint DEFAULT 0,
  watch_time_mins  bigint DEFAULT 0,
  clicks           bigint DEFAULT 0,
  website_clicks   bigint DEFAULT 0,
  leads            bigint DEFAULT 0,
  conversions      bigint DEFAULT 0,
  posts_published  int DEFAULT 0,
  audience_growth  int DEFAULT 0,
  extra_metrics    jsonb DEFAULT '{}',
  created_at       timestamptz DEFAULT now(),
  UNIQUE (workspace_id, platform, account_handle, snapshot_date)
);

ALTER TABLE analytics_account_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ans_select" ON analytics_account_snapshots;
CREATE POLICY "ans_select" ON analytics_account_snapshots FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "ans_insert" ON analytics_account_snapshots;
CREATE POLICY "ans_insert" ON analytics_account_snapshots FOR INSERT TO authenticated
  WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "ans_update" ON analytics_account_snapshots;
CREATE POLICY "ans_update" ON analytics_account_snapshots FOR UPDATE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "ans_delete" ON analytics_account_snapshots;
CREATE POLICY "ans_delete" ON analytics_account_snapshots FOR DELETE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

-- ── analytics_post_metrics ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS analytics_post_metrics (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id      uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  social_account_id uuid REFERENCES social_accounts(id) ON DELETE SET NULL,
  platform          text NOT NULL,
  post_id_external  text,
  post_type         text NOT NULL DEFAULT 'post' CHECK (post_type IN ('post','reel','story','carousel','video','image','thread')),
  caption           text,
  thumbnail_url     text,
  post_url          text,
  published_at      timestamptz,
  reach             bigint DEFAULT 0,
  impressions       bigint DEFAULT 0,
  likes             bigint DEFAULT 0,
  comments          bigint DEFAULT 0,
  shares            bigint DEFAULT 0,
  saves             bigint DEFAULT 0,
  video_views       bigint DEFAULT 0,
  watch_time_secs   bigint DEFAULT 0,
  clicks            bigint DEFAULT 0,
  engagement        bigint DEFAULT 0,
  engagement_rate   numeric(6,4) DEFAULT 0,
  ai_score          numeric(4,1) DEFAULT 0,
  ai_insights       jsonb DEFAULT '{}',
  hashtags          text[],
  created_at        timestamptz DEFAULT now()
);

ALTER TABLE analytics_post_metrics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "apm_select" ON analytics_post_metrics;
CREATE POLICY "apm_select" ON analytics_post_metrics FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "apm_insert" ON analytics_post_metrics;
CREATE POLICY "apm_insert" ON analytics_post_metrics FOR INSERT TO authenticated
  WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "apm_update" ON analytics_post_metrics;
CREATE POLICY "apm_update" ON analytics_post_metrics FOR UPDATE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "apm_delete" ON analytics_post_metrics;
CREATE POLICY "apm_delete" ON analytics_post_metrics FOR DELETE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

-- ── analytics_audience ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS analytics_audience (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id      uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  platform          text NOT NULL,
  account_handle    text,
  snapshot_date     date NOT NULL DEFAULT CURRENT_DATE,
  age_distribution  jsonb DEFAULT '{}',
  gender_split      jsonb DEFAULT '{}',
  top_countries     jsonb DEFAULT '[]',
  top_cities        jsonb DEFAULT '[]',
  top_languages     jsonb DEFAULT '[]',
  device_split      jsonb DEFAULT '{}',
  active_hours      jsonb DEFAULT '{}',
  active_days       jsonb DEFAULT '{}',
  total_followers   bigint DEFAULT 0,
  created_at        timestamptz DEFAULT now(),
  UNIQUE (workspace_id, platform, account_handle, snapshot_date)
);

ALTER TABLE analytics_audience ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "aa_select" ON analytics_audience;
CREATE POLICY "aa_select" ON analytics_audience FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "aa_insert" ON analytics_audience;
CREATE POLICY "aa_insert" ON analytics_audience FOR INSERT TO authenticated
  WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "aa_update" ON analytics_audience;
CREATE POLICY "aa_update" ON analytics_audience FOR UPDATE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "aa_delete" ON analytics_audience;
CREATE POLICY "aa_delete" ON analytics_audience FOR DELETE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

-- ── competitor_accounts ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS competitor_accounts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id     uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  platform         text NOT NULL,
  handle           text NOT NULL,
  display_name     text,
  profile_url      text,
  avatar_url       text,
  followers        bigint DEFAULT 0,
  notes            text,
  added_by         uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at       timestamptz DEFAULT now(),
  UNIQUE (workspace_id, platform, handle)
);

ALTER TABLE competitor_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ca_select" ON competitor_accounts;
CREATE POLICY "ca_select" ON competitor_accounts FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "ca_insert" ON competitor_accounts;
CREATE POLICY "ca_insert" ON competitor_accounts FOR INSERT TO authenticated
  WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "ca_update" ON competitor_accounts;
CREATE POLICY "ca_update" ON competitor_accounts FOR UPDATE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "ca_delete" ON competitor_accounts;
CREATE POLICY "ca_delete" ON competitor_accounts FOR DELETE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

-- ── competitor_snapshots ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS competitor_snapshots (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id        uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  competitor_id       uuid NOT NULL REFERENCES competitor_accounts(id) ON DELETE CASCADE,
  snapshot_date       date NOT NULL DEFAULT CURRENT_DATE,
  followers           bigint DEFAULT 0,
  posts_published     int DEFAULT 0,
  est_engagement      bigint DEFAULT 0,
  est_engagement_rate numeric(6,4) DEFAULT 0,
  est_reach           bigint DEFAULT 0,
  top_hashtags        text[],
  posting_frequency   numeric(4,1) DEFAULT 0,
  extra_data          jsonb DEFAULT '{}',
  created_at          timestamptz DEFAULT now(),
  UNIQUE (competitor_id, snapshot_date)
);

ALTER TABLE competitor_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cs_select" ON competitor_snapshots;
CREATE POLICY "cs_select" ON competitor_snapshots FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "cs_insert" ON competitor_snapshots;
CREATE POLICY "cs_insert" ON competitor_snapshots FOR INSERT TO authenticated
  WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "cs_update" ON competitor_snapshots;
CREATE POLICY "cs_update" ON competitor_snapshots FOR UPDATE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "cs_delete" ON competitor_snapshots;
CREATE POLICY "cs_delete" ON competitor_snapshots FOR DELETE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

-- ── custom_dashboards ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS custom_dashboards (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id     uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  created_by       uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name             text NOT NULL,
  description      text,
  widgets          jsonb NOT NULL DEFAULT '[]',
  share_token      text UNIQUE DEFAULT encode(gen_random_bytes(16), 'hex'),
  is_shared        boolean DEFAULT false,
  is_default       boolean DEFAULT false,
  created_at       timestamptz DEFAULT now(),
  updated_at       timestamptz DEFAULT now()
);

ALTER TABLE custom_dashboards ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cd_select" ON custom_dashboards;
CREATE POLICY "cd_select" ON custom_dashboards FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "cd_insert" ON custom_dashboards;
CREATE POLICY "cd_insert" ON custom_dashboards FOR INSERT TO authenticated
  WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active') AND created_by = auth.uid());

DROP POLICY IF EXISTS "cd_update" ON custom_dashboards;
CREATE POLICY "cd_update" ON custom_dashboards FOR UPDATE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "cd_delete" ON custom_dashboards;
CREATE POLICY "cd_delete" ON custom_dashboards FOR DELETE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

-- ── report_templates ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS report_templates (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id     uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  created_by       uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name             text NOT NULL,
  description      text,
  report_type      text NOT NULL DEFAULT 'monthly',
  sections         jsonb NOT NULL DEFAULT '[]',
  branding         jsonb NOT NULL DEFAULT '{}',
  is_default       boolean DEFAULT false,
  created_at       timestamptz DEFAULT now(),
  updated_at       timestamptz DEFAULT now()
);

ALTER TABLE report_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rt_select" ON report_templates;
CREATE POLICY "rt_select" ON report_templates FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "rt_insert" ON report_templates;
CREATE POLICY "rt_insert" ON report_templates FOR INSERT TO authenticated
  WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active') AND created_by = auth.uid());

DROP POLICY IF EXISTS "rt_update" ON report_templates;
CREATE POLICY "rt_update" ON report_templates FOR UPDATE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "rt_delete" ON report_templates;
CREATE POLICY "rt_delete" ON report_templates FOR DELETE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

-- ── scheduled_reports ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS scheduled_reports (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id     uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  template_id      uuid REFERENCES report_templates(id) ON DELETE SET NULL,
  created_by       uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name             text NOT NULL,
  frequency        text NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('daily','weekly','monthly','quarterly','half_yearly','yearly')),
  recipients       text[] NOT NULL DEFAULT '{}',
  next_run_at      timestamptz,
  last_sent_at     timestamptz,
  is_active        boolean DEFAULT true,
  report_config    jsonb DEFAULT '{}',
  created_at       timestamptz DEFAULT now(),
  updated_at       timestamptz DEFAULT now()
);

ALTER TABLE scheduled_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sr_select" ON scheduled_reports;
CREATE POLICY "sr_select" ON scheduled_reports FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "sr_insert" ON scheduled_reports;
CREATE POLICY "sr_insert" ON scheduled_reports FOR INSERT TO authenticated
  WITH CHECK (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active') AND created_by = auth.uid());

DROP POLICY IF EXISTS "sr_update" ON scheduled_reports;
CREATE POLICY "sr_update" ON scheduled_reports FOR UPDATE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

DROP POLICY IF EXISTS "sr_delete" ON scheduled_reports;
CREATE POLICY "sr_delete" ON scheduled_reports FOR DELETE TO authenticated
  USING (workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = auth.uid() AND status = 'active'));

-- ── Indexes ───────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_ans_workspace_date ON analytics_account_snapshots(workspace_id, snapshot_date DESC);
CREATE INDEX IF NOT EXISTS idx_ans_platform ON analytics_account_snapshots(workspace_id, platform, snapshot_date DESC);
CREATE INDEX IF NOT EXISTS idx_apm_workspace ON analytics_post_metrics(workspace_id, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_apm_platform ON analytics_post_metrics(workspace_id, platform, post_type);
CREATE INDEX IF NOT EXISTS idx_aa_workspace ON analytics_audience(workspace_id, platform, snapshot_date DESC);
CREATE INDEX IF NOT EXISTS idx_ca_workspace ON competitor_accounts(workspace_id, platform);
CREATE INDEX IF NOT EXISTS idx_cs_competitor ON competitor_snapshots(competitor_id, snapshot_date DESC);
CREATE INDEX IF NOT EXISTS idx_cd_workspace ON custom_dashboards(workspace_id);
CREATE INDEX IF NOT EXISTS idx_rt_workspace ON report_templates(workspace_id);
CREATE INDEX IF NOT EXISTS idx_sr_workspace ON scheduled_reports(workspace_id, next_run_at);
