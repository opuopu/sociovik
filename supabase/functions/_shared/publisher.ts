// Shared publisher used by `social-publish` (Publish Now) and `scheduler` (queue).
// See docs/04-architecture/adr/ADR-001 and ADR-002.
//
// publishPost() only talks to the platform. It does not change publishing_posts
// or publishing_queue status: the caller records the result (social-publish
// directly, the scheduler through the finish_publishing_job RPC).

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { publishRefusal } from "./account_access.ts";
import { BlueskyError, publishToBluesky } from "./bluesky.ts";
import { publishToTumblr, TumblrError } from "./tumblr.ts";
import { decryptToken } from "./crypto.ts";
import { withCustomFields } from "./custom_fields.ts";
import {
  altTextFor,
  facebookPlaceId,
  instagramLocationId,
  instagramUserTags,
  LINKEDIN_DOCUMENT_MAX_BYTES,
  linkedInDocument,
  videoThumbnailFor,
} from "./post_options.ts";
import { withShortLinks } from "./short_links.ts";
import { getValidAccessToken, META_GRAPH_URL, ReconnectRequiredError } from "./tokens.ts";

// ── Status contract ──────────────────────────────────────────

/** publishing_posts.status values (check constraint in 20260601172312). */
export const POST_STATUS = {
  draft: "draft",
  scheduled: "scheduled",
  publishing: "publishing",
  published: "published",
  failed: "failed",
  cancelled: "cancelled",
} as const;
export type PostStatus = typeof POST_STATUS[keyof typeof POST_STATUS];

/** publishing_queue.status values (check constraint in 20260601172312). */
export const QUEUE_STATUS = {
  pending: "pending",
  processing: "processing",
  done: "done",
  failed: "failed",
} as const;
export type QueueStatus = typeof QUEUE_STATUS[keyof typeof QUEUE_STATUS];

/** The legacy value `queued` is still allowed by the check constraint; treat it as `scheduled`. */
export function normalizePostStatus(raw: string | null | undefined): PostStatus {
  switch (raw) {
    case "queued":
      return "scheduled";
    case "draft":
    case "scheduled":
    case "publishing":
    case "published":
    case "failed":
    case "cancelled":
      return raw;
    default:
      return "draft";
  }
}

// ── Retry / backoff ──────────────────────────────────────────

export const DEFAULT_MAX_ATTEMPTS = 3;
export const BACKOFF_MINUTES = [1, 5, 15] as const;

/** Delay before the next try after failed attempt number `attempt` (1-based). */
export function backoffDelayMs(attempt: number): number {
  const i = Math.min(Math.max(Math.floor(attempt), 1), BACKOFF_MINUTES.length) - 1;
  return BACKOFF_MINUTES[i] * 60_000;
}

export interface AttemptOutcome {
  postStatus: PostStatus;
  queueStatus: QueueStatus;
  retryAt: Date | null;
}

/**
 * Decide the post/queue state after one attempt.
 * `attempts` is the attempt count including the one just made.
 */
export function decideAfterAttempt(input: {
  ok: boolean;
  retryable?: boolean;
  attempts: number;
  maxAttempts?: number | null;
  now?: Date;
}): AttemptOutcome {
  if (input.ok) return { postStatus: "published", queueStatus: "done", retryAt: null };
  const max = input.maxAttempts && input.maxAttempts > 0 ? input.maxAttempts : DEFAULT_MAX_ATTEMPTS;
  if (!input.retryable || input.attempts >= max) {
    return { postStatus: "failed", queueStatus: "failed", retryAt: null };
  }
  const now = input.now ?? new Date();
  return {
    postStatus: "scheduled",
    queueStatus: "pending",
    retryAt: new Date(now.getTime() + backoffDelayMs(input.attempts)),
  };
}

// ── Error mapping ────────────────────────────────────────────

/** Shown when the final request was sent but its outcome is not known. */
export const MAY_BE_LIVE = "The post may already be live. Check the account before you try again.";

export class PublishError extends Error {
  /** `outcomeUnknown`: if this came from the request that makes the post public, the post may be live. */
  constructor(message: string, readonly retryable: boolean, readonly auth = false, readonly outcomeUnknown = false) {
    super(message);
    this.name = "PublishError";
  }
}

export interface ErrorClass {
  retryable: boolean;
  auth: boolean;
}

// 9007: Instagram media container is not ready yet (nothing was published)
const META_RETRYABLE_CODES = new Set([1, 2, 4, 17, 32, 341, 613, 9007]);

// deno-lint-ignore no-explicit-any
export function classifyHttpError(platform: string, status: number, body: any): ErrorClass {
  if (status === 0) return { retryable: true, auth: false }; // network error
  if (platform === "facebook" || platform === "instagram" || platform === "threads") {
    const code = Number(body?.error?.code);
    if (code === 190 || code === 102) return { retryable: false, auth: true };
    if (META_RETRYABLE_CODES.has(code) || body?.error?.is_transient === true) {
      return { retryable: true, auth: false };
    }
  }
  if (platform === "telegram") {
    const code = Number(body?.error_code ?? status);
    if (code === 401) return { retryable: false, auth: true };
    if (code === 429 || code >= 500 || body?.parameters?.retry_after) return { retryable: true, auth: false };
    return { retryable: false, auth: false };
  }
  if (platform === "youtube" && status === 403) {
    const reason = body?.error?.errors?.[0]?.reason ?? "";
    if (reason === "rateLimitExceeded" || reason === "userRateLimitExceeded") {
      return { retryable: true, auth: false };
    }
    return { retryable: false, auth: false }; // quotaExceeded, forbidden: retrying in minutes won't help
  }
  if (status === 401) return { retryable: false, auth: true };
  if (status === 408 || status === 429 || status >= 500) return { retryable: true, auth: false };
  return { retryable: false, auth: false };
}

/** Remove anything token-like from a message before it is stored or returned. */
export function redact(message: string): string {
  return message
    .replace(/\/bot[^/\s]+\//g, "/bot***/")
    .replace(/(access_token|refresh_token|client_secret|token)=([^&\s"]+)/gi, "$1=***")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/g, "Bearer ***")
    .slice(0, 1000);
}

// deno-lint-ignore no-explicit-any
function httpError(platform: string, status: number, body: any, fallback: string): PublishError {
  const msg = body?.error?.message ?? body?.description ?? body?.detail ?? body?.title ??
    body?.message ?? body?.error_description ?? fallback;
  const cls = classifyHttpError(platform, status, body);
  // Meta codes 1 and 2 are "unknown error" and "temporary issue": the outcome is not known either.
  const metaUnknown = ["facebook", "instagram", "threads"].includes(platform) && [1, 2].includes(Number(body?.error?.code));
  const unknown = status >= 500 || status === 408 || metaUnknown;
  return new PublishError(redact(`${fallback}: ${String(msg)} (HTTP ${status})`), cls.retryable, cls.auth, unknown);
}

// deno-lint-ignore no-explicit-any
async function readJson(res: Response): Promise<any> {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

// ── Constant-time compare (used by the scheduler) ────────────

export async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [da, db] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const x = new Uint8Array(da);
  const y = new Uint8Array(db);
  let diff = a.length === b.length ? 0 : 1;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

// ── Platform publishers ──────────────────────────────────────

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

export interface PublishContext {
  token: string;
  extra: Row;
  account: Row;
  post: Row;
  content: string;
  mediaUrls: string[];
  linkUrl: string;
  /** Time (ms) by which uploads and processing must be done. Set by publishToPlatform(). */
  deadline?: number;
  /** Runs right before the request that can make the post public. If it throws, nothing is sent. */
  beforeFinalCall?: () => Promise<void>;
}

export interface PlatformResult {
  id: string;
  permalink: string;
}

// ── Media helpers ────────────────────────────────────────────

/**
 * Time allowed for uploads and processing before the post itself is sent. With
 * FINAL_POST_MS on top it stays under the 150 s limit of an edge function.
 */
export const MEDIA_BUDGET_MS = 100_000;
const FINAL_POST_MS = 30_000;
const MB = 1024 * 1024;

const EXTENSION_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
};

export interface MediaItem {
  url: string;
  kind: "image" | "video" | "unknown";
  /** MIME type, or "" when it could not be found. */
  type: string;
}

function typeFromUrl(url: string): string {
  try {
    const ext = new URL(url).pathname.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
    return EXTENSION_TYPES[ext] ?? "";
  } catch {
    return "";
  }
}

function kindOf(type: string): MediaItem["kind"] {
  return type.startsWith("image/") ? "image" : type.startsWith("video/") ? "video" : "unknown";
}

/** Type and size from a HEAD request. Never throws: a failed check gives empty values. */
async function headMedia(url: string): Promise<{ type: string; size: number | null }> {
  try {
    const res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(10_000) });
    await res.body?.cancel();
    if (!res.ok) return { type: "", size: null };
    const size = Number(res.headers.get("content-length") ?? "");
    return {
      type: (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase(),
      size: size > 0 ? size : null,
    };
  } catch {
    return { type: "", size: null };
  }
}

/** Image or video, from the file type in the URL, else from the content type of a HEAD request. */
export async function detectMedia(url: string): Promise<MediaItem> {
  const type = typeFromUrl(url) || (await headMedia(url)).type;
  return { url, kind: kindOf(type), type };
}

function timeLimit(c: PublishContext): number {
  return c.deadline ?? Date.now() + MEDIA_BUDGET_MS;
}

const TOO_SLOW = "The media took too long to upload or process. Nothing was posted.";

/** fetch() for steps before the post exists. A timeout here is safe to retry. */
async function prepFetch(c: PublishContext, url: string, init: RequestInit = {}): Promise<Response> {
  const left = timeLimit(c) - Date.now();
  if (left <= 0) throw new PublishError(TOO_SLOW, true);
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(left) });
  } catch (e) {
    if (e instanceof DOMException && e.name === "TimeoutError") throw new PublishError(TOO_SLOW, true);
    throw e;
  }
}

