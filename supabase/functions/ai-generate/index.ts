import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { chatComplete, LlmError, readLlmConfig } from "../_shared/llm.ts";
import { constantTimeEqual } from "../_shared/publisher.ts";
import { buildFalRequest, checkJob, checkRateLimit, imageDataUri, type MediaDeps, startJob, waitForJob } from "./media.ts";
import { FAL_TRANSCRIBE, mediaTokenCost, textModeCost } from "./models.ts";
import { buildTextPrompt, cleanTextOutput, isOwnMediaUrl, parseGenerateRequest, textTimeoutMs, withCredits } from "./text.ts";
import { transcribe } from "./transcribe.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// Provided by the Supabase runtime: keeps the function running after the answer was sent or the user left.
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

const FAL_KEY = Deno.env.get("FAL_KEY") ?? "";
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Images and speech are usually ready while the request is open. Video never waits.
const INLINE_WAIT_MS = 20_000;
// An edge function is stopped after 150 s. Later checks come from the page or the cron job.
const TOTAL_WAIT_MS = 110_000;

interface GenerationOutput {
  text: string;
  items?: string[];
  srt?: string;
  language?: string;
  latency: number;
}

function buildImagePrompt(userPrompt: string, contentType: string, platform: string, negativePrompt?: string): string {
  const platformStyle: Record<string, string> = {
    instagram: "Instagram-ready, visually stunning, aesthetic, lifestyle photography style",
    twitter: "clean, minimal, tweet-worthy graphic",
    linkedin: "professional, corporate, polished business visual",
    facebook: "engaging, vibrant, eye-catching social media graphic",
    pinterest: "beautiful lifestyle photography, pinnable aesthetic, warm tones",
    youtube: "YouTube thumbnail style, bold, high contrast, dramatic",
    tiktok: "trendy, vibrant, Gen-Z aesthetic, bold colors",
    general: "high quality, professional, social media ready",
  };
  const style = platformStyle[platform] ?? platformStyle.general;
  const prefix = contentType === "image_variation"
    ? "Generate a creative visual variation of this concept: "
    : `Create a high-quality, ${style} image: `;
  let prompt = `${prefix}${userPrompt}. Photorealistic quality, excellent lighting, sharp details, professional finish.`;
  if (negativePrompt) prompt += ` Avoid: ${negativePrompt}.`;
  return prompt;
}

// ── Media jobs ─────────────────────────────────────────────────
function mediaDeps(admin: SupabaseClient): MediaDeps {
  const bucket = admin.storage.from("post-media");
  return {
    falKey: FAL_KEY,
    fetch,
    rpc: (name, args) => admin.rpc(name, args),
    upload: async (path, bytes, contentType) => {
      const { error } = await bucket.upload(path, bytes, { contentType, upsert: true });
      if (error) throw new Error(`Storage: ${error.message}`);
      return bucket.getPublicUrl(path).data.publicUrl;
    },
    remove: async (path) => {
      const { error } = await bucket.remove([path]);
      if (error) console.error("[ai-generate] Could not remove an unused file:", error.message);
    },
    onEnd: async (jobId, ok, detail) => {
      const { data: job, error } = await admin.from("media_jobs")
        .select("user_id, generation_id, model_key, content_type, platform, token_cost, created_at").eq("id", jobId).single();
      if (error) throw new Error(error.message);
      const latency = Date.now() - Date.parse(job.created_at);
      const { error: logErr } = await admin.from("ai_provider_logs").insert({
        user_id: job.user_id, generation_id: job.generation_id, provider_slug: "fal", model: job.model_key,
        content_type: job.content_type, platform: job.platform, total_tokens: ok ? job.token_cost : 0, latency_ms: latency,
        status: ok ? "success" : "error", error_message: detail,
        is_fallback: false, attempt_number: 1, fallback_chain: [],
      });
      if (logErr) throw new Error(logErr.message);
      if (!ok) return;
      const { error: healthErr } = await admin.from("ai_providers").update({
        health_status: "healthy", last_error: null, last_tested_at: new Date().toISOString(), response_time_ms: latency,
      }).eq("slug", "fal");
      if (healthErr) throw new Error(healthErr.message);
    },
  };
}

