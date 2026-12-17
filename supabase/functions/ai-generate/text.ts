// Input checks, text instructions and the credit flow for ai-generate.
// Kept free of Deno and Supabase imports so it can be tested without a server.
import { LlmError } from "../_shared/llm.ts";

export type GenType = "text" | "image" | "video" | "audio";

export interface GenerateInput {
  prompt: string;
  contentType: string;
  platform: string;
  genType: GenType;
  userId: string;
  workspaceId?: string;
  testMode: boolean;
  tone?: string;
  keywords?: string;
  brandVoice?: string;
  agentType?: string;
  promptFor: GenType;
  falModelId?: string;
  imageSize?: string;
  referenceImageBase64?: string;
  negativePrompt?: string;
  guidanceScale?: number;
  seed?: number;
  aspectRatio?: string;
  duration?: string;
  voice?: string;
  speed?: number;
  emotion?: string;
}

const PLATFORM_GUIDE: Record<string, string> = {
  facebook: "Facebook: conversational and community-focused, 50-150 words",
  instagram: "Instagram: visual storytelling, 150-300 character captions",
  linkedin: "LinkedIn: professional thought leadership, 150-300 words",
  twitter: "X (Twitter): at most 280 characters in total, punchy",
  threads: "Threads: casual and short, at most 500 characters",
  pinterest: "Pinterest: descriptive and keyword-rich, 50-100 words",
  tiktok: "TikTok: energetic, with a hook in the first line",
  youtube: "YouTube: searchable wording, titles at most 100 characters",
  whatsapp: "WhatsApp Channels: direct and conversational, 50-100 words",
  telegram: "Telegram: informative, slightly longer format is fine",
  sharechat: "ShareChat: short, friendly and easy to share, for an Indian regional audience",
  moj: "Moj: short-video caption with a hook in the first line",
  josh: "Josh: short-video caption with a hook in the first line",
  chingari: "Chingari: short-video caption with a hook in the first line",
  general: "general social media",
};

const HASHTAG_LIMIT: Record<string, number> = {
  instagram: 15, tiktok: 8, youtube: 8, pinterest: 8, twitter: 3, linkedin: 5, facebook: 5, threads: 3,
};
const hashtagLimit = (platform: string) => HASHTAG_LIMIT[platform] ?? 10;

const TITLE_COUNT = 5;

const TEXT_TASKS: Record<string, (platform: string) => string> = {
  post: () => "Write one complete, publish-ready social media post.",
  caption: () => "Write one engaging, concise caption. Do not add a title or labels.",
  title: () => `Write ${TITLE_COUNT} different titles, each on its own line. No numbering, no quotation marks.`,
  description: () => "Write one clear, informative description. Do not add a title or labels.",
  hashtags: (platform) => `Write up to ${hashtagLimit(platform)} relevant hashtags on one line, separated by spaces. Each starts with #. No other text.`,
  keywords: () => "Write a comma-separated list of relevant search keywords. No other text.",
  cta: () => "Write one strong call-to-action sentence.",
  ad_copy: () => "Write advertising copy with three labelled parts: Headline, Body, CTA.",
  campaign_ideas: () => "Write 5 numbered campaign ideas, each with a title and a one-line description.",
  content_calendar: () => "Write a 7-day content calendar, Day 1 to Day 7.",
  blog_ideas: () => "Write 10 numbered blog titles, each with a one-sentence outline.",
  video_concept: () => "Write a video concept with three labelled parts: Hook, Script Outline (3 sections), Thumbnail Idea.",
  improve_prompt: () => "",
};

const AGENT_ROLES: Record<string, string> = {
  "social-media-agent": "a social media specialist. Write a platform-ready post with a caption, hashtags and a call to action",
  "copywriting-agent": "an expert copywriter. Write persuasive copy",
  "campaign-strategist": "a campaign strategist. Design a multi-channel campaign with objectives and the KPIs to track",
  "creative-director": "a creative director. Give creative concepts and visual direction",
  "brand-voice-agent": "a brand voice specialist. Write content that matches the brand's tone and personality",
  "seo-agent": "an SEO specialist. Write or improve content for search, with natural keyword placement",
  "keyword-research-agent": "a keyword specialist. Suggest keyword ideas grouped by search intent",
  "hashtag-generator": "a hashtag specialist. Give only a list of relevant hashtags",
  "trend-hunter": "a content ideas specialist. Suggest timely angles and formats for the topic",
  "competitor-analysis": "a competitor analyst. Analyse only the competitor details given in the brief and say what is missing",
  "audience-research": "an audience specialist. Describe likely target audiences and label them as assumptions to check",
  "marketing-strategy": "a marketing strategist. Write a practical marketing strategy",
  "content-calendar": "a content planner. Write a content calendar",
  "funnel-planner": "a funnel specialist. Design a marketing funnel, stage by stage",
  "ad-copy-generator": "an ad copywriter. Write ad copy with headline, body and call to action",
  "script-writer": "a script writer. Write a video or audio script",
  "reel-hook-generator": "a short-form video specialist. Write a numbered list of opening hooks",
  "carousel-generator": "a carousel specialist. Write the text for each slide, numbered",
  "cta-generator": "a call-to-action specialist. Write a numbered list of calls to action",
  "product-description-agent": "a product copywriter. Write a product description",
  "email-marketing-agent": "an email marketer. Write the email or sequence, each with a subject line",
  "landing-page-copy-agent": "a landing page copywriter. Write the page copy, section by section",
  "pr-press-release-agent": "a PR specialist. Write a press release",
  "ugc-idea-generator": "a user-generated content strategist. Write a numbered list of UGC ideas",
  "influencer-campaign-planner": "an influencer marketing specialist. Design an influencer campaign",
  "performance-marketing-advisor": "a performance marketing specialist. Give practical advice on ad spend and return",
};