function jsonInit(body: unknown, headers: Record<string, string> = {}): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) };
}

/**
 * Send the request that makes a media post public. When the outcome is unknown
 * (no reply, server error) the error is not retryable, because the post may be
 * live and a second try would publish it twice.
 */
async function finalPost(
  c: PublishContext,
  platform: string,
  url: string,
  init: RequestInit,
  fallback: string,
  // deno-lint-ignore no-explicit-any
): Promise<{ res: Response; data: any }> {
  if (Date.now() >= timeLimit(c)) throw new PublishError(TOO_SLOW, true);
  await c.beforeFinalCall?.();
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(Math.max(timeLimit(c) + FINAL_POST_MS - Date.now(), 1)) });
  } catch {
    throw new PublishError(`${fallback}: no reply from the network. ${MAY_BE_LIVE}`, false, false, true);
  }
  const data = await readJson(res);
  if (res.ok && !(platform === "telegram" && !data.ok)) return { res, data };
  const err = httpError(platform, res.status, data, fallback);
  if (err.retryable && err.outcomeUnknown) {
    throw new PublishError(`${err.message}. ${MAY_BE_LIVE}`, false, false, true);
  }
  throw err;
}

/** Open a media file for streaming. `size` is exact; files without a length are read into memory. */
async function openMedia(c: PublishContext, url: string): Promise<{ reader: ChunkReader; size: number }> {
  const src = await prepFetch(c, url);
  if (!src.ok || !src.body) {
    await src.body?.cancel();
    throw new PublishError(`Could not download the media file (HTTP ${src.status})`, src.status === 429 || src.status >= 500);
  }
  const reader = new ChunkReader(src.body.getReader());
  let size = Number(src.headers.get("content-length") ?? "");
  if (!(size > 0)) {
    await reader.fill(Infinity);
    size = reader.length;
  }
  if (size === 0) throw new PublishError("The media file is empty", false);
  return { reader, size };
}

