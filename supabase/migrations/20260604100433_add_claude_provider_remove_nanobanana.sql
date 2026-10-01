/*
  # Add Claude (Anthropic) as AI provider, remove NanoBanana

  1. Delete NanoBanana — disabled, no model configured, no API key in use
  2. Insert Claude (Anthropic) as a new text-generation provider
     - Routing priority 1 — highest priority for text types
     - Supports all text content types
     - Model: claude-3-5-haiku-20241022 (fast, cost-efficient)
  3. Move OpenAI to priority 2, Gemini to priority 3, OpenRouter to priority 4
     so Claude is tried first for all text generation
*/

-- Remove NanoBanana (disabled, no model, no value)
DELETE FROM ai_providers WHERE slug = 'nanobanana';

-- Insert Claude/Anthropic provider
INSERT INTO ai_providers (
  name, slug, description, is_enabled, is_default,
  supports_text, supports_image, supports_video,
  health_status, model_id, api_key,
  routing_priority,
  supported_content_types
) VALUES (
  'Claude (Anthropic)',
  'claude',
  'Anthropic Claude Haiku — Fast, reliable, high-quality text generation',
  true,
  false,
  true, false, false,
  'unknown',
  'claude-3-5-haiku-20241022',
  NULL,
  1,
  ARRAY[
    'post','caption','description','hashtags','keywords','cta',
    'ad_copy','campaign_ideas','content_calendar','blog_ideas','video_concept'
  ]
) ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  model_id = EXCLUDED.model_id,
  routing_priority = EXCLUDED.routing_priority,
  supported_content_types = EXCLUDED.supported_content_types,
  supports_text = EXCLUDED.supports_text;

-- Shift existing text provider priorities down so Claude is P1
UPDATE ai_providers SET routing_priority = 2 WHERE slug = 'openai';
UPDATE ai_providers SET routing_priority = 3 WHERE slug = 'gemini';
UPDATE ai_providers SET routing_priority = 4 WHERE slug = 'openrouter';
-- Flux stays as image P1
UPDATE ai_providers SET routing_priority = 1 WHERE slug = 'flux';

-- Update OpenRouter to a currently-active free model
UPDATE ai_providers SET model_id = 'google/gemma-2-9b-it:free' WHERE slug = 'openrouter';
