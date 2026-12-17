// Text generation through any OpenAI-compatible chat API.
// Configure with the secrets LLM_BASE_URL, LLM_API_KEY and LLM_MODEL.

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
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
  if (!baseUrl.startsWith("https://") || !apiKey || !model) return null;
  return { baseUrl, apiKey, model };
}

export async function chatComplete(
  cfg: LlmConfig,
  system: string,
  prompt: string,
  timeoutMs = 45_000,
): Promise<{ text: string; model: string; latency: number }> {
  const start = Date.now();
  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: cfg.model,
        messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
      }),
      signal: AbortSignal.timeout(timeoutMs),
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
    throw new LlmError(`The AI service returned an error (${res.status}).`, "AI_ERROR", 502);
  }
  const text = typeof data?.choices?.[0]?.message?.content === "string" ? data.choices[0].message.content.trim() : "";
  if (!text) throw new LlmError("The AI returned an empty answer. Please try again.", "AI_EMPTY", 502);
  return { text, model: cfg.model, latency: Date.now() - start };
}