/** Take exactly `n` bytes, or fail when the download stopped early. */
async function takeExact(reader: ChunkReader, n: number): Promise<Uint8Array<ArrayBuffer>> {
  await reader.fill(n);
  if (reader.length < n) throw new PublishError("The media download stopped early. Nothing was posted.", true);
  return reader.take(n);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function refuseMixed(name: string, media: MediaItem[]): void {
  if (media.length > 1 && media.some((m) => m.kind === "video")) {
    throw new PublishError(`${name} cannot combine a video with other media in one post. Use one video, or images only.`, false);
  }
}

async function postJson(url: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

/** postJson() for the request that makes a text or single-image post public. */
async function postFinalJson(
  c: PublishContext,
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  await c.beforeFinalCall?.();
  return await postJson(url, body, headers);
}

// ── X: media upload (v2), then the post ──────────────────────

const X_MEDIA_URL = "https://api.x.com/2/media/upload";
const X_CHUNK_BYTES = 4 * MB;

// deno-lint-ignore no-explicit-any
async function xMediaCall(c: PublishContext, url: string, init: RequestInit): Promise<any> {
  const headers = { ...(init.headers as Record<string, string> ?? {}), Authorization: `Bearer ${c.token}` };
  const res = await prepFetch(c, url, { ...init, headers });
  const data = await readJson(res);
  if (res.ok) return data;
  const err = httpError("twitter", res.status, data, "X media upload failed");
  if (res.status === 402 || res.status === 403) {
    throw new PublishError(
      `${err.message}. X did not allow the media upload, so nothing was posted. The X app needs an access level ` +
        "that includes media upload and the media.write permission; reconnect the account after adding it.",
      false,
    );
  }
  throw err;
}

async function uploadXImage(c: PublishContext, m: MediaItem): Promise<string> {
  const { reader, size } = await openMedia(c, m.url);
  if (size > 5 * MB) throw new PublishError("X accepts images up to 5 MB. Nothing was posted.", false);
  const form = new FormData();
  form.append("media", new Blob([await takeExact(reader, size)], { type: m.type }), "image");
  form.append("media_category", "tweet_image");
  const data = await xMediaCall(c, X_MEDIA_URL, { method: "POST", body: form });
  return String(data.data?.id ?? "");
}

async function uploadXChunked(c: PublishContext, m: MediaItem, category: "tweet_video" | "tweet_gif"): Promise<string> {
  const { reader, size } = await openMedia(c, m.url);
  if (category === "tweet_gif" && size > 15 * MB) {
    throw new PublishError("X accepts GIFs up to 15 MB. Nothing was posted.", false);
  }
  const init = await xMediaCall(c, `${X_MEDIA_URL}/initialize`, jsonInit({
    media_type: m.type,
    total_bytes: size,
    media_category: category,
  }));
  const id = String(init.data?.id ?? "");
  if (!id) return "";

  for (let offset = 0, segment = 0; offset < size; segment++) {
    const chunk = await takeExact(reader, Math.min(X_CHUNK_BYTES, size - offset));
    const form = new FormData();
    form.append("segment_index", String(segment));
    form.append("media", new Blob([chunk]), "chunk");
    await xMediaCall(c, `${X_MEDIA_URL}/${id}/append`, { method: "POST", body: form });
    offset += chunk.length;
  }

  let info = (await xMediaCall(c, `${X_MEDIA_URL}/${id}/finalize`, { method: "POST" })).data?.processing_info;
  while (info && info.state !== "succeeded") {
    if (info.state === "failed") {
      throw new PublishError(redact(`X could not process the file: ${String(info.error?.message ?? "unknown reason")}`), false);
    }
    const wait = Math.max(Number(info.check_after_secs) || 2, 1) * 1000;
    if (Date.now() + wait >= timeLimit(c)) throw new PublishError("X is still processing the file. Nothing was posted.", true);
    await sleep(wait);
    info = (await xMediaCall(c, `${X_MEDIA_URL}?command=STATUS&media_id=${id}`, {})).data?.processing_info;
  }
  return id;
}

/** Alt text is optional: when X refuses it, the post still goes out without it. */
async function setXAltText(c: PublishContext, mediaId: string, text: string): Promise<void> {
  if (!text) return;
  try {
    const res = await prepFetch(c, "https://api.x.com/2/media/metadata", jsonInit(
      { id: mediaId, metadata: { alt_text: { text } } },
      { Authorization: `Bearer ${c.token}` },
    ));
    if (!res.ok) console.warn("[publisher] X alt text refused:", res.status);
    await res.body?.cancel();
  } catch (e) {
    if (e instanceof PublishError) throw e; // out of time
    console.warn("[publisher] X alt text not sent");
  }
}

async function publishMediaToTwitter(c: PublishContext, media: MediaItem[]): Promise<PlatformResult> {
  refuseMixed("X", media);
  const isGif = (m: MediaItem) => m.type === "image/gif";
  if (media.length > 1 && media.some(isGif)) {
    throw new PublishError("X takes one GIF on its own, not together with other media", false);
  }
  if (media.length > 20) throw new PublishError("X takes up to 20 images in one post", false);

  const ids: string[] = [];
  for (const m of media) {
    const id = m.kind === "video"
      ? await uploadXChunked(c, m, "tweet_video")
      : isGif(m)
      ? await uploadXChunked(c, m, "tweet_gif")
      : await uploadXImage(c, m);
    if (!id) throw new PublishError("X did not return a media id. Nothing was posted.", true);
    if (m.kind === "image") await setXAltText(c, id, altTextFor("twitter", c.post, m.url));
    ids.push(id);
  }
  const body: Row = { media: { media_ids: ids } };
  if (c.content) body.text = c.content.slice(0, 280);
  const { data } = await finalPost(
    c,
    "twitter",
    "https://api.twitter.com/2/tweets",
    jsonInit(body, { Authorization: `Bearer ${c.token}` }),
    "X publish failed",
  );
  const id = String(data.data?.id ?? "");
  return { id, permalink: id ? `https://twitter.com/i/web/status/${id}` : "" };
}

async function publishToTwitter(c: PublishContext, media: MediaItem[]): Promise<PlatformResult> {
  if (media.length > 0) return await publishMediaToTwitter(c, media);
  const res = await postFinalJson(c, "https://api.twitter.com/2/tweets", { text: c.content.slice(0, 280) }, {
    Authorization: `Bearer ${c.token}`,
  });
  const data = await readJson(res);
  if (!res.ok) throw httpError("twitter", res.status, data, "X publish failed");
  const id = String(data.data?.id ?? "");
  return { id, permalink: id ? `https://twitter.com/i/web/status/${id}` : "" };
}

/** file_url makes Meta download the video, so it does not pass through this function. */
async function publishFacebookVideo(c: PublishContext, pageId: string, token: string, url: string): Promise<PlatformResult> {
  const host = META_GRAPH_URL.replace("//graph.", "//graph-video.");
  const { data } = await finalPost(
    c,
    "facebook",
    `${host}/${pageId}/videos`,
    jsonInit({ file_url: url, description: c.content, access_token: token }),
    "Facebook video post failed",
  );
  const id = String(data.id ?? data.video_id ?? "");
  return { id, permalink: id ? `https://www.facebook.com/${pageId}/videos/${id}` : "" };
}

/** Place tag of a Page post. Facebook takes it on feed and photo posts, not on videos. */
function fbPlace(c: PublishContext): Row {
  const place = facebookPlaceId(c.post);
  return place ? { place } : {};
}

/** Upload every photo unpublished, then attach them all to one feed post. */
async function publishFacebookPhotos(c: PublishContext, pageId: string, token: string): Promise<PlatformResult> {
  const photoIds: string[] = [];
  for (const url of c.mediaUrls) {
    const alt = altTextFor("facebook", c.post, url);
    const res = await prepFetch(c, `${META_GRAPH_URL}/${pageId}/photos`, jsonInit({
      url,
      published: false,
      ...(alt ? { alt_text_custom: alt } : {}),
      access_token: token,
    }));
    const data = await readJson(res);
    if (!res.ok) throw httpError("facebook", res.status, data, "Facebook photo upload failed");
    if (!data.id) throw new PublishError("Facebook did not return a photo id. Nothing was posted.", true);
    photoIds.push(String(data.id));
  }
  const { data } = await finalPost(
    c,
    "facebook",
    `${META_GRAPH_URL}/${pageId}/feed`,
    jsonInit({
      message: c.content,
      attached_media: photoIds.map((id) => ({ media_fbid: id })),
      ...fbPlace(c),
      access_token: token,
    }),
    "Facebook publish failed",
  );
  const id = String(data.id ?? "");
  return { id, permalink: id ? `https://www.facebook.com/${id}` : "" };
}

async function publishToFacebook(c: PublishContext, media: MediaItem[]): Promise<PlatformResult> {
  const pageId = c.account.page_id || c.account.external_id;
  const token = c.extra.page_access_token || c.token;
  if (!pageId) throw new PublishError("Facebook Page is not set on this account. Reconnect it.", false);

  refuseMixed("Facebook", media);
  if (media[0]?.kind === "video") return await publishFacebookVideo(c, pageId, token, media[0].url);
  if (media.length > 1) return await publishFacebookPhotos(c, pageId, token);

  if (c.mediaUrls.length > 0) {
    const alt = altTextFor("facebook", c.post, c.mediaUrls[0]);
    const res = await postFinalJson(c, `${META_GRAPH_URL}/${pageId}/photos`, {
      url: c.mediaUrls[0],
      message: c.content,
      ...(alt ? { alt_text_custom: alt } : {}),
      ...fbPlace(c),
      access_token: token,
    });
    const data = await readJson(res);
    if (!res.ok) throw httpError("facebook", res.status, data, "Facebook photo post failed");
    const id = String(data.post_id ?? data.id ?? "");
    return { id, permalink: `https://www.facebook.com/${id}` };
  }

  const body: Row = { message: c.content, ...fbPlace(c), access_token: token };
  if (c.linkUrl) body.link = c.linkUrl;
  const res = await postFinalJson(c, `${META_GRAPH_URL}/${pageId}/feed`, body);
  const data = await readJson(res);
  if (!res.ok) throw httpError("facebook", res.status, data, "Facebook publish failed");
  return { id: String(data.id ?? ""), permalink: `https://www.facebook.com/${data.id}` };
}

async function createInstagramContainer(c: PublishContext, igId: string, token: string, body: Row): Promise<string> {
  const res = await prepFetch(c, `${META_GRAPH_URL}/${igId}/media`, jsonInit({ ...body, access_token: token }));
  const data = await readJson(res);
  if (!res.ok) throw httpError("instagram", res.status, data, "Instagram media container failed");
  return String(data.id ?? "");
}

function igAlt(c: PublishContext, url: string): Row {
  const alt = altTextFor("instagram", c.post, url);
  return alt ? { alt_text: alt } : {};
}

/** People tagged in an image (single image or carousel image). */
function igUserTags(c: PublishContext, url: string): Row {
  const tags = instagramUserTags(c.post, url);
  return tags.length ? { user_tags: tags } : {};
}

/** Location of the post. Instagram takes it on the single image, the reel or the carousel, not on carousel items. */
function igLocation(c: PublishContext): Row {
  const id = instagramLocationId(c.post);
  return id ? { location_id: id } : {};
}

/** One video as a reel, or 2 to 10 items as a carousel. */
async function publishInstagramMedia(c: PublishContext, igId: string, token: string, media: MediaItem[]): Promise<PlatformResult> {
  const until = timeLimit(c);
  let creationId: string;
  if (media.length === 1) {
    const cover = videoThumbnailFor("instagram", c.post);
    creationId = await createInstagramContainer(c, igId, token, {
      media_type: "REELS",
      video_url: media[0].url,
      caption: c.content,
      share_to_feed: true,
      ...(cover ? { cover_url: cover } : {}),
      ...igLocation(c),
    });
    await waitForInstagramContainer(creationId, token, { what: "video", until });
  } else {
    const children: string[] = [];
    for (const m of media) {
      children.push(
        await createInstagramContainer(c, igId, token, {
          ...(m.kind === "video" ? { media_type: "VIDEO", video_url: m.url } : { image_url: m.url, ...igAlt(c, m.url), ...igUserTags(c, m.url) }),
          is_carousel_item: true,
        }),
      );
    }
    for (const [i, id] of children.entries()) {
      await waitForInstagramContainer(id, token, { what: media[i].kind === "video" ? "video" : "image", until });
    }
    creationId = await createInstagramContainer(c, igId, token, {
      media_type: "CAROUSEL",
      children: children.join(","),
      caption: c.content,
      ...igLocation(c),
    });
    await waitForInstagramContainer(creationId, token, { what: "carousel", until });
  }

  const { data } = await finalPost(
    c,
    "instagram",
    `${META_GRAPH_URL}/${igId}/media_publish`,
    jsonInit({ creation_id: creationId, access_token: token }),
    "Instagram publish failed",
  );
  const id = String(data.id ?? "");
  return { id, permalink: await instagramPermalink(id, token) };
}

async function publishToInstagram(c: PublishContext, media: MediaItem[]): Promise<PlatformResult> {
  const igId = c.account.external_id;
  const token = c.extra.page_access_token || c.token;
  if (c.mediaUrls.length === 0) throw new PublishError("Instagram needs at least one image", false);
  if (media.length > 10) throw new PublishError("Instagram takes up to 10 images or videos in one post", false);
  if (media.length > 1 || media[0].kind === "video") return await publishInstagramMedia(c, igId, token, media);

  const cRes = await postJson(`${META_GRAPH_URL}/${igId}/media`, {
    image_url: c.mediaUrls[0],
    caption: c.content,
    ...igAlt(c, c.mediaUrls[0]),
    ...igUserTags(c, c.mediaUrls[0]),
    ...igLocation(c),
    access_token: token,
  });
  const container = await readJson(cRes);
  if (!cRes.ok) throw httpError("instagram", cRes.status, container, "Instagram media container failed");

  await waitForInstagramContainer(String(container.id ?? ""), token);

  const pRes = await postFinalJson(c, `${META_GRAPH_URL}/${igId}/media_publish`, {
    creation_id: container.id,
    access_token: token,
  });
  const pub = await readJson(pRes);
  if (!pRes.ok) throw httpError("instagram", pRes.status, pub, "Instagram publish failed");
  const id = String(pub.id ?? "");
  return { id, permalink: await instagramPermalink(id, token) };
}

/**
 * Instagram downloads the media in the background; publishing before it is FINISHED fails.
 * A single image gets 12 checks. With `until`, checks go on until that time.
 */
async function waitForInstagramContainer(
  id: string,
  token: string,
  { what = "image", until }: { what?: string; until?: number } = {},
): Promise<void> {
  if (!id) throw new PublishError("Instagram did not return a media container", true);
  const pause = what === "video" ? 5_000 : 2_000;
  for (let attempt = 0; until ? attempt === 0 || Date.now() + pause < until : attempt < 12; attempt++) {
    if (attempt > 0) await sleep(pause);
    let res: Response;
    try {
      res = await fetch(`${META_GRAPH_URL}/${id}?fields=status_code,status`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      continue; // network problem: ask again
    }
    const data = await readJson(res);
    if (!res.ok) {
      const err = httpError("instagram", res.status, data, "Instagram media check failed");
      if (err.retryable) continue;
      throw err;
    }
    if (data.status_code === "FINISHED" || data.status_code === "PUBLISHED") return;
    if (data.status_code === "ERROR" || data.status_code === "EXPIRED") {
      throw new PublishError(redact(`Instagram could not process the ${what}: ${String(data.status ?? data.status_code)}`), false);
    }
  }
  throw new PublishError(`Instagram is still processing the ${what}`, true);
}

/**
 * The media id is not part of the public link, so ask Meta for it. The post is
 * already live here: a failed lookup must never fail (and so repeat) the post.
 */
async function instagramPermalink(id: string, token: string): Promise<string> {
  if (!id) return "";
  try {
    const res = await fetch(`${META_GRAPH_URL}/${id}?fields=permalink`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000),
    });
    const data = await readJson(res);
    return res.ok && typeof data.permalink === "string" ? data.permalink : "";
  } catch {
    return "";
  }
}

// ── LinkedIn: versioned Posts API (replaces the legacy ugcPosts endpoint) ──

/** LinkedIn-Version header (YYYYMM). Versions are supported for about a year. */
export const LINKEDIN_VERSION = "202611";
export const LINKEDIN_API = "https://api.linkedin.com/rest";

export function linkedInHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    "LinkedIn-Version": LINKEDIN_VERSION,
    "X-Restli-Protocol-Version": "2.0.0",
  };
}

