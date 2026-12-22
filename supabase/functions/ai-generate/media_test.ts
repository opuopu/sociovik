import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { buildFalRequest, checkJob, checkRateLimit, falError, isFalMediaUrl, isQueueUrl, type MediaDeps, sniffMedia, startJob, waitForJob } from "./media.ts";
import { findMediaModel, MEDIA_MODELS, type MediaKind } from "./models.ts";
import type { GenerateInput } from "./text.ts";

const Q = "https://queue.fal.run/fal-ai/kling-video/requests/r1";
const FILE = "https://v3b.fal.media/files/b/x/out.mp4";
const MP4 = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const submitted = () => json({ request_id: "r1", status_url: `${Q}/status`, response_url: Q });

// deno-lint-ignore no-explicit-any
type Row = any;
type Route = () => Response | Promise<Response>;

// Acts like the database functions in 20261216120000_media_jobs.sql
function world(routes: Record<string, Route>, opts: { cost?: number; bank?: number; uploadFails?: boolean; attachFails?: boolean } = {}) {
  const state = {
    bank: opts.bank ?? 1000, job: null as Row, refunds: 0, finishes: 0, uploads: [] as string[], removed: [] as string[],
    ends: [] as boolean[], requests: [] as { url: string; init?: RequestInit }[],
  };
  const rpc = async (name: string, a: Row): Promise<{ data: Row; error: { message: string } | null }> => {
    await Promise.resolve();
    const job = state.job;
    const open = job && ["submitting", "pending"].includes(job.status);
    switch (name) {
      case "start_media_job":
        if (state.bank < a.p_token_cost) return { data: { success: false, error: "Insufficient tokens", token_bank: state.bank }, error: null };
        state.bank -= a.p_token_cost;
        state.job = { id: "j1", user_id: a.p_user_id, kind: a.p_kind, token_cost: a.p_token_cost, status: "submitting", problems: 0, leased: false, expired: false };
        return { data: { success: true, job_id: "j1", token_bank: state.bank }, error: null };
      case "attach_media_job":
        if (opts.attachFails) return { data: null, error: { message: "db down" } };
        Object.assign(job, { status: "pending", status_url: a.p_status_url, response_url: a.p_response_url });
        return { data: true, error: null };
      case "claim_media_job":
        if (job.status !== "pending" || job.leased || job.expired) return { data: [], error: null };
        job.leased = true;
        return { data: [{ ...job }], error: null };
      case "release_media_job":
        job.leased = false;
        if (a.p_problem) job.problems++;
        return { data: job.problems, error: null };
      case "finish_media_job":
        if (job.status !== "pending") return { data: { applied: false, status: job.status }, error: null };
        Object.assign(job, { status: "completed", output_url: a.p_output_url });
        state.finishes++;
        return { data: { applied: true, status: "completed" }, error: null };
      case "refund_expired_media_jobs":
        if (!open || !job.expired) return { data: 0, error: null };
        // falls through: the database function ends the job the same way
      case "fail_media_job":
        if (!open) return { data: { applied: false, status: job.status }, error: null };
        Object.assign(job, { status: "failed", error_code: a.p_code, error_message: a.p_message });
        state.bank += job.token_cost;
        state.refunds++;
        return { data: { applied: true, status: "failed" }, error: null };
    }
    throw new Error(`unexpected ${name}`);
  };
  const deps: MediaDeps = {
    falKey: "test-key",
    fetch: async (url, init) => {
      state.requests.push({ url: String(url), init });
      const route = routes[String(url)];
      if (!route) throw new Error(`unexpected request to ${url}`);
      return await route();
    },
    rpc,
    upload: (path) => {
      if (opts.uploadFails) return Promise.reject(new Error("storage down"));
      state.uploads.push(path);
      return Promise.resolve(`https://our.storage/post-media/${path}`);
    },
    remove: (path) => { state.removed.push(path); return Promise.resolve(); },
    onEnd: (_id, ok) => { state.ends.push(ok); return Promise.resolve(); },
    sleep: () => Promise.resolve(),
  };
  const model = findMediaModel("video", "kling-25-turbo")!;
  const start = () => startJob(deps, {
    userId: "u1", model, prompt: "a cat", platform: "general", contentType: "video_concept", metadata: {}, tokenCost: opts.cost ?? 300,
    request: { endpoint: model.endpoint, payload: { prompt: "a cat" } },
  });
  return { state, deps, start };
}

