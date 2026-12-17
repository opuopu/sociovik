// The media models we offer. Each id, its inputs and its price were checked on
// https://fal.ai/models/<id>/llms.txt on 16 Dec 2026. Shared by the server and the AI Studio page,
// so keep this file free of imports.

export type MediaKind = "image" | "video" | "audio";

export interface MediaModel {
  key: string;
  name: string;
  kind: MediaKind;
  description: string;
  endpoint: string;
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
  { key: "elevenlabs-turbo", name: "ElevenLabs Turbo v2.5", kind: "audio", description: "Faster", endpoint: "fal-ai/elevenlabs/tts/turbo-v2.5" },
];

export const DEFAULT_MEDIA_MODEL: Record<MediaKind, string> = { image: "flux-dev", video: "kling-25-turbo", audio: "elevenlabs" };

// The voices named in the ElevenLabs model docs
export const MEDIA_VOICES = [
  "Rachel", "Aria", "Roger", "Sarah", "Laura", "Charlie", "George", "Callum", "River", "Liam", "Charlotte",
  "Alice", "Matilda", "Will", "Jessica", "Eric", "Chris", "Brian", "Daniel", "Lily", "Bill",
];
export const SPEECH_SPEED = { min: 0.7, max: 1.2 };

export function findMediaModel(kind: string, key: string): MediaModel | undefined {
  return MEDIA_MODELS.find((m) => m.kind === kind && m.key === key);
}