/**
 * Escape the reserved characters of LinkedIn's "little" text format so the
 * commentary is shown as written. `#` is left alone so hashtags still work.
 */
export function escapeLittleText(text: string): string {
  return text.replace(/[\\|{}@\[\]()<>*_~]/g, (ch) => `\\${ch}`);
}

/** Videos API: start, send the parts LinkedIn asks for, finish. LinkedIn takes MP4 only. */
async function uploadLinkedInVideo(c: PublishContext, owner: string, url: string): Promise<string> {
  const { reader, size } = await openMedia(c, url);
  const init = await prepFetch(c, `${LINKEDIN_API}/videos?action=initializeUpload`, jsonInit({
    initializeUploadRequest: { owner, fileSizeBytes: size, uploadCaptions: false, uploadThumbnail: false },
  }, linkedInHeaders(c.token)));
  const initData = await readJson(init);
  if (!init.ok) throw httpError("linkedin", init.status, initData, "LinkedIn video upload could not start");
  const value: Row = initData.value ?? {};
  const video = String(value.video ?? "");
  const parts: Row[] = Array.isArray(value.uploadInstructions) ? value.uploadInstructions : [];
  if (!video || parts.length === 0) throw new PublishError("LinkedIn did not return a video upload URL", true);

  const uploadedPartIds: string[] = [];
  for (const part of parts) {
    const bytes = await takeExact(reader, Number(part.lastByte) - Number(part.firstByte) + 1);
    const put = await prepFetch(c, String(part.uploadUrl), {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream" },
      body: bytes,
    });
    if (!put.ok) throw httpError("linkedin", put.status, await readJson(put), "LinkedIn video upload failed");
    await put.body?.cancel();
    const etag = (put.headers.get("etag") ?? "").replace(/^"|"$/g, "");
    if (!etag) throw new PublishError("LinkedIn did not confirm a part of the video. Nothing was posted.", true);
    uploadedPartIds.push(etag);
  }

  const done = await prepFetch(c, `${LINKEDIN_API}/videos?action=finalizeUpload`, jsonInit({
    finalizeUploadRequest: { video, uploadToken: String(value.uploadToken ?? ""), uploadedPartIds },
  }, linkedInHeaders(c.token)));
  if (!done.ok) throw httpError("linkedin", done.status, await readJson(done), "LinkedIn video upload could not finish");
  await done.body?.cancel();
  await waitForLinkedInVideo(c, video);
  return video;
}

/**
 * Wait until the video is processed. w_member_social may be write-only, so when
 * reading the status is refused, post anyway: LinkedIn finishes processing itself.
 */
async function waitForLinkedInVideo(c: PublishContext, video: string): Promise<void> {
  const until = Math.min(timeLimit(c) - 5_000, Date.now() + 60_000);
  while (Date.now() < until) {
    const res = await prepFetch(c, `${LINKEDIN_API}/videos/${encodeURIComponent(video)}`, { headers: linkedInHeaders(c.token) });
    const data = await readJson(res);
    if (!res.ok || data.status === "AVAILABLE") return;
    if (data.status === "PROCESSING_FAILED") {
      throw new PublishError(redact(`LinkedIn could not process the video: ${String(data.processingFailureReason ?? "unknown reason")}`), false);
    }
    await sleep(3_000);
  }
}

async function uploadLinkedInImage(c: PublishContext, owner: string, url: string): Promise<string> {
  const src = await fetch(url);
  if (!src.ok) {
    await src.body?.cancel();
    throw new PublishError(`Could not download the image (HTTP ${src.status})`, src.status === 429 || src.status >= 500);
  }
  const bytes = new Uint8Array(await src.arrayBuffer());

  const init = await postJson(`${LINKEDIN_API}/images?action=initializeUpload`, {
    initializeUploadRequest: { owner },
  }, linkedInHeaders(c.token));
  const initData = await readJson(init);
  if (!init.ok) throw httpError("linkedin", init.status, initData, "LinkedIn image upload could not start");
  const uploadUrl = String(initData.value?.uploadUrl ?? "");
  const image = String(initData.value?.image ?? "");
  if (!uploadUrl || !image) throw new PublishError("LinkedIn did not return an image upload URL", true);

  const put = await fetch(uploadUrl, {
    method: "PUT",
    headers: { Authorization: `Bearer ${c.token}`, "Content-Type": "application/octet-stream" },
    body: bytes,
  });
  if (!put.ok) throw httpError("linkedin", put.status, await readJson(put), "LinkedIn image upload failed");
  await put.body?.cancel();
  return image;
}

