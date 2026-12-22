// Image, video and audio jobs on Fal. A job is saved before the provider is called and ends
// exactly once in the database (finish_media_job or fail_media_job), so a check can stop at any
// point and the next one continues. Everything outside comes in through MediaDeps for tests.
import {
  DEFAULT_IMAGE_TASK_MODEL, DEFAULT_MEDIA_MODEL, findMediaModel, imageTaskOf, MEDIA_VOICES, type MediaKind, type MediaModel, SPEECH_SPEED,
} from "./models.ts";
import { type GenerateInput, IMAGE_CONTENT_TASK } from "./text.ts";

const FAL_QUEUE = "https://queue.fal.run";
const MAX_FILE_BYTES = 50 * 1024 * 1024; // the post-media bucket limit
const MAX_PROBLEMS = 5;

// deno-lint-ignore no-explicit-any
type Rpc = (name: string, args: Record<string, unknown>) => PromiseLike<{ data: any; error: { message: string } | null }>;

export interface MediaDeps {
  falKey: string;
  fetch: typeof fetch;
  rpc: Rpc;
  /** Saves a file in post-media and returns its public link. Throws when that fails. */
  upload: (path: string, bytes: Uint8Array, type: string) => Promise<string>;
  remove: (path: string) => Promise<void>;
  /** Called once per job that ended here. `detail` is for admins, never for the user. */
  onEnd?: (jobId: string, ok: boolean, detail: string) => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
}

export interface FalRequest { endpoint: string; payload: Record<string, unknown> }
export interface JobStart {
  userId: string; workspaceId?: string; model: MediaModel; prompt: string; platform: string;
  contentType: string; metadata: Record<string, unknown>; tokenCost: number; request: FalRequest;
}
export type StartResult =
  | { ok: true; jobId: string; tokenBank?: number }
  | { ok: false; status: number; code: string; message: string };
export type CheckResult = "pending" | "completed" | "failed";

/** A final failure: the job ends and the tokens go back. Any other error is tried again later. */
export class MediaError extends Error {
  constructor(message: string, public code: string, public status: number, public detail = message) {
    super(message);
  }
}

// ── Building the request ──────────────────────────────────────
const IMAGE_SIZES: Record<string, [number, number]> = {
  "1:1": [1024, 1024], "4:5": [896, 1120], "16:9": [1344, 768], "9:16": [768, 1344], "3:4": [864, 1152], "4:3": [1152, 864],
};

export function imageDataUri(base64: string): string | undefined {
  const type = base64.startsWith("/9j/") ? "jpeg" : base64.startsWith("iVBORw0KGgo") ? "png" : base64.startsWith("UklGR") ? "webp" : undefined;
  return type && /^[A-Za-z0-9+/]+={0,2}$/.test(base64) ? `data:image/${type};base64,${base64}` : undefined;
}

