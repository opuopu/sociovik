/*
# Fal.ai Provider Registry — Sole AI Provider

## Purpose
Registers Fal.ai as the ONLY AI provider for the platform. Removes all other providers
(OpenAI, Gemini, Claude, OpenRouter) and replaces them with Fal.ai model endpoints.

## Changes
1. Disables all existing non-Fal.ai providers
2. Inserts a single "fal" provider with the FAL_KEY
3. Creates a new `fal_models` registry table mapping all supported Fal.ai models
   for image, video, and audio generation
4. Adds `studio_type` column to `ai_generations` for tracking which studio produced output
5. Adds `fal_model_id` column to `ai_generations` for tracking which Fal.ai model was used

## New Table: fal_models
- Registry of all Fal.ai models available in the AI Studio
- Categories: image, video, audio, text
- Each model has: fal_endpoint, display_name, category, capabilities, default params
- `is_active` flag to enable/disable individual models

## Security
- RLS enabled on fal_models
- Authenticated users can read active models
- Service role can manage models
*/

-- Disable all existing providers
UPDATE ai_providers SET is_enabled = false WHERE slug != 'fal';

-- Insert or update Fal.ai as the sole provider
INSERT INTO ai_providers (slug, name, api_key, model_id, is_enabled, is_default, routing_priority, supported_content_types, health_status)
VALUES (
  'fal',
  'Fal.ai',
  '37f5e8c0-24e7-45fd-8f90-9b3654d2d7d1:d6453d46dd53b296c3c8b5c5ca517d5d',
  'fal-ai/flux-pro/v1.1',
  true,
  true,
  1,
  ARRAY['post','caption','description','hashtags','keywords','cta','ad_copy','campaign_ideas','content_calendar','blog_ideas','video_concept','ai_image','image_variation','agent_text','tts','music','sfx','video_t2v','video_i2v','voice_clone'],
  'healthy'
)
ON CONFLICT (slug) DO UPDATE SET
  api_key = EXCLUDED.api_key,
  is_enabled = true,
  is_default = true,
  routing_priority = 1,
  health_status = 'healthy';

-- Add studio_type column to ai_generations
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ai_generations' AND column_name = 'studio_type') THEN
    ALTER TABLE ai_generations ADD COLUMN studio_type text DEFAULT 'text';
  END IF;
END $$;

-- Add fal_model_id column to ai_generations
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ai_generations' AND column_name = 'fal_model_id') THEN
    ALTER TABLE ai_generations ADD COLUMN fal_model_id text;
  END IF;
END $$;

-- Add output_url column to ai_generations for media outputs
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ai_generations' AND column_name = 'output_url') THEN
    ALTER TABLE ai_generations ADD COLUMN output_url text;
  END IF;
END $$;

-- ==================== FAL MODELS REGISTRY TABLE ====================

