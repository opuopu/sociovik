/*
  # Full SocioVik Production Schema
  
  Complete schema setup including all tables, RLS policies, triggers,
  admin role support, n8n integration, analytics, and publishing logs.
*/

-- ============================================================
-- SUBSCRIPTIONS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  razorpay_subscription_id text UNIQUE,
  razorpay_customer_id text,
  plan text NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'essential', 'premium', 'ultimate')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled', 'paused', 'expired', 'pending')),
  amount integer DEFAULT 0,
  currency text DEFAULT 'INR',
  billing_cycle text DEFAULT 'monthly',
  current_period_start timestamptz DEFAULT now(),
  current_period_end timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own subscriptions"
  ON subscriptions FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own subscriptions"
  ON subscriptions FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own subscriptions"
  ON subscriptions FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS subscriptions_user_id_idx ON subscriptions(user_id);

-- ============================================================
-- TOKEN USAGE TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS token_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tokens_consumed integer NOT NULL DEFAULT 50,
  action_type text NOT NULL DEFAULT 'generation',
  generation_id uuid,
  metadata jsonb DEFAULT '{}',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE token_usage ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own token usage"
  ON token_usage FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own token usage"
  ON token_usage FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Service role can insert token usage"
  ON token_usage FOR INSERT TO service_role WITH CHECK (true);

CREATE INDEX IF NOT EXISTS token_usage_user_id_idx ON token_usage(user_id);
CREATE INDEX IF NOT EXISTS token_usage_created_at_idx ON token_usage(created_at);

-- ============================================================
-- AI GENERATIONS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS ai_generations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  prompt text NOT NULL,
  output text DEFAULT '',
  image_url text DEFAULT '',
  platform text DEFAULT 'general',
  content_type text DEFAULT 'post',
  generation_type text DEFAULT 'post',
  provider_slug text DEFAULT 'openai',
  model text DEFAULT 'gpt-4o-mini',
  tokens_used integer DEFAULT 50,
  is_saved boolean DEFAULT false,
  status text DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'failed')),
  metadata jsonb DEFAULT '{}',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE ai_generations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own generations"
  ON ai_generations FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own generations"
  ON ai_generations FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own generations"
  ON ai_generations FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Service role can insert generations"
  ON ai_generations FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY "Service role can update generations"
  ON ai_generations FOR UPDATE TO service_role USING (true);

CREATE INDEX IF NOT EXISTS ai_generations_user_id_idx ON ai_generations(user_id);
CREATE INDEX IF NOT EXISTS ai_generations_created_at_idx ON ai_generations(created_at);

-- ============================================================
-- SOCIAL ACCOUNTS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS social_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  brand_id uuid,
  platform text NOT NULL,
  external_id text DEFAULT '',
  page_id text DEFAULT '',
  account_username text NOT NULL DEFAULT '',
  account_display_name text DEFAULT '',
  account_avatar_url text DEFAULT '',
  access_token text DEFAULT '',
  refresh_token text DEFAULT '',
  token_type text DEFAULT 'Bearer',
  scope text DEFAULT '',
  connection_status text DEFAULT 'connected',
  is_active boolean DEFAULT true,
  followers_count integer DEFAULT 0,
  following_count integer DEFAULT 0,
  posts_count integer DEFAULT 0,
  profile_url text DEFAULT '',
  bio text DEFAULT '',
  extra_data jsonb DEFAULT '{}',
  token_expires_at timestamptz,
  last_synced_at timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE social_accounts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own social accounts"
  ON social_accounts FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own social accounts"
  ON social_accounts FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own social accounts"
  ON social_accounts FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete own social accounts"
  ON social_accounts FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Service role can manage social accounts"
  ON social_accounts FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS social_accounts_user_id_idx ON social_accounts(user_id);