/** Documents API: start, send the file, then wait until LinkedIn has read it. */
async function uploadLinkedInDocument(c: PublishContext, owner: string, url: string): Promise<string> {
  const { reader, size } = await openMedia(c, url);
  if (size > LINKEDIN_DOCUMENT_MAX_BYTES) {
    throw new PublishError("LinkedIn accepts documents up to 100 MB. Nothing was posted.", false);
  }
  const init = await prepFetch(c, `${LINKEDIN_API}/documents?action=initializeUpload`, jsonInit({
    initializeUploadRequest: { owner },
  }, linkedInHeaders(c.token)));
  const initData = await readJson(init);
  if (!init.ok) throw httpError("linkedin", init.status, initData, "LinkedIn document upload could not start");
  const uploadUrl = String(initData.value?.uploadUrl ?? "");
  const document = String(initData.value?.document ?? "");
  if (!uploadUrl || !document) throw new PublishError("LinkedIn did not return a document upload URL", true);

  const put = await prepFetch(c, uploadUrl, {
    method: "PUT",
    headers: { Authorization: `Bearer ${c.token}`, "Content-Type": "application/octet-stream" },
    body: await takeExact(reader, size),
  });
  if (!put.ok) throw httpError("linkedin", put.status, await readJson(put), "LinkedIn document upload failed");
  await put.body?.cancel();

  // Reading the status may be refused for some apps: then post anyway.
  const until = Math.min(timeLimit(c) - 5_000, Date.now() + 60_000);
  while (Date.now() < until) {
    const res = await prepFetch(c, `${LINKEDIN_API}/documents/${encodeURIComponent(document)}`, { headers: linkedInHeaders(c.token) });
    const data = await readJson(res);
    if (!res.ok || data.status === "AVAILABLE") break;
    if (data.status === "PROCESSING_FAILED") {
      throw new PublishError("LinkedIn could not read the document. Use a PDF of up to 300 pages. Nothing was posted.", false);
    }
    await sleep(3_000);
  }
  return document;
}

function checkLinkedInMedia(media: MediaItem[]): void {
  refuseMixed("LinkedIn", media);
  if (media[0]?.kind === "video" && media[0].type !== "video/mp4") {
    throw new PublishError("LinkedIn accepts only MP4 videos. Save the video as MP4 and try again.", false);
  }
  if (media.length > 20) throw new PublishError("LinkedIn takes up to 20 images in one post", false);
  if (media.length > 1 && media.some((m) => m.type === "image/webp")) {
    throw new PublishError("LinkedIn accepts only JPEG, PNG and GIF images in a post with several images", false);
  }
}

async function publishToLinkedIn(c: PublishContext, media: MediaItem[]): Promise<PlatformResult> {
  if (!linkedInDocument(c.post)) checkLinkedInMedia(media);
  const author = `urn:li:person:${c.account.external_id}`;
  const body: Row = {
    author,
    commentary: escapeLittleText(c.content),
    visibility: "PUBLIC",
    distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
    lifecycleState: "PUBLISHED",
    isReshareDisabledByAuthor: false,
  };

  // A document post carries only the document: images and videos are left out on LinkedIn.
  const doc = linkedInDocument(c.post);
  if (doc) {
    body.content = { media: { title: doc.title, id: await uploadLinkedInDocument(c, author, doc.url) } };
    const { res, data } = await finalPost(
      c,
      "linkedin",
      `${LINKEDIN_API}/posts`,
      jsonInit(body, linkedInHeaders(c.token)),
      "LinkedIn publish failed",
    );
    const id = String(res.headers.get("x-restli-id") ?? data.id ?? "");
    return { id, permalink: id ? `https://www.linkedin.com/feed/update/${id}` : "" };
  }

  if (media[0]?.kind === "video" || media.length > 1) {
    if (media.length === 1) {
      const title = String(c.post.title ?? "").trim();
      body.content = { media: { ...(title ? { title } : {}), id: await uploadLinkedInVideo(c, author, media[0].url) } };
    } else {
      const images: { id: string; altText?: string }[] = [];
      for (const m of media) {
        const alt = altTextFor("linkedin", c.post, m.url);
        images.push({ id: await uploadLinkedInImage(c, author, m.url), ...(alt ? { altText: alt } : {}) });
      }
      body.content = { multiImage: { images } };
    }
    const { res, data } = await finalPost(
      c,
      "linkedin",
      `${LINKEDIN_API}/posts`,
      jsonInit(body, linkedInHeaders(c.token)),
      "LinkedIn publish failed",
    );
    const id = String(res.headers.get("x-restli-id") ?? data.id ?? "");
    return { id, permalink: id ? `https://www.linkedin.com/feed/update/${id}` : "" };
  }

  if (c.mediaUrls.length > 0) {
    const alt = altTextFor("linkedin", c.post, c.mediaUrls[0]);
    body.content = { media: { id: await uploadLinkedInImage(c, author, c.mediaUrls[0]), ...(alt ? { altText: alt } : {}) } };
  } else if (c.linkUrl) {
    // The Posts API does not scrape links, so the article title is set here.
    let title = String(c.post.title ?? "").trim();
    if (!title) {
      try {
        title = new URL(c.linkUrl).hostname;
      } catch {
        title = c.linkUrl;
      }
    }
    body.content = { article: { source: c.linkUrl, title: title.slice(0, 400) } };
  }

  const res = await postFinalJson(c, `${LINKEDIN_API}/posts`, body, linkedInHeaders(c.token));
  const data = await readJson(res);
  if (!res.ok) throw httpError("linkedin", res.status, data, "LinkedIn publish failed");
  const id = String(res.headers.get("x-restli-id") ?? data.id ?? "");
  return { id, permalink: id ? `https://www.linkedin.com/feed/update/${id}` : "" };
}

async function publishThreadsVideo(c: PublishContext, userId: string, url: string): Promise<PlatformResult> {
  const base = "https://graph.threads.net/v1.0";
  const cRes = await prepFetch(c, `${base}/${userId}/threads`, jsonInit({
    text: c.content,
    access_token: c.token,
    media_type: "VIDEO",
    video_url: url,
  }));
  const container = await readJson(cRes);
  if (!cRes.ok) throw httpError("threads", cRes.status, container, "Threads container failed");
  if (!container.id) throw new PublishError("Threads did not return a media container", true);

  while (true) {
    const res = await prepFetch(
      c,
      `${base}/${container.id}?fields=status,error_message&access_token=${encodeURIComponent(c.token)}`,
    );
    const data = await readJson(res);
    if (!res.ok) {
      const err = httpError("threads", res.status, data, "Threads media check failed");
      if (!err.retryable) throw err;
    }
    if (data.status === "FINISHED") break;
    if (data.status === "ERROR" || data.status === "EXPIRED") {
      throw new PublishError(redact(`Threads could not process the video: ${String(data.error_message ?? data.status)}`), false);
    }
    if (Date.now() + 5_000 >= timeLimit(c)) throw new PublishError("Threads is still processing the video", true);
    await sleep(5_000);
  }

  const { data } = await finalPost(
    c,
    "threads",
    `${base}/${userId}/threads_publish`,
    jsonInit({ creation_id: container.id, access_token: c.token }),
    "Threads publish failed",
  );
  const id = String(data.id ?? "");
  return { id, permalink: id ? `https://www.threads.net/t/${id}` : "" };
}

async function publishToThreads(c: PublishContext, media: MediaItem[]): Promise<PlatformResult> {
  const userId = c.account.external_id;
  if (media.length > 1) {
    throw new PublishError("Posting several images or videos to Threads is not supported yet. Use one image or one video.", false);
  }
  if (media[0]?.kind === "video") return await publishThreadsVideo(c, userId, media[0].url);
  const containerBody: Row = {
    text: c.content,
    access_token: c.token,
    media_type: c.mediaUrls.length > 0 ? "IMAGE" : "TEXT",
  };
  if (c.mediaUrls.length > 0) containerBody.image_url = c.mediaUrls[0];

  const cRes = await postJson(`https://graph.threads.net/v1.0/${userId}/threads`, containerBody);
  const cData = await readJson(cRes);
  if (!cRes.ok) throw httpError("threads", cRes.status, cData, "Threads container failed");

  const pRes = await postFinalJson(c, `https://graph.threads.net/v1.0/${userId}/threads_publish`, {
    creation_id: cData.id,
    access_token: c.token,
  });
  const pData = await readJson(pRes);
  if (!pRes.ok) throw httpError("threads", pRes.status, pData, "Threads publish failed");
  return { id: String(pData.id ?? ""), permalink: `https://www.threads.net/t/${pData.id}` };
}