const SUBMIT = "https://queue.fal.run/fal-ai/kling-video/v2.5-turbo/pro/text-to-video";
const happy = (): Record<string, Route> => ({
  [SUBMIT]: submitted,
  [`${Q}/status`]: () => json({ status: "COMPLETED" }),
  [Q]: () => json({ video: { url: FILE } }),
  [FILE]: () => new Response(MP4),
});

Deno.test("success: the file is copied to the user's folder and charged once", async () => {
  const { state, deps, start } = world(happy());
  assertEquals(await start(), { ok: true, jobId: "j1", tokenBank: 700 });
  assertEquals(await checkJob(deps, "j1"), "completed");
  assertEquals(state.uploads, ["u1/j1.mp4"]);
  assertEquals(state.job.output_url, "https://our.storage/post-media/u1/j1.mp4");
  assertEquals([state.bank, state.refunds, state.finishes, state.ends], [700, 0, 1, [true]]);
  // The key goes to the queue only, and no request may be redirected
  for (const { url, init } of state.requests) {
    assertEquals(new Headers(init?.headers).has("authorization"), url !== FILE);
    assertEquals(init?.redirect, "error");
  }
});

Deno.test("a failed job is refunded once, also when it is checked again", async () => {
  const { state, deps, start } = world({ ...happy(), [`${Q}/status`]: () => json({ status: "COMPLETED", error: "crashed", error_type: "runner_server_error" }) });
  await start();
  assertEquals(await checkJob(deps, "j1"), "failed");
  await checkJob(deps, "j1");
  await Promise.all([checkJob(deps, "j1"), checkJob(deps, "j1")]);
  assertEquals([state.bank, state.refunds, state.job.status, state.ends], [1000, 1, "failed", [false]]);
  assertStringIncludes(state.job.error_message, "Your tokens were returned");
  assert(!state.job.error_message.includes("crashed"));
});

Deno.test("two checks at the same time finish the job once", async () => {
  const { state, deps, start } = world(happy());
  await start();
  await Promise.all([checkJob(deps, "j1"), checkJob(deps, "j1"), checkJob(deps, "j1")]);
  await checkJob(deps, "j1");
  assertEquals([state.finishes, state.uploads.length, state.bank, state.refunds], [1, 1, 700, 0]);
});

Deno.test("closed page: a later background check finishes the job", async () => {
  let polls = 0;
  const { state, deps, start } = world({ ...happy(), [`${Q}/status`]: () => json({ status: ++polls < 4 ? "IN_PROGRESS" : "COMPLETED" }, polls < 4 ? 202 : 200) });
  await start();
  assertEquals(await waitForJob(deps, "j1", 2000, 1000), "pending"); // the first request ends here
  assertEquals([state.job.status, state.bank], ["pending", 700]);
  assertEquals(await waitForJob(deps, "j1", 10_000, 1000), "completed"); // the next one continues
  assertEquals(state.finishes, 1);
});

Deno.test("closed page: a job without an answer is refunded once when its time is up", async () => {
  const { state, deps, start } = world({ ...happy(), [`${Q}/status`]: () => json({ status: "IN_QUEUE" }, 202) });
  await start();
  await checkJob(deps, "j1");
  state.job.expired = true;
  await checkJob(deps, "j1");
  await checkJob(deps, "j1");
  assertEquals([state.bank, state.refunds, state.job.status], [1000, 1, "failed"]);
});

