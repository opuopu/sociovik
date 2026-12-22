// Transcripts and subtitles on fal. Short files finish while the request is open, so this
// runs inside the normal token reservation and is refunded when it fails or times out.
import { LlmError } from "../_shared/llm.ts";
import { falError, MediaError } from "./media.ts";
import { FAL_TRANSCRIBE } from "./models.ts";
import { toSrt, type TranscriptChunk } from "./text.ts";

const FAL_RUN = "https://fal.run";

export interface Transcript { text: string; srt: string; language?: string; latency: number }

export function buildTranscribeRequest(mediaUrl: string, language?: string): { endpoint: string; payload: Record<string, unknown> } {
  const payload: Record<string, unknown> = { audio_url: mediaUrl, task: "transcribe", chunk_level: "segment" };
  // The model takes two-letter codes; anything else is left to auto-detection
  if (language && /^[a-z]{2}$/i.test(language)) payload.language = language.toLowerCase();
  return { endpoint: `${FAL_RUN}/${FAL_TRANSCRIBE.endpoint}`, payload };
}

export async function transcribe(
  falKey: string, mediaUrl: string, options: { language?: string; timeoutMs?: number; fetch?: typeof fetch } = {},
): Promise<Transcript> {
  const doFetch = options.fetch ?? fetch;
  const { endpoint, payload } = buildTranscribeRequest(mediaUrl, options.language);
  const start = Date.now();
  let res: Response;
  try {
    res = await doFetch(endpoint, {
      method: "POST",
      headers: { Authorization: `Key ${falKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      redirect: "error",
      signal: AbortSignal.timeout(options.timeoutMs ?? 110_000),
    });
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === "TimeoutError";
    throw new LlmError(
      timedOut ? "The file took too long to transcribe. Please try a shorter one." : "Could not reach the AI service. Please try again.",
      "AI_UNREACHABLE", 504,
    );
  }
  const body = await res.text();
  if (!res.ok) {
    const err: MediaError = falError(res.status, body);
    console.error("[ai-generate] Transcription failed:", err.detail);
    throw new LlmError(err.message, err.code, err.status);
  }
  // deno-lint-ignore no-explicit-any
  let data: any = null;
  try { data = JSON.parse(body); } catch { /* handled below */ }
  const text = typeof data?.text === "string" ? data.text.trim() : "";
  if (!text) throw new LlmError("No speech was found in this file.", "AI_EMPTY", 422);
  const chunks: TranscriptChunk[] = Array.isArray(data.chunks) ? data.chunks : [];
  const language = Array.isArray(data.inferred_languages) && typeof data.inferred_languages[0] === "string" ? data.inferred_languages[0] : undefined;
  return { text, srt: toSrt(chunks), language, latency: Date.now() - start };
}