interface JobAnswer {
  jobId: string; success: boolean; status: "pending" | "completed" | "failed";
  error?: string; code?: string; [extra: string]: unknown;
}

/** The answer for one job, in the same shape as a finished text generation. Null when it is not this user's job. */
async function jobAnswer(admin: SupabaseClient, jobId: string, userId: string): Promise<JobAnswer | null> {
  const { data: job, error } = await admin.from("media_jobs").select("*").eq("id", jobId).eq("user_id", userId).maybeSingle();
  if (error) throw new Error(`media_jobs: ${error.message}`);
  if (!job) return null;
  const base = { jobId, provider: "fal", model: job.model_key, tokensUsed: job.token_cost };
  if (job.status === "failed") return { ...base, success: false, status: "failed", error: job.error_message, code: job.error_code, tokensUsed: 0 };
  if (job.status !== "completed") return { ...base, success: true, status: "pending" };
  return {
    ...base, success: true, status: "completed", text: job.prompt, [`${job.kind}Url`]: job.output_url,
    generationId: job.generation_id ?? undefined, latency: Date.parse(job.finished_at) - Date.parse(job.created_at),
  };
}

/** Called by the database every minute while a job is open, for users who closed the page. */
async function sweep(admin: SupabaseClient): Promise<number> {
  const { data, error } = await admin.from("media_jobs").select("id").eq("status", "pending").order("created_at").limit(20);
  if (error) throw new Error(`media_jobs: ${error.message}`);
  const deps = mediaDeps(admin);
  // Two at a time: a video file is held in memory while it is copied
  for (let i = 0; i < data.length; i += 2) {
    await Promise.all(data.slice(i, i + 2).map(({ id }) =>
      checkJob(deps, id).catch((err) => console.error("[ai-generate] Sweep failed for job", id, err instanceof Error ? err.message : err))));
  }
  return data.length;
}