Deno.test("files outside Fal's hosts are never fetched", async () => {
  for (const url of ["https://evil.example/out.mp4", "http://v3.fal.media/a.mp4", "https://fal.media.evil.example/a.mp4", "https://169.254.169.254/x", "data:video/mp4;base64,AAAA", undefined]) {
    const { state, deps, start } = world({ ...happy(), [Q]: () => json({ video: { url } }) });
    await start();
    assertEquals(await checkJob(deps, "j1"), "failed");
    assertEquals([state.requests.length, state.uploads.length, state.bank, state.job.error_code], [3, 0, 1000, "BAD_FILE_HOST"]);
  }
  assert(isFalMediaUrl("https://fal.media/files/a.png") && isFalMediaUrl(FILE));
  for (const bad of ["https://evilfal.media/a", "https://user@fal.media/a", "https://fal.media:8443/a", "ftp://fal.media/a", ""]) assert(!isFalMediaUrl(bad), bad);
  for (const bad of ["https://evil.example/x", "http://queue.fal.run/x", "https://queue.fal.run.evil.example/x", "https://queue.fal.run@evil.example/x", 5]) assert(!isQueueUrl(bad), String(bad));
});

Deno.test("status links outside the queue host never get the key", async () => {
  const { state, start } = world({ [SUBMIT]: () => json({ request_id: "r1", status_url: "https://evil.example/status", response_url: Q }) });
  const result = await start();
  assert(!result.ok);
  assertEquals([state.requests.length, state.bank, state.refunds], [1, 1000, 1]);
});

Deno.test("a file of the wrong type or over the limit is refused and refunded", async () => {
  const cases: [Route, string][] = [
    [() => new Response("<html>not a video at all</html>", { headers: { "content-type": "video/mp4" } }), "BAD_FILE_TYPE"],
    [() => new Response(new Uint8Array([0xff, 0xd8, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0])), "BAD_FILE_TYPE"],
    [() => new Response(MP4, { headers: { "content-length": String(60 * 1024 * 1024) } }), "FILE_TOO_LARGE"],
    [() => new Response(new ReadableStream({ pull(c) { c.enqueue(new Uint8Array(8 * 1024 * 1024)); } })), "FILE_TOO_LARGE"], // no size given
  ];
  for (const [file, code] of cases) {
    const { state, deps, start } = world({ ...happy(), [FILE]: file });
    await start();
    assertEquals(await checkJob(deps, "j1"), "failed");
    assertEquals([state.job.error_code, state.bank, state.uploads.length], [code, 1000, 0]);
  }
  assertEquals(sniffMedia(new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 0, 0]))?.type, "audio/mpeg");
  assertEquals(sniffMedia(new Uint8Array([0xff, 0xfb, 0x90, 0, 0, 0, 0, 0, 0, 0, 0, 0]))?.ext, "mp3");
});

Deno.test("no credit, a refused key and no connection give clear messages and the tokens back", async () => {
  const cases: [Route, string, string][] = [
    [() => json({ detail: "User is locked. Reason: Exhausted balance. Top up your balance at fal.ai/dashboard/billing." }, 403), "AI_NO_CREDIT", "no credit"],
    [() => json({ detail: "Invalid API key" }, 401), "AI_NOT_CONFIGURED", "not set up"],
    [() => { throw new TypeError("network"); }, "AI_UNREACHABLE", "Could not reach"],
  ];
  for (const [answer, code, words] of cases) {
    const { state, start } = world({ [SUBMIT]: answer });
    const result = await start();
    assert(!result.ok);
    assertEquals([result.code, state.bank, state.refunds], [code, 1000, 1]);
    assertStringIncludes(result.message, words);
    assertStringIncludes(result.message, "Your tokens were returned");
  }
  assertEquals(falError(403, '{"detail":"permission_denied"}').code, "AI_MODEL_BLOCKED");
});

Deno.test("too few tokens never reaches Fal, and an unsaved request is refunded", async () => {
  const poor = world(happy(), { bank: 100 });
  const result = await poor.start();
  assert(!result.ok && result.status === 402);
  assertEquals([poor.state.requests.length, poor.state.bank], [0, 100]);

  const lost = world(happy(), { attachFails: true });
  assert(!(await lost.start()).ok);
  assertEquals([lost.state.bank, lost.state.refunds], [1000, 1]);
});

Deno.test("a storage problem is tried again before the refund", async () => {
  const { state, deps, start } = world(happy(), { uploadFails: true });
  await start();
  for (let i = 0; i < 4; i++) assertEquals(await checkJob(deps, "j1"), "pending");
  assertEquals(state.refunds, 0);
  assertEquals(await checkJob(deps, "j1"), "failed");
  assertEquals([state.bank, state.refunds, state.job.error_code], [1000, 1, "FILE_NOT_SAVED"]);
});

