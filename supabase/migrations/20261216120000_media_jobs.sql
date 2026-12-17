-- Image, video and audio generation jobs.
-- Tokens are taken in the same transaction that saves the job. A job then ends exactly once:
-- finish_media_job saves the file link, or fail_media_job gives the tokens back. Both lock the
-- row first, so two checks at the same time cannot finish it twice or refund it twice.

CREATE TABLE IF NOT EXISTS public.media_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workspace_id uuid REFERENCES public.workspaces(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('image', 'video', 'audio')),
  model_key text NOT NULL,
  prompt text NOT NULL,
  platform text NOT NULL,
  content_type text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  token_cost integer NOT NULL CHECK (token_cost >= 0),
  status text NOT NULL DEFAULT 'submitting' CHECK (status IN ('submitting', 'pending', 'completed', 'failed')),
  fal_request_id text,
  status_url text,
  response_url text,
  problems integer NOT NULL DEFAULT 0,      -- times a finished file could not be fetched or saved
  lease_until timestamptz,                  -- one check at a time
  expires_at timestamptz NOT NULL DEFAULT now() + interval '10 minutes',
  output_url text,
  generation_id uuid REFERENCES public.ai_generations(id) ON DELETE SET NULL,
  error_code text,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS media_jobs_user_idx ON public.media_jobs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS media_jobs_open_idx ON public.media_jobs (expires_at) WHERE status IN ('submitting', 'pending');

ALTER TABLE public.media_jobs ENABLE ROW LEVEL SECURITY;
-- Users only read their own jobs, and not the provider URLs. Only the server writes.
REVOKE ALL ON public.media_jobs FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, user_id, workspace_id, kind, model_key, prompt, platform, content_type, token_cost, status,
  output_url, generation_id, error_code, error_message, created_at, finished_at) ON public.media_jobs TO authenticated;
GRANT ALL ON public.media_jobs TO service_role;
DROP POLICY IF EXISTS media_jobs_select_own ON public.media_jobs;
CREATE POLICY media_jobs_select_own ON public.media_jobs FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