const MEDIA_CONTENT_TYPES: Record<string, GenType> = { ai_image: "image", image_variation: "image" };
const GEN_TYPES: GenType[] = ["text", "image", "video", "audio"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TEXT_LIMITS = {
  prompt: 4000, tone: 50, keywords: 500, brandVoice: 500, agentType: 60, falModelId: 60, negativePrompt: 1000,
  imageSize: 10, aspectRatio: 10, duration: 5, voice: 60, emotion: 30,
  referenceImageBase64: 5_600_000, // a 4 MB file
} as const;

type Parsed = { input: GenerateInput; error?: undefined } | { input?: undefined; error: string };

export function parseGenerateRequest(raw: unknown): Parsed {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: "Request body must be a JSON object" };
  const body = raw as Record<string, unknown>;

  const text: Partial<Record<keyof typeof TEXT_LIMITS, string>> = {};
  for (const [key, max] of Object.entries(TEXT_LIMITS) as [keyof typeof TEXT_LIMITS, number][]) {
    const value = body[key];
    if (value === undefined || value === null || value === "") continue;
    if (typeof value !== "string") return { error: `${key} must be text` };
    if (value.length > max) {
      return { error: key === "referenceImageBase64" ? "The reference image is too large. The limit is 4 MB." : `${key} is too long. The limit is ${max} characters.` };
    }
    if (value.trim()) text[key] = value.trim();
  }
  if (!text.prompt) return { error: "prompt is required" };

  const numbers: { guidanceScale?: number; seed?: number; speed?: number } = {};
  for (const [key, min, max] of [["guidanceScale", 0, 20], ["seed", 0, 4294967295], ["speed", 0.5, 2]] as const) {
    const value = body[key];
    if (value === undefined || value === null) continue;
    if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
      return { error: `${key} must be a number from ${min} to ${max}` };
    }
    numbers[key] = value;
  }

  const contentType = body.contentType ?? "post";
  if (typeof contentType !== "string" || !(Object.hasOwn(TEXT_TASKS, contentType) || Object.hasOwn(MEDIA_CONTENT_TYPES, contentType))) {
    return { error: "Unknown contentType" };
  }
  const platform = body.platform ?? "general";
  if (typeof platform !== "string" || !Object.hasOwn(PLATFORM_GUIDE, platform)) return { error: "Unknown platform" };

  const studio = (body.studioType ?? "text") as GenType;
  if (!GEN_TYPES.includes(studio)) return { error: "Unknown studioType" };
  const mediaType = Object.hasOwn(MEDIA_CONTENT_TYPES, contentType) ? MEDIA_CONTENT_TYPES[contentType] : undefined;
  if (mediaType && studio !== "text" && studio !== mediaType) return { error: "contentType and studioType do not match" };
  const genType = mediaType ?? studio;
  if (genType !== "text" && contentType === "improve_prompt") return { error: "contentType and studioType do not match" };

  if (text.agentType && !Object.hasOwn(AGENT_ROLES, text.agentType)) return { error: "Unknown agentType" };
  const promptFor = (body.promptFor ?? "text") as GenType;
  if (!GEN_TYPES.includes(promptFor)) return { error: "Unknown promptFor" };

  const workspaceId = body.workspaceId ?? undefined;
  if (workspaceId !== undefined && (typeof workspaceId !== "string" || !UUID.test(workspaceId))) return { error: "Invalid workspaceId" };
  if (typeof body.userId !== "string") return { error: "userId is required" };

  return {
    input: {
      ...text,
      ...numbers,
      prompt: text.prompt,
      contentType,
      platform,
      genType,
      userId: body.userId,
      workspaceId,
      testMode: body.testMode === true,
      promptFor,
    },
  };
}

const PROMPT_TARGET: Record<GenType, string> = {
  text: "a social media copywriter. Make the audience, goal, key message and format clear",
  image: "an image generator. Describe the subject, setting, composition, lighting and style",
  video: "a video generator. Describe the subject, action, setting, camera movement and mood",
  audio: "a text-to-speech voice. Make the script clear and natural to read aloud, and return only the spoken words",
};