export function buildFalRequest(
  kind: MediaKind, input: GenerateInput, imagePrompt: string,
): { model: MediaModel; request: FalRequest; error?: undefined } | { error: string; code: string } {
  const bad = (error: string, code = "BAD_REQUEST") => ({ error, code });
  const task = kind === "image" ? IMAGE_CONTENT_TASK[input.contentType] ?? "generate" : undefined;
  const fallback = task ? DEFAULT_IMAGE_TASK_MODEL[task] : DEFAULT_MEDIA_MODEL[kind];
  const model = findMediaModel(kind, input.falModelId ?? fallback);
  if (!model) return bad("This model is not available. Please choose another one.", "UNKNOWN_MODEL");
  if (task && imageTaskOf(model) !== task) return bad("This model does not do that. Please choose another one.", "UNKNOWN_MODEL");

  if (model.needsImage) {
    const image = input.referenceImageBase64 ? imageDataUri(input.referenceImageBase64) : undefined;
    if (!input.referenceImageBase64) return bad("Please upload the image to work on.");
    if (!image) return bad("The image must be a JPG, PNG or WebP file.");
    if (task === "remove-background") return { model, request: { endpoint: model.endpoint, payload: { image_url: image } } };
    if (task === "upscale") return { model, request: { endpoint: model.endpoint, payload: { image_url: image, scale: 2, output_format: "jpeg" } } };
    // Edit: the user's own words, not the photo-style prompt used for new images
    const payload: Record<string, unknown> = { prompt: input.prompt, num_images: 1, output_format: "jpeg" };
    if (input.seed !== undefined) payload.seed = Math.round(input.seed);
    if (model.hasGuidance) {
      if (input.guidanceScale !== undefined) payload.guidance_scale = Math.max(1, input.guidanceScale);
      payload.image_url = image;
    } else {
      payload.image_urls = [image];
    }
    return { model, request: { endpoint: model.endpoint, payload } };
  }

  if (kind === "audio") {
    const voice = input.voice ? MEDIA_VOICES.find((v) => v.toLowerCase() === input.voice!.toLowerCase()) : "Rachel";
    if (!voice) return bad("This voice is not available. Please choose another one.");
    const speed = input.speed ?? 1;
    if (speed < SPEECH_SPEED.min || speed > SPEECH_SPEED.max) return bad(`speed must be from ${SPEECH_SPEED.min} to ${SPEECH_SPEED.max} for this model`);
    return { model, request: { endpoint: model.endpoint, payload: { text: input.prompt, voice, speed } } };
  }

  let image: string | undefined;
  if (input.referenceImageBase64) {
    if (!model.imageEndpoint) return bad("This model does not use a reference image. Please remove it or choose another model.");
    image = imageDataUri(input.referenceImageBase64);
    if (!image) return bad("The reference image must be a JPG, PNG or WebP file.");
  }
  const endpoint = image ? model.imageEndpoint! : model.endpoint;

  if (kind === "video") {
    const payload: Record<string, unknown> = { prompt: input.prompt };
    const duration = input.duration?.replace(/s$/, "") ?? model.durations![0];
    if (!model.durations!.includes(duration)) return bad(`This model makes videos of ${model.durations!.join(" or ")} seconds.`);
    payload.duration = duration;
    if (image) payload.image_url = image;
    else if (model.aspectRatios) {
      const ratio = input.aspectRatio ?? model.aspectRatios[0];
      if (!model.aspectRatios.includes(ratio)) return bad(`This model supports the shapes ${model.aspectRatios.join(", ")}.`);
      payload.aspect_ratio = ratio;
    }
    if (input.negativePrompt && model.key === "kling-25-turbo") payload.negative_prompt = input.negativePrompt;
    return { model, request: { endpoint, payload } };
  }

  const size = input.imageSize ?? "1:1";
  if (!Object.hasOwn(IMAGE_SIZES, size)) return bad("Unknown imageSize");
  const payload: Record<string, unknown> = { prompt: imagePrompt, num_images: 1, output_format: "jpeg" };
  if (input.seed !== undefined) payload.seed = Math.round(input.seed);
  if (model.hasGuidance) {
    // Flux takes guidance from 1 to 20. With a reference image it keeps that image's shape.
    if (input.guidanceScale !== undefined) payload.guidance_scale = Math.max(1, input.guidanceScale);
    if (image) payload.image_url = image;
    else payload.image_size = { width: IMAGE_SIZES[size][0], height: IMAGE_SIZES[size][1] };
  } else {
    payload.aspect_ratio = size;
    if (image) payload.image_urls = [image];
  }
  return { model, request: { endpoint, payload } };
}

// ── Talking to Fal ────────────────────────────────────────────
/** The queue URLs get our key, so they must be on the queue host. */
export function isQueueUrl(value: unknown): value is string {
  return typeof value === "string" && URL.canParse(value) && new URL(value).origin === FAL_QUEUE;
}