-- Takes the tokens and saves the job together.
CREATE OR REPLACE FUNCTION public.start_media_job(
  p_user_id uuid, p_workspace_id uuid, p_kind text, p_model_key text, p_prompt text,
  p_platform text, p_content_type text, p_metadata jsonb, p_token_cost integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_taken jsonb; v_id uuid;
BEGIN
  v_taken := public.deduct_tokens_atomic(p_user_id, p_token_cost);
  IF (v_taken->>'success')::boolean IS DISTINCT FROM true THEN RETURN v_taken; END IF;
  INSERT INTO media_jobs (user_id, workspace_id, kind, model_key, prompt, platform, content_type, metadata, token_cost)
  VALUES (p_user_id, p_workspace_id, p_kind, p_model_key, p_prompt, p_platform, p_content_type, COALESCE(p_metadata, '{}'::jsonb), p_token_cost)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('success', true, 'job_id', v_id, 'token_bank', (v_taken->>'token_bank')::integer);
END $$;

-- Saves where to ask for the result. The provider gets 3 hours before the job is refunded.
CREATE OR REPLACE FUNCTION public.attach_media_job(p_job_id uuid, p_request_id text, p_status_url text, p_response_url text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  UPDATE media_jobs
  SET status = 'pending', fal_request_id = p_request_id, status_url = p_status_url, response_url = p_response_url,
      expires_at = now() + interval '3 hours'
  WHERE id = p_job_id AND status = 'submitting';
  RETURN FOUND;
END $$;

-- Returns the job if it is open and nobody else is checking it right now.
CREATE OR REPLACE FUNCTION public.claim_media_job(p_job_id uuid)
RETURNS SETOF public.media_jobs LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  UPDATE media_jobs SET lease_until = now() + interval '3 minutes'
  WHERE id = p_job_id AND status = 'pending' AND expires_at > now() AND (lease_until IS NULL OR lease_until < now())
  RETURNING *;
$$;

-- Ends a check that had no final answer. Returns how often the finished file could not be saved.
CREATE OR REPLACE FUNCTION public.release_media_job(p_job_id uuid, p_problem boolean)
RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  -- After a problem the next try waits longer each time
  UPDATE media_jobs SET lease_until = CASE WHEN p_problem THEN now() + interval '20 seconds' * (problems + 1) END,
    problems = problems + CASE WHEN p_problem THEN 1 ELSE 0 END
  WHERE id = p_job_id AND status = 'pending'
  RETURNING problems;
$$;

CREATE OR REPLACE FUNCTION public.finish_media_job(p_job_id uuid, p_output_url text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE j media_jobs; v_gen uuid;
BEGIN
  SELECT * INTO j FROM media_jobs WHERE id = p_job_id FOR UPDATE;
  IF NOT FOUND OR j.status <> 'pending' THEN
    RETURN jsonb_build_object('applied', false, 'status', j.status);
  END IF;
  INSERT INTO ai_generations (user_id, workspace_id, prompt, output, output_url, platform, content_type, provider_slug,
    model, fal_model_id, studio_type, tokens_used, status, metadata)
  VALUES (j.user_id, j.workspace_id, j.prompt, j.prompt, p_output_url, j.platform, j.content_type, 'fal',
    j.model_key, j.model_key, j.kind, j.token_cost, 'completed', j.metadata)
  RETURNING id INTO v_gen;
  UPDATE media_jobs SET status = 'completed', output_url = p_output_url, generation_id = v_gen, lease_until = NULL, finished_at = now()
  WHERE id = p_job_id;
  RETURN jsonb_build_object('applied', true, 'status', 'completed', 'generation_id', v_gen);
END $$;

CREATE OR REPLACE FUNCTION public.fail_media_job(p_job_id uuid, p_code text, p_message text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE j media_jobs; v_back jsonb;
BEGIN
  SELECT * INTO j FROM media_jobs WHERE id = p_job_id FOR UPDATE;
  IF NOT FOUND OR j.status NOT IN ('submitting', 'pending') THEN
    RETURN jsonb_build_object('applied', false, 'status', j.status);
  END IF;
  v_back := public.refund_tokens(j.user_id, j.token_cost);
  -- An error here keeps the job open, so the refund is tried again later
  IF (v_back->>'success')::boolean IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'media job refund failed: %', v_back->>'error';
  END IF;
  UPDATE media_jobs SET status = 'failed', error_code = p_code, error_message = p_message, lease_until = NULL, finished_at = now()
  WHERE id = p_job_id;
  RETURN jsonb_build_object('applied', true, 'status', 'failed', 'token_bank', (v_back->>'token_bank')::integer);
END $$;

-- Gives the tokens back for jobs that never got an answer. Runs every minute, also when nobody has the page open.
CREATE OR REPLACE FUNCTION public.refund_expired_media_jobs(p_job_id uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_id uuid; n integer := 0;
BEGIN
  FOR v_id IN
    SELECT id FROM media_jobs
    WHERE status IN ('submitting', 'pending') AND expires_at < now() AND (lease_until IS NULL OR lease_until < now())
      AND (p_job_id IS NULL OR id = p_job_id)
    ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED
  LOOP
    BEGIN
      PERFORM public.fail_media_job(v_id, 'TIMED_OUT', 'This took too long, so we stopped it. Your tokens were returned.');
      n := n + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'refund_expired_media_jobs: job %: %', v_id, SQLERRM;
    END;
  END LOOP;
  RETURN n;
END $$;

-- Asks ai-generate to collect finished files when the page was closed. Uses the two Vault secrets the
-- scheduler already has. ai-generate must be deployed with verify_jwt = false for this call to get in.
CREATE OR REPLACE FUNCTION public.invoke_media_sweep()
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_url text; v_secret text; v_request_id bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM media_jobs WHERE status = 'pending' AND expires_at > now()
    AND created_at < now() - interval '2 minutes' AND (lease_until IS NULL OR lease_until < now())) THEN
    RETURN NULL;
  END IF;
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'scheduler_url' LIMIT 1;
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;
  IF v_url IS NULL OR v_url !~ '/scheduler/?$' OR COALESCE(v_secret, '') = '' THEN
    RAISE WARNING 'invoke_media_sweep: Vault secrets scheduler_url and cron_secret must be set';
    RETURN NULL;
  END IF;
  SELECT net.http_post(
    url := regexp_replace(v_url, '/scheduler/?$', '/ai-generate'),
    body := '{"action":"sweep"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    timeout_milliseconds := 150000
  ) INTO v_request_id;
  RETURN v_request_id;
END $$;

REVOKE ALL ON FUNCTION
  public.start_media_job(uuid, uuid, text, text, text, text, text, jsonb, integer),
  public.attach_media_job(uuid, text, text, text),
  public.claim_media_job(uuid),
  public.release_media_job(uuid, boolean),
  public.finish_media_job(uuid, text),
  public.fail_media_job(uuid, text, text),
  public.refund_expired_media_jobs(uuid),
  public.invoke_media_sweep()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.start_media_job(uuid, uuid, text, text, text, text, text, jsonb, integer),
  public.attach_media_job(uuid, text, text, text),
  public.claim_media_job(uuid),
  public.release_media_job(uuid, boolean),
  public.finish_media_job(uuid, text),
  public.fail_media_job(uuid, text, text),
  public.refund_expired_media_jobs(uuid)
TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'sociovik-media-jobs') THEN
    PERFORM cron.unschedule('sociovik-media-jobs');
  END IF;
  PERFORM cron.schedule('sociovik-media-jobs', '* * * * *',
    'SELECT public.refund_expired_media_jobs(); SELECT public.invoke_media_sweep();');
END $$;

-- Speech files are stored next to images and videos.
UPDATE storage.buckets SET allowed_mime_types = array_append(allowed_mime_types, 'audio/mpeg')
WHERE id = 'post-media' AND NOT ('audio/mpeg' = ANY (allowed_mime_types));

-- The registry keeps only the models checked against the provider's docs (see ai-generate/models.ts).
UPDATE public.fal_models SET is_active = false;
INSERT INTO public.fal_models (model_key, display_name, category, fal_endpoint, description, capabilities, default_params, token_cost, sort_order, is_active) VALUES
 ('flux-dev', 'Flux Dev', 'image', 'fal-ai/flux/dev', 'Detailed, high quality images', '["text-to-image","image-to-image"]', '{}', 50, 1, true),
 ('flux-schnell', 'Flux Schnell', 'image', 'fal-ai/flux/schnell', 'Fast drafts', '["text-to-image"]', '{}', 50, 2, true),
 ('nano-banana', 'Nano Banana', 'image', 'fal-ai/nano-banana', 'Follows instructions and edits photos', '["text-to-image","image-to-image"]', '{}', 50, 3, true),
 ('kling-25-turbo', 'Kling 2.5 Turbo Pro', 'video', 'fal-ai/kling-video/v2.5-turbo/pro/text-to-video', 'Smooth, cinematic motion', '["text-to-video","image-to-video"]', '{}', 300, 1, true),
 ('hailuo', 'Hailuo 02', 'video', 'fal-ai/minimax/hailuo-02/standard/text-to-video', 'Realistic movement, landscape', '["text-to-video","image-to-video"]', '{}', 300, 2, true),
 ('elevenlabs', 'ElevenLabs Multilingual v2', 'audio', 'fal-ai/elevenlabs/tts/multilingual-v2', 'Most natural voice', '["text-to-speech"]', '{}', 100, 1, true),
 ('elevenlabs-turbo', 'ElevenLabs Turbo v2.5', 'audio', 'fal-ai/elevenlabs/tts/turbo-v2.5', 'Faster', '["text-to-speech"]', '{}', 100, 2, true)
ON CONFLICT (model_key) DO UPDATE SET
  display_name = EXCLUDED.display_name, fal_endpoint = EXCLUDED.fal_endpoint, description = EXCLUDED.description,
  capabilities = EXCLUDED.capabilities, default_params = EXCLUDED.default_params, token_cost = EXCLUDED.token_cost,
  sort_order = EXCLUDED.sort_order, is_active = true;
