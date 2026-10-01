/*
  # Provider Registry — Routing, Failover & Logging Upgrade

  1. New columns on ai_providers
     - supported_content_types text[]  — ordered list of content types this provider handles
     - routing_priority integer        — lower number = tried first within a content-type group
     - success_count integer           — cumulative successful generations (for success rate)

  2. New columns on ai_provider_logs
     - is_fallback boolean             — true when this call was a fallback (not primary)
     - attempt_number integer          — 1 = first try, 2 = first fallback, etc.
     - fallback_chain text[]           — slugs that were tried before this one (ordered)

  3. Routing data
     TEXT generation (post, caption, hashtags, cta, ad_copy, campaign_ideas,
                       content_calendar, blog_ideas, description, keywords, video_concept):
       1st  → openai
       2nd  → gemini
       3rd  → openrouter

     IMAGE generation (image_variation, ai_image):
       1st  → flux
       2nd  → nanobanana

     IMAGE UPSCALING (image_upscaling):
       1st  → nanobanana

     VIDEO CONCEPTS (video_concept):
       1st  → gemini
       2nd  → openai

  Note: video_concept is listed in both text and video groups intentionally.
        The edge function uses routing_priority within the matched rows.
*/

-- ── ai_providers additions ────────────────────────────────────────────────────

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ai_providers' AND column_name='supported_content_types') THEN
    ALTER TABLE ai_providers ADD COLUMN supported_content_types text[] DEFAULT '{}';
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ai_providers' AND column_name='routing_priority') THEN
    ALTER TABLE ai_providers ADD COLUMN routing_priority integer DEFAULT 99;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ai_providers' AND column_name='success_count') THEN
    ALTER TABLE ai_providers ADD COLUMN success_count integer DEFAULT 0;
  END IF;
END $$;

-- ── ai_provider_logs additions ────────────────────────────────────────────────

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ai_provider_logs' AND column_name='is_fallback') THEN
    ALTER TABLE ai_provider_logs ADD COLUMN is_fallback boolean DEFAULT false;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ai_provider_logs' AND column_name='attempt_number') THEN
    ALTER TABLE ai_provider_logs ADD COLUMN attempt_number integer DEFAULT 1;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ai_provider_logs' AND column_name='fallback_chain') THEN
    ALTER TABLE ai_provider_logs ADD COLUMN fallback_chain text[] DEFAULT '{}';
  END IF;
END $$;

-- ── Set routing data for each provider ────────────────────────────────────────

UPDATE ai_providers SET
  supported_content_types = ARRAY[
    'post','caption','description','hashtags','keywords','cta',
    'ad_copy','campaign_ideas','content_calendar','blog_ideas','video_concept'
  ],
  routing_priority = 1,
  supports_text = true,
  supports_image = false
WHERE slug = 'openai';

UPDATE ai_providers SET
  supported_content_types = ARRAY[
    'post','caption','description','hashtags','keywords','cta',
    'ad_copy','campaign_ideas','content_calendar','blog_ideas','video_concept'
  ],
  routing_priority = 2,
  supports_text = true,
  supports_image = false
WHERE slug = 'gemini';

UPDATE ai_providers SET
  supported_content_types = ARRAY[
    'post','caption','description','hashtags','keywords','cta',
    'ad_copy','campaign_ideas','content_calendar','blog_ideas'
  ],
  routing_priority = 3,
  supports_text = true,
  supports_image = false
WHERE slug = 'openrouter';

UPDATE ai_providers SET
  supported_content_types = ARRAY['image_variation','ai_image'],
  routing_priority = 1,
  supports_text = false,
  supports_image = true
WHERE slug = 'flux';

UPDATE ai_providers SET
  supported_content_types = ARRAY['image_variation','ai_image','image_upscaling'],
  routing_priority = 2,
  supports_text = false,
  supports_image = true
WHERE slug = 'nanobanana';

-- ── GIN index on supported_content_types for fast @> lookups ─────────────────

CREATE INDEX IF NOT EXISTS idx_ai_providers_content_types
  ON ai_providers USING GIN (supported_content_types);

-- ── Update increment_provider_stats to also increment success_count ───────────

CREATE OR REPLACE FUNCTION public.increment_provider_stats(
  p_slug text,
  p_tokens integer,
  p_latency integer
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE ai_providers SET
    total_requests        = total_requests + 1,
    total_tokens_consumed = total_tokens_consumed + p_tokens,
    avg_latency_ms        = CASE WHEN total_requests = 0 THEN p_latency
                                 ELSE (avg_latency_ms * total_requests + p_latency) / (total_requests + 1)
                            END,
    success_count         = success_count + 1
  WHERE slug = p_slug;
END;
$$;

-- Re-grant after replacement (PUBLIC was revoked previously — keep it revoked)
REVOKE EXECUTE ON FUNCTION public.increment_provider_stats(text, integer, integer) FROM PUBLIC;
