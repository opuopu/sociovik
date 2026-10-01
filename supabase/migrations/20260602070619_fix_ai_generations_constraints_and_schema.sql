/*
  # Fix AI Generations Table Constraints and Schema

  1. Problem
    - ai_generations.platform has a CHECK constraint limiting to only 6 platforms
    - ai_generations.generation_type has a CHECK constraint limiting to only 6 types
    - Both need to support the full set used by the app (15+ platforms, 12+ content types)

  2. Changes
    - Drop the restrictive CHECK constraints on platform and generation_type columns
    - Add broader platform support
    - Ensure users_profile trigger exists for auto-creating profile on signup

  3. Auto-profile creation
    - Add/fix trigger so new auth.users automatically get a users_profile row
*/

-- Fix platform constraint on ai_generations (drop old, allow all platforms)
ALTER TABLE ai_generations DROP CONSTRAINT IF EXISTS ai_generations_platform_check;
ALTER TABLE ai_generations ADD CONSTRAINT ai_generations_platform_check
  CHECK (platform = ANY (ARRAY[
    'general','twitter','instagram','linkedin','facebook','youtube',
    'threads','tiktok','pinterest','whatsapp','telegram',
    'sharechat','moj','josh','chingari'
  ]));

-- Fix generation_type constraint (drop old, allow all content types)
ALTER TABLE ai_generations DROP CONSTRAINT IF EXISTS ai_generations_generation_type_check;
ALTER TABLE ai_generations ADD CONSTRAINT ai_generations_generation_type_check
  CHECK (generation_type = ANY (ARRAY[
    'post','caption','description','hashtags','keywords','cta',
    'ad_copy','campaign_ideas','content_calendar','blog_ideas',
    'video_concept','ai_image','image_variation','hashtag','reply','thread','bio'
  ]));

-- Fix content_type column (same fix)
ALTER TABLE ai_generations DROP CONSTRAINT IF EXISTS ai_generations_content_type_check;

-- Fix social_accounts platform constraint to allow all platforms
ALTER TABLE social_accounts DROP CONSTRAINT IF EXISTS social_accounts_platform_check;
ALTER TABLE social_accounts ADD CONSTRAINT social_accounts_platform_check
  CHECK (platform = ANY (ARRAY[
    'twitter','instagram','linkedin','facebook','youtube','tiktok',
    'threads','pinterest','whatsapp','telegram','sharechat','moj','josh','chingari'
  ]));

-- Fix scheduled_posts platform constraint
ALTER TABLE scheduled_posts DROP CONSTRAINT IF EXISTS scheduled_posts_platform_check;
ALTER TABLE scheduled_posts ADD CONSTRAINT scheduled_posts_platform_check
  CHECK (platform = ANY (ARRAY[
    'twitter','instagram','linkedin','facebook','youtube','tiktok',
    'threads','pinterest','whatsapp','telegram','sharechat','moj','josh','chingari'
  ]));

-- Create or replace the function that auto-creates a user profile on signup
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

-- Create trigger if it doesn't exist
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();

-- Also handle Google OAuth updates (updates existing users' avatar/name from Google)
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

-- Ensure RLS policies allow users to read their own profile (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'users_profile' AND policyname = 'Users can read own profile'
  ) THEN
    CREATE POLICY "Users can read own profile"
      ON users_profile FOR SELECT TO authenticated
      USING (auth.uid() = id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'users_profile' AND policyname = 'Users can update own profile'
  ) THEN
    CREATE POLICY "Users can update own profile"
      ON users_profile FOR UPDATE TO authenticated
      USING (auth.uid() = id)
      WITH CHECK (auth.uid() = id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'users_profile' AND policyname = 'Service role can insert profile'
  ) THEN
    CREATE POLICY "Service role can insert profile"
      ON users_profile FOR INSERT TO service_role
      WITH CHECK (true);
  END IF;
END $$;

-- Token daily reset function - resets token_bank for free users every day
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

-- Monthly reset for paid users
CREATE OR REPLACE FUNCTION public.reset_monthly_tokens()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  UPDATE public.users_profile
  SET
    token_bank = CASE plan
      WHEN 'essential' THEN 25000
      WHEN 'premium' THEN 75000
      WHEN 'ultimate' THEN 180000
      ELSE token_bank
    END,
    tokens_used_this_month = 0,
    last_monthly_reset = now()
  WHERE
    plan != 'free'
    AND (last_monthly_reset IS NULL OR last_monthly_reset < now() - interval '30 days');
END;
$$;

-- Increment provider stats RPC (used by ai-generate edge function)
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