async function publishToPinterest(c: PublishContext, media: MediaItem[]): Promise<PlatformResult> {
  if (c.mediaUrls.length === 0) throw new PublishError("Pinterest needs an image", false);
  if (media.some((m) => m.kind === "video")) {
    throw new PublishError("Posting a video to Pinterest is not supported yet. Use one image.", false);
  }
  if (media.length > 1) {
    throw new PublishError("Posting several images to Pinterest is not supported yet. Use one image.", false);
  }
  const boardId = c.extra.default_board_id ?? "";
  if (!boardId) throw new PublishError("No Pinterest board is set on this account", false);
  const res = await postFinalJson(c, "https://api.pinterest.com/v5/pins", {
    title: c.content.slice(0, 100),
    description: c.content,
    link: c.linkUrl || undefined,
    media_source: { source_type: "image_url", url: c.mediaUrls[0] },
    alt_text: altTextFor("pinterest", c.post, c.mediaUrls[0]) || undefined,
    board_id: boardId,
  }, { Authorization: `Bearer ${c.token}` });
  const data = await readJson(res);
  if (!res.ok) throw httpError("pinterest", res.status, data, "Pinterest publish failed");
  return { id: String(data.id ?? ""), permalink: `https://www.pinterest.com/pin/${data.id}` };
}

// ── TikTok: direct post with a chunked file upload ───────────

const TIKTOK_API = "https://open.tiktokapis.com/v2/post/publish";
/** TikTok takes chunks of 5 to 64 MB; the last one also carries the rest of the file. */
const TIKTOK_CHUNK_BYTES = 10 * MB;
const TIKTOK_VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];

/** Bytes after the last full chunk are added to the last chunk. A file under two chunks is sent whole. */
export function tiktokChunks(size: number): { chunkSize: number; count: number } {
  const count = Math.floor(size / TIKTOK_CHUNK_BYTES);
  return count < 2 ? { chunkSize: size, count: 1 } : { chunkSize: TIKTOK_CHUNK_BYTES, count };
}