/** Result files: https on fal.media or a subdomain of it. */
export function isFalMediaUrl(value: unknown): value is string {
  if (typeof value !== "string" || !URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === "https:" && !url.port && !url.username && !url.password &&
    (url.hostname === "fal.media" || url.hostname.endsWith(".fal.media"));
}

export function falError(status: number, body: string): MediaError {
  const detail = `Fal ${status}: ${body.slice(0, 500)}`;
  if (status === 401) {
    return new MediaError("AI media is not set up correctly yet. Please contact support.", "AI_NOT_CONFIGURED", 503, detail);
  }
  if (status === 402 || (status === 403 && /balance|locked|credit|top.?up|billing|spending|limit/i.test(body))) {
    return new MediaError("AI media is paused because our provider account has no credit. Please contact support.", "AI_NO_CREDIT", 503, detail);
  }
  if (status === 403) return new MediaError("Our AI provider account cannot use this model. Please choose another one.", "AI_MODEL_BLOCKED", 503, detail);
  if (status === 429) return new MediaError("The AI service is busy. Please try again in a minute.", "AI_BUSY", 503, detail);
  if (/content_policy|safety|moderation/i.test(body)) {
    return new MediaError("The AI service blocked this prompt or image. Please change it and try again.", "AI_BLOCKED", 422, detail);
  }
  if (status === 400 || status === 413 || status === 422) {
    return new MediaError("The model did not accept this prompt, image or setting. Please change it and try again.", "AI_REJECTED", 422, detail);
  }
  return new MediaError("The AI service could not make this file. Please try again.", "GENERATION_FAILED", 502, detail);
}

const falHeaders = (deps: MediaDeps) => ({ Authorization: `Key ${deps.falKey}` });

async function falSubmit(deps: MediaDeps, request: FalRequest): Promise<{ id: string; statusUrl: string; responseUrl: string }> {
  let res: Response;
  try {
    res = await deps.fetch(`${FAL_QUEUE}/${request.endpoint}`, {
      method: "POST",
      headers: {
        ...falHeaders(deps),
        "Content-Type": "application/json",
        "X-Fal-Store-IO": "1", // keeps the result readable when nobody asks for it within the hour
        "X-Fal-Request-Start-Timeout": "3600", // never starts, and bills, after the job was refunded
        "X-Fal-Object-Lifecycle-Preference": JSON.stringify({ expiration_duration_seconds: 86400 }), // we keep our own copy
      },
      body: JSON.stringify(request.payload),
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
  } catch (err) {
    throw new MediaError("Could not reach the AI service. Please try again.", "AI_UNREACHABLE", 502, String(err));
  }
  const text = await res.text();
  if (!res.ok) throw falError(res.status, text);
  // deno-lint-ignore no-explicit-any
  let data: any;
  try { data = JSON.parse(text); } catch { data = null; }
  if (typeof data?.request_id !== "string" || !isQueueUrl(data.status_url) || !isQueueUrl(data.response_url)) {
    throw new MediaError("The AI service gave an answer we could not use. Please try again.", "AI_BAD_OUTPUT", 502, `Fal submit: ${text.slice(0, 500)}`);
  }
  return { id: data.request_id, statusUrl: data.status_url, responseUrl: data.response_url };
}

// ── Checking the file ─────────────────────────────────────────
/** Reads the real type from the first bytes. The type the server claims is not trusted. */
export function sniffMedia(b: Uint8Array): { kind: MediaKind; type: string; ext: string } | undefined {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b.length < 12) return undefined;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { kind: "image", type: "image/jpeg", ext: "jpg" };
  if (b[0] === 0x89 && ascii(1, 4) === "PNG") return { kind: "image", type: "image/png", ext: "png" };
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { kind: "image", type: "image/webp", ext: "webp" };
  if (ascii(4, 8) === "ftyp" && /^(isom|iso[2-9]|mp4[12]|avc1|M4V |dash|MSNV)$/.test(ascii(8, 12))) return { kind: "video", type: "video/mp4", ext: "mp4" };
  if (ascii(0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) === 0x02)) return { kind: "audio", type: "audio/mpeg", ext: "mp3" };
  return undefined;
}

async function download(deps: MediaDeps, url: string): Promise<Uint8Array> {
  const tooBig = () => new MediaError("The finished file is too large to save. Please try a shorter one.", "FILE_TOO_LARGE", 502);
  // No key is sent here, and a redirect could leave Fal's hosts
  const res = await deps.fetch(url, { redirect: "error", signal: AbortSignal.timeout(60_000) });
  if (!res.ok || !res.body) {
    await res.body?.cancel();
    throw new Error(`file download answered ${res.status}`);
  }
  if (Number(res.headers.get("content-length") ?? 0) > MAX_FILE_BYTES) {
    await res.body.cancel();
    throw tooBig();
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > MAX_FILE_BYTES) throw tooBig(); // leaving the loop cancels the download
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.length; }
  return bytes;
}

