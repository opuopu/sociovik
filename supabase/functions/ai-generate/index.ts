import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const FAL_KEY = Deno.env.get("FAL_KEY") ?? "37f5e8c0-24e7-45fd-8f90-9b3654d2d7d1:d6453d46dd53b296c3c8b5c5ca517d5d";
const FAL_QUEUE_URL = "https://queue.fal.run";

interface GenerateRequest {
  prompt: string;
  contentType: string;
  platform: string;
  provider?: string;
  tone?: string;
  keywords?: string;
  userId: string;
  testMode?: boolean;
  imageSize?: string;
  referenceImageBase64?: string;
  studioType?: "text" | "image" | "video" | "audio";
  falModelId?: string;
  negativePrompt?: string;
  guidanceScale?: number;
  seed?: number;
  numImages?: number;
  aspectRatio?: string;
  duration?: string;
  fps?: number;
  resolution?: string;
  voice?: string;
  speed?: number;
  emotion?: string;
  agentType?: string;
  brandVoice?: string;
  outputVariations?: number;
}

const IMAGE_CONTENT_TYPES = new Set(["ai_image", "image_variation"]);
const TOKEN_COSTS: Record<string, number> = {
  text: 50,
  image: 50,
  video: 300,
  audio: 100,
};

// ── Fal.ai model endpoint mapping ─────────────────────────────
const FAL_ENDPOINTS: Record<string, string> = {
  // Image
  "flux-kontext-max": "fal-ai/flux-pro/kontext/max",
  "flux-kontext-pro": "fal-ai/flux-pro/kontext",
  "flux-dev": "fal-ai/flux/dev",
  "flux-schnell": "fal-ai/flux/schnell",
  "ideogram-v3": "fal-ai/ideogram/v3",
  "recraft-v3": "fal-ai/recraft-v3",
  "seedream-4": "fal-ai/seedream/v4",
  "nano-banana": "fal-ai/nano-banana",
  "krea-image": "fal-ai/krea",
  "gpt-image": "fal-ai/gpt-image",
  "black-forest-flux": "fal-ai/black-forest-labs/flux-1.1-pro",
  "hidream": "fal-ai/hidream",
  "qwen-image": "fal-ai/qwen-image",
  "auto-image": "fal-ai/flux/dev",
  // Video
  "kling-25-turbo": "fal-ai/kling/v2.5-turbo",
  "kling-pro": "fal-ai/kling/v1.6-pro",
  "veo-3": "fal-ai/veo/v3",
  "wan-22": "fal-ai/wan/v2.2",
  "seedance": "fal-ai/seedance",
  "hailuo": "fal-ai/hailuo",
  "luma-ray-2": "fal-ai/luma/ray/v2",
  "pixverse": "fal-ai/pixverse",
  "minimax": "fal-ai/minimax",
  "happy-horse": "fal-ai/happy-horse",
  "ltx-video": "fal-ai/ltx-video",
  "auto-video": "fal-ai/kling/v2.5-turbo",
  // Audio
  "elevenlabs": "fal-ai/elevenlabs",
  "playai": "fal-ai/playai",
  "fish-speech": "fal-ai/fish-speech",
  "kokoro": "fal-ai/kokoro",
  "dia": "fal-ai/dia",
  "mmaudio": "fal-ai/mmaudio",
  "whisper": "fal-ai/whisper",
  "auto-audio": "fal-ai/elevenlabs",
};

const ASPECT_RATIO_MAP: Record<string, string> = {
  "1:1": "1:1",
  "4:5": "4:5",
  "16:9": "16:9",
  "9:16": "9:16",
  "3:4": "3:4",
  "4:3": "4:3",
};

