// The media models we offer. Each id, its inputs and its price were checked on
// https://fal.ai/models/<id>/llms.txt on 16 Dec 2026. Shared by the server and the AI Studio page,
// so keep this file free of imports.

export type MediaKind = "image" | "video" | "audio";

/** What an image model does. Models without a task create images from a prompt. */
export type ImageTask = "generate" | "edit" | "remove-background" | "upscale";

// ── Text on fal ──────────────────────────────────────────────
// fal's OpenAI-compatible chat endpoint (checked on
// https://fal.ai/models/openrouter/router/openai/v1/chat/completions/llms.txt on 22 Dec 2026).
// Billed per input and output token. The model can be changed with the FAL_TEXT_MODEL secret.
// The model reads images too, which the alt text mode needs.
export const FAL_TEXT = {
  baseUrl: "https://fal.run/openrouter/router/openai/v1",
  model: "google/gemini-3.8-flash",
};

// Speech to text with timestamps, used for transcripts and subtitles. Billed by GPU time.
export const FAL_TRANSCRIBE = { key: "whisper", endpoint: "fal-ai/whisper" };

// ── Token prices for our users ───────────────────────────────
/** Media price by kind, unless the model sets its own. */
export const MEDIA_TOKEN_COSTS: Record<MediaKind, number> = { image: 50, video: 300, audio: 100 };

/** Text price by mode. Agents and modes not listed cost TEXT_TOKEN_COST. */
export const TEXT_TOKEN_COST = 50;
export const TEXT_MODE_COSTS: Record<string, number> = {
  long_form: 100,
  video_script: 80,
  repurpose: 60,
  rewrite: 40,
  translate: 40,
  brand_voice: 40,
  alt_text: 30,
  reply_suggestion: 20,
  review_reply: 20,
  report_summary: 80,
  subtitles: 80,
};

export function textModeCost(contentType: string, agentType?: string): number {
  if (agentType) return TEXT_TOKEN_COST;
  return Object.hasOwn(TEXT_MODE_COSTS, contentType) ? TEXT_MODE_COSTS[contentType] : TEXT_TOKEN_COST;
}

export function mediaTokenCost(model: Pick<MediaModel, "kind" | "tokens">): number {
  return model.tokens ?? MEDIA_TOKEN_COSTS[model.kind];
}

export interface MediaModel {
  key: string;
  name: string;
  kind: MediaKind;
  description: string;
  endpoint: string;
  /** Image models only. Missing means "generate". */
  task?: ImageTask;
  /** The model cannot run without an input image. */
  needsImage?: boolean;
  /** Token price when it differs from the kind's price. */
  tokens?: number;
  /** Used instead of `endpoint` when the user gives a reference or start image. */
  imageEndpoint?: string;
  /** Seconds, default first. */
  durations?: string[];
  /** Text to video only: image to video keeps the shape of the start image. */
  aspectRatios?: string[];
  hasGuidance?: boolean;
}

export const MEDIA_MODELS: MediaModel[] = [
  // $0.025 per megapixel; with a reference image $0.03 per megapixel
  { key: "flux-dev", name: "Flux Dev", kind: "image", description: "Detailed, high quality images", endpoint: "fal-ai/flux/dev", imageEndpoint: "fal-ai/flux/dev/image-to-image", hasGuidance: true },
  // $0.003 per megapixel
  { key: "flux-schnell", name: "Flux Schnell", kind: "image", description: "Fast drafts", endpoint: "fal-ai/flux/schnell", hasGuidance: true },
  // $0.0398 per image, also with a reference image
  { key: "nano-banana", name: "Nano Banana", kind: "image", description: "Follows instructions and edits photos", endpoint: "fal-ai/nano-banana", imageEndpoint: "fal-ai/nano-banana/edit" },
  // $0.04 per image (checked 22 Dec 2026)
  { key: "flux-kontext", name: "Flux Kontext Pro", kind: "image", task: "edit", needsImage: true, tokens: 60, description: "Changes a photo by instruction", endpoint: "fal-ai/flux-pro/kontext", hasGuidance: true },
  { key: "nano-banana-edit", name: "Nano Banana Edit", kind: "image", task: "edit", needsImage: true, description: "Edits a photo, keeps the subject", endpoint: "fal-ai/nano-banana/edit" },
  // $0.018 per image (checked 22 Dec 2026)
  { key: "bria-remove-bg", name: "Bria Background Removal", kind: "image", task: "remove-background", needsImage: true, tokens: 20, description: "Cuts out the subject on a clear background", endpoint: "fal-ai/bria/background/remove" },
  // $0.00111 per compute second (checked 22 Dec 2026)
  { key: "esrgan", name: "Real-ESRGAN", kind: "image", task: "upscale", needsImage: true, tokens: 30, description: "Doubles the size and sharpens", endpoint: "fal-ai/esrgan" },
  // $0.35 for 5 s, $0.70 for 10 s
  {
    key: "kling-25-turbo", name: "Kling 2.5 Turbo Pro", kind: "video", description: "Smooth, cinematic motion",
    endpoint: "fal-ai/kling-video/v2.5-turbo/pro/text-to-video", imageEndpoint: "fal-ai/kling-video/v2.5-turbo/pro/image-to-video",
    durations: ["5", "10"], aspectRatios: ["16:9", "9:16", "1:1"],
  },
  // $0.27 for 6 s, $0.45 for 10 s
  {
    key: "hailuo", name: "Hailuo 02", kind: "video", description: "Realistic movement, landscape",
    endpoint: "fal-ai/minimax/hailuo-02/standard/text-to-video", imageEndpoint: "fal-ai/minimax/hailuo-02/standard/image-to-video",
    durations: ["6", "10"],
  },
  // $0.10 per 1,000 characters
  { key: "elevenlabs", name: "ElevenLabs Multilingual v2", kind: "audio", description: "Most natural voice", endpoint: "fal-ai/elevenlabs/tts/multilingual-v2" },
  // $0.05 per 1,000 characters
  { key: "elevenlabs-turbo", name: "ElevenLabs Turbo v2.5", kind: "audio", tokens: 50, description: "Faster, half the price", endpoint: "fal-ai/elevenlabs/tts/turbo-v2.5" },
];

export const DEFAULT_MEDIA_MODEL: Record<MediaKind, string> = { image: "flux-dev", video: "kling-25-turbo", audio: "elevenlabs" };

// The voices named in the ElevenLabs model docs
export const MEDIA_VOICES = [
  "Rachel", "Aria", "Roger", "Sarah", "Laura", "Charlie", "George", "Callum", "River", "Liam", "Charlotte",
  "Alice", "Matilda", "Will", "Jessica", "Eric", "Chris", "Brian", "Daniel", "Lily", "Bill",
];
export const SPEECH_SPEED = { min: 0.7, max: 1.2 };

/** The default model for each image task. */
export const DEFAULT_IMAGE_TASK_MODEL: Record<ImageTask, string> = {
  generate: "flux-dev", edit: "flux-kontext", "remove-background": "bria-remove-bg", upscale: "esrgan",
};

export function findMediaModel(kind: string, key: string): MediaModel | undefined {
  return MEDIA_MODELS.find((m) => m.kind === kind && m.key === key);
}

export function imageTaskOf(model: Pick<MediaModel, "task">): ImageTask {
  return model.task ?? "generate";
}