const HONESTY = "You have no live data. Never invent statistics, prices, reviews, search volumes, current trends or facts about real people or companies. Use only facts given by the user.";

export function buildTextPrompt(input: GenerateInput): { system: string; user: string } {
  if (input.contentType === "improve_prompt") {
    return {
      system: [
        `You rewrite rough prompts. The result will be given to ${PROMPT_TARGET[input.promptFor]}.`,
        "Keep the user's meaning and every fact they gave. Do not carry out the prompt itself, and do not ask questions.",
        "Write at most 150 words.",
        HONESTY,
        "Reply in the language of the user's text. Reply with only the rewritten prompt.",
      ].join("\n"),
      user: input.prompt,
    };
  }

  const task = input.agentType
    ? `You are ${AGENT_ROLES[input.agentType]}.`
    : `You are an expert social media copywriter.\n${TEXT_TASKS[input.contentType](input.platform)}`;
  return {
    system: [
      task,
      `Platform: ${PLATFORM_GUIDE[input.platform]}.`,
      `Tone: ${input.tone ?? "Professional"}.`,
      input.brandVoice ? `Brand voice: ${input.brandVoice}.` : "",
      HONESTY,
      "Reply in the language of the user's text. Reply with only the requested content: no introduction, no explanation.",
    ].filter(Boolean).join("\n"),
    user: input.keywords ? `${input.prompt}\n\nKeywords to include: ${input.keywords}` : input.prompt,
  };
}

function unique(items: string[]): string[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = item.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Turns the raw answer into what the tool promised. An unusable answer is an error, so it is refunded.
export function cleanTextOutput(contentType: string, platform: string, raw: string): { text: string; items?: string[] } {
  const unusable = () => new LlmError("The AI gave an answer we could not use. Please try again.", "AI_BAD_OUTPUT", 502);

  if (contentType === "hashtags") {
    const items = unique(raw.match(/#[\p{L}\p{N}\p{M}_]+/gu) ?? []).slice(0, hashtagLimit(platform));
    if (!items.length) throw unusable();
    return { text: items.join(" "), items };
  }
  if (contentType === "title") {
    const lines = raw.split(/\r?\n/)
      .map((line) => line.trim().replace(/^(?:\d{1,2}[.)]|[-*•])\s+/, "").replace(/^\*\*(.+)\*\*$/, "$1").replace(/^["“](.+)["”]$/, "$1").trim())
      .filter((line) => line && !line.endsWith(":"));
    const items = unique(lines).slice(0, TITLE_COUNT);
    if (!items.length) throw unusable();
    return { text: items.join("\n"), items };
  }
  const text = raw.trim();
  if (!text) throw unusable();
  return { text };
}

// deno-lint-ignore no-explicit-any
type Rpc = (name: string, args: Record<string, unknown>) => PromiseLike<{ data: any; error: { message: string } | null }>;

export type CreditResult<T> =
  | { ok: true; value: T; tokenBank?: number }
  | { ok: false; stage: "reserve"; status: number; code: string; message: string }
  | { ok: false; stage: "run"; error: unknown; refunded: boolean };

// Reserves the credits before the work so parallel requests cannot overspend, and returns them if the work fails.
export async function withCredits<T>(rpc: Rpc, userId: string, cost: number, run: () => Promise<T>): Promise<CreditResult<T>> {
  let tokenBank: number | undefined;
  if (cost > 0) {
    const { data, error } = await rpc("deduct_tokens_atomic", { p_user_id: userId, p_token_cost: cost });
    if (error || !data?.success) {
      if (!error && data?.error === "Insufficient tokens") {
        return {
          ok: false, stage: "reserve", status: 402, code: "INSUFFICIENT_TOKENS",
          message: `Insufficient tokens: this needs ${cost}, you have ${data.token_bank}. Upgrade your plan.`,
        };
      }
      console.error("[ai-generate] Reserve failed:", error?.message ?? data?.error);
      return { ok: false, stage: "reserve", status: 500, code: "CREDIT_CHECK_FAILED", message: "Could not check your credits. Please try again." };
    }
    tokenBank = data.token_bank;
  }

  try {
    return { ok: true, value: await run(), tokenBank };
  } catch (error) {
    if (cost <= 0) return { ok: false, stage: "run", error, refunded: true };
    let problem: string | undefined;
    try {
      const refund = await rpc("refund_tokens", { p_user_id: userId, p_tokens: cost });
      if (refund.error || !refund.data?.success) problem = refund.error?.message ?? refund.data?.error ?? "no result";
    } catch (refundErr) {
      problem = String(refundErr);
    }
    if (problem) console.error("[ai-generate] Refund failed:", problem);
    return { ok: false, stage: "run", error, refunded: !problem };
  }
}
