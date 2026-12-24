// Tumblr. Connect with OAuth 2.0 (scopes basic, write, offline_access), refresh the token,
// and publish a post in the Neue Post Format (NPF): text, up to 10 images, one video and a
// link block. Media files are sent with the post as multipart/form-data. Tokens are stored
// like every other token (ADR-002).
import { safeFetch } from "./bluesky.ts";
import type { MediaItem, PlatformResult, PublishContext } from "./publisher.ts";
import { FeedError, type Resolver } from "./rss.ts";

export const TUMBLR_API = "https://api.tumblr.com/v2";
export const TUMBLR_AUTH_URL = "https://www.tumblr.com/oauth2/authorize";
export const TUMBLR_TOKEN_URL = `${TUMBLR_API}/oauth2/token`;
/** offline_access gives the refresh token: the access token itself lasts under an hour. */
export const TUMBLR_SCOPE = "basic write offline_access";
/** One NPF text block takes 4096 characters; the whole caption is held to that. */
export const TUMBLR_MAX_CHARS = 4096;
export const TUMBLR_MAX_IMAGES = 10;
export const TUMBLR_MAX_VIDEOS = 1;
export const TUMBLR_MAX_TAGS = 30;
export const TUMBLR_MAX_ALT = 4096;
/** Tumblr takes larger files; an edge function has little memory, so files are capped lower. */
export const TUMBLR_MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const TUMBLR_MAX_VIDEO_BYTES = 50 * 1024 * 1024;
export const TUMBLR_MAX_TOTAL_BYTES = 64 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 10_000;
const FINAL_POST_MS = 30_000;
const MAY_BE_LIVE = "The post may already be live. Check the account before you try again.";

/** Same fields as PublishError, so the publisher can turn it into one. */
export class TumblrError extends Error {
  constructor(message: string, readonly retryable = false, readonly auth = false, readonly outcomeUnknown = false) {
    super(message);
    this.name = "TumblrError";
  }
}

export interface TumblrOptions {
  fetcher?: typeof fetch;
  resolve?: Resolver;
}

const env = (k: string) => (Deno.env.get(k) ?? "").trim();

/** True when both secrets of the Tumblr app are set. */
export function tumblrConfigured(): boolean {
  return Boolean(env("TUMBLR_CLIENT_ID") && env("TUMBLR_CLIENT_SECRET"));
}

// deno-lint-ignore no-explicit-any
function parse(text: string): any {
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}

// ── Errors ───────────────────────────────────────────────────────────

/** Turns a Tumblr answer ({ meta, errors: [{ title, detail }] }) into an error with the right flags. */
// deno-lint-ignore no-explicit-any
export function tumblrError(status: number, body: any, fallback: string): TumblrError {
  const first = Array.isArray(body?.errors) ? body.errors[0] : null;
  const detail = [first?.detail, first?.title, body?.error_description, body?.meta?.msg]
    .find((v) => typeof v === "string" && v.trim());
  const text = `${fallback}${detail ? `: ${String(detail).slice(0, 300)}` : ""} (HTTP ${status})`;
  if (status === 401) return new TumblrError(text, false, true);
  if (status === 408 || status === 429 || status >= 500) return new TumblrError(text, true);
  if (status === 403) return new TumblrError(`${text}. Check that this login may post to the blog.`, false);
  if (status === 404) return new TumblrError(`${text}. The blog was not found: connect the account again.`, false);
  return new TumblrError(text, false);
}

// ── Tokens ───────────────────────────────────────────────────────────

export interface TumblrTokens {
  accessToken: string;
  /** Tumblr sends a new refresh token with every refresh: it replaces the old one. */
  refreshToken?: string;
  expiresIn?: number;
}

/** New tokens from the refresh token. Null when Tumblr refuses, or when the app is not set up. */
export async function refreshTumblrToken(refreshToken: string, opts: TumblrOptions = {}): Promise<TumblrTokens | null> {
  if (!refreshToken || !tumblrConfigured()) return null;
  const res = await (opts.fetcher ?? fetch)(TUMBLR_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: env("TUMBLR_CLIENT_ID"),
      client_secret: env("TUMBLR_CLIENT_SECRET"),
    }).toString(),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  const d = parse(await res.text().catch(() => ""));
  if (typeof d?.access_token !== "string" || !d.access_token) return null;
  const expiresIn = Number(d.expires_in);
  return {
    accessToken: d.access_token,
    refreshToken: typeof d.refresh_token === "string" && d.refresh_token ? d.refresh_token : undefined,
    expiresIn: Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : undefined,
  };
}

// ── Blogs ────────────────────────────────────────────────────────────

export interface TumblrBlog {
  uuid: string;
  name: string;
  title: string;
  url: string;
  avatar: string;
  followers: number;
  primary: boolean;
}