CREATE TABLE IF NOT EXISTS fal_models (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  model_key text UNIQUE NOT NULL,
  display_name text NOT NULL,
  category text NOT NULL CHECK (category IN ('image', 'video', 'audio', 'text')),
  fal_endpoint text NOT NULL,
  description text DEFAULT '',
  capabilities jsonb DEFAULT '[]'::jsonb,
  default_params jsonb DEFAULT '{}'::jsonb,
  token_cost integer DEFAULT 50,
  is_active boolean DEFAULT true,
  sort_order integer DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE fal_models ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "fal_models_select" ON fal_models;
CREATE POLICY "fal_models_select" ON fal_models FOR SELECT TO authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS "fal_models_service" ON fal_models;
CREATE POLICY "fal_models_service" ON fal_models FOR ALL TO service_role
  USING (true) WITH CHECK (true);

-- ==================== INSERT ALL FAL.AI MODELS ====================

-- IMAGE MODELS
INSERT INTO fal_models (model_key, display_name, category, fal_endpoint, description, capabilities, default_params, token_cost, sort_order) VALUES
('flux-kontext-max', 'Flux Kontext Max', 'image', 'fal-ai/flux-pro/kontext/max', 'Highest quality Flux model with context understanding', '["text-to-image","image-to-image","inpainting","variation"]', '{"num_images":1,"guidance_scale":3.5}', 50, 1),
('flux-kontext-pro', 'Flux Kontext Pro', 'image', 'fal-ai/flux-pro/kontext', 'Professional grade Flux with editing capabilities', '["text-to-image","image-to-image","inpainting","variation"]', '{"num_images":1,"guidance_scale":3.5}', 50, 2),
('flux-dev', 'Flux Dev', 'image', 'fal-ai/flux/dev', 'Open-source Flux model for high quality generation', '["text-to-image","image-to-image"]', '{"num_images":1,"guidance_scale":3.5}', 50, 3),
('flux-schnell', 'Flux Schnell', 'image', 'fal-ai/flux/schnell', 'Fastest Flux model for rapid drafts', '["text-to-image"]', '{"num_images":1,"guidance_scale":0}', 30, 4),
('ideogram-v3', 'Ideogram v3', 'image', 'fal-ai/ideogram/v3', 'Best for text-in-image and typography', '["text-to-image"]', '{"num_images":1}', 50, 5),
('recraft-v3', 'Recraft V3', 'image', 'fal-ai/recraft-v3', 'Design-focused model for graphics and illustrations', '["text-to-image"]', '{"num_images":1}', 50, 6),
('seedream-4', 'Seedream 4', 'image', 'fal-ai/seedream/v4', 'High fidelity artistic generation', '["text-to-image","image-to-image"]', '{"num_images":1}', 50, 7),
('nano-banana', 'Nano Banana', 'image', 'fal-ai/nano-banana', 'Fast lightweight generation', '["text-to-image"]', '{"num_images":1}', 30, 8),
('krea-image', 'Krea', 'image', 'fal-ai/krea', 'Creative AI with real-time generation', '["text-to-image","image-to-image"]', '{"num_images":1}', 50, 9),
('gpt-image', 'GPT Image', 'image', 'fal-ai/gpt-image', 'GPT-powered image generation', '["text-to-image"]', '{"num_images":1}', 50, 10),
('black-forest-flux', 'Black Forest Flux', 'image', 'fal-ai/black-forest-labs/flux-1.1-pro', 'Black Forest Labs professional Flux', '["text-to-image","image-to-image"]', '{"num_images":1,"guidance_scale":3.5}', 50, 11),
('hidream', 'HiDream', 'image', 'fal-ai/hidream', 'High resolution dreamlike generation', '["text-to-image"]', '{"num_images":1}', 50, 12),
('qwen-image', 'Qwen Image', 'image', 'fal-ai/qwen-image', 'Qwen multimodal image generation', '["text-to-image"]', '{"num_images":1}', 50, 13),
('auto-image', 'Auto Model', 'image', 'fal-ai/flux/dev', 'Intelligently selects the best model for your prompt', '["text-to-image"]', '{"num_images":1}', 50, 14)
ON CONFLICT (model_key) DO UPDATE SET
  display_name = EXCLUDED.display_name,
  fal_endpoint = EXCLUDED.fal_endpoint,
  capabilities = EXCLUDED.capabilities,
  is_active = true;

-- VIDEO MODELS
INSERT INTO fal_models (model_key, display_name, category, fal_endpoint, description, capabilities, default_params, token_cost, sort_order) VALUES
('kling-25-turbo', 'Kling 2.5 Turbo', 'video', 'fal-ai/kling/v2.5-turbo', 'Fast Kling video generation', '["text-to-video","image-to-video"]', '{"duration":"5s","aspect_ratio":"16:9"}', 300, 1),
('kling-pro', 'Kling Pro', 'video', 'fal-ai/kling/v1.6-pro', 'Professional Kling with motion control', '["text-to-video","image-to-video"]', '{"duration":"5s","aspect_ratio":"16:9"}', 300, 2),
('veo-3', 'Veo 3', 'video', 'fal-ai/veo/v3', 'Google Veo 3 video generation', '["text-to-video","image-to-video"]', '{"duration":"8s","aspect_ratio":"16:9"}', 300, 3),
('wan-22', 'Wan 2.2', 'video', 'fal-ai/wan/v2.2', 'Wan 2.2 video model', '["text-to-video","image-to-video"]', '{"duration":"5s","aspect_ratio":"16:9"}', 300, 4),
('seedance', 'Seedance', 'video', 'fal-ai/seedance', 'Dance-like motion video generation', '["text-to-video","image-to-video"]', '{"duration":"5s","aspect_ratio":"16:9"}', 300, 5),
('hailuo', 'Hailuo', 'video', 'fal-ai/hailuo', 'Hailuo video generation', '["text-to-video","image-to-video"]', '{"duration":"6s","aspect_ratio":"16:9"}', 300, 6),
('luma-ray-2', 'Luma Ray 2', 'video', 'fal-ai/luma/ray/v2', 'Luma Ray 2 with realistic motion', '["text-to-video","image-to-video"]', '{"duration":"5s","aspect_ratio":"16:9"}', 300, 7),
('pixverse', 'PixVerse', 'video', 'fal-ai/pixverse', 'PixVerse video generation', '["text-to-video","image-to-video"]', '{"duration":"5s","aspect_ratio":"16:9"}', 300, 8),
('minimax', 'MiniMax', 'video', 'fal-ai/minimax', 'MiniMax video generation', '["text-to-video","image-to-video"]', '{"duration":"6s","aspect_ratio":"16:9"}', 300, 9),
('happy-horse', 'Happy Horse', 'video', 'fal-ai/happy-horse', 'Happy Horse video generation', '["text-to-video","image-to-video"]', '{"duration":"5s","aspect_ratio":"16:9"}', 300, 10),
('ltx-video', 'LTX Video', 'video', 'fal-ai/ltx-video', 'LTX fast video generation', '["text-to-video","image-to-video"]', '{"duration":"5s","aspect_ratio":"16:9"}', 200, 11),
('auto-video', 'Auto Model', 'video', 'fal-ai/kling/v2.5-turbo', 'Intelligently selects the best video model', '["text-to-video","image-to-video"]', '{"duration":"5s","aspect_ratio":"16:9"}', 300, 12)
ON CONFLICT (model_key) DO UPDATE SET
  display_name = EXCLUDED.display_name,
  fal_endpoint = EXCLUDED.fal_endpoint,
  capabilities = EXCLUDED.capabilities,
  is_active = true;

-- AUDIO MODELS
INSERT INTO fal_models (model_key, display_name, category, fal_endpoint, description, capabilities, default_params, token_cost, sort_order) VALUES
('elevenlabs', 'ElevenLabs', 'audio', 'fal-ai/elevenlabs', 'Premium TTS and voice cloning', '["text-to-speech","voice-clone"]', '{"voice":"rachel","stability":0.5}', 100, 1),
('playai', 'PlayAI', 'audio', 'fal-ai/playai', 'PlayAI text-to-speech', '["text-to-speech"]', '{"voice":"default"}', 100, 2),
('fish-speech', 'Fish Speech', 'audio', 'fal-ai/fish-speech', 'Fish Speech TTS', '["text-to-speech"]', '{}', 100, 3),
('kokoro', 'Kokoro', 'audio', 'fal-ai/kokoro', 'Kokoro TTS', '["text-to-speech"]', '{}', 80, 4),
('dia', 'Dia', 'audio', 'fal-ai/dia', 'Dia dialogue generation', '["text-to-speech","dialogue"]', '{}', 100, 5),
('mmaudio', 'MMAudio', 'audio', 'fal-ai/mmaudio', 'Music and sound effect generation', '["music","sfx"]', '{}', 100, 6),
('whisper', 'Whisper', 'audio', 'fal-ai/whisper', 'Speech-to-text transcription', '["speech-to-text"]', '{}', 50, 7),
('auto-audio', 'Auto Model', 'audio', 'fal-ai/elevenlabs', 'Intelligently selects the best audio model', '["text-to-speech","voice-clone"]', '{"voice":"rachel"}', 100, 8)
ON CONFLICT (model_key) DO UPDATE SET
  display_name = EXCLUDED.display_name,
  fal_endpoint = EXCLUDED.fal_endpoint,
  capabilities = EXCLUDED.capabilities,
  is_active = true;
