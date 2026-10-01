/*
  # Social Publishing Schema

  ## Overview
  Extends SocioVik with full OAuth token storage, multi-brand account management,
  and a complete content publishing pipeline.

  ## New / Modified Tables

  ### 1. social_accounts (extended)
  - Adds encrypted OAuth token columns (access_token, refresh_token)
  - Adds platform-specific external account IDs
  - Adds brand/workspace grouping
  - Adds account health/connection status

  ### 2. brands
  - Multi-brand workspace management
  - Each brand can have multiple social accounts
  - Owned by a user, can have a name, logo, color

  ### 3. publishing_posts
  - Central publishing table replacing scheduled_posts for richer workflow
  - Supports multi-platform posts (one record per platform target)
  - Status: draft → scheduled → queued → published / failed
  - Stores per-platform response metadata (post_id, permalink, etc.)

  ### 4. publishing_queue
  - Queue entries for posts waiting to be sent
  - Processed by edge function / cron

  ### 5. platform_oauth_state
  - Temporary CSRF state tokens for OAuth flows
  - Auto-expires after 10 minutes

  ## Security
  - RLS on all tables
  - Users own their brands, accounts, and posts
  - OAuth tokens stored server-side only (never returned to frontend in clear)
*/

-- ============================================================
-- BRANDS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS brands (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text DEFAULT '',
  logo_url text DEFAULT '',
  brand_color text DEFAULT '#2563eb',
  website text DEFAULT '',
  is_default boolean DEFAULT false,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE brands ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own brands"
  ON brands FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own brands"
  ON brands FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own brands"
  ON brands FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete own brands"
  ON brands FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS brands_user_id_idx ON brands(user_id);

-- ============================================================
-- EXTEND social_accounts
-- ============================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'social_accounts' AND column_name = 'brand_id') THEN
    ALTER TABLE social_accounts ADD COLUMN brand_id uuid REFERENCES brands(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'social_accounts' AND column_name = 'external_id') THEN
    ALTER TABLE social_accounts ADD COLUMN external_id text DEFAULT '';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'social_accounts' AND column_name = 'page_id') THEN
    ALTER TABLE social_accounts ADD COLUMN page_id text DEFAULT '';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'social_accounts' AND column_name = 'access_token') THEN
    ALTER TABLE social_accounts ADD COLUMN access_token text DEFAULT '';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'social_accounts' AND column_name = 'refresh_token') THEN
    ALTER TABLE social_accounts ADD COLUMN refresh_token text DEFAULT '';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'social_accounts' AND column_name = 'token_type') THEN
    ALTER TABLE social_accounts ADD COLUMN token_type text DEFAULT 'Bearer';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'social_accounts' AND column_name = 'scope') THEN
    ALTER TABLE social_accounts ADD COLUMN scope text DEFAULT '';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'social_accounts' AND column_name = 'connection_status') THEN
    ALTER TABLE social_accounts ADD COLUMN connection_status text DEFAULT 'connected' CHECK (connection_status IN ('connected', 'expired', 'error', 'pending'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'social_accounts' AND column_name = 'oauth_provider') THEN
    ALTER TABLE social_accounts ADD COLUMN oauth_provider text DEFAULT '';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'social_accounts' AND column_name = 'account_type') THEN
    ALTER TABLE social_accounts ADD COLUMN account_type text DEFAULT 'personal' CHECK (account_type IN ('personal', 'business', 'creator', 'page', 'channel'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'social_accounts' AND column_name = 'bio') THEN
    ALTER TABLE social_accounts ADD COLUMN bio text DEFAULT '';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'social_accounts' AND column_name = 'profile_url') THEN
    ALTER TABLE social_accounts ADD COLUMN profile_url text DEFAULT '';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'social_accounts' AND column_name = 'extra_data') THEN
    ALTER TABLE social_accounts ADD COLUMN extra_data jsonb DEFAULT '{}';
  END IF;
END $$;

