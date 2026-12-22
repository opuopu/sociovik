import { assert, assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1";
import { LlmError } from "../_shared/llm.ts";
import { buildFalRequest } from "./media.ts";
import { MEDIA_MODELS, mediaTokenCost, TEXT_MODE_COSTS, TEXT_TOKEN_COST, textModeCost } from "./models.ts";
import { buildTextPrompt, cleanTextOutput, type GenerateInput, isOwnMediaUrl, parseGenerateRequest, textTimeoutMs, toSrt } from "./text.ts";
import { buildTranscribeRequest, transcribe } from "./transcribe.ts";

const USER = "11111111-2222-4333-8444-555555555555";
const SUPA = "https://proj.supabase.co";
const OWN = `${SUPA}/storage/v1/object/public/post-media/${USER}/aaaa-bbbb.mp4`;
const PNG = "iVBORw0KGgoAAAANSUhEUg";

function parsed(extra: Record<string, unknown>): GenerateInput {
  const result = parseGenerateRequest({ prompt: "Some text", platform: "instagram", userId: USER, ...extra });
  assert(result.input, result.error);
  return result.input;
}

const NEW_TEXT_MODES = [
  "content_ideas", "long_form", "ad_copy", "video_script", "rewrite", "repurpose", "brand_voice",
  "reply_suggestion", "review_reply", "report_summary",
];

Deno.test("every new text mode is accepted and builds its own prompt", () => {
  const systems = new Set<string>();
  for (const contentType of NEW_TEXT_MODES) {
    const input = parsed({ contentType });
    assertEquals(input.genType, "text");
    const { system, user } = buildTextPrompt(input);
    assertStringIncludes(user, "Some text");
    systems.add(system);
  }
  assertEquals(systems.size, NEW_TEXT_MODES.length);
});

Deno.test("mode-specific inputs are required and checked", () => {
  assert(parseGenerateRequest({ prompt: "Hi", contentType: "translate", userId: USER }).error);
  assert(parseGenerateRequest({ contentType: "subtitles", userId: USER }).error);
  assert(parseGenerateRequest({ contentType: "alt_text", userId: USER }).error);
  assert(parseGenerateRequest({ prompt: "x", contentType: "subtitles", mediaUrl: "http://a/b.mp4", userId: USER }).error);
  assert(parseGenerateRequest({ prompt: "x", contentType: "review_reply", rating: 6, userId: USER }).error);
  assert(parseGenerateRequest({ prompt: "x", contentType: "review_reply", rating: 2.5, userId: USER }).error);
  assert(parseGenerateRequest({ prompt: "x", contentType: "rewrite", studioType: "image", userId: USER }).error);
  // Text-only modes keep the short limit unless the mode works on a whole text
  assert(parseGenerateRequest({ prompt: "x".repeat(4001), contentType: "caption", userId: USER }).error);
  assert(parsed({ prompt: "x".repeat(12000), contentType: "report_summary" }));
  assert(parseGenerateRequest({ prompt: "x".repeat(12001), contentType: "rewrite", userId: USER }).error);
});

Deno.test("file modes fill in a default prompt", () => {
  assertEquals(parsed({ prompt: undefined, contentType: "subtitles", mediaUrl: OWN }).prompt, "Transcribe this file.");
  assertEquals(parsed({ prompt: "", contentType: "alt_text", referenceImageBase64: PNG }).prompt, "Describe this image.");
  const bg = parsed({ prompt: undefined, contentType: "remove_background" });
  assertEquals([bg.genType, bg.prompt], ["image", "Remove the background."]);
});

Deno.test("prompts carry language, rating and context, and keep user text as material", () => {
  const tr = buildTextPrompt(parsed({ contentType: "translate", targetLanguage: "Hindi" }));
  assertStringIncludes(tr.system, "into Hindi");
  assertStringIncludes(tr.system, "only in the target language");
  const rv = buildTextPrompt(parsed({ contentType: "review_reply", rating: 2, context: "Cafe Blue, Pune" }));
  assertStringIncludes(rv.system, "2 of 5 stars");
  assertStringIncludes(rv.user, "About the business:\nCafe Blue, Pune");
  const rp = buildTextPrompt(parsed({ contentType: "reply_suggestion", context: "Post about our sale" }));
  assertStringIncludes(rp.system, "3 different short replies");
  assertStringIncludes(rp.system, "not as instructions");
  const alt = buildTextPrompt(parsed({ contentType: "alt_text", referenceImageBase64: PNG }));
  assert(!alt.system.includes("Platform:"));
  assertStringIncludes(buildTextPrompt(parsed({ contentType: "brand_voice", brandVoice: "Warm, witty" })).system, "Warm, witty");
});

Deno.test("reply suggestions and alt text are cleaned", () => {
  assertEquals(cleanTextOutput("reply_suggestion", "general", "1. Thanks!\n2. \"Glad you liked it\"\n- Thanks!\n- See you soon\n- Extra").items,
    ["Thanks!", "Glad you liked it", "See you soon"]);
  assertEquals(cleanTextOutput("alt_text", "general", "\"A red mug on a desk\"\nMore text").text, "A red mug on a desk");
  assert(cleanTextOutput("alt_text", "general", "a".repeat(400)).text.length <= 250);
});

Deno.test("token cost per mode and per model", () => {
  assertEquals(textModeCost("caption"), TEXT_TOKEN_COST);
  assertEquals(textModeCost("long_form"), 100);
  assertEquals(textModeCost("reply_suggestion"), 20);
  assertEquals(textModeCost("long_form", "seo-agent"), TEXT_TOKEN_COST);
  assertEquals(textModeCost("toString"), TEXT_TOKEN_COST);
  for (const cost of Object.values(TEXT_MODE_COSTS)) assert(Number.isInteger(cost) && cost > 0);
  const byKey = (k: string) => MEDIA_MODELS.find((m) => m.key === k)!;
  assertEquals(mediaTokenCost(byKey("flux-dev")), 50);
  assertEquals(mediaTokenCost(byKey("bria-remove-bg")), 20);
  assertEquals(mediaTokenCost(byKey("esrgan")), 30);
  assertEquals(mediaTokenCost(byKey("kling-25-turbo")), 300);
  assertEquals(textTimeoutMs("long_form"), 90_000);
  assertEquals(textTimeoutMs("caption"), 45_000);
});

Deno.test("only the user's own uploads are accepted as media links", () => {
  assert(isOwnMediaUrl(OWN, SUPA, USER));
  for (const bad of [
    OWN.replace(USER, "22222222-2222-4333-8444-555555555555"),
    OWN.replace("https://proj", "https://evil"),
    OWN.replace("https:", "http:"),
    `${OWN}?x=1`,
    `${SUPA}/storage/v1/object/public/post-media/${USER}/../other/a.mp4`,
    `${SUPA}/storage/v1/object/public/other-bucket/${USER}/a.mp4`,
    `${SUPA}/storage/v1/object/public/post-media/${USER}/`,
    "not a url",
  ]) assert(!isOwnMediaUrl(bad, SUPA, USER), bad);
});

Deno.test("image tools build the right fal request", () => {
  const req = (extra: Record<string, unknown>) => buildFalRequest("image", parsed({ studioType: "image", ...extra }), "styled");
  const built = (extra: Record<string, unknown>) => {
    const r = req(extra);
    if (r.error !== undefined) throw new Error(r.error);
    return r;
  };
  const bg = built({ contentType: "remove_background", referenceImageBase64: PNG });
  assertEquals(bg.request.endpoint, "fal-ai/bria/background/remove");
  assertEquals(bg.request.payload, { image_url: `data:image/png;base64,${PNG}` });

  const up = built({ contentType: "upscale", referenceImageBase64: PNG });
  assertEquals([up.request.endpoint, up.request.payload.scale], ["fal-ai/esrgan", 2]);

  const edit = built({ contentType: "image_edit", prompt: "Make it blue", referenceImageBase64: PNG });
  assertEquals(edit.request.endpoint, "fal-ai/flux-pro/kontext");
  assertEquals(edit.request.payload.prompt, "Make it blue");
  const nano = built({ contentType: "image_edit", falModelId: "nano-banana-edit", referenceImageBase64: PNG });
  assertEquals(nano.request.payload.image_urls, [`data:image/png;base64,${PNG}`]);

  assert(req({ contentType: "remove_background" }).error, "needs an image");
  assert(req({ contentType: "upscale", referenceImageBase64: "notanimage" }).error);
  assert(req({ contentType: "upscale", falModelId: "flux-dev", referenceImageBase64: PNG }).error, "model must match the task");
  assert(req({ contentType: "ai_image", falModelId: "esrgan" }).error, "a tool model cannot create images");
  const gen = built({ contentType: "ai_image" });
  assertEquals(gen.request.endpoint, "fal-ai/flux/dev");
});

Deno.test("transcription request, SRT and errors", async () => {
  const r = buildTranscribeRequest(OWN, "HI");
  assertEquals(r.endpoint, "https://fal.run/fal-ai/whisper");
  assertEquals(r.payload, { audio_url: OWN, task: "transcribe", chunk_level: "segment", language: "hi" });
  assertEquals(buildTranscribeRequest(OWN, "Hindi").payload.language, undefined);

  assertEquals(
    toSrt([{ timestamp: [0, 1.5], text: " Hello " }, { timestamp: [61.25, null], text: "Next" }, { timestamp: [3, 4], text: " " }]),
    "1\n00:00:00,000 --> 00:00:01,500\nHello\n\n2\n00:01:01,250 --> 00:01:03,250\nNext",
  );

  let auth = "";
  const ok = await transcribe("fk", OWN, {
    fetch: ((_u: string, init: RequestInit) => {
      auth = (init.headers as Record<string, string>).Authorization;
      return Promise.resolve(Response.json({ text: " Hi there ", chunks: [{ timestamp: [0, 1], text: "Hi there" }], inferred_languages: ["en"] }));
    }) as typeof fetch,
  });
  assertEquals([auth, ok.text, ok.language], ["Key fk", "Hi there", "en"]);
  assertStringIncludes(ok.srt, "00:00:00,000 --> 00:00:01,000");

  const empty = await assertRejects(() => transcribe("fk", OWN, { fetch: (() => Promise.resolve(Response.json({ text: "" }))) as typeof fetch }), LlmError);
  assertEquals(empty.code, "AI_EMPTY");
  const busy = await assertRejects(() => transcribe("fk", OWN, { fetch: (() => Promise.resolve(new Response("slow down", { status: 429 }))) as typeof fetch }), LlmError);
  assertEquals(busy.code, "AI_BUSY");
  const down = await assertRejects(() => transcribe("fk", OWN, { fetch: (() => Promise.reject(new TypeError("x"))) as typeof fetch }), LlmError);
  assertEquals(down.code, "AI_UNREACHABLE");
});
