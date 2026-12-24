import { assert, assertEquals, assertStringIncludes, assertThrows } from "jsr:@std/assert@1";
import { chatComplete, LlmError } from "../_shared/llm.ts";
import { buildTextPrompt, cleanTextOutput, type GenerateInput, parseGenerateRequest, withCredits } from "./text.ts";

const base = { prompt: " New coffee blend ", contentType: "caption", platform: "instagram", userId: "u1" };

function parsed(extra: Record<string, unknown> = {}): GenerateInput {
  const result = parseGenerateRequest({ ...base, ...extra });
  assert(result.input, result.error);
  return result.input;
}

// Stands in for the two credit functions in the database.
function fakeBank(start: number, refundWorks = true) {
  const state = { bank: start, calls: [] as string[] };
  // deno-lint-ignore no-explicit-any
  const rpc = (name: string, args: Record<string, unknown>): Promise<{ data: any; error: { message: string } | null }> => {
    state.calls.push(name);
    if (name === "deduct_tokens_atomic") {
      const cost = args.p_token_cost as number;
      if (state.bank < cost) return Promise.resolve({ data: { success: false, error: "Insufficient tokens", token_bank: state.bank }, error: null });
      state.bank -= cost;
      return Promise.resolve({ data: { success: true, token_bank: state.bank }, error: null });
    }
    if (!refundWorks) return Promise.resolve({ data: null, error: { message: "db down" } });
    state.bank += args.p_tokens as number;
    return Promise.resolve({ data: { success: true, token_bank: state.bank }, error: null });
  };
  return { state, rpc };
}

Deno.test("accepts every text tool and trims the prompt", () => {
  for (const contentType of ["caption", "title", "hashtags", "description", "improve_prompt"]) {
    const input = parsed({ contentType });
    assertEquals(input.genType, "text");
    assertEquals(input.prompt, "New coffee blend");
  }
  assertEquals(parsed({ contentType: "ai_image" }).genType, "image");
  assertEquals(parsed({ contentType: "video_concept", studioType: "video" }).genType, "video");
});

Deno.test("rejects bad input", () => {
  for (const bad of [
    null, [], "text",
    { ...base, prompt: "   " },
    { ...base, prompt: 5 },
    { ...base, prompt: "x".repeat(4001) },
    { ...base, contentType: "constructor" },
    { ...base, platform: "myspace" },
    { ...base, studioType: "hologram" },
    { ...base, contentType: "ai_image", studioType: "video" },
    { ...base, contentType: "improve_prompt", studioType: "image" },
    { ...base, agentType: "toString" },
    { ...base, promptFor: "smell" },
    { ...base, workspaceId: "1 or 1=1" },
    { ...base, guidanceScale: 900 },
    { ...base, userId: undefined },
    { ...base, referenceImageBase64: "a".repeat(5_600_001) },
  ]) {
    assert(parseGenerateRequest(bad).error, `should be rejected: ${JSON.stringify(bad)?.slice(0, 120)}`);
  }
});

Deno.test("test mode needs a real true", () => {
  assertEquals(parsed({ testMode: "false" }).testMode, false);
  assertEquals(parsed({ testMode: true }).testMode, true);
});

Deno.test("prompts carry the task, the tone and the brand voice", () => {
  const { system, user } = buildTextPrompt(parsed({ contentType: "hashtags", tone: "Casual", brandVoice: "Witty", keywords: "arabica" }));
  assertStringIncludes(system, "hashtags");
  assertStringIncludes(system, "Casual");
  assertStringIncludes(system, "Witty");
  assertStringIncludes(user, "arabica");
  assertStringIncludes(buildTextPrompt(parsed({ contentType: "improve_prompt", promptFor: "image" })).system, "lighting");
});

Deno.test("hashtags and titles are cleaned into lists", () => {
  assertEquals(cleanTextOutput("hashtags", "twitter", "Sure! #Coffee #coffee #कॉफ़ी, #Brew #Extra").items, ["#Coffee", "#कॉफ़ी", "#Brew"]);
  assertEquals(
    cleanTextOutput("title", "youtube", 'Here are titles:\n1. "First"\n2) **Second**\n- Third\n- third\n2026 in Review').items,
    ["First", "Second", "Third", "2026 in Review"],
  );
  assertEquals(assertThrows(() => cleanTextOutput("hashtags", "general", "I cannot help"), LlmError).code, "AI_BAD_OUTPUT");
});