Deno.test("a short network problem while asking for the status does not end the job", async () => {
  let down = true;
  const { state, deps, start } = world({ ...happy(), [`${Q}/status`]: () => { if (down) throw new TypeError("network"); return json({ status: "COMPLETED" }); } });
  await start();
  for (let i = 0; i < 10; i++) assertEquals(await checkJob(deps, "j1"), "pending");
  down = false;
  assertEquals(await checkJob(deps, "j1"), "completed");
  assertEquals(state.refunds, 0);
});

Deno.test("the rate limit refuses when its check fails", async () => {
  const limit = (answer: Row) => checkRateLimit(() => Promise.resolve(answer), "u1", "ai-generate", 30);
  assertEquals(await limit({ data: { allowed: true }, error: null }), null);
  assertEquals((await limit({ data: { allowed: false }, error: null }))?.status, 429);
  assertEquals((await limit({ data: null, error: { message: "db down" } }))?.status, 503);
  assertEquals((await limit({ data: null, error: null }))?.status, 503);
  assertEquals((await checkRateLimit(() => Promise.reject(new Error("x")), "u1", "ai-generate", 30))?.status, 503);
});

Deno.test("requests use only inputs the models document", () => {
  const input = (extra: Partial<GenerateInput> = {}): GenerateInput =>
    ({ prompt: "p", contentType: "ai_image", platform: "general", genType: "image", userId: "u", testMode: false, promptFor: "text", ...extra });
  const build = (kind: MediaKind, extra: Partial<GenerateInput> = {}) => {
    const r = buildFalRequest(kind, input(extra), "styled");
    return r.error !== undefined ? r.error : r.request;
  };
  const png = "iVBORw0KGgoAAAA=";

  const taskType: Record<string, string> = { edit: "image_edit", "remove-background": "remove_background", upscale: "upscale" };
  for (const m of MEDIA_MODELS) {
    const extra: Partial<GenerateInput> = m.needsImage ? { contentType: taskType[m.task!], referenceImageBase64: png } : {};
    assert(typeof build(m.kind, { falModelId: m.key, ...extra }) === "object", m.key);
  }
  assertEquals(build("image", { guidanceScale: 0, imageSize: "4:5" }), {
    endpoint: "fal-ai/flux/dev", payload: { prompt: "styled", num_images: 1, output_format: "jpeg", guidance_scale: 1, image_size: { width: 896, height: 1120 } },
  });
  assertEquals(build("image", { falModelId: "nano-banana", referenceImageBase64: png, guidanceScale: 3 }), {
    endpoint: "fal-ai/nano-banana/edit", payload: { prompt: "styled", num_images: 1, output_format: "jpeg", aspect_ratio: "1:1", image_urls: [`data:image/png;base64,${png}`] },
  });
  assertEquals(build("video", { duration: "10s", aspectRatio: "9:16" }), {
    endpoint: "fal-ai/kling-video/v2.5-turbo/pro/text-to-video", payload: { prompt: "p", duration: "10", aspect_ratio: "9:16" },
  });
  assertEquals(build("video", { falModelId: "hailuo", referenceImageBase64: png, aspectRatio: "9:16" }), {
    endpoint: "fal-ai/minimax/hailuo-02/standard/image-to-video", payload: { prompt: "p", duration: "6", image_url: `data:image/png;base64,${png}` },
  });
  assertEquals(build("audio", { voice: "rachel", speed: 1.1 }), { endpoint: "fal-ai/elevenlabs/tts/multilingual-v2", payload: { text: "p", voice: "Rachel", speed: 1.1 } });

  for (const bad of [
    build("video", { duration: "30s" }), build("video", { aspectRatio: "4:5" }), build("video", { falModelId: "veo-3" }), build("video", { falModelId: "flux-dev" }),
    build("image", { falModelId: "flux-schnell", referenceImageBase64: png }), build("image", { referenceImageBase64: "PHN2Zz4=" }),
    build("audio", { voice: "domi" }), build("audio", { speed: 2 }),
  ]) assert(typeof bad === "string");
});