-- ============================================================
-- SCHEDULED POSTS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS scheduled_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  social_account_id uuid REFERENCES social_accounts(id) ON DELETE SET NULL,
  content text NOT NULL,
  media_urls text[] DEFAULT '{}',
  platform text NOT NULL,
  scheduled_at timestamptz NOT NULL,
  published_at timestamptz,
  status text DEFAULT 'scheduled' CHECK (status IN ('draft', 'scheduled', 'published', 'failed', 'cancelled')),
  error_message text DEFAULT '',
  metadata jsonb DEFAULT '{}',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE scheduled_posts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own scheduled posts"
  ON scheduled_posts FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own scheduled posts"
  ON scheduled_posts FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own scheduled posts"
  ON scheduled_posts FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete own scheduled posts"
  ON scheduled_posts FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS scheduled_posts_user_id_idx ON scheduled_posts(user_id);
CREATE INDEX IF NOT EXISTS scheduled_posts_scheduled_at_idx ON scheduled_posts(scheduled_at);

-- ============================================================
-- AI PROVIDERS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS ai_providers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  slug text NOT NULL UNIQUE,
  description text DEFAULT '',
  is_enabled boolean DEFAULT true,
  is_default boolean DEFAULT false,
  supports_text boolean DEFAULT true,
  supports_image boolean DEFAULT false,
  supports_video boolean DEFAULT false,
  health_status text DEFAULT 'unknown' CHECK (health_status IN ('healthy', 'degraded', 'down', 'unknown')),
  last_health_check timestamptz,
  total_requests integer DEFAULT 0,
  total_tokens_consumed bigint DEFAULT 0,
  error_count integer DEFAULT 0,
  avg_latency_ms integer DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE ai_providers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can view providers"
  ON ai_providers FOR SELECT TO authenticated USING (true);
CREATE POLICY "Service role can manage providers"
  ON ai_providers FOR ALL TO service_role USING (true) WITH CHECK (true);

INSERT INTO ai_providers (name, slug, description, is_enabled, is_default, supports_text, supports_image) VALUES
  ('OpenAI GPT-4o', 'openai', 'Advanced language model for high-quality text generation', true, true, true, false),
  ('Google Gemini', 'gemini', 'Google''s multimodal AI for text and vision tasks', true, false, true, false),
  ('OpenRouter', 'openrouter', 'Unified API gateway to 100+ AI models', true, false, true, false),
  ('Flux Image AI', 'flux', 'High-quality AI image generation', true, false, false, true),
  ('Sagemind', 'sagemind', 'Specialized AI for social media content', false, false, true, false),
  ('NanoBanana', 'nanobanana', 'Fast, lightweight AI for quick generations', false, false, true, false)
ON CONFLICT (slug) DO NOTHING;

-- ============================================================
-- AI PROMPT TEMPLATES TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS ai_prompt_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text DEFAULT '',
  content_type text NOT NULL DEFAULT 'post',
  platform text NOT NULL DEFAULT 'general',
  template_text text NOT NULL,
  variables jsonb DEFAULT '[]',
  is_global boolean DEFAULT false,
  use_count integer DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE ai_prompt_templates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own and global templates"
  ON ai_prompt_templates FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR is_global = true);
CREATE POLICY "Users can insert own templates"
  ON ai_prompt_templates FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own templates"
  ON ai_prompt_templates FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete own templates"
  ON ai_prompt_templates FOR DELETE TO authenticated USING (auth.uid() = user_id);

INSERT INTO ai_prompt_templates (user_id, name, description, content_type, platform, template_text, variables, is_global) VALUES
  (NULL, 'Viral Twitter Post', 'Craft a high-engagement tweet', 'post', 'twitter', 'Write a viral, engaging tweet about: {{topic}}. Tone: {{tone}}. Include relevant hashtags. Max 280 characters.', '["topic", "tone"]', true),
  (NULL, 'Instagram Caption', 'Engaging Instagram caption with hashtags', 'caption', 'instagram', 'Write an engaging Instagram caption for a post about: {{topic}}. Brand tone: {{tone}}. Include 10-15 relevant hashtags. Add a compelling call-to-action.', '["topic", "tone"]', true),
  (NULL, 'LinkedIn Article Hook', 'Professional LinkedIn post opener', 'post', 'linkedin', 'Write a compelling LinkedIn post about: {{topic}}. Make it professional yet personal. Include insights, a story or lesson, and end with a thought-provoking question.', '["topic"]', true),
  (NULL, 'YouTube Description', 'SEO-optimized video description', 'description', 'youtube', 'Write an SEO-optimized YouTube video description for a video about: {{topic}}. Include timestamps placeholder, keywords: {{keywords}}, and a subscribe CTA.', '["topic", "keywords"]', true),
  (NULL, 'Ad Copy - Conversion', 'High-converting ad copy', 'ad_copy', 'general', 'Write compelling ad copy for: {{product}}. Target audience: {{audience}}. Key benefit: {{benefit}}. Include a strong headline, body copy, and CTA. Make it persuasive and urgent.', '["product", "audience", "benefit"]', true),
  (NULL, 'Content Calendar Week', 'Weekly content plan', 'content_calendar', 'general', 'Create a 7-day content calendar for {{brand}} in the {{niche}} niche. Include post ideas for each day with content type, platform, caption theme, and hashtag strategy.', '["brand", "niche"]', true)