/** The blogs of the signed-in person (GET /user/info). */
export async function listTumblrBlogs(accessToken: string, opts: TumblrOptions = {}): Promise<TumblrBlog[]> {
  let res: Response;
  try {
    res = await (opts.fetcher ?? fetch)(`${TUMBLR_API}/user/info`, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    throw new TumblrError("Tumblr could not be reached. Try again.", true);
  }
  const body = parse(await res.text().catch(() => ""));
  if (!res.ok) throw tumblrError(res.status, body, "Tumblr did not return the blogs");
  // deno-lint-ignore no-explicit-any
  const blogs: any[] = Array.isArray(body?.response?.user?.blogs) ? body.response.user.blogs : [];
  return blogs
    .filter((b) => typeof b?.name === "string" && b.name)
    .map((b) => ({
      uuid: typeof b.uuid === "string" && b.uuid ? b.uuid : b.name,
      name: b.name,
      title: typeof b.title === "string" && b.title.trim() ? b.title.trim() : b.name,
      url: typeof b.url === "string" ? b.url : `https://www.tumblr.com/${b.name}`,
      avatar: Array.isArray(b.avatar) && typeof b.avatar[0]?.url === "string" ? b.avatar[0].url : "",
      followers: Number.isFinite(Number(b.followers)) ? Number(b.followers) : 0,
      primary: b.primary === true,
    }));
}

/** The blog to connect: the one being reconnected, else the primary blog, else the first. */
export function pickTumblrBlog(blogs: TumblrBlog[], wantedUuid?: string | null): TumblrBlog | null {
  return blogs.find((b) => b.uuid === wantedUuid) ?? blogs.find((b) => b.primary) ?? blogs[0] ?? null;
}

// ── NPF ──────────────────────────────────────────────────────────────

export type NpfBlock = Record<string, unknown>;

export interface NpfMedia {
  kind: "image" | "video";
  /** Name of the multipart field that carries the file. */
  identifier: string;
  /** MIME type of the file. */
  type: string;
  alt?: string;
}

/** Hashtags of the caption as Tumblr tags, in order, without doubles. */
export function tumblrTags(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?:^|[^\p{L}\p{N}_&])#([\p{L}\p{N}_]{1,139})/gu)) {
    if (/^\d+$/.test(m[1])) continue;
    if (!out.some((t) => t.toLowerCase() === m[1].toLowerCase())) out.push(m[1]);
    if (out.length >= TUMBLR_MAX_TAGS) break;
  }
  return out;
}

function httpUrl(raw: string): string {
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : "";
  } catch {
    return "";
  }
}

/** Blocks of one post: media first, then one text block per paragraph, then the link. */
export function buildNpfBlocks(input: { text: string; media?: NpfMedia[]; linkUrl?: string }): NpfBlock[] {
  const blocks: NpfBlock[] = [];
  for (const m of input.media ?? []) {
    blocks.push({
      type: m.kind,
      media: m.kind === "image" ? [{ type: m.type, identifier: m.identifier }] : { type: m.type, identifier: m.identifier },
      ...(m.kind === "image" && m.alt ? { alt_text: m.alt.slice(0, TUMBLR_MAX_ALT) } : {}),
    });
  }
  for (const line of input.text.split(/\r?\n/)) {
    const paragraph = line.trim();
    if (paragraph) blocks.push({ type: "text", text: paragraph });
  }
  const link = httpUrl(input.linkUrl ?? "");
  if (link) blocks.push({ type: "link", url: link });
  return blocks;
}

/** The JSON body of POST /blog/{blog}/posts. */
export function buildNpfPost(input: { text: string; media?: NpfMedia[]; linkUrl?: string }): Record<string, unknown> {
  const tags = tumblrTags(input.text);
  return { content: buildNpfBlocks(input), state: "published", ...(tags.length ? { tags: tags.join(",") } : {}) };
}

export function tumblrPermalink(blog: string, id: string): string {
  return blog && id ? `https://www.tumblr.com/${encodeURIComponent(blog)}/${encodeURIComponent(id)}` : "";
}

/** Post ids are longer than a JavaScript number holds, so the id is read from the text of the answer. */
export function postIdFrom(raw: string): string {
  const inResponse = raw.slice(Math.max(raw.indexOf('"response"'), 0));
  return inResponse.match(/"id_string"\s*:\s*"(\d+)"/)?.[1] ?? inResponse.match(/"id"\s*:\s*"?(\d+)"?/)?.[1] ?? "";
}

// ── Publish ──────────────────────────────────────────────────────────

function timeLeft(c: PublishContext): number {
  const left = (c.deadline ?? Date.now() + 100_000) - Date.now();
  if (left <= 0) throw new TumblrError("The media took too long to download. Nothing was posted.", true);
  return left;
}

// deno-lint-ignore no-explicit-any
function altFor(post: Record<string, any>, url: string): string {
  const urls: unknown[] = Array.isArray(post.media_urls) ? post.media_urls : [];
  const texts: unknown[] = Array.isArray(post.media_alt_texts) ? post.media_alt_texts : [];
  const i = urls.indexOf(url);
  return i >= 0 && typeof texts[i] === "string" ? (texts[i] as string).trim().slice(0, TUMBLR_MAX_ALT) : "";
}

