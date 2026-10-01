/*
  # AI Engine Schema

  ## Overview
  Extends SocioVik with a modular AI generation engine supporting multiple providers.

  ## New Tables

  ### 1. ai_providers
  - Stores registered AI provider configurations (OpenAI, Gemini, etc.)
  - Controls which provider is default and active
  - Tracks health status and last tested time

  ### 2. ai_prompt_templates
  - Reusable prompt templates per content type and platform
  - Supports variable substitution tokens
  - User-owned or global (admin-created)

  ### 3. ai_drafts
  - Saved draft content before publishing or finalising
  - Linked to user and optional generation record

  ### 4. ai_content_library
  - Approved/saved content pieces for reuse
  - Tagged by platform, content type, category

  ### 5. ai_provider_logs
  - Per-request logs for provider usage monitoring
  - Stores tokens used, latency, provider, model, error if any

  ## Modified Tables
  - ai_generations: adds provider_id, model, content_type, platform columns (if not exist)

  ## Security
  - RLS on all new tables
  - Users own their drafts, library items, prompt templates
  - Provider configs readable by authenticated users (write restricted to admin via service role)
*/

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
  ON ai_providers FOR SELECT
  TO authenticated
  USING (true);

-- Insert default providers
INSERT INTO ai_providers (name, slug, description, is_enabled, is_default, supports_text, supports_image) VALUES
  ('OpenAI GPT-4o', 'openai', 'Advanced language model for high-quality text generation', true, true, true, false),
  ('Google Gemini', 'gemini', 'Google''s multimodal AI for text and vision tasks', false, false, true, false),
  ('OpenRouter', 'openrouter', 'Unified API gateway to 100+ AI models', false, false, true, false),
  ('Flux Image AI', 'flux', 'High-quality AI image generation', false, false, false, true),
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
  ON ai_prompt_templates FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR is_global = true);

CREATE POLICY "Users can insert own templates"
  ON ai_prompt_templates FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own templates"
  ON ai_prompt_templates FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete own templates"
  ON ai_prompt_templates FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- Insert default global prompt templates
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
  ON ai_drafts FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own drafts"
  ON ai_drafts FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own drafts"
  ON ai_drafts FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete own drafts"
  ON ai_drafts FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS ai_drafts_user_id_idx ON ai_drafts(user_id);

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
  ON ai_content_library FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert into own library"
  ON ai_content_library FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own library items"
  ON ai_content_library FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete own library items"
  ON ai_content_library FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS ai_content_library_user_id_idx ON ai_content_library(user_id);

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
  ON ai_provider_logs FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own provider logs"
  ON ai_provider_logs FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS ai_provider_logs_user_id_idx ON ai_provider_logs(user_id);
CREATE INDEX IF NOT EXISTS ai_provider_logs_provider_slug_idx ON ai_provider_logs(provider_slug);
CREATE INDEX IF NOT EXISTS ai_provider_logs_created_at_idx ON ai_provider_logs(created_at);

-- ============================================================
-- UPDATE ai_generations to support new fields
-- ============================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ai_generations' AND column_name = 'provider_slug') THEN
    ALTER TABLE ai_generations ADD COLUMN provider_slug text DEFAULT 'openai';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ai_generations' AND column_name = 'model') THEN
    ALTER TABLE ai_generations ADD COLUMN model text DEFAULT 'gpt-4o-mini';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ai_generations' AND column_name = 'content_type') THEN
    ALTER TABLE ai_generations ADD COLUMN content_type text DEFAULT 'post';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ai_generations' AND column_name = 'image_url') THEN
    ALTER TABLE ai_generations ADD COLUMN image_url text DEFAULT '';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ai_generations' AND column_name = 'is_saved') THEN
    ALTER TABLE ai_generations ADD COLUMN is_saved boolean DEFAULT false;
  END IF;
END $$;

-- ============================================================
-- TRIGGERS for updated_at
-- ============================================================
DROP TRIGGER IF EXISTS update_ai_prompt_templates_updated_at ON ai_prompt_templates;
CREATE TRIGGER update_ai_prompt_templates_updated_at
  BEFORE UPDATE ON ai_prompt_templates
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_ai_drafts_updated_at ON ai_drafts;
CREATE TRIGGER update_ai_drafts_updated_at
  BEFORE UPDATE ON ai_drafts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_ai_content_library_updated_at ON ai_content_library;
CREATE TRIGGER update_ai_content_library_updated_at
  BEFORE UPDATE ON ai_content_library
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_ai_providers_updated_at ON ai_providers;
CREATE TRIGGER update_ai_providers_updated_at
  BEFORE UPDATE ON ai_providers
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