ON CONFLICT DO NOTHING;

-- ============================================================
-- AI DRAFTS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS ai_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  generation_id uuid REFERENCES ai_generations(id) ON DELETE SET NULL,
  title text DEFAULT 'Untitled Draft',
  content text NOT NULL,
  platform text DEFAULT 'general',
  content_type text DEFAULT 'post',
  status text DEFAULT 'draft' CHECK (status IN ('draft', 'ready', 'archived')),
  metadata jsonb DEFAULT '{}',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE ai_drafts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own drafts"
  ON ai_drafts FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own drafts"
  ON ai_drafts FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own drafts"
  ON ai_drafts FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete own drafts"
  ON ai_drafts FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- ============================================================
-- AI CONTENT LIBRARY TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS ai_content_library (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  generation_id uuid REFERENCES ai_generations(id) ON DELETE SET NULL,
  title text DEFAULT '',
  content text NOT NULL,
  platform text DEFAULT 'general',
  content_type text DEFAULT 'post',
  tags text[] DEFAULT '{}',
  is_favourite boolean DEFAULT false,
  use_count integer DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE ai_content_library ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own library"
  ON ai_content_library FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can insert into own library"
  ON ai_content_library FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own library items"
  ON ai_content_library FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete own library items"
  ON ai_content_library FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- ============================================================
-- AI PROVIDER LOGS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS ai_provider_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  generation_id uuid REFERENCES ai_generations(id) ON DELETE SET NULL,
  provider_slug text NOT NULL,
  model text DEFAULT '',
  content_type text DEFAULT 'post',
  platform text DEFAULT 'general',
  prompt_tokens integer DEFAULT 0,
  completion_tokens integer DEFAULT 0,
  total_tokens integer DEFAULT 0,
  latency_ms integer DEFAULT 0,
  status text DEFAULT 'success' CHECK (status IN ('success', 'error', 'timeout')),
  error_message text DEFAULT '',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE ai_provider_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own provider logs"
  ON ai_provider_logs FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Service role can insert provider logs"
  ON ai_provider_logs FOR INSERT TO service_role WITH CHECK (true);

CREATE INDEX IF NOT EXISTS ai_provider_logs_user_id_idx ON ai_provider_logs(user_id);
CREATE INDEX IF NOT EXISTS ai_provider_logs_provider_slug_idx ON ai_provider_logs(provider_slug);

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
  ON brands FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete own brands"
  ON brands FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS brands_user_id_idx ON brands(user_id);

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
CREATE POLICY "Service role can manage oauth states"
  ON platform_oauth_state FOR ALL TO service_role USING (true) WITH CHECK (true);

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
  title text DEFAULT '',
  content text NOT NULL,
  media_urls text[] DEFAULT '{}',
  link_url text DEFAULT '',
  hashtags text[] DEFAULT '{}',
  platform text NOT NULL,
  content_type text DEFAULT 'post',
  status text DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'queued', 'publishing', 'published', 'failed', 'cancelled')),
  scheduled_at timestamptz,
  published_at timestamptz,
  external_post_id text DEFAULT '',
  external_permalink text DEFAULT '',
  platform_response jsonb DEFAULT '{}',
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
  ON publishing_posts FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete own posts"
  ON publishing_posts FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Service role can manage posts"
  ON publishing_posts FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS publishing_posts_user_id_idx ON publishing_posts(user_id);