// ── Job steps ─────────────────────────────────────────────────
async function call(deps: MediaDeps, name: string, args: Record<string, unknown>) {
  const { data, error } = await deps.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data;
}

async function end(deps: MediaDeps, jobId: string, ok: boolean, detail: string) {
  try {
    await deps.onEnd?.(jobId, ok, detail);
  } catch (err) {
    console.error("[ai-generate] Media log failed:", err instanceof Error ? err.message : err);
  }
}

/** Ends the job and returns the tokens, once. False means the database could not do it yet; the cron job retries. */
async function fail(deps: MediaDeps, jobId: string, err: MediaError, cost: number): Promise<boolean> {
  try {
    const result = await call(deps, "fail_media_job", {
      p_job_id: jobId, p_code: err.code, p_message: cost > 0 ? `${err.message} Your tokens were returned.` : err.message,
    });
    if (result?.applied) await end(deps, jobId, false, err.detail);
    return true;
  } catch (dbErr) {
    console.error("[ai-generate] Could not end media job", jobId, dbErr instanceof Error ? dbErr.message : dbErr);
    return false;
  }
}

/** Takes the tokens, saves the job and hands it to Fal. */
export async function startJob(deps: MediaDeps, job: JobStart): Promise<StartResult> {
  const { data, error } = await deps.rpc("start_media_job", {
    p_user_id: job.userId, p_workspace_id: job.workspaceId ?? null, p_kind: job.model.kind, p_model_key: job.model.key, p_prompt: job.prompt,
    p_platform: job.platform, p_content_type: job.contentType, p_metadata: job.metadata, p_token_cost: job.tokenCost,
  });
  if (error || !data?.success) {
    if (!error && data?.error === "Insufficient tokens") {
      return { ok: false, status: 402, code: "INSUFFICIENT_TOKENS", message: `Insufficient tokens: this needs ${job.tokenCost}, you have ${data.token_bank}. Upgrade your plan.` };
    }
    console.error("[ai-generate] Media job start failed:", error?.message ?? data?.error);
    return { ok: false, status: 500, code: "CREDIT_CHECK_FAILED", message: "Could not check your credits. Please try again." };
  }
  const jobId: string = data.job_id;

  try {
    const sent = await falSubmit(deps, job.request);
    let saved = false;
    for (let attempt = 0; attempt < 2 && !saved; attempt++) {
      try {
        saved = await call(deps, "attach_media_job", { p_job_id: jobId, p_request_id: sent.id, p_status_url: sent.statusUrl, p_response_url: sent.responseUrl }) === true;
      } catch (err) {
        console.error("[ai-generate] Could not save the Fal request:", err instanceof Error ? err.message : err);
      }
    }
    if (!saved) throw new MediaError("Could not save your request. Please try again.", "JOB_NOT_SAVED", 500, `request ${sent.id} not attached`);
    return { ok: true, jobId, tokenBank: data.token_bank };
  } catch (err) {
    const failure = err instanceof MediaError ? err : new MediaError("The AI service could not make this file. Please try again.", "GENERATION_FAILED", 502, String(err));
    const returned = await fail(deps, jobId, failure, job.tokenCost);
    const note = job.tokenCost === 0 ? "" : returned ? " Your tokens were returned." : " Your tokens will be returned within 15 minutes.";
    return { ok: false, status: failure.status, code: failure.code, message: failure.message + note };
  }
}

// deno-lint-ignore no-explicit-any
function resultUrl(kind: MediaKind, result: any): unknown {
  if (kind !== "image") return result?.[kind]?.url;
  // A blocked image comes back as a black picture
  if (result?.has_nsfw_concepts?.[0] === true) throw new MediaError("The AI service blocked this image. Please change the prompt and try again.", "AI_BLOCKED", 422);
  // Background removal and upscaling return one `image`
  return result?.images?.[0]?.url ?? result?.image?.url;
}

