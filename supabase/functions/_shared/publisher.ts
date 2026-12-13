// Shared publisher used by `social-publish` (Publish Now) and `scheduler` (queue).
// See docs/04-architecture/adr/ADR-001 and ADR-002.
//
// publishPost() only talks to the platform. It does not change publishing_posts
// or publishing_queue status: the caller records the result (social-publish
// directly, the scheduler through the finish_publishing_job RPC).

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { decryptToken } from "./crypto.ts";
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

export class PublishError extends Error {
  constructor(message: string, readonly retryable: boolean, readonly auth = false) {
    super(message);
    this.name = "PublishError";
  }
}

export interface ErrorClass {
  retryable: boolean;
  auth: boolean;
}

const META_RETRYABLE_CODES = new Set([1, 2, 4, 17, 32, 341, 613]);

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
  return new PublishError(redact(`${fallback}: ${String(msg)} (HTTP ${status})`), cls.retryable, cls.auth);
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
}

export interface PlatformResult {
  id: string;
  permalink: string;
}

async function postJson(url: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

async function publishToTwitter(c: PublishContext): Promise<PlatformResult> {
  const res = await postJson("https://api.twitter.com/2/tweets", { text: c.content.slice(0, 280) }, {
    Authorization: `Bearer ${c.token}`,
  });
  const data = await readJson(res);
  if (!res.ok) throw httpError("twitter", res.status, data, "X publish failed");
  const id = String(data.data?.id ?? "");
  return { id, permalink: id ? `https://twitter.com/i/web/status/${id}` : "" };
}

async function publishToFacebook(c: PublishContext): Promise<PlatformResult> {
  const pageId = c.account.page_id || c.account.external_id;
  const token = c.extra.page_access_token || c.token;
  if (!pageId) throw new PublishError("Facebook Page is not set on this account. Reconnect it.", false);

  if (c.mediaUrls.length > 0) {
    const res = await postJson(`${META_GRAPH_URL}/${pageId}/photos`, {
      url: c.mediaUrls[0],
      message: c.content,
      access_token: token,
    });
    const data = await readJson(res);
    if (!res.ok) throw httpError("facebook", res.status, data, "Facebook photo post failed");
    const id = String(data.post_id ?? data.id ?? "");
    return { id, permalink: `https://www.facebook.com/${id}` };
  }

  const body: Row = { message: c.content, access_token: token };
  if (c.linkUrl) body.link = c.linkUrl;
  const res = await postJson(`${META_GRAPH_URL}/${pageId}/feed`, body);
  const data = await readJson(res);
  if (!res.ok) throw httpError("facebook", res.status, data, "Facebook publish failed");
  return { id: String(data.id ?? ""), permalink: `https://www.facebook.com/${data.id}` };
}

async function publishToInstagram(c: PublishContext): Promise<PlatformResult> {
  const igId = c.account.external_id;
  const token = c.extra.page_access_token || c.token;
  if (c.mediaUrls.length === 0) throw new PublishError("Instagram needs at least one image", false);

  const cRes = await postJson(`${META_GRAPH_URL}/${igId}/media`, {
    image_url: c.mediaUrls[0],
    caption: c.content,
    access_token: token,
  });
  const container = await readJson(cRes);
  if (!cRes.ok) throw httpError("instagram", cRes.status, container, "Instagram media container failed");

  const pRes = await postJson(`${META_GRAPH_URL}/${igId}/media_publish`, {
    creation_id: container.id,
    access_token: token,
  });
  const pub = await readJson(pRes);
  if (!pRes.ok) throw httpError("instagram", pRes.status, pub, "Instagram publish failed");
  return { id: String(pub.id ?? ""), permalink: `https://www.instagram.com/p/${pub.id}` };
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

async function uploadLinkedInImage(c: PublishContext, owner: string): Promise<string> {
  const src = await fetch(c.mediaUrls[0]);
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

async function publishToLinkedIn(c: PublishContext): Promise<PlatformResult> {
  const author = `urn:li:person:${c.account.external_id}`;
  const body: Row = {
    author,
    commentary: escapeLittleText(c.content),
    visibility: "PUBLIC",
    distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
    lifecycleState: "PUBLISHED",
    isReshareDisabledByAuthor: false,
  };

  if (c.mediaUrls.length > 0) {
    body.content = { media: { id: await uploadLinkedInImage(c, author) } };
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

  const res = await postJson(`${LINKEDIN_API}/posts`, body, linkedInHeaders(c.token));
  const data = await readJson(res);
  if (!res.ok) throw httpError("linkedin", res.status, data, "LinkedIn publish failed");
  const id = String(res.headers.get("x-restli-id") ?? data.id ?? "");
  return { id, permalink: id ? `https://www.linkedin.com/feed/update/${id}` : "" };
}

async function publishToThreads(c: PublishContext): Promise<PlatformResult> {
  const userId = c.account.external_id;
  const containerBody: Row = {
    text: c.content,
    access_token: c.token,
    media_type: c.mediaUrls.length > 0 ? "IMAGE" : "TEXT",
  };
  if (c.mediaUrls.length > 0) containerBody.image_url = c.mediaUrls[0];

  const cRes = await postJson(`https://graph.threads.net/v1.0/${userId}/threads`, containerBody);
  const cData = await readJson(cRes);
  if (!cRes.ok) throw httpError("threads", cRes.status, cData, "Threads container failed");

  const pRes = await postJson(`https://graph.threads.net/v1.0/${userId}/threads_publish`, {
    creation_id: cData.id,
    access_token: c.token,
  });
  const pData = await readJson(pRes);
  if (!pRes.ok) throw httpError("threads", pRes.status, pData, "Threads publish failed");
  return { id: String(pData.id ?? ""), permalink: `https://www.threads.net/t/${pData.id}` };
}

async function publishToPinterest(c: PublishContext): Promise<PlatformResult> {
  if (c.mediaUrls.length === 0) throw new PublishError("Pinterest needs an image", false);
  const boardId = c.extra.default_board_id ?? "";
  if (!boardId) throw new PublishError("No Pinterest board is set on this account", false);
  const res = await postJson("https://api.pinterest.com/v5/pins", {
    title: c.content.slice(0, 100),
    description: c.content,
    link: c.linkUrl || undefined,
    media_source: { source_type: "image_url", url: c.mediaUrls[0] },
    board_id: boardId,
  }, { Authorization: `Bearer ${c.token}` });
  const data = await readJson(res);
  if (!res.ok) throw httpError("pinterest", res.status, data, "Pinterest publish failed");
  return { id: String(data.id ?? ""), permalink: `https://www.pinterest.com/pin/${data.id}` };
}

async function publishToTikTok(c: PublishContext): Promise<PlatformResult> {
  if (c.mediaUrls.length === 0) throw new PublishError("TikTok needs a video", false);
  const res = await postJson("https://open.tiktokapis.com/v2/post/publish/video/init/", {
    post_info: {
      title: c.content.slice(0, 150),
      privacy_level: "SELF_ONLY", // PUBLIC_TO_EVERYONE needs an audited app (review B22)
      disable_duet: false,
      disable_comment: false,
      disable_stitch: false,
    },
    source_info: { source: "PULL_FROM_URL", video_url: c.mediaUrls[0] },
  }, { Authorization: `Bearer ${c.token}` });
  const data = await readJson(res);
  if (!res.ok || (data.error?.code && data.error.code !== "ok")) {
    throw httpError("tiktok", res.ok ? 400 : res.status, data, "TikTok publish failed");
  }
  return { id: String(data.data?.publish_id ?? ""), permalink: "" };
}

async function publishToTelegram(c: PublishContext): Promise<PlatformResult> {
  const chatId = c.extra.channelId ?? c.extra.channel_id ?? c.account.page_id ?? "";
  if (!chatId) throw new PublishError("No Telegram channel is set on this account. Reconnect it with a channel.", false);

  const base = `https://api.telegram.org/bot${c.token}`;
  const res = c.mediaUrls.length > 0
    ? await postJson(`${base}/sendPhoto`, { chat_id: chatId, photo: c.mediaUrls[0], caption: c.content.slice(0, 1024) })
    : await postJson(`${base}/sendMessage`, { chat_id: chatId, text: c.content.slice(0, 4096) });
  const data = await readJson(res);
  if (!res.ok || !data.ok) throw httpError("telegram", res.status, data, "Telegram publish failed");

  const messageId = String(data.result?.message_id ?? "");
  const username = data.result?.chat?.username ?? (String(chatId).startsWith("@") ? String(chatId).slice(1) : "");
  return { id: messageId, permalink: username && messageId ? `https://t.me/${username}/${messageId}` : "" };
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
      if (!id) throw new PublishError("YouTube finished the upload without a video id", true);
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
export function publishToPlatform(platform: string, c: PublishContext): Promise<PlatformResult> {
  switch (platform) {
    case "twitter":
    case "x":
      return publishToTwitter(c);
    case "facebook":
      return publishToFacebook(c);
    case "instagram":
      return publishToInstagram(c);
    case "linkedin":
      return publishToLinkedIn(c);
    case "youtube":
      return publishToYouTube(c);
    case "threads":
      return publishToThreads(c);
    case "pinterest":
      return publishToPinterest(c);
    case "tiktok":
      return publishToTikTok(c);
    case "telegram":
      return publishToTelegram(c);
    default:
      return Promise.reject(new PublishError(`Publishing to ${platform} is not supported`, false));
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
export async function publishPost(admin: SupabaseClient, postId: string): Promise<PublishResult> {
  let accountId: string | null = null;
  try {
    const { data: post, error: postErr } = await admin
      .from("publishing_posts").select("*").eq("id", postId).maybeSingle();
    if (postErr) return fail("Could not load the post", true);
    if (!post) return fail("Post not found", false);
    if (!post.social_account_id) return fail("The post has no target account", false);

    const { data: account, error: accErr } = await admin
      .from("social_accounts").select("*").eq("id", post.social_account_id).maybeSingle();
    if (accErr) return fail("Could not load the account", true);
    if (!account || account.user_id !== post.user_id) return fail("Connected account not found", false);
    if (account.is_active === false) return fail("The account is disconnected", false, true);
    if (account.platform !== post.platform) return fail("The post platform does not match the account", false);
    accountId = account.id;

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
    };
    const r = await publishToPlatform(String(post.platform), ctx);
    return { ok: true, externalId: r.id, permalink: r.permalink };
  } catch (e) {
    if (e instanceof PublishError) {
      if (e.auth && accountId) {
        await admin.from("social_accounts").update({ connection_status: "expired" }).eq("id", accountId);
        return fail(e.message, false, true);
      }
      return fail(e.message, e.retryable);
    }
    // Network errors and anything unexpected: retry later.
    return fail(e instanceof Error ? e.message : String(e), true);
  }
}