async function download(url: string, maxBytes: number, label: string, timeoutMs: number, opts: TumblrOptions) {
  try {
    return await safeFetch(url, { ...opts, maxBytes, timeoutMs });
  } catch (e) {
    if (e instanceof FeedError && e.kind === "size") throw new TumblrError(`${label} is too large for Tumblr.`);
    if (e instanceof FeedError && (e.kind === "blocked" || e.kind === "address")) throw new TumblrError(`${label} cannot be read from this address.`);
    throw new TumblrError(`${label} could not be downloaded. Try again.`, true);
  }
}

/** Publishes one post. Throws TumblrError; the publisher turns it into a PublishError. */
export async function publishToTumblr(c: PublishContext, media: MediaItem[], opts: TumblrOptions = {}): Promise<PlatformResult> {
  const fetcher = opts.fetcher ?? fetch;
  const blogName = String(c.extra?.blog ?? "");
  const blogId = String(c.extra?.blog_uuid ?? c.account?.external_id ?? blogName);
  if (!blogId) throw new TumblrError("The Tumblr account needs to be reconnected", false, true);

  const text = c.content ?? "";
  if (text.length > TUMBLR_MAX_CHARS) {
    throw new TumblrError(`Tumblr posts can have at most ${TUMBLR_MAX_CHARS} characters. This one has ${text.length}.`);
  }
  const videos = media.filter((m) => m.kind === "video");
  if (videos.length > TUMBLR_MAX_VIDEOS) throw new TumblrError("Tumblr takes one video per post.");
  if (media.length - videos.length > TUMBLR_MAX_IMAGES) throw new TumblrError(`Tumblr takes at most ${TUMBLR_MAX_IMAGES} images per post.`);
  const linkUrl = httpUrl(c.linkUrl ?? "");
  if (!text.trim() && !media.length && !linkUrl) throw new TumblrError("The post is empty.");

  const files: { part: NpfMedia; bytes: Uint8Array<ArrayBuffer> }[] = [];
  let total = 0;
  for (const [i, m] of media.entries()) {
    const label = m.kind === "video" ? "The video" : media.length > 1 ? `File ${i + 1}` : "The image";
    const cap = m.kind === "image" ? TUMBLR_MAX_IMAGE_BYTES : TUMBLR_MAX_VIDEO_BYTES;
    const file = await download(m.url, Math.min(cap, TUMBLR_MAX_TOTAL_BYTES - total), label, Math.min(timeLeft(c), 60_000), opts);
    const type = /^(image|video)\//.test(file.type) ? file.type : m.type;
    const kind = type.startsWith("image/") ? "image" : type.startsWith("video/") ? "video" : null;
    if (!kind) throw new TumblrError(`${label} is not a picture or video Tumblr can show.`);
    if (kind === "image" && file.bytes.byteLength > TUMBLR_MAX_IMAGE_BYTES) throw new TumblrError(`${label} is too large for Tumblr.`);
    if (kind === "video" && files.some((f) => f.part.kind === "video")) throw new TumblrError("Tumblr takes one video per post.");
    total += file.bytes.byteLength;
    files.push({ part: { kind, identifier: `media-${i}`, type, alt: altFor(c.post ?? {}, m.url) }, bytes: file.bytes });
  }

  const post = buildNpfPost({ text, media: files.map((f) => f.part), linkUrl });
  const headers: Record<string, string> = { Authorization: `Bearer ${c.token}`, Accept: "application/json" };
  let body: BodyInit;
  if (files.length) {
    // The files travel with the post: a `json` field, and one field per file named by its identifier.
    const form = new FormData();
    form.append("json", JSON.stringify(post));
    for (const f of files) form.append(f.part.identifier, new Blob([f.bytes], { type: f.part.type }), f.part.identifier);
    body = form;
  } else {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(post);
  }

  const sendMs = timeLeft(c) + FINAL_POST_MS;
  await c.beforeFinalCall?.();
  let res: Response;
  try {
    res = await fetcher(`${TUMBLR_API}/blog/${encodeURIComponent(blogId)}/posts`, {
      method: "POST", headers, body, signal: AbortSignal.timeout(sendMs),
    });
  } catch {
    throw new TumblrError(`Tumblr did not answer. ${MAY_BE_LIVE}`, false, false, true);
  }
  const raw = await res.text().catch(() => "");
  if (!res.ok) {
    const err = tumblrError(res.status, parse(raw), "Tumblr publish failed");
    if (res.status >= 500 || res.status === 408) throw new TumblrError(`${err.message}. ${MAY_BE_LIVE}`, false, false, true);
    throw err;
  }
  const id = postIdFrom(raw);
  if (!id) throw new TumblrError(`Tumblr sent no post id. ${MAY_BE_LIVE}`, false, false, true);
  return { id, permalink: tumblrPermalink(blogName, id) };
}
