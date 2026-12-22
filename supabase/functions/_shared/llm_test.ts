import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { chatComplete, LlmError, readLlmConfig } from "./llm.ts";
import { FAL_TEXT } from "../ai-generate/models.ts";

const cfg = { baseUrl: "https://llm.example/v1", apiKey: "secret-key-123", model: "m1" };

async function withFetch<T>(impl: typeof fetch, run: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  globalThis.fetch = impl;
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}

Deno.test("config needs all three values and https", () => {
  const env = (v: Record<string, string>) => (n: string) => v[n];
  assertEquals(readLlmConfig(env({})), null);
  assertEquals(readLlmConfig(env({ LLM_BASE_URL: "http://x", LLM_API_KEY: "k", LLM_MODEL: "m" })), null);
  assertEquals(readLlmConfig(env({ LLM_BASE_URL: "https://x/v1/", LLM_API_KEY: " k ", LLM_MODEL: "m" })), { baseUrl: "https://x/v1", apiKey: "k", model: "m", provider: "custom" });
});

Deno.test("FAL_KEY alone runs text on fal; LLM_* overrides it", () => {
  const env = (v: Record<string, string>) => (n: string) => v[n];
  const fal = readLlmConfig(env({ FAL_KEY: " fk " }));
  assertEquals(fal, { baseUrl: FAL_TEXT.baseUrl, apiKey: "fk", model: FAL_TEXT.model, provider: "fal" });
  assertEquals(readLlmConfig(env({ FAL_KEY: "fk", FAL_TEXT_MODEL: "anthropic/x" }))?.model, "anthropic/x");
  assertEquals(readLlmConfig(env({ FAL_KEY: "fk", LLM_BASE_URL: "https://x", LLM_API_KEY: "k", LLM_MODEL: "m" }))?.provider, "custom");
});

Deno.test("fal gets a Key header and image_urls; others get bearer and content parts", async () => {
  const seen: { auth: string; body: Record<string, unknown> }[] = [];
  const fake = ((_u: string, init: RequestInit) => {
    seen.push({ auth: (init.headers as Record<string, string>).Authorization, body: JSON.parse(String(init.body)) });
    return Promise.resolve(Response.json({ choices: [{ message: { content: "ok" } }] }));
  }) as typeof fetch;
  await withFetch(fake, () => chatComplete({ ...cfg, provider: "fal" }, "s", "p", { images: ["data:image/png;base64,AAA"], maxTokens: 100 }));
  await withFetch(fake, () => chatComplete(cfg, "s", "p", { images: ["https://img"] }));
  assertEquals(seen[0].auth, "Key secret-key-123");
  assertEquals(seen[0].body.image_urls, ["data:image/png;base64,AAA"]);
  assertEquals(seen[0].body.max_tokens, 100);
  assertEquals(seen[1].auth, "Bearer secret-key-123");
  assertEquals(seen[1].body.image_urls, undefined);
  // deno-lint-ignore no-explicit-any
  assertEquals((seen[1].body.messages as any)[1].content[1], { type: "image_url", image_url: { url: "https://img" } });
});

Deno.test("sends system and user messages and returns the text", async () => {
  let url = "";
  let body: { model?: string; messages?: { role: string }[] } = {};
  const out = await withFetch(
    ((u: string, init: RequestInit) => {
      url = u;
      body = JSON.parse(String(init.body));
      return Promise.resolve(Response.json({ choices: [{ message: { content: " Hello " } }] }));
    }) as typeof fetch,
    () => chatComplete(cfg, "sys", "hi"),
  );
  assertEquals(out.text, "Hello");
  assertEquals(url, "https://llm.example/v1/chat/completions");
  assertEquals(body.messages?.map((m) => m.role), ["system", "user"]);
});

Deno.test("errors are clear and never leak the key", async () => {
  for (const [status, code] of [[401, "AI_KEY_REJECTED"], [402, "AI_NO_CREDIT"], [429, "AI_BUSY"], [500, "AI_ERROR"]] as const) {
    const e = await assertRejects(
      () => withFetch((() => Promise.resolve(Response.json({ error: { message: "bad key secret-key-123" } }, { status }))) as typeof fetch, () => chatComplete(cfg, "s", "p")),
      LlmError,
    );
    assertEquals(e.code, code);
    assert(!e.message.includes("secret-key"));
  }
});

Deno.test("empty answers and network failures are errors", async () => {
  const empty = await assertRejects(() => withFetch((() => Promise.resolve(Response.json({ choices: [] }))) as typeof fetch, () => chatComplete(cfg, "s", "p")), LlmError);
  assertEquals(empty.code, "AI_EMPTY");
  const net = await assertRejects(() => withFetch((() => Promise.reject(new TypeError("down"))) as typeof fetch, () => chatComplete(cfg, "s", "p")), LlmError);
  assertEquals(net.code, "AI_UNREACHABLE");
});