CREATE INDEX IF NOT EXISTS publishing_posts_status_idx ON publishing_posts(status);
CREATE INDEX IF NOT EXISTS publishing_posts_scheduled_at_idx ON publishing_posts(scheduled_at);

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
  ON publishing_queue FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Service role can manage queue"
  ON publishing_queue FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS publishing_queue_status_idx ON publishing_queue(status, process_after);

-- ============================================================
-- ADD ADMIN ROLE AND NEW COLUMNS TO users_profile
-- ============================================================
ALTER TABLE users_profile ADD COLUMN IF NOT EXISTS is_admin boolean DEFAULT false;
ALTER TABLE users_profile ADD COLUMN IF NOT EXISTS n8n_webhook_url text DEFAULT '';
ALTER TABLE users_profile ADD COLUMN IF NOT EXISTS simultaneous_generations integer DEFAULT 1;

-- ============================================================
-- N8N CONFIG TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS n8n_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  webhook_base_url text DEFAULT '',
  webhook_secret text DEFAULT '',
  enabled boolean DEFAULT false,
  platform_workflows jsonb DEFAULT '{}',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE n8n_config ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can read n8n config"
  ON n8n_config FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM users_profile
      WHERE users_profile.id = auth.uid()
      AND users_profile.is_admin = true
    )
  );

CREATE POLICY "Service role can manage n8n config"
  ON n8n_config FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ============================================================
-- PUBLISHING LOGS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS publishing_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users_profile(id) ON DELETE CASCADE,
  post_id uuid REFERENCES publishing_posts(id) ON DELETE SET NULL,
  social_account_id uuid REFERENCES social_accounts(id) ON DELETE SET NULL,
  platform text NOT NULL DEFAULT 'general',
  status text NOT NULL DEFAULT 'pending',
  request_payload jsonb DEFAULT '{}',
  response_payload jsonb DEFAULT '{}',
  error_message text DEFAULT '',
  n8n_triggered boolean DEFAULT false,
  n8n_execution_id text DEFAULT '',
  latency_ms integer DEFAULT 0,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE publishing_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own publishing logs"
  ON publishing_logs FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Service role can manage publishing logs"
  ON publishing_logs FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_publishing_logs_user_id ON publishing_logs(user_id);

-- ============================================================
-- ANALYTICS DATA TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS analytics_data (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users_profile(id) ON DELETE CASCADE,
  social_account_id uuid REFERENCES social_accounts(id) ON DELETE SET NULL,
  platform text NOT NULL,
  metric_date date NOT NULL,
  followers_count integer DEFAULT 0,
  impressions integer DEFAULT 0,
  reach integer DEFAULT 0,
  engagement integer DEFAULT 0,
  likes integer DEFAULT 0,
  comments integer DEFAULT 0,
  shares integer DEFAULT 0,
  clicks integer DEFAULT 0,
  synced_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now(),
  UNIQUE(social_account_id, metric_date)
);

ALTER TABLE analytics_data ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own analytics"
  ON analytics_data FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Service role can manage analytics"
  ON analytics_data FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_analytics_data_user_id ON analytics_data(user_id);

-- ============================================================
-- TRIGGERS
-- ============================================================
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_users_profile_updated_at ON users_profile;
CREATE TRIGGER update_users_profile_updated_at
  BEFORE UPDATE ON users_profile
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_subscriptions_updated_at ON subscriptions;
CREATE TRIGGER update_subscriptions_updated_at
  BEFORE UPDATE ON subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_social_accounts_updated_at ON social_accounts;
CREATE TRIGGER update_social_accounts_updated_at
  BEFORE UPDATE ON social_accounts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_publishing_posts_updated_at ON publishing_posts;
CREATE TRIGGER update_publishing_posts_updated_at
  BEFORE UPDATE ON publishing_posts FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_publishing_queue_updated_at ON publishing_queue;
CREATE TRIGGER update_publishing_queue_updated_at
  BEFORE UPDATE ON publishing_queue FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_brands_updated_at ON brands;