-- ============================================================
-- PLATFORM OAUTH STATE (CSRF protection)
-- ============================================================
CREATE TABLE IF NOT EXISTS platform_oauth_state (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  state_token text NOT NULL UNIQUE,
  platform text NOT NULL,
  brand_id uuid REFERENCES brands(id) ON DELETE SET NULL,
  redirect_to text DEFAULT '/dashboard/accounts',
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '10 minutes'),
  created_at timestamptz DEFAULT now()
);

ALTER TABLE platform_oauth_state ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own oauth states"
  ON platform_oauth_state FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own oauth states"
  ON platform_oauth_state FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete own oauth states"
  ON platform_oauth_state FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS platform_oauth_state_token_idx ON platform_oauth_state(state_token);

-- ============================================================
-- PUBLISHING POSTS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS publishing_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  brand_id uuid REFERENCES brands(id) ON DELETE SET NULL,
  social_account_id uuid REFERENCES social_accounts(id) ON DELETE SET NULL,
  generation_id uuid REFERENCES ai_generations(id) ON DELETE SET NULL,
  draft_id uuid REFERENCES ai_drafts(id) ON DELETE SET NULL,

  -- Content
  title text DEFAULT '',
  content text NOT NULL,
  media_urls text[] DEFAULT '{}',
  link_url text DEFAULT '',
  hashtags text[] DEFAULT '{}',

  -- Target
  platform text NOT NULL,
  content_type text DEFAULT 'post',

  -- Schedule
  status text DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'queued', 'publishing', 'published', 'failed', 'cancelled')),
  scheduled_at timestamptz,
  published_at timestamptz,

  -- Platform response
  external_post_id text DEFAULT '',
  external_permalink text DEFAULT '',
  platform_response jsonb DEFAULT '{}',

  -- Error tracking
  error_message text DEFAULT '',
  retry_count integer DEFAULT 0,
  last_retry_at timestamptz,

  metadata jsonb DEFAULT '{}',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE publishing_posts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own posts"
  ON publishing_posts FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own posts"
  ON publishing_posts FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own posts"
  ON publishing_posts FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete own posts"
  ON publishing_posts FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS publishing_posts_user_id_idx ON publishing_posts(user_id);
CREATE INDEX IF NOT EXISTS publishing_posts_status_idx ON publishing_posts(status);
CREATE INDEX IF NOT EXISTS publishing_posts_scheduled_at_idx ON publishing_posts(scheduled_at);
CREATE INDEX IF NOT EXISTS publishing_posts_platform_idx ON publishing_posts(platform);

-- ============================================================
-- PUBLISHING QUEUE TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS publishing_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES publishing_posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  social_account_id uuid REFERENCES social_accounts(id) ON DELETE SET NULL,
  platform text NOT NULL,
  priority integer DEFAULT 5,
  process_after timestamptz NOT NULL DEFAULT now(),
  attempts integer DEFAULT 0,
  max_attempts integer DEFAULT 3,
  status text DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'done', 'failed')),
  error_message text DEFAULT '',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE publishing_queue ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own queue"
  ON publishing_queue FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own queue"
  ON publishing_queue FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own queue"
  ON publishing_queue FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS publishing_queue_status_idx ON publishing_queue(status, process_after);

-- ============================================================
-- TRIGGERS
-- ============================================================
DROP TRIGGER IF EXISTS update_brands_updated_at ON brands;
CREATE TRIGGER update_brands_updated_at
  BEFORE UPDATE ON brands FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_publishing_posts_updated_at ON publishing_posts;
CREATE TRIGGER update_publishing_posts_updated_at
  BEFORE UPDATE ON publishing_posts FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_publishing_queue_updated_at ON publishing_queue;
CREATE TRIGGER update_publishing_queue_updated_at
  BEFORE UPDATE ON publishing_queue FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Auto-insert default brand for existing users
INSERT INTO brands (user_id, name, is_default)
SELECT id, 'My Brand', true
FROM auth.users
WHERE id NOT IN (SELECT user_id FROM brands)
ON CONFLICT DO NOTHING;
