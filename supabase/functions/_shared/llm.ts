// Text generation through an OpenAI-compatible chat API.
// By default this is fal's chat endpoint with the FAL_KEY secret (model: FAL_TEXT in
// ai-generate/models.ts, or the FAL_TEXT_MODEL secret). LLM_BASE_URL, LLM_API_KEY and
// LLM_MODEL together override it with another provider.
import { FAL_TEXT } from "../ai-generate/models.ts";

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  /** "fal" sends the key as `Key <key>`, any other provider as a bearer token. */
  provider?: "fal" | "custom";
}

export class LlmError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) {
    super(message);
  }
}

export function readLlmConfig(env: (name: string) => string | undefined): LlmConfig | null {
  const baseUrl = (env("LLM_BASE_URL") ?? "").trim().replace(/\/+$/, "");
  const apiKey = (env("LLM_API_KEY") ?? "").trim();
  const model = (env("LLM_MODEL") ?? "").trim();
  if (baseUrl.startsWith("https://") && apiKey && model) return { baseUrl, apiKey, model, provider: "custom" };

  const falKey = (env("FAL_KEY") ?? "").trim();
  if (!falKey) return null;
  const falModel = (env("FAL_TEXT_MODEL") ?? "").trim();
  return { baseUrl: FAL_TEXT.baseUrl, apiKey: falKey, model: falModel || FAL_TEXT.model, provider: "fal" };
}

export interface ChatOptions {
  timeoutMs?: number;
  /** Image links or data URIs for the model to look at. */
  images?: string[];
  maxTokens?: number;
}

export async function chatComplete(
  cfg: LlmConfig,
  system: string,
  prompt: string,
  options: ChatOptions | number = {},
): Promise<{ text: string; model: string; latency: number }> {
  const opts: ChatOptions = typeof options === "number" ? { timeoutMs: options } : options;
  const isFal = cfg.provider === "fal";
  const images = opts.images ?? [];
  const body: Record<string, unknown> = { model: cfg.model };
  if (images.length && !isFal) {
    body.messages = [
      { role: "system", content: system },
      { role: "user", content: [{ type: "text", text: prompt }, ...images.map((url) => ({ type: "image_url", image_url: { url } }))] },
    ];
  } else {
    body.messages = [{ role: "system", content: system }, { role: "user", content: prompt }];
    // fal adds these images to the last user message
    if (images.length) body.image_urls = images;
  }
  if (opts.maxTokens) body.max_tokens = opts.maxTokens;

  const start = Date.now();
  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { Authorization: isFal ? `Key ${cfg.apiKey}` : `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(opts.timeoutMs ?? 45_000),
    });
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === "TimeoutError";
    throw new LlmError(timedOut ? "The AI took too long. Please try again." : "Could not reach the AI service. Please try again.", "AI_UNREACHABLE", 504);
  }
  // deno-lint-ignore no-explicit-any
  const data: any = await res.json().catch(() => null);
  if (!res.ok) {
    // Provider messages can contain part of the key, so they are never passed on.
    if (res.status === 401 || res.status === 403) throw new LlmError("The AI service rejected our key. Please contact support.", "AI_KEY_REJECTED", 502);
    if (res.status === 402) throw new LlmError("The AI account has no credit. Please contact support.", "AI_NO_CREDIT", 502);
    if (res.status === 429) throw new LlmError("The AI service is busy or over its limit. Try again in a minute.", "AI_BUSY", 503);
    if (res.status === 400 || res.status === 413 || res.status === 422) {
      throw new LlmError("The AI did not accept this request. Please shorten or change it and try again.", "AI_REJECTED", 422);
    }
    throw new LlmError(`The AI service returned an error (${res.status}).`, "AI_ERROR", 502);
  }
  const text = typeof data?.choices?.[0]?.message?.content === "string" ? data.choices[0].message.content.trim() : "";
  if (!text) throw new LlmError("The AI returned an empty answer. Please try again.", "AI_EMPTY", 502);
  return { text, model: cfg.model, latency: Date.now() - start };
}