CREATE TRIGGER update_brands_updated_at
  BEFORE UPDATE ON brands FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ============================================================
-- AUTO-PROFILE CREATION ON SIGNUP
-- ============================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO public.users_profile (id, email, full_name, avatar_url, plan, token_bank)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', ''),
    COALESCE(NEW.raw_user_meta_data->>'avatar_url', NEW.raw_user_meta_data->>'picture', ''),
    'free',
    150
  )
  ON CONFLICT (id) DO UPDATE
    SET
      email = EXCLUDED.email,
      full_name = CASE WHEN public.users_profile.full_name = '' THEN EXCLUDED.full_name ELSE public.users_profile.full_name END,
      avatar_url = CASE WHEN public.users_profile.avatar_url = '' THEN EXCLUDED.avatar_url ELSE public.users_profile.avatar_url END,
      updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();

CREATE OR REPLACE FUNCTION public.handle_user_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  UPDATE public.users_profile
  SET
    email = NEW.email,
    full_name = CASE
      WHEN full_name = '' AND (NEW.raw_user_meta_data->>'full_name' IS NOT NULL OR NEW.raw_user_meta_data->>'name' IS NOT NULL)
      THEN COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', '')
      ELSE full_name
    END,
    avatar_url = CASE
      WHEN avatar_url = '' AND (NEW.raw_user_meta_data->>'avatar_url' IS NOT NULL OR NEW.raw_user_meta_data->>'picture' IS NOT NULL)
      THEN COALESCE(NEW.raw_user_meta_data->>'avatar_url', NEW.raw_user_meta_data->>'picture', '')
      ELSE avatar_url
    END,
    updated_at = now()
  WHERE id = NEW.id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_updated ON auth.users;
CREATE TRIGGER on_auth_user_updated
  AFTER UPDATE ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE public.handle_user_update();

-- ============================================================
-- SERVICE ROLE POLICIES for profile insertion from trigger
-- ============================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'users_profile' AND policyname = 'Service role can insert profile'
  ) THEN
    CREATE POLICY "Service role can insert profile"
      ON users_profile FOR INSERT TO service_role WITH CHECK (true);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'users_profile' AND policyname = 'Service role can update profile'
  ) THEN
    CREATE POLICY "Service role can update profile"
      ON users_profile FOR UPDATE TO service_role USING (true) WITH CHECK (true);
  END IF;
END $$;

-- ============================================================
-- INCREMENT PROVIDER STATS RPC
-- ============================================================
CREATE OR REPLACE FUNCTION public.increment_provider_stats(p_slug text, p_tokens integer, p_latency integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  UPDATE public.ai_providers
  SET
    total_requests = total_requests + 1,
    total_tokens_consumed = total_tokens_consumed + p_tokens,
    avg_latency_ms = CASE WHEN total_requests = 0 THEN p_latency ELSE (avg_latency_ms + p_latency) / 2 END,
    updated_at = now()
  WHERE slug = p_slug;
END;
$$;

-- ============================================================
-- TOKEN RESET FUNCTIONS
-- ============================================================
CREATE OR REPLACE FUNCTION public.reset_daily_tokens()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  UPDATE public.users_profile
  SET
    token_bank = 150,
    tokens_used_today = 0,
    last_daily_reset = now()
  WHERE
    plan = 'free'
    AND (last_daily_reset IS NULL OR last_daily_reset < now() - interval '24 hours');
END;
$$;

CREATE OR REPLACE FUNCTION public.reset_monthly_tokens()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  UPDATE public.users_profile
  SET
    token_bank = CASE plan
      WHEN 'essential' THEN 8500
      WHEN 'premium' THEN 25000
      WHEN 'ultimate' THEN 60000
      ELSE token_bank
    END,
    tokens_used_this_month = 0,
    last_monthly_reset = now()
  WHERE
    plan != 'free'
    AND (last_monthly_reset IS NULL OR last_monthly_reset < now() - interval '30 days');
END;
$$;

-- ============================================================
-- IS_ADMIN HELPER FUNCTION
-- ============================================================
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT COALESCE(
    (SELECT is_admin FROM public.users_profile WHERE id = auth.uid()),
    false
  );
$$;