// ── Main handler ────────────────────────────────────────────────
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  try {
    const cronSecret = req.headers.get("x-cron-secret");
    if (cronSecret !== null) {
      if (!CRON_SECRET || !(await constantTimeEqual(cronSecret, CRON_SECRET))) return respond({ error: "Unauthorized" }, 401);
      if (!FAL_KEY) return respond({ error: "FAL_KEY is not set" }, 503);
      const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
      return respond({ checked: await sweep(admin) });
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return respond({ error: "Unauthorized" }, 401);

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const anonClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authErr } = await anonClient.auth.getUser();
    if (authErr || !user) return respond({ error: "Unauthorized — invalid or expired session" }, 401);

    // ── Rate limiting ──────────────────────────────────────────
    const body = await req.json().catch(() => null);
    const isStatus = body?.action === "status";
    // Status checks repeat while a file is being made, so they have their own limit
    const refused = isStatus
      ? await checkRateLimit((name, args) => supabase.rpc(name, args), user.id, "ai-generate-status", 60)
      : await checkRateLimit((name, args) => supabase.rpc(name, args), user.id, "ai-generate", 30);
    if (refused) return respond({ error: refused.error, code: refused.code }, refused.status);

    // ── Status of a media job ──────────────────────────────────
    if (isStatus) {
      const jobId = body.jobId;
      if (typeof jobId !== "string" || !UUID.test(jobId)) return respond({ error: "Invalid jobId", code: "BAD_REQUEST" }, 400);
      let answer = await jobAnswer(supabase, jobId, user.id);
      if (answer?.status === "pending") {
        await checkJob(mediaDeps(supabase), jobId);
        answer = await jobAnswer(supabase, jobId, user.id);
      }
      return answer ? respond(answer) : respond({ error: "This job was not found", code: "NOT_FOUND" }, 404);
    }

    const parsed = parseGenerateRequest(body);
    if (!parsed.input) return respond({ error: parsed.error, code: "BAD_REQUEST" }, 400);
    const input = parsed.input;
    const { prompt, contentType, platform, genType, workspaceId } = input;
    if (input.userId !== user.id) return respond({ error: "userId mismatch" }, 400);
    // Only files the user uploaded to their own folder are sent to the provider
    if (input.mediaUrl && !isOwnMediaUrl(input.mediaUrl, Deno.env.get("SUPABASE_URL")!, user.id)) {
      return respond({ error: "Use a file you uploaded to SocioVik", code: "BAD_REQUEST" }, 400);
    }
    const isTranscript = contentType === "subtitles";
    const altTextImage = contentType === "alt_text"
      ? input.mediaUrl ?? (input.referenceImageBase64 ? imageDataUri(input.referenceImageBase64) : undefined)
      : undefined;
    if (contentType === "alt_text" && !altTextImage) return respond({ error: "The image must be a JPG, PNG or WebP file.", code: "BAD_REQUEST" }, 400);

    const media = genType === "text" ? null : buildFalRequest(genType, input, buildImagePrompt(prompt, contentType, platform, input.negativePrompt));
    if (media && media.error !== undefined) return respond({ error: media.error, code: media.code }, 400);

    let isAdmin = false;
    if (input.testMode || workspaceId) {
      const { data: me } = await supabase.from("users_profile").select("is_admin").eq("id", user.id).maybeSingle();
      isAdmin = me?.is_admin === true;
    }
    // Free test runs are for platform admins only
    if (input.testMode && !isAdmin) return respond({ error: "Test mode is for admins only" }, 403);

    if (workspaceId && !isAdmin) {
      const [member, owned] = await Promise.all([
        supabase.from("workspace_members").select("id").eq("workspace_id", workspaceId).eq("user_id", user.id).eq("status", "active").limit(1),
        supabase.from("workspaces").select("id").eq("id", workspaceId).eq("owner_id", user.id).limit(1),
      ]);
      if (member.error || owned.error) {
        console.error("[ai-generate] Workspace check failed:", (member.error ?? owned.error)?.message);
        return respond({ error: "Could not check your workspace. Please try again." }, 500);
      }
      if (!member.data.length && !owned.data.length) return respond({ error: "You are not a member of this workspace", code: "FORBIDDEN" }, 403);
    }

    const llm = readLlmConfig((name) => Deno.env.get(name));
    if (genType === "text" && !isTranscript && !llm) {
      return respond({ error: "AI text is not configured yet. No tokens were used. Please contact support.", code: "AI_NOT_CONFIGURED" }, 503);
    }
    if ((genType !== "text" || isTranscript) && !FAL_KEY) {
      return respond({ error: "AI media is not configured yet. No tokens were used. Please contact support.", code: "AI_NOT_CONFIGURED" }, 503);
    }

    const tokenCost = input.testMode ? 0 : media ? mediaTokenCost(media.model) : textModeCost(contentType, input.agentType);

    // ── Image, video and audio: a saved job ─────────────────────
    if (media) {
      const deps = mediaDeps(supabase);
      const starting = startJob(deps, {
        userId: user.id, workspaceId, model: media.model, prompt, platform, contentType, tokenCost, request: media.request,
        metadata: {
          imageSize: input.imageSize, negativePrompt: input.negativePrompt, guidanceScale: input.guidanceScale, seed: input.seed,
          aspectRatio: input.aspectRatio, duration: input.duration, voice: input.voice, speed: input.speed,
        },
      });
      EdgeRuntime.waitUntil(starting.catch(() => {}));
      const started = await starting;
      if (!started.ok) return respond({ error: started.message, code: started.code }, started.status);

      const working = waitForJob(deps, started.jobId, TOTAL_WAIT_MS, genType === "video" ? 5000 : 2000);
      EdgeRuntime.waitUntil(working);
      if (genType !== "video") await Promise.race([working, new Promise((r) => setTimeout(r, INLINE_WAIT_MS))]);
      const answer = await jobAnswer(supabase, started.jobId, user.id).catch((err): JobAnswer => {
        // The job is safe, so let the page ask again
        console.error("[ai-generate] Could not read the job:", err instanceof Error ? err.message : err);
        return { jobId: started.jobId, success: true, status: "pending" };
      });
      if (answer?.status === "failed") return respond({ error: answer.error, code: answer.code }, 502);
      return respond({ ...answer, tokenBank: started.tokenBank });
    }

    const providerSlug = isTranscript || llm?.provider === "fal" ? "fal" : "llm";
    const modelKey = isTranscript ? FAL_TRANSCRIBE.endpoint : llm!.model;

    // ── Execute generation ─────────────────────────────────────
    const run = async (): Promise<GenerationOutput> => {
      if (isTranscript) {
        // targetLanguage is the spoken language here, as a two-letter code; empty means auto-detect
        const out = await transcribe(FAL_KEY, input.mediaUrl!, { language: input.targetLanguage });
        return { text: out.text, srt: out.srt, language: out.language, latency: out.latency };
      }
      const { system, user: userText } = buildTextPrompt(input);
      const answer = await chatComplete(llm!, system, userText, {
        timeoutMs: textTimeoutMs(contentType, input.agentType),
        images: altTextImage ? [altTextImage] : undefined,
      });
      // An agent chooses its own format, so only the single-purpose tools are cleaned into lists
      return { ...cleanTextOutput(input.agentType ? "post" : contentType, platform, answer.text), latency: answer.latency };
    };
    const outcome = await withCredits((name, args) => supabase.rpc(name, args), user.id, tokenCost, run);

    if (!outcome.ok && outcome.stage === "reserve") return respond({ error: outcome.message, code: outcome.code }, outcome.status);
    if (!outcome.ok) {
      const genErr = outcome.error;
      const message = genErr instanceof Error ? genErr.message : "Generation failed";
      const { error: logErr } = await supabase.from("ai_provider_logs").insert({
        user_id: user.id, provider_slug: providerSlug, model: modelKey,
        content_type: contentType, platform,
        latency_ms: 0, status: "error", error_message: message,
        is_fallback: false, attempt_number: 1, fallback_chain: [],
      });
      if (logErr) console.error("[ai-generate] Log failed:", logErr.message);
      const note = outcome.refunded ? "" : " Your tokens could not be returned automatically. Please contact support.";
      return genErr instanceof LlmError
        ? respond({ error: genErr.message + note, code: genErr.code }, genErr.status)
        : respond({ error: message + note, code: "GENERATION_FAILED" }, 500);
    }

    const result = outcome.value;

    // ── Save generation record ────────────────────────────────
    const { data: gen, error: saveErr } = await supabase.from("ai_generations").insert({
      user_id: user.id,
      workspace_id: workspaceId ?? null,
      prompt,
      output: result.text,
      output_url: null,
      platform,
      content_type: contentType,
      provider_slug: providerSlug,
      model: modelKey,
      fal_model_id: null,
      studio_type: genType,
      tokens_used: tokenCost,
      status: "completed",
      metadata: {
        latency_ms: result.latency, agentType: input.agentType, brandVoice: input.brandVoice, tone: input.tone, keywords: input.keywords,
        targetLanguage: input.targetLanguage, rating: input.rating, mediaUrl: input.mediaUrl, srt: result.srt, language: result.language,
      },
    }).select("id").single();
    if (saveErr) console.error("[ai-generate] Could not save the generation:", saveErr.message);

    const { error: logErr } = await supabase.from("ai_provider_logs").insert({
      user_id: user.id, generation_id: gen?.id ?? null, provider_slug: providerSlug, model: modelKey,
      content_type: contentType, platform,
      total_tokens: tokenCost, latency_ms: result.latency,
      status: "success", is_fallback: false, attempt_number: 1, fallback_chain: [],
    });
    if (logErr) console.error("[ai-generate] Log failed:", logErr.message);

    const { error: healthErr } = await supabase.from("ai_providers").update({
      health_status: "healthy",
      last_error: null,
      last_tested_at: new Date().toISOString(),
      response_time_ms: result.latency,
    }).eq("slug", providerSlug);
    if (healthErr) console.error("[ai-generate] Health update failed:", healthErr.message);

    return respond({
      success: true,
      text: result.text,
      items: result.items,
      srt: result.srt,
      language: result.language,
      generationId: gen?.id,
      warning: saveErr ? "This result could not be saved to your history. Copy it before you leave." : undefined,
      provider: providerSlug,
      model: modelKey,
      tokensUsed: tokenCost,
      tokenBank: outcome.tokenBank,
      latency: result.latency,
    });
  } catch (err) {
    console.error("[ai-generate] Fatal error:", err instanceof Error ? err.message : err);
    return respond({ error: "Something went wrong. Please try again." }, 500);
  }
});