/** Looks at one job once. Safe to call from several places at the same time. */
export async function checkJob(deps: MediaDeps, jobId: string): Promise<CheckResult> {
  const job = (await call(deps, "claim_media_job", { p_job_id: jobId }))?.[0];
  if (!job) {
    // Ended, being checked by someone else, or out of time
    await call(deps, "refund_expired_media_jobs", { p_job_id: jobId });
    return "pending";
  }

  let fetching = false; // true once Fal says the job is done
  try {
    const statusRes = await deps.fetch(job.status_url, { headers: falHeaders(deps), redirect: "error", signal: AbortSignal.timeout(15_000) });
    const status = await statusRes.json().catch(() => null);
    if (!statusRes.ok || status?.status !== "COMPLETED") {
      if (!statusRes.ok) console.error("[ai-generate] Fal status answered", statusRes.status, "for job", jobId);
      await call(deps, "release_media_job", { p_job_id: jobId, p_problem: false });
      return "pending";
    }
    if (status.error) throw falError(500, `${status.error_type ?? ""} ${typeof status.error === "string" ? status.error : JSON.stringify(status.error)}`);

    fetching = true;
    const res = await deps.fetch(job.response_url, { headers: falHeaders(deps), redirect: "error", signal: AbortSignal.timeout(15_000) });
    const text = await res.text();
    if (!res.ok) {
      if ([400, 413, 422, 499].includes(res.status)) throw falError(res.status, text);
      throw new Error(`result answered ${res.status}: ${text.slice(0, 300)}`);
    }
    const url = resultUrl(job.kind, JSON.parse(text));
    if (!isFalMediaUrl(url)) {
      throw new MediaError("The AI service gave a file link we do not trust. Please try again.", "BAD_FILE_HOST", 502, `unexpected file link ${String(url).slice(0, 200)}`);
    }
    const bytes = await download(deps, url);
    const file = sniffMedia(bytes);
    if (file?.kind !== job.kind) {
      throw new MediaError("The finished file had an unexpected type. Please try again.", "BAD_FILE_TYPE", 502);
    }
    // The job id is random, and a repeated check writes the same file again instead of a second one
    const path = `${job.user_id}/${jobId}.${file!.ext}`;
    const link = await deps.upload(path, bytes, file!.type);
    const done = await call(deps, "finish_media_job", { p_job_id: jobId, p_output_url: link });
    if (done?.applied) await end(deps, jobId, true, "");
    else if (done?.status === "failed") {
      await deps.remove(path);
      return "failed";
    }
    return "completed";
  } catch (err) {
    if (err instanceof MediaError) return await fail(deps, jobId, err, job.token_cost) ? "failed" : "pending";
    const message = err instanceof Error ? err.message : String(err);
    console.error("[ai-generate] Media check failed, job", jobId, message);
    const problems = await call(deps, "release_media_job", { p_job_id: jobId, p_problem: fetching });
    if (fetching && problems >= MAX_PROBLEMS) {
      const gaveUp = new MediaError("The file was made but could not be saved. Please try again.", "FILE_NOT_SAVED", 502, message);
      return await fail(deps, jobId, gaveUp, job.token_cost) ? "failed" : "pending";
    }
    return "pending";
  }
}

/** Keeps checking until the job ends or the time is up. Never throws. */
export async function waitForJob(deps: MediaDeps, jobId: string, budgetMs: number, stepMs: number): Promise<CheckResult> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let waited = 0; waited < budgetMs; waited += stepMs) {
    await sleep(stepMs);
    try {
      const state = await checkJob(deps, jobId);
      if (state !== "pending") return state;
    } catch (err) {
      console.error("[ai-generate] Media check error:", err instanceof Error ? err.message : err);
    }
  }
  return "pending";
}

/** Refuses when the limit is reached and also when the limit could not be checked. */
export async function checkRateLimit(rpc: Rpc, userId: string, name: string, max: number): Promise<{ status: number; code: string; error: string } | null> {
  // deno-lint-ignore no-explicit-any
  let data: any, problem: string | undefined;
  try {
    const res = await rpc("check_rate_limit", { p_identifier: `user:${userId}`, p_function_name: name, p_max_requests: max, p_window_seconds: 60 });
    data = res.data;
    problem = res.error?.message;
  } catch (err) {
    problem = String(err);
  }
  if (!problem && data?.allowed === true) return null;
  if (!problem && data?.allowed === false) return { status: 429, code: "RATE_LIMITED", error: "Rate limit exceeded. Please slow down." };
  console.error("[ai-generate] Rate limit check failed:", problem ?? "no answer");
  return { status: 503, code: "RATE_CHECK_FAILED", error: "The AI service is not available right now. No tokens were used. Please try again." };
}