Deno.test("success charges once", async () => {
  const { state, rpc } = fakeBank(120);
  assertEquals(await withCredits(rpc, "u1", 50, () => Promise.resolve("ok")), { ok: true, value: "ok", tokenBank: 70 });
  assertEquals(state, { bank: 70, calls: ["deduct_tokens_atomic"] });
});

Deno.test("a failed or unusable answer gives the credits back", async () => {
  const original = globalThis.fetch;
  const cfg = { baseUrl: "https://llm.example/v1", apiKey: "k", model: "m" };
  try {
    for (const [reply, code] of [
      [Response.json({}, { status: 500 }), "AI_ERROR"],
      [Response.json({ choices: [{ message: { content: "no tags here" } }] }), "AI_BAD_OUTPUT"],
    ] as const) {
      globalThis.fetch = (() => Promise.resolve(reply)) as typeof fetch;
      const { state, rpc } = fakeBank(50);
      const result = await withCredits(rpc, "u1", 50, async () => cleanTextOutput("hashtags", "general", (await chatComplete(cfg, "s", "p")).text));
      assert(!result.ok && result.stage === "run" && result.refunded);
      assertEquals((result.error as LlmError).code, code);
      assertEquals(state, { bank: 50, calls: ["deduct_tokens_atomic", "refund_tokens"] });
    }
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("a failed refund is reported, not hidden", async () => {
  const { rpc } = fakeBank(50, false);
  const result = await withCredits(rpc, "u1", 50, () => Promise.reject(new Error("boom")));
  assert(!result.ok && result.stage === "run");
  assertEquals(result.refunded, false);
});

Deno.test("too few credits never starts the work, also in parallel", async () => {
  const { state, rpc } = fakeBank(60);
  let runs = 0;
  const work = () => {
    runs++;
    return Promise.resolve("ok");
  };
  const results = await Promise.all([withCredits(rpc, "u1", 50, work), withCredits(rpc, "u1", 50, work)]);
  assertEquals(results.map((r) => r.ok), [true, false]);
  assertEquals([runs, state.bank], [1, 10]);
  const refused = results[1];
  assert(!refused.ok && refused.stage === "reserve");
  assertEquals([refused.status, refused.code], [402, "INSUFFICIENT_TOKENS"]);
});

Deno.test("free admin tests never touch credits", async () => {
  const { state, rpc } = fakeBank(0);
  assert((await withCredits(rpc, "u1", 0, () => Promise.resolve(1))).ok);
  assert(!(await withCredits(rpc, "u1", 0, () => Promise.reject(new Error("x")))).ok);
  assertEquals(state.calls, []);
});

Deno.test("a locked account is told to choose a plan and nothing runs", async () => {
  let ran = false;
  const rpc = () => Promise.resolve({ data: { success: false, error: "plan_required" }, error: null });
  const result = await withCredits(rpc, "u1", 50, () => {
    ran = true;
    return Promise.resolve("ok");
  });
  assert(!result.ok && result.stage === "reserve");
  assertEquals([result.status, result.code], [402, "PLAN_REQUIRED"]);
  assertEquals(ran, false);
});

Deno.test("a chosen language is used for a new post and a rewrite, and translate keeps its own rule", () => {
  const plain = buildTextPrompt(parsed({ contentType: "post" })).system;
  assertStringIncludes(plain, "Reply in the language of the user's text.");
  for (const contentType of ["post", "rewrite"]) {
    const system = buildTextPrompt(parsed({ contentType, targetLanguage: " Hindi " })).system;
    assertStringIncludes(system, "Write the reply in Hindi,");
    assert(!system.includes("Reply in the language of the user's text."));
  }
  const translated = buildTextPrompt(parsed({ contentType: "translate", targetLanguage: "Tamil" })).system;
  assertStringIncludes(translated, "into Tamil");
  assertStringIncludes(translated, "Reply only in the target language.");
  assert(parseGenerateRequest({ ...base, contentType: "post", targetLanguage: "x".repeat(41) }).error);
});