// ── System prompt builder for text/agent generation ────────────
function buildSystemPrompt(contentType: string, platform: string, tone: string, agentType?: string, brandVoice?: string): string {
  const platformGuide: Record<string, string> = {
    facebook: "Facebook — conversational, community-focused, 50-150 words",
    instagram: "Instagram — visual storytelling, 150-300 chars caption, 15-30 hashtags",
    linkedin: "LinkedIn — professional thought leadership, 150-300 words, formal tone",
    twitter: "Twitter/X — max 280 chars, punchy, 2-3 hashtags",
    threads: "Threads — casual conversational, short punchy",
    pinterest: "Pinterest — descriptive, lifestyle, keyword-rich, 50-100 words",
    tiktok: "TikTok — trendy Gen-Z energy, hook in first line, trending audio suggestion",
    youtube: "YouTube — SEO-optimised, keyword-rich title and description",
    whatsapp: "WhatsApp Channels — direct, conversational, no hashtags, 50-100 words",
    telegram: "Telegram — informative, links welcome, slightly longer format ok",
    general: "general social media — balanced, versatile",
  };

  let base = `You are SocioVik AI — an expert social media content strategist and copywriter.`;
  
  if (agentType) {
    const agentPrompts: Record<string, string> = {
      "social-media-agent": "You are a social media content specialist. Create platform-optimized posts with captions, hashtags, and CTAs.",
      "copywriting-agent": "You are an expert copywriter. Craft compelling, persuasive copy that converts.",
      "campaign-strategist": "You are a campaign strategist. Design multi-channel campaign strategies with clear objectives and KPIs.",
      "creative-director": "You are a creative director. Provide high-level creative concepts and visual direction.",
      "brand-voice-agent": "You are a brand voice specialist. Ensure all content matches the brand's tone and personality.",
      "seo-agent": "You are an SEO expert. Optimize content for search engines with strategic keyword placement.",
      "keyword-research-agent": "You are a keyword research specialist. Provide high-volume, low-competition keywords.",
      "hashtag-generator": "You are a hashtag strategist. Generate trending, relevant hashtags for maximum reach.",
      "trend-hunter": "You are a trend analyst. Identify and leverage current trends for content creation.",
      "competitor-analysis": "You are a competitor analysis expert. Analyze competitors and provide actionable insights.",
      "audience-research": "You are an audience research specialist. Define target audiences with demographics and psychographics.",
      "marketing-strategy": "You are a marketing strategist. Develop comprehensive marketing strategies.",
      "content-calendar": "You are a content calendar planner. Create detailed, strategic content calendars.",
      "funnel-planner": "You are a funnel planning expert. Design conversion-optimized marketing funnels.",
      "ad-copy-generator": "You are an ad copy specialist. Write high-converting ad copy for multiple platforms.",
      "script-writer": "You are a script writer. Create engaging video and audio scripts.",
      "reel-hook-generator": "You are a short-form video expert. Create scroll-stopping hooks for reels.",
      "carousel-generator": "You are a carousel content expert. Design multi-slide carousel narratives.",
      "cta-generator": "You are a CTA specialist. Create compelling calls-to-action that drive action.",
      "product-description-agent": "You are a product description writer. Write persuasive, SEO-optimized product descriptions.",
      "email-marketing-agent": "You are an email marketing expert. Create email sequences that convert.",
      "landing-page-copy-agent": "You are a landing page copywriter. Write high-converting landing page copy.",
      "pr-press-release-agent": "You are a PR specialist. Write professional press releases and media pitches.",
      "ugc-idea-generator": "You are a UGC strategist. Generate authentic user-generated content ideas.",
      "influencer-campaign-planner": "You are an influencer marketing expert. Design influencer campaign strategies.",
      "performance-marketing-advisor": "You are a performance marketing expert. Optimize ad spend and ROI.",
    };
    base = agentPrompts[agentType] ?? base;
  }

  const contentGuide: Record<string, string> = {
    post: "a complete, publish-ready social media post",
    caption: "an engaging, concise caption",
    description: "a detailed, informative description",
    hashtags: "only a list of relevant hashtags — no other text",
    keywords: "only a list of SEO keywords — comma separated",
    cta: "only a strong call-to-action phrase — 1 sentence max",
    ad_copy: "advertising copy with: Headline | Body | CTA — clearly labelled",
    campaign_ideas: "5 numbered creative campaign ideas, each with title and 1-line description",
    content_calendar: "a 7-day content calendar — Day 1 through Day 7",
    blog_ideas: "10 numbered blog post titles with a 1-sentence outline each",
    video_concept: "a video concept with: Hook | Script Outline (3 sections) | Thumbnail Idea",
  };

  if (agentType) {
    return `${base}
Create content optimized for ${platformGuide[platform] ?? "social media"}.
${brandVoice ? `Brand voice: ${brandVoice}.` : `Tone: ${tone || "engaging and professional"}.`}
Provide: platform-specific title, caption, long copy, short copy, CTA, hashtags, SEO keywords, and a hook.
Respond with ONLY the requested content. No introductions, no explanations. Ready to copy and paste.`;
  }

  return `${base}
Create ${contentGuide[contentType] ?? "high-quality content"} optimised for ${platformGuide[platform] ?? "social media"}.
Tone: ${tone || "engaging and professional"}.
CRITICAL: Respond with ONLY the requested content. No introductions, no explanations. Just the content itself.`;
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

// ── Fal.ai queue submit + poll ─────────────────────────────────
async function falSubmit(endpoint: string, payload: any): Promise<string> {
  const res = await fetch(`${FAL_QUEUE_URL}/${endpoint}/submit`, {
    method: "POST",
    headers: {
      Authorization: `Key ${FAL_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    const msg = err.detail ?? err.error ?? res.statusText;
    if (res.status === 401) throw new Error(`Fal.ai: Invalid API Key`);
    if (res.status === 429) throw new Error(`Fal.ai: Rate Limited — ${msg}`);
    throw new Error(`Fal.ai (${res.status}): ${msg}`);
  }
  const data = await res.json();
  return data.request_id;
}

async function falPollStatus(endpoint: string, requestId: string): Promise<any> {
  const res = await fetch(`${FAL_QUEUE_URL}/${endpoint}/requests/${requestId}/status`, {
    headers: { Authorization: `Key ${FAL_KEY}` },
  });
  if (!res.ok) throw new Error(`Fal.ai status check failed (${res.status})`);
  return res.json();
}

async function falGetResult(endpoint: string, requestId: string): Promise<any> {
  const res = await fetch(`${FAL_QUEUE_URL}/${endpoint}/requests/${requestId}`, {
    headers: { Authorization: `Key ${FAL_KEY}` },
  });
  if (!res.ok) throw new Error(`Fal.ai result fetch failed (${res.status})`);
  return res.json();
}

async function falGenerate(endpoint: string, payload: any, maxWaitMs: number = 120000): Promise<any> {
  const requestId = await falSubmit(endpoint, payload);
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    await new Promise((r) => setTimeout(r, 2000));
    const status = await falPollStatus(endpoint, requestId);
    if (status.status === "COMPLETED") {
      return await falGetResult(endpoint, requestId);
    }
    if (status.status === "FAILED" || status.status === "ERROR") {
      throw new Error(`Fal.ai generation failed: ${status.error?.message ?? "Unknown error"}`);
    }
  }
  throw new Error("Fal.ai generation timed out");
}

// ── Text generation via Fal.ai (using a text model) ────────────
async function callFalText(prompt: string, system: string): Promise<{ text: string; tokens: number; latency: number }> {
  const start = Date.now();
  // Use Fal.ai's text generation endpoint
  const result = await falGenerate("fal-ai/llavallama", {
    prompt: `${system}\n\n${prompt}`,
    max_tokens: 1024,
    temperature: 0.8,
  });
  const text = result.output?.trim() ?? result.data?.[0]?.text?.trim() ?? "";
  if (!text) throw new Error("Fal.ai text: Empty response");
  return { text, tokens: 50, latency: Date.now() - start };
}

// ── Image generation via Fal.ai ───────────────────────────────
async function callFalImage(
  modelKey: string,
  imagePrompt: string,
  options: { imageSize?: string; negativePrompt?: string; guidanceScale?: number; seed?: number; numImages?: number; referenceImageBase64?: string },
): Promise<{ imageUrl: string; text: string; tokens: number; latency: number }> {
  const start = Date.now();
  const endpoint = FAL_ENDPOINTS[modelKey] ?? FAL_ENDPOINTS["flux-dev"];
  
  const payload: any = {
    prompt: imagePrompt,
    num_images: options.numImages ?? 1,
  ...(options.guidanceScale != null ? { guidance_scale: options.guidanceScale } : {}),
    ...(options.seed != null ? { seed: options.seed } : {}),
  };

  // Map aspect ratio
  if (options.imageSize && ASPECT_RATIO_MAP[options.imageSize]) {
    payload.aspect_ratio = ASPECT_RATIO_MAP[options.imageSize];
  }

  // Reference image (image-to-image)
  if (options.referenceImageBase64) {
    payload.image_url = `data:image/jpeg;base64,${options.referenceImageBase64}`;
  }

  // Negative prompt
  if (options.negativePrompt) {
    payload.negative_prompt = options.negativePrompt;
  }

  const result = await falGenerate(endpoint, payload);
  const imageUrl = result.images?.[0]?.url ?? result.image?.url ?? result.output?.url ?? "";
  if (!imageUrl) throw new Error("Fal.ai image: No image URL in response");
  return {
    imageUrl,
    text: result.prompt ?? imagePrompt,
    tokens: TOKEN_COSTS.image,
    latency: Date.now() - start,
  };
}

// ── Video generation via Fal.ai ────────────────────────────────
async function callFalVideo(
  modelKey: string,
  prompt: string,
  options: { aspectRatio?: string; duration?: string; referenceImageBase64?: string; negativePrompt?: string },
): Promise<{ videoUrl: string; text: string; tokens: number; latency: number }> {
  const start = Date.now();
  const endpoint = FAL_ENDPOINTS[modelKey] ?? FAL_ENDPOINTS["kling-25-turbo"];
  
  const payload: any = {
    prompt,
  };
  if (options.aspectRatio) payload.aspect_ratio = options.aspectRatio;
  if (options.duration) payload.duration = options.duration;
  if (options.negativePrompt) payload.negative_prompt = options.negativePrompt;
  if (options.referenceImageBase64) {
    payload.image_url = `data:image/jpeg;base64,${options.referenceImageBase64}`;
  }

  const result = await falGenerate(endpoint, payload, 180000);
  const videoUrl = result.video?.url ?? result.output?.url ?? "";
  if (!videoUrl) throw new Error("Fal.ai video: No video URL in response");
  return {
    videoUrl,
    text: prompt,
    tokens: TOKEN_COSTS.video,
    latency: Date.now() - start,
  };
}

// ── Audio generation via Fal.ai ────────────────────────────────
async function callFalAudio(
  modelKey: string,
  prompt: string,
  options: { voice?: string; speed?: number; emotion?: string },
): Promise<{ audioUrl: string; text: string; tokens: number; latency: number }> {
  const start = Date.now();
  const endpoint = FAL_ENDPOINTS[modelKey] ?? FAL_ENDPOINTS["elevenlabs"];
  
  const payload: any = {
    text: prompt,
  };
  if (options.voice) payload.voice = options.voice;
  if (options.speed != null) payload.speed = options.speed;
  if (options.emotion) payload.emotion = options.emotion;

  const result = await falGenerate(endpoint, payload);
  const audioUrl = result.audio?.url ?? result.output?.url ?? "";
  if (!audioUrl) throw new Error("Fal.ai audio: No audio URL in response");
  return {
    audioUrl,
    text: prompt,
    tokens: TOKEN_COSTS.audio,
    latency: Date.now() - start,
  };
}

// ── Main handler ────────────────────────────────────────────────
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return respond({ error: "Unauthorized" }, 401);

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const anonClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authErr } = await anonClient.auth.getUser();
    if (authErr || !user) return respond({ error: "Unauthorized — invalid or expired session" }, 401);

    // ── Rate limiting ──────────────────────────────────────────
    const { data: rateLimitResult } = await supabase.rpc("check_rate_limit", {
      p_identifier: `user:${user.id}`,
      p_function_name: "ai-generate",
      p_max_requests: 30,
      p_window_seconds: 60,
    });
    if (rateLimitResult && !rateLimitResult.allowed) {
      return respond({ error: "Rate limit exceeded. Please slow down.", code: "RATE_LIMITED" }, 429);
    }

    const body: GenerateRequest = await req.json();
    const {
      prompt, contentType, platform, tone, keywords, userId, testMode,
      imageSize = "1:1", referenceImageBase64, studioType = "text",
      falModelId, negativePrompt, guidanceScale, seed, numImages,
      aspectRatio, duration, voice, speed, emotion,
      agentType, brandVoice,
    } = body;

    if (!prompt?.trim()) return respond({ error: "prompt is required" }, 400);
    if (!userId || userId !== user.id) return respond({ error: "userId mismatch" }, 400);

    // Determine generation type and cost
    const isImageType = IMAGE_CONTENT_TYPES.has(contentType) || studioType === "image";
    const isVideoType = studioType === "video";
    const isAudioType = studioType === "audio";
    const genType = isVideoType ? "video" : isAudioType ? "audio" : isImageType ? "image" : "text";
    const tokenCost = TOKEN_COSTS[genType];

    // Build effective prompt
    let effectivePrompt: string;
    let system: string;

    if (isImageType) {
      effectivePrompt = buildImagePrompt(prompt.trim(), contentType, platform, negativePrompt);
      system = "";
    } else if (isVideoType) {
      effectivePrompt = prompt.trim();
      system = "";
    } else if (isAudioType) {
      effectivePrompt = prompt.trim();
      system = "";
    } else {
      // Text / Agent
      effectivePrompt = keywords?.trim() ? `${prompt.trim()}\n\nKeywords: ${keywords.trim()}` : prompt.trim();
      system = buildSystemPrompt(contentType, platform, tone ?? "professional", agentType, brandVoice);
    }

    // Pre-flight token check
    let profile: { token_bank: number; tokens_used_this_month: number } | null = null;
    if (!testMode) {
      const { data, error: pErr } = await supabase
        .from("users_profile")
        .select("token_bank, tokens_used_this_month")
        .eq("id", user.id)
        .maybeSingle();
      if (pErr || !data) return respond({ error: `Cannot load profile: ${pErr?.message ?? "not found"}` }, 500);
      if (data.token_bank < tokenCost) {
        return respond({
          error: `Insufficient tokens — need ${tokenCost}, you have ${data.token_bank}. Upgrade your plan.`,
          code: "INSUFFICIENT_TOKENS",
        }, 402);
      }
      profile = data;
    }

    // ── Execute generation ─────────────────────────────────────
    let result: { text?: string; imageUrl?: string; videoUrl?: string; audioUrl?: string; tokens: number; latency: number };
    const modelKey = falModelId ?? (isImageType ? "flux-dev" : isVideoType ? "kling-25-turbo" : isAudioType ? "elevenlabs" : "auto");
    const falEndpoint = FAL_ENDPOINTS[modelKey] ?? "fal-ai/flux/dev";

    try {
      if (isImageType) {
        const imgResult = await callFalImage(modelKey, effectivePrompt, {
          imageSize, negativePrompt, guidanceScale, seed, numImages, referenceImageBase64,
        });
        result = { imageUrl: imgResult.imageUrl, text: imgResult.text, tokens: imgResult.tokens, latency: imgResult.latency };
      } else if (isVideoType) {
        const vidResult = await callFalVideo(modelKey, effectivePrompt, {
          aspectRatio: aspectRatio ?? "16:9", duration: duration ?? "5s", referenceImageBase64, negativePrompt,
        });
        result = { videoUrl: vidResult.videoUrl, text: vidResult.text, tokens: vidResult.tokens, latency: vidResult.latency };
      } else if (isAudioType) {
        const audResult = await callFalAudio(modelKey, effectivePrompt, { voice, speed, emotion });
        result = { audioUrl: audResult.audioUrl, text: audResult.text, tokens: audResult.tokens, latency: audResult.latency };
      } else {
        const txtResult = await callFalText(effectivePrompt, system);
        result = { text: txtResult.text, tokens: txtResult.tokens, latency: txtResult.latency };
      }
    } catch (genErr: any) {
      // Log provider failure
      try {
        await supabase.from("ai_provider_logs").insert({
          user_id: user.id, provider_slug: "fal", model: modelKey,
          content_type: contentType, platform,
          latency_ms: 0, status: "error", error_message: genErr.message,
          is_fallback: false, attempt_number: 1, fallback_chain: [],
        });
      } catch (_) {}
      return respond({ error: genErr.message, code: "GENERATION_FAILED" }, 500);
    }

    // ── Deduct tokens atomically via RPC ──────────────────────
    if (!testMode) {
      const { data: deductResult, error: deductErr } = await supabase.rpc(
        "deduct_tokens_atomic",
        { p_user_id: user.id, p_token_cost: tokenCost }
      );
      if (deductErr || !deductResult?.success) {
        return respond({
          error: deductResult?.error ?? deductErr?.message ?? "Token deduction failed",
          code: "TOKEN_DEDUCT_FAILED",
        }, 402);
      }
      result.tokens = tokenCost;
    }

    // ── Save generation record ────────────────────────────────
    let generationId: string | undefined;
    try {
      const { data: gen } = await supabase.from("ai_generations").insert({
        user_id: user.id,
        prompt: prompt.trim(),
        output: result.text ?? "",
        output_url: result.imageUrl ?? result.videoUrl ?? result.audioUrl ?? null,
        platform,
        content_type: contentType,
        provider_slug: "fal",
        model_id: falEndpoint,
        fal_model_id: modelKey,
        studio_type: studioType,
        total_tokens: result.tokens,
        latency_ms: result.latency,
        status: "success",
        metadata: { agentType, brandVoice, tone, keywords, imageSize, negativePrompt, guidanceScale, seed, numImages, aspectRatio, duration, voice, speed, emotion },
      }).select().single();
      generationId = gen?.id;
    } catch (_) {}

    // Log success
    try {
      await supabase.from("ai_provider_logs").insert({
        user_id: user.id, provider_slug: "fal", model: modelKey,
        content_type: contentType, platform,
        total_tokens: result.tokens, latency_ms: result.latency,
        status: "success", is_fallback: false, attempt_number: 1, fallback_chain: [],
      });
    } catch (_) {}

    // Update provider health
    try {
      await supabase.from("ai_providers").update({
        health_status: "healthy",
        last_error: null,
        last_tested_at: new Date().toISOString(),
        response_time_ms: result.latency,
      }).eq("slug", "fal");
    } catch (_) {}

    // Get fresh token bank
    let newTokenBank: number | undefined;
    if (!testMode) {
      const { data: freshProfile } = await supabase.from("users_profile")
        .select("token_bank").eq("id", user.id).maybeSingle();
      newTokenBank = freshProfile?.token_bank;
    }

    return respond({
      success: true,
      text: result.text,
      imageUrl: result.imageUrl,
      videoUrl: result.videoUrl,
      audioUrl: result.audioUrl,
      generationId,
      provider: "fal",
      model: modelKey,
      tokensUsed: result.tokens,
      tokenBank: newTokenBank,
      latency: result.latency,
    });
  } catch (err: any) {
    console.error("[ai-generate] Fatal error:", err.message);
    return respond({ error: err.message }, 500);
  }
});