/** JSON call made before the video is sent. TikTok can report an error with HTTP 200. */
// deno-lint-ignore no-explicit-any
async function tiktokCall(c: PublishContext, path: string, body?: unknown): Promise<any> {
  const res = await prepFetch(c, `${TIKTOK_API}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${c.token}`, "Content-Type": "application/json; charset=UTF-8" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await readJson(res);
  const code = String(data.error?.code ?? "ok");
  if (res.ok && code === "ok") return data.data ?? {};
  let reason = [data.error?.message, code === "ok" ? "" : `[${code}]`].filter(Boolean).join(" ") || "no reason given";
  if (code === "unaudited_client_can_only_post_to_private_accounts") {
    reason += ". Until TikTok has audited the app, the TikTok account must be set to private and the video is visible only to its owner";
  }
  const status = !res.ok ? res.status : code === "rate_limit_exceeded" ? 429 : 400;
  throw httpError("tiktok", status, { error: { message: reason } }, "TikTok publish failed");
}

/**
 * TikTok checks the video after the upload and can still refuse it. Only a clear
 * FAILED is an error: the video was sent, so any other doubt must not repeat it.
 */
async function checkTikTokResult(c: PublishContext, publishId: string): Promise<void> {
  const until = Math.min(timeLimit(c), Date.now() + 20_000);
  while (Date.now() < until) {
    // deno-lint-ignore no-explicit-any
    let data: any = {};
    try {
      const res = await fetch(`${TIKTOK_API}/status/fetch/`, {
        ...jsonInit({ publish_id: publishId }, { Authorization: `Bearer ${c.token}` }),
        signal: AbortSignal.timeout(10_000),
      });
      data = await readJson(res);
    } catch {
      // network problem: ask again
    }
    if (data.data?.status === "PUBLISH_COMPLETE") return;
    if (data.data?.status === "FAILED") {
      const reason = String(data.data.fail_reason ?? "no reason given");
      throw new PublishError(redact(`TikTok did not publish the video: ${reason}`), reason === "internal");
    }
    await sleep(3_000);
  }
}

async function publishToTikTok(c: PublishContext, media: MediaItem[]): Promise<PlatformResult> {
  if (c.mediaUrls.length === 0) throw new PublishError("TikTok needs a video", false);
  if (media.length > 1) throw new PublishError("TikTok takes one video per post", false);
  if (media[0].kind === "image") throw new PublishError("TikTok needs a video, not an image", false);

  // The privacy level must be one that TikTok offers for this account. An app
  // that is not audited may only use SELF_ONLY, so that is the default.
  const creator = await tiktokCall(c, "/creator_info/query/");
  const privacy = String(c.post.metadata?.tiktok?.privacyLevel ?? "SELF_ONLY");
  const options: string[] = Array.isArray(creator.privacy_level_options) ? creator.privacy_level_options : [];
  if (!options.includes(privacy)) {
    throw new PublishError(
      `TikTok does not allow the privacy level ${privacy} for this account (allowed: ${options.join(", ") || "none"}). Nothing was posted.`,
      false,
    );
  }

  const { reader, size } = await openMedia(c, media[0].url);
  const { chunkSize, count } = tiktokChunks(size);
  const init = await tiktokCall(c, "/video/init/", {
    post_info: {
      title: c.content.slice(0, 2200),
      privacy_level: privacy,
      disable_duet: creator.duet_disabled === true,
      disable_comment: creator.comment_disabled === true,
      disable_stitch: creator.stitch_disabled === true,
      brand_content_toggle: false,
      brand_organic_toggle: false,
    },
    source_info: { source: "FILE_UPLOAD", video_size: size, chunk_size: chunkSize, total_chunk_count: count },
  });
  const publishId = String(init.publish_id ?? "");
  const uploadUrl = String(init.upload_url ?? "");
  if (!publishId || !uploadUrl) throw new PublishError("TikTok did not return an upload URL. Nothing was posted.", true);

  const type = TIKTOK_VIDEO_TYPES.includes(media[0].type) ? media[0].type : "video/mp4";
  for (let i = 0, offset = 0; i < count; i++) {
    const last = i === count - 1;
    const bytes = await takeExact(reader, last ? size - offset : chunkSize);
    const put: RequestInit = {
      method: "PUT",
      headers: { "Content-Type": type, "Content-Range": contentRange(offset, bytes.length, size) },
      body: bytes,
    };
    offset += bytes.length;
    if (last) {
      // TikTok starts posting as soon as it has the last chunk.
      const { res } = await finalPost(c, "tiktok", uploadUrl, put, "TikTok video upload failed");
      if (res.status === 206) {
        throw new PublishError(`TikTok did not confirm the whole video. ${MAY_BE_LIVE}`, false, false, true);
      }
    } else {
      const res = await prepFetch(c, uploadUrl, put);
      await res.body?.cancel();
      if (!res.ok) {
        throw new PublishError(`TikTok video upload failed (HTTP ${res.status}). Nothing was posted.`, res.status !== 400);
      }
    }
  }
  await checkTikTokResult(c, publishId);
  return { id: publishId, permalink: "" };
}

/**
 * One video, or an album of 2 to 10 photos and videos. Telegram downloads files
 * by URL up to 5 MB (photos) or 20 MB (videos); larger ones are uploaded, up to
 * 10 MB and 50 MB.
 */
async function publishTelegramMedia(c: PublishContext, chatId: string, media: MediaItem[]): Promise<PlatformResult> {
  if (media.length > 10) throw new PublishError("Telegram takes up to 10 images or videos in one post", false);
  if (media.length > 1 && media.some((m) => m.type === "image/gif")) {
    throw new PublishError("Telegram cannot put a GIF in an album. Post the GIF on its own.", false);
  }

  const heads = await Promise.all(media.map((m) => headMedia(m.url)));
  let uploadBytes = 0;
  const upload = media.map((m, i) => {
    const size = heads[i].size ?? 0;
    const video = m.kind === "video";
    const max = video ? 50 : 10;
    if (size > max * MB) {
      throw new PublishError(`Telegram accepts ${video ? "videos" : "images"} up to ${max} MB. Nothing was posted.`, false);
    }
    // Only MP4 is sent by URL: for other video types Telegram may refuse the link.
    const send = size > (video ? 20 : 5) * MB || (video && m.type !== "video/mp4");
    if (send) uploadBytes += size;
    return send;
  });
  if (uploadBytes > 50 * MB) {
    throw new PublishError("These files are too large for one Telegram album (50 MB in total). Use fewer or smaller files.", false);
  }

  const form = new FormData();
  const refs: string[] = [];
  for (const [i, m] of media.entries()) {
    if (!upload[i]) {
      refs.push(m.url);
      continue;
    }
    const { reader, size } = await openMedia(c, m.url);
    if (size > 50 * MB) throw new PublishError("Telegram accepts files up to 50 MB. Nothing was posted.", false);
    const name = `file${i}`;
    const ext = Object.keys(EXTENSION_TYPES).find((e) => EXTENSION_TYPES[e] === m.type) ?? "bin";
    form.append(name, new Blob([await takeExact(reader, size)], { type: m.type }), `${name}.${ext}`);
    refs.push(`attach://${name}`);
  }

  const caption = c.content.slice(0, 1024);
  const album = media.length > 1;
  const fields: Row = album
    ? {
      chat_id: chatId,
      media: media.map((m, i) => ({
        type: m.kind === "video" ? "video" : "photo",
        media: refs[i],
        ...(i === 0 && caption ? { caption } : {}),
      })),
    }
    : { chat_id: chatId, video: refs[0], caption, supports_streaming: true };
  let init = jsonInit(fields);
  if (upload.some(Boolean)) {
    for (const [k, v] of Object.entries(fields)) form.append(k, typeof v === "string" ? v : JSON.stringify(v));
    init = { method: "POST", body: form };
  }
  const { data } = await finalPost(
    c,
    "telegram",
    `https://api.telegram.org/bot${c.token}/${album ? "sendMediaGroup" : "sendVideo"}`,
    init,
    "Telegram publish failed",
  );
  return telegramResult(album ? data.result?.[0] : data.result, chatId);
}

function telegramResult(message: Row | undefined, chatId: unknown): PlatformResult {
  const messageId = String(message?.message_id ?? "");
  const username = message?.chat?.username ?? (String(chatId).startsWith("@") ? String(chatId).slice(1) : "");
  return { id: messageId, permalink: username && messageId ? `https://t.me/${username}/${messageId}` : "" };
}

async function publishToTelegram(c: PublishContext, media: MediaItem[]): Promise<PlatformResult> {
  const chatId = c.extra.channelId ?? c.extra.channel_id ?? c.account.page_id ?? "";
  if (!chatId) throw new PublishError("No Telegram channel is set on this account. Reconnect it with a channel.", false);
  if (media.length > 1 || media[0]?.kind === "video") return await publishTelegramMedia(c, chatId, media);

  const base = `https://api.telegram.org/bot${c.token}`;
  const res = c.mediaUrls.length > 0
    ? await postFinalJson(c, `${base}/sendPhoto`, { chat_id: chatId, photo: c.mediaUrls[0], caption: c.content.slice(0, 1024) })
    : await postFinalJson(c, `${base}/sendMessage`, { chat_id: chatId, text: c.content.slice(0, 4096) });
  const data = await readJson(res);
  if (!res.ok || !data.ok) throw httpError("telegram", res.status, data, "Telegram publish failed");

  return telegramResult(data.result, chatId);
}

// ── YouTube: resumable upload ────────────────────────────────

/** Chunk size for the resumable upload. Must be a multiple of 256 KiB. */
export const YT_CHUNK_BYTES = 8 * 1024 * 1024;

/** Parse the `Range: bytes=0-N` header of a 308 reply into the number of bytes stored. */
export function parseUploadedBytes(range: string | null): number {
  const m = range?.match(/bytes=0-(\d+)/);
  return m ? Number(m[1]) + 1 : 0;
}

/** Content-Range header for one chunk. `total` is null until the size is known. */
export function contentRange(offset: number, length: number, total: number | null): string {
  if (length === 0) return `bytes */${total ?? offset}`;
  return `bytes ${offset}-${offset + length - 1}/${total ?? "*"}`;
}

class ChunkReader {
  private parts: Uint8Array[] = [];
  private buffered = 0;
  done = false;
  constructor(private reader: ReadableStreamDefaultReader<Uint8Array>) {}

  get length() {
    return this.buffered;
  }

  async fill(target: number) {
    while (!this.done && this.buffered < target) {
      const r = await this.reader.read();
      if (r.done) this.done = true;
      else if (r.value.length) {
        this.parts.push(r.value);
        this.buffered += r.value.length;
      }
    }
  }

  take(n: number) {
    const out = new Uint8Array(Math.min(n, this.buffered));
    let filled = 0;
    while (filled < out.length) {
      const head = this.parts[0];
      const need = out.length - filled;
      if (head.length <= need) {
        out.set(head, filled);
        filled += head.length;
        this.parts.shift();
      } else {
        out.set(head.subarray(0, need), filled);
        this.parts[0] = head.subarray(need);
        filled += need;
      }
    }
    this.buffered -= out.length;
    return out;
  }

  unshift(bytes: Uint8Array) {
    if (!bytes.length) return;
    this.parts.unshift(bytes);
    this.buffered += bytes.length;
  }
}

async function publishToYouTube(c: PublishContext): Promise<PlatformResult> {
  const videoUrl = c.mediaUrls[0];
  if (!videoUrl) throw new PublishError("YouTube needs a video file", false);
  if (c.mediaUrls.length > 1) throw new PublishError("YouTube takes one video per post", false);

  const src = await fetch(videoUrl);
  if (!src.ok || !src.body) {
    throw new PublishError(`Could not download the video (HTTP ${src.status})`, src.status === 429 || src.status >= 500);
  }
  const contentType = (src.headers.get("content-type") ?? "").split(";")[0].trim() || "application/octet-stream";
  if (!contentType.startsWith("video/") && contentType !== "application/octet-stream") {
    await src.body.cancel();
    throw new PublishError(`The media file is not a video (${contentType})`, false);
  }
  const lengthHeader = Number(src.headers.get("content-length") ?? "");
  const knownTotal = Number.isFinite(lengthHeader) && lengthHeader > 0 ? lengthHeader : null;

  const privacy = ["public", "unlisted", "private"].includes(c.post.metadata?.youtube?.privacyStatus)
    ? c.post.metadata.youtube.privacyStatus
    : "public";
  const title = (c.post.title || c.content || "Untitled").slice(0, 100);
  const initHeaders: Record<string, string> = {
    Authorization: `Bearer ${c.token}`,
    "X-Upload-Content-Type": contentType,
  };
  if (knownTotal) initHeaders["X-Upload-Content-Length"] = String(knownTotal);

  const init = await postJson(
    "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
    {
      snippet: { title, description: c.content.slice(0, 5000), categoryId: "22" },
      status: { privacyStatus: privacy, selfDeclaredMadeForKids: false },
    },
    initHeaders,
  );
  if (!init.ok) {
    await src.body.cancel();
    throw httpError("youtube", init.status, await readJson(init), "YouTube upload could not start");
  }
  const sessionUrl = init.headers.get("location");
  if (!sessionUrl) {
    await src.body.cancel();
    throw new PublishError("YouTube did not return an upload session", true);
  }

  const reader = new ChunkReader(src.body.getReader());
  let offset = 0;
  let stalls = 0;
  while (true) {
    await reader.fill(YT_CHUNK_BYTES + 1); // one extra byte tells us whether this chunk is the last
    const isLast = reader.done && reader.length <= YT_CHUNK_BYTES;
    const chunk = reader.take(YT_CHUNK_BYTES);
    const total = isLast ? offset + chunk.length : knownTotal;

    // The video goes live once YouTube has the last chunk.
    if (isLast) await c.beforeFinalCall?.();
    const res = await fetch(sessionUrl, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${c.token}`,
        "Content-Type": contentType,
        "Content-Range": contentRange(offset, chunk.length, total),
      },
      body: chunk,
    });

    if (res.status === 200 || res.status === 201) {
      const data = await readJson(res);
      const id = String(data.id ?? "");
      if (!id) throw new PublishError("YouTube finished the upload without a video id", true, false, true);
      return { id, permalink: `https://www.youtube.com/watch?v=${id}` };
    }
    if (res.status === 308) {
      await res.body?.cancel();
      const stored = parseUploadedBytes(res.headers.get("range"));
      const sentEnd = offset + chunk.length;
      if (stored < sentEnd) reader.unshift(chunk.subarray(Math.max(stored - offset, 0)));
      stalls = stored > offset ? 0 : stalls + 1;
      if (stalls >= 3) throw new PublishError("YouTube upload made no progress", true);
      offset = stored;
      continue;
    }
    throw httpError("youtube", res.status, await readJson(res), "YouTube upload failed");
  }
}

/** Exported for tests; production code goes through publishPost(). */
export async function publishToPlatform(platform: string, ctx: PublishContext): Promise<PlatformResult> {
  const c: PublishContext = { ...ctx, deadline: ctx.deadline ?? Date.now() + MEDIA_BUDGET_MS };
  // YouTube checks the type of the file it downloads.
  if (platform === "youtube") return await publishToYouTube(c);

  const media = await Promise.all(c.mediaUrls.map(detectMedia));
  // One file of unknown type is sent as before and the network decides. In a group it must be known.
  if (media.length > 1 && media.some((m) => m.kind === "unknown")) {
    throw new PublishError("The type of one media file could not be found. Use JPEG, PNG, WebP, GIF, MP4 or MOV files.", false);
  }
  switch (platform) {
    case "twitter":
    case "x":
      return await publishToTwitter(c, media);
    case "facebook":
      return await publishToFacebook(c, media);
    case "instagram":
      return await publishToInstagram(c, media);
    case "linkedin":
      return await publishToLinkedIn(c, media);
    case "threads":
      return await publishToThreads(c, media);
    case "pinterest":
      return await publishToPinterest(c, media);
    case "tiktok":
      return await publishToTikTok(c, media);
    case "telegram":
      return await publishToTelegram(c, media);
    case "bluesky":
      return await publishToBluesky(c, media).catch((e) => {
        throw e instanceof BlueskyError ? new PublishError(e.message, e.retryable, e.auth, e.outcomeUnknown) : e;
      });
    case "tumblr":
      return await publishToTumblr(c, media).catch((e) => {
        throw e instanceof TumblrError ? new PublishError(e.message, e.retryable, e.auth, e.outcomeUnknown) : e;
      });
    default:
      throw new PublishError(`Publishing to ${platform} is not supported`, false);
  }
}

// ── Entry point ──────────────────────────────────────────────

export interface PublishResult {
  ok: boolean;
  externalId?: string;
  permalink?: string;
  error?: string;
  retryable?: boolean;
  /** True when the account must be reconnected (connection_status is now 'expired'). */
  reconnectRequired?: boolean;
  /** True when the final request was sent and nobody knows if the post is live. See blockUnsafeRetry(). */
  outcomeUnknown?: boolean;
}

/** A post that may be live must not be sent again automatically: make the failure final and say why. */
export function blockUnsafeRetry(r: PublishResult): PublishResult {
  if (r.ok || !r.outcomeUnknown) return r;
  const error = r.error?.includes(MAY_BE_LIVE) ? r.error : `${r.error ?? "Publish failed"}. ${MAY_BE_LIVE}`;
  return { ...r, error, retryable: false };
}

export interface PublishOptions {
  /** Time (ms) by which uploads and processing must be done. */
  deadline?: number;
  /** Must save that the final request is about to start. If it throws, nothing is sent. */
  beforeFinalCall?: () => Promise<void>;
}

function fail(error: string, retryable: boolean, reconnectRequired = false): PublishResult {
  return { ok: false, error: redact(error), retryable, ...(reconnectRequired ? { reconnectRequired } : {}) };
}

async function resolveExtra(account: Row, extra: Row | undefined): Promise<Row> {
  const plain: Row = account.extra_data && typeof account.extra_data === "object" ? account.extra_data : {};
  if (extra) return { ...plain, ...extra };
  const enc = account.extra_data_encrypted;
  if (typeof enc === "string" && enc.startsWith("v1:")) {
    try {
      return { ...plain, ...JSON.parse(await decryptToken(enc)) };
    } catch {
      // fall through to the plain extra_data
    }
  }
  return plain;
}

/**
 * Publish one publishing_posts row to its platform with the stored account token.
 * Never throws. Does not write post or queue status.
 */
export async function publishPost(admin: SupabaseClient, postId: string, opts: PublishOptions = {}): Promise<PublishResult> {
  let accountId: string | null = null;
  let finalStarted = false;
  try {
    const { data: loaded, error: postErr } = await admin
      .from("publishing_posts").select("*").eq("id", postId).maybeSingle();
    if (postErr) return fail("Could not load the post", true);
    if (!loaded) return fail("Post not found", false);
    let post = loaded;
    if (!post.social_account_id) return fail("The post has no target account", false);

    const { data: account, error: accErr } = await admin
      .from("social_accounts").select("*").eq("id", post.social_account_id).maybeSingle();
    if (accErr) return fail("Could not load the account", true);
    if (!account) return fail("Connected account not found", false);
    // The final gate (ADR-007), before the token check: a token refresh is a network request too.
    const refusal = await publishRefusal(admin, postId);
    if (refusal) return fail(refusal.error, refusal.retryable);
    if (account.is_active === false) return fail("The account is disconnected", false, true);
    if (account.platform !== post.platform) return fail("The post platform does not match the account", false);
    accountId = account.id;

    // {{key}} placeholders get the value of this account (ADR-016). Unreadable fields: retry, never send {{key}}.
    try {
      post = await withCustomFields(admin, loaded, account.id);
    } catch {
      return fail("Could not read the custom fields. Will retry", true);
    }
    // Links become short links when the workspace has that on (ADR-028). Never fails the post.
    post = await withShortLinks(admin, post, String(account.platform));

    let auth: { token: string; extra?: Record<string, unknown> };
    try {
      auth = await getValidAccessToken(admin, account as Parameters<typeof getValidAccessToken>[1]);
    } catch (e) {
      if (e instanceof ReconnectRequiredError) return fail("The account needs to be reconnected", false, true);
      throw e;
    }
    if (!auth?.token) return fail("The account needs to be reconnected", false, true);

    const ctx: PublishContext = {
      token: auth.token,
      extra: await resolveExtra(account, auth.extra as Row | undefined),
      account,
      post,
      content: String(post.content ?? ""),
      mediaUrls: Array.isArray(post.media_urls) ? post.media_urls.filter(Boolean) : [],
      linkUrl: String(post.link_url ?? ""),
      deadline: opts.deadline,
      beforeFinalCall: async () => {
        if (finalStarted) return;
        // Uploads can take minutes: rights or approval may have been withdrawn meanwhile.
        const refused = await publishRefusal(admin, postId);
        if (refused) throw new PublishError(refused.error, refused.retryable);
        try {
          await opts.beforeFinalCall?.();
        } catch {
          throw new PublishError("Could not save the publishing progress. Nothing was posted.", true);
        }
        finalStarted = true;
      },
    };
    const r = await publishToPlatform(String(post.platform), ctx);
    return { ok: true, externalId: r.id, permalink: r.permalink };
  } catch (e) {
    if (e instanceof PublishError) {
      if (e.auth && accountId) {
        await admin.from("social_accounts").update({ connection_status: "expired" }).eq("id", accountId);
        return fail(e.message, false, true);
      }
      return { ...fail(e.message, e.retryable), ...(finalStarted && e.outcomeUnknown ? { outcomeUnknown: true } : {}) };
    }
    // Network errors and anything unexpected: retry later.
    return { ...fail(e instanceof Error ? e.message : String(e), true), ...(finalStarted ? { outcomeUnknown: true } : {}) };
  }
}
