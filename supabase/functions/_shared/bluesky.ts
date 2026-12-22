// Bluesky (AT Protocol). Connect with a handle and an app password, refresh the session,
// and publish text, up to 4 images, one video or a link card, with link, mention and
// hashtag facets. Sessions are stored like every other token (ADR-002); the app password
// itself is never stored.
import type { MediaItem, PublishContext, PlatformResult } from "./publisher.ts";
import { checkFeedUrl, denoResolver, FeedError, isBlockedIp, type Resolver } from "./rss.ts";

export const BSKY_DEFAULT_PDS = "https://bsky.social";
export const BSKY_MAX_GRAPHEMES = 300;
export const BSKY_MAX_IMAGES = 4;
export const BSKY_MAX_IMAGE_BYTES = 1_000_000;
/** Bluesky takes up to 100 MB; an edge function has little memory, so files are capped lower. */
export const BSKY_MAX_VIDEO_BYTES = 50 * 1024 * 1024;
export const BSKY_MAX_ALT = 2000;
const PAGE_MAX_BYTES = 1024 * 1024;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 5;
const MAY_BE_LIVE = "The post may already be live. Check the account before you try again.";

/** Same fields as PublishError, so the publisher can turn it into one. */
export class BlueskyError extends Error {
  constructor(message: string, readonly retryable = false, readonly auth = false, readonly outcomeUnknown = false) {
    super(message);
    this.name = "BlueskyError";
  }
}

export interface BlueskyOptions {
  fetcher?: typeof fetch;
  resolve?: Resolver;
}

// ── Addresses ────────────────────────────────────────────────────────

/** "@name", "name.bsky.social" or "name" (then .bsky.social is added). Throws when it cannot be a handle. */
export function normalizeHandle(raw: unknown): string {
  let h = String(raw ?? "").replace(/[\s\u200B-\u200D\u2060\uFEFF]/g, "").replace(/^@/, "").toLowerCase();
  if (h && !h.includes(".")) h = `${h}.bsky.social`;
  const label = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
  const parts = h.split(".");
  if (h.length > 253 || parts.length < 2 || !parts.every((p) => label.test(p)) || /^\d/.test(parts[parts.length - 1])) {
    throw new BlueskyError("Enter your Bluesky handle, for example name.bsky.social");
  }
  return h;
}

async function checkHost(url: URL, resolve: Resolver): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (/^[\d.]+$/.test(host) || host.includes(":")) return; // literal address, checked by checkFeedUrl
  let ips: string[] = [];
  try {
    ips = await resolve(host);
  } catch {
    ips = [];
  }
  if (!ips.length) throw new FeedError("This website could not be found", "network");
  if (ips.some(isBlockedIp)) throw new FeedError("This address cannot be used", "blocked");
}

/** The PDS origin to use: the default, or an https:// host on the public internet. */
export async function checkPdsUrl(raw: unknown, opts: BlueskyOptions = {}): Promise<string> {
  const typed = String(raw ?? "").trim();
  if (!typed) return BSKY_DEFAULT_PDS;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`;
  try {
    const url = checkFeedUrl(withScheme);
    if (url.protocol !== "https:") throw new FeedError("The server address must start with https://", "address");
    if (url.pathname !== "/" || url.search) throw new FeedError("Enter only the server address, for example https://pds.example.com", "address");
    await checkHost(url, opts.resolve ?? denoResolver);
    return url.origin;
  } catch (e) {
    if (e instanceof FeedError) throw new BlueskyError(e.message);
    throw e;
  }
}

/**
 * GET with the same rules as RSS feeds: every hop checked (scheme, port, name, resolved
 * addresses), at most 5 redirects, a size cap and a time limit.
 */
export async function safeFetch(
  rawUrl: string,
  { maxBytes, accept = "*/*", timeoutMs = FETCH_TIMEOUT_MS, ...opts }: BlueskyOptions & { maxBytes: number; accept?: string; timeoutMs?: number },
): Promise<{ bytes: Uint8Array<ArrayBuffer>; type: string; url: string }> {
  const fetcher = opts.fetcher ?? fetch;
  const resolve = opts.resolve ?? denoResolver;
  const signal = AbortSignal.timeout(timeoutMs);
  let url = checkFeedUrl(rawUrl);
  for (let hop = 0; ; hop++) {
    await checkHost(url, resolve);
    const res = await fetcher(url.href, { redirect: "manual", signal, headers: { Accept: accept, "User-Agent": "SocioVik/1.0 (+https://sociovik.com)" } });
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => {});
      const next = res.headers.get("location");
      if (!next || hop + 1 > MAX_REDIRECTS) throw new FeedError("Too many redirects", "http");
      url = checkFeedUrl(new URL(next, url).href);
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new FeedError(`The website answered with error ${res.status}`, "http");
    }
    const declared = Number(res.headers.get("content-length") ?? "");
    if (Number.isFinite(declared) && declared > maxBytes) {
      await res.body?.cancel().catch(() => {});
      throw new FeedError("The file is too large", "size");
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    const reader = res.body?.getReader();
    while (reader) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new FeedError("The file is too large", "size");
      }
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(total);
    let at = 0;
    for (const c of chunks) {
      bytes.set(c, at);
      at += c.byteLength;
    }
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    return { bytes, type, url: url.href };
  }
}

// ── XRPC ─────────────────────────────────────────────────────────────

// deno-lint-ignore no-explicit-any
async function readJson(res: Response): Promise<any> {
  const text = await res.text().catch(() => "");
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}

// deno-lint-ignore no-explicit-any
function xrpcError(status: number, body: any, fallback: string): BlueskyError {
  const code = typeof body?.error === "string" ? body.error : "";
  const message = typeof body?.message === "string" ? body.message.slice(0, 300) : "";
  const text = `${fallback}${code ? ` (${code})` : ""}${message ? `: ${message}` : ""}`;
  if (status === 401 || code === "ExpiredToken" || code === "InvalidToken" || code === "AccountTakedown") {
    return new BlueskyError(text, false, true);
  }
  if (status === 408 || status === 429 || status >= 500 || code === "RateLimitExceeded") return new BlueskyError(text, true);
  return new BlueskyError(text, false);
}

/** ISO time from the `exp` claim of a JWT, or null. The signature is not checked: the server checks it. */
export function jwtExpiry(jwt: string): string | null {
  try {
    const part = jwt.split(".")[1];
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
    const exp = Number(JSON.parse(json).exp);
    return Number.isFinite(exp) && exp > 0 ? new Date(exp * 1000).toISOString() : null;
  } catch {
    return null;
  }
}

export interface BlueskySession {
  did: string;
  handle: string;
  accessJwt: string;
  refreshJwt: string;
  /** When the access token expires (ISO), or null when unknown. */
  expiresAt: string | null;
}

// deno-lint-ignore no-explicit-any
function toSession(d: any): BlueskySession | null {
  if (typeof d?.accessJwt !== "string" || typeof d?.refreshJwt !== "string" || typeof d?.did !== "string") return null;
  if (!d.did.startsWith("did:")) return null;
  return { did: d.did, handle: String(d.handle ?? ""), accessJwt: d.accessJwt, refreshJwt: d.refreshJwt, expiresAt: jwtExpiry(d.accessJwt) };
}

/** Signs in with a handle and an app password (com.atproto.server.createSession). */
export async function createBlueskySession(
  pds: string,
  handle: string,
  appPassword: string,
  opts: BlueskyOptions = {},
): Promise<BlueskySession> {
  const fetcher = opts.fetcher ?? fetch;
  const password = String(appPassword ?? "").trim();
  if (!password) throw new BlueskyError("Enter an app password");
  let res: Response;
  try {
    res = await fetcher(`${pds}/xrpc/com.atproto.server.createSession`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: handle, password }),
      redirect: "manual",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    throw new BlueskyError("The Bluesky server could not be reached. Try again.", true);
  }
  const body = await readJson(res);
  if (!res.ok) {
    if (body?.error === "AuthFactorTokenRequired") {
      throw new BlueskyError("This account asks for an email code. Use an app password, not your main password.");
    }
    if (res.status === 401 || body?.error === "AuthenticationRequired") {
      throw new BlueskyError("The handle or app password is wrong. Check both and try again.");
    }
    if (res.status === 429) throw new BlueskyError("Too many attempts. Wait a few minutes and try again.", true);
    throw new BlueskyError(`Bluesky refused the sign-in (error ${res.status}).`, res.status >= 500);
  }
  const session = toSession(body);
  if (!session) throw new BlueskyError("Bluesky sent an answer we could not read. Try again.");
  return session;
}

/** New tokens from the refresh token (com.atproto.server.refreshSession). Null when refused. */
export async function refreshBlueskySession(pds: string, refreshJwt: string, opts: BlueskyOptions = {}): Promise<BlueskySession | null> {
  if (!pds || !refreshJwt) return null;
  const fetcher = opts.fetcher ?? fetch;
  const res = await fetcher(`${pds}/xrpc/com.atproto.server.refreshSession`, {
    method: "POST",
    headers: { Authorization: `Bearer ${refreshJwt}` },
    redirect: "manual",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  return toSession(await readJson(res));
}

// ── Text and facets ──────────────────────────────────────────────────

export function graphemeLength(text: string): number {
  let n = 0;
  for (const _ of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)) n++;
  return n;
}

const encoder = new TextEncoder();
const byteLen = (s: string) => encoder.encode(s).byteLength;

export interface FoundFacet {
  type: "link" | "mention" | "tag";
  /** UTF-8 byte offsets, end exclusive. */
  byteStart: number;
  byteEnd: number;
  /** The URL, the handle (without @) or the tag (without #). */
  value: string;
}

const TRAILING = /[.,;:!?'"’”)\]]+$/u;

/** Links, mentions and hashtags in the text, with UTF-8 byte offsets. Pure. */
export function detectFacets(text: string): FoundFacet[] {
  const out: FoundFacet[] = [];
  const add = (type: FoundFacet["type"], at: number, raw: string, value: string) => {
    const byteStart = byteLen(text.slice(0, at));
    out.push({ type, byteStart, byteEnd: byteStart + byteLen(raw), value });
  };

  for (const m of text.matchAll(/(^|[\s(])(https?:\/\/[^\s<>"]+)/giu)) {
    let url = m[2];
    url = url.replace(TRAILING, "");
    // Keep a closing bracket that has a matching opening one inside the URL.
    if (m[2].length > url.length && m[2][url.length] === ")" && url.includes("(")) url += ")";
    try {
      new URL(url);
    } catch {
      continue;
    }
    add("link", m.index! + m[1].length, url, url);
  }

  for (const m of text.matchAll(/(^|[\s(])@([a-zA-Z0-9.-]+)/gu)) {
    const handle = m[2].replace(/[.-]+$/, "");
    if (!handle.includes(".")) continue; // a bare @word is not a handle
    let value: string;
    try {
      value = normalizeHandle(handle);
    } catch {
      continue;
    }
    add("mention", m.index! + m[1].length, `@${handle}`, value);
  }

  for (const m of text.matchAll(/(^|\s)([#＃])([^\s#＃]+)/gu)) {
    const tag = m[3].replace(/[\p{P}\uFE0F]+$/u, "");
    if (!tag || /^\d+$/.test(tag) || [...tag].length > 64) continue;
    add("tag", m.index! + m[1].length, `${m[2]}${tag}`, tag);
  }

  return out.sort((a, b) => a.byteStart - b.byteStart);
}

export type HandleResolver = (handle: string) => Promise<string | null>;

/** Facet records for app.bsky.feed.post. Mentions that do not resolve to a DID are left as text. */
export async function buildFacets(text: string, resolveHandle: HandleResolver): Promise<Record<string, unknown>[]> {
  const facets: Record<string, unknown>[] = [];
  for (const f of detectFacets(text)) {
    const index = { byteStart: f.byteStart, byteEnd: f.byteEnd };
    if (f.type === "link") facets.push({ index, features: [{ $type: "app.bsky.richtext.facet#link", uri: f.value }] });
    if (f.type === "tag") facets.push({ index, features: [{ $type: "app.bsky.richtext.facet#tag", tag: f.value }] });
    if (f.type === "mention") {
      const did = await resolveHandle(f.value).catch(() => null);
      if (did) facets.push({ index, features: [{ $type: "app.bsky.richtext.facet#mention", did }] });
    }
  }
  return facets;
}

function handleResolver(pds: string, fetcher: typeof fetch): HandleResolver {
  return async (handle) => {
    const res = await fetcher(`${pds}/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(handle)}`, {
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    const did = (await readJson(res))?.did;
    return typeof did === "string" && did.startsWith("did:") ? did : null;
  };
}

// ── Link card ────────────────────────────────────────────────────────

function decodeHtml(s: string): string {
  return s
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, h) => safeChar(parseInt(h, 16)))
    .replace(/&#(\d{1,7});/g, (_, d) => safeChar(Number(d)))
    .replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" })[e as string] ?? "");
}
function safeChar(n: number): string {
  return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
}

/** Title, description and image from the page's meta tags. Pure. */
export function parseLinkCard(html: string, pageUrl: string): { title: string; description: string; image: string | null } {
  const head = html.slice(0, 300_000);
  const meta = (names: string[]): string => {
    for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
      const key = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
      if (!key || !names.includes(key)) continue;
      const content = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const v = content?.[1] ?? content?.[2];
      if (v?.trim()) return decodeHtml(v.trim());
    }
    return "";
  };
  const titleTag = decodeHtml(head.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim() ?? "");
  const title = (meta(["og:title", "twitter:title"]) || titleTag).replace(/\s+/g, " ").slice(0, 300);
  const description = meta(["og:description", "twitter:description", "description"]).replace(/\s+/g, " ").slice(0, 1000);
  let image: string | null = null;
  const rawImage = meta(["og:image", "og:image:url", "og:image:secure_url", "twitter:image"]);
  if (rawImage) {
    try {
      const u = new URL(rawImage, pageUrl);
      if (u.protocol === "https:" || u.protocol === "http:") image = u.href;
    } catch {
      image = null;
    }
  }
  return { title, description, image };
}

// ── Records ──────────────────────────────────────────────────────────

export interface BlobRef {
  $type: "blob";
  ref: { $link: string };
  mimeType: string;
  size: number;
}

export function buildPostRecord(input: {
  text: string;
  facets?: Record<string, unknown>[];
  embed?: Record<string, unknown> | null;
  createdAt?: string;
}): Record<string, unknown> {
  return {
    $type: "app.bsky.feed.post",
    text: input.text,
    createdAt: input.createdAt ?? new Date().toISOString(),
    ...(input.facets?.length ? { facets: input.facets } : {}),
    ...(input.embed ? { embed: input.embed } : {}),
  };
}

/** Post URI "at://did/app.bsky.feed.post/rkey" to the bsky.app address. */
export function postPermalink(uri: string, handle: string): string {
  const m = uri.match(/^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/([^/]+)$/);
  if (!m) return "";
  return `https://bsky.app/profile/${encodeURIComponent(handle || m[1])}/post/${encodeURIComponent(m[2])}`;
}

// ── Publish ──────────────────────────────────────────────────────────

function timeLeft(c: PublishContext): number {
  const left = (c.deadline ?? Date.now() + 100_000) - Date.now();
  if (left <= 0) throw new BlueskyError("The media took too long to upload. Nothing was posted.", true);
  return left;
}

export async function uploadBlob(
  pds: string,
  token: string,
  bytes: Uint8Array<ArrayBuffer>,
  mimeType: string,
  fetcher: typeof fetch = fetch,
  timeoutMs = 60_000,
): Promise<BlobRef> {
  let res: Response;
  try {
    res = await fetcher(`${pds}/xrpc/com.atproto.repo.uploadBlob`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": mimeType },
      body: bytes,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new BlueskyError("The file upload to Bluesky did not finish. Nothing was posted.", true);
  }
  const body = await readJson(res);
  if (!res.ok) throw xrpcError(res.status, body, "Bluesky refused the file");
  if (!body?.blob?.ref) throw new BlueskyError("Bluesky did not return the uploaded file", true);
  return body.blob as BlobRef;
}

// deno-lint-ignore no-explicit-any
function altFor(post: Record<string, any>, url: string): string {
  const urls: unknown[] = Array.isArray(post.media_urls) ? post.media_urls : [];
  const texts: unknown[] = Array.isArray(post.media_alt_texts) ? post.media_alt_texts : [];
  const i = urls.indexOf(url);
  return i >= 0 && typeof texts[i] === "string" ? (texts[i] as string).trim().slice(0, BSKY_MAX_ALT) : "";
}

async function fetchMedia(url: string, maxBytes: number, label: string, timeoutMs: number, opts: BlueskyOptions) {
  try {
    return await safeFetch(url, { ...opts, maxBytes, timeoutMs });
  } catch (e) {
    if (e instanceof FeedError && e.kind === "size") throw new BlueskyError(`${label} is too large for Bluesky.`);
    if (e instanceof FeedError && (e.kind === "blocked" || e.kind === "address")) throw new BlueskyError(`${label} cannot be read from this address.`);
    throw new BlueskyError(`${label} could not be downloaded. Try again.`, true);
  }
}

async function linkCard(c: PublishContext, url: string, pds: string, opts: BlueskyOptions): Promise<Record<string, unknown> | null> {
  const fetcher = opts.fetcher ?? fetch;
  try {
    const page = await safeFetch(url, { ...opts, maxBytes: PAGE_MAX_BYTES, accept: "text/html,application/xhtml+xml" });
    if (page.type && !page.type.includes("html")) return null;
    const card = parseLinkCard(new TextDecoder().decode(page.bytes), page.url);
    let thumb: BlobRef | undefined;
    if (card.image) {
      try {
        const img = await safeFetch(card.image, { ...opts, maxBytes: BSKY_MAX_IMAGE_BYTES, accept: "image/*" });
        if (img.type.startsWith("image/")) thumb = await uploadBlob(pds, c.token, img.bytes, img.type, fetcher, Math.min(timeLeft(c), 30_000));
      } catch {
        thumb = undefined; // a card without a picture is fine
      }
    }
    return {
      $type: "app.bsky.embed.external",
      external: { uri: url, title: card.title || new URL(url).hostname, description: card.description, ...(thumb ? { thumb } : {}) },
    };
  } catch {
    return null; // the post goes out without a card
  }
}

/** Publishes one post. Throws BlueskyError; the publisher turns it into a PublishError. */
export async function publishToBluesky(c: PublishContext, media: MediaItem[], opts: BlueskyOptions = {}): Promise<PlatformResult> {
  const fetcher = opts.fetcher ?? fetch;
  const pds = typeof c.extra?.pds === "string" && c.extra.pds ? c.extra.pds : BSKY_DEFAULT_PDS;
  const did = String(c.extra?.did ?? c.account?.external_id ?? "");
  const handle = String(c.extra?.handle ?? "");
  if (!did.startsWith("did:")) throw new BlueskyError("The Bluesky account needs to be reconnected", false, true);

  const text = c.content ?? "";
  const length = graphemeLength(text);
  if (length > BSKY_MAX_GRAPHEMES) {
    throw new BlueskyError(`Bluesky posts can have at most ${BSKY_MAX_GRAPHEMES} characters. This one has ${length}.`);
  }

  const videos = media.filter((m) => m.kind === "video");
  if (videos.length > 1 || (videos.length === 1 && media.length > 1)) {
    throw new BlueskyError("Bluesky takes one video, or up to 4 images, per post.");
  }
  if (!videos.length && media.length > BSKY_MAX_IMAGES) throw new BlueskyError("Bluesky takes at most 4 images per post.");
  if (!text.trim() && !media.length) throw new BlueskyError("The post is empty.");

  let embed: Record<string, unknown> | null = null;
  if (videos.length === 1) {
    const file = await fetchMedia(videos[0].url, BSKY_MAX_VIDEO_BYTES, "The video", Math.min(timeLeft(c), 60_000), opts);
    const type = file.type.startsWith("video/") ? file.type : videos[0].type || "video/mp4";
    const blob = await uploadBlob(pds, c.token, file.bytes, type, fetcher, timeLeft(c));
    const alt = altFor(c.post ?? {}, videos[0].url);
    embed = { $type: "app.bsky.embed.video", video: blob, ...(alt ? { alt } : {}) };
  } else if (media.length) {
    const images: Record<string, unknown>[] = [];
    for (const [i, m] of media.entries()) {
      const label = media.length > 1 ? `Image ${i + 1}` : "The image";
      const file = await fetchMedia(m.url, BSKY_MAX_IMAGE_BYTES, label, Math.min(timeLeft(c), 30_000), opts);
      const type = file.type.startsWith("image/") ? file.type : m.type;
      if (!type.startsWith("image/")) throw new BlueskyError(`${label} is not a picture Bluesky can show.`);
      const blob = await uploadBlob(pds, c.token, file.bytes, type, fetcher, Math.min(timeLeft(c), 30_000));
      images.push({ image: blob, alt: altFor(c.post ?? {}, m.url) });
    }
    embed = { $type: "app.bsky.embed.images", images };
  }

  const facets = await buildFacets(text, handleResolver(pds, fetcher));
  if (!embed) {
    const firstLink = detectFacets(text).find((f) => f.type === "link")?.value;
    const url = c.linkUrl || firstLink;
    if (url) embed = await linkCard(c, url, pds, opts);
  }

  const record = buildPostRecord({ text, facets, embed });
  timeLeft(c);
  await c.beforeFinalCall?.();
  let res: Response;
  try {
    res = await fetcher(`${pds}/xrpc/com.atproto.repo.createRecord`, {
      method: "POST",
      headers: { Authorization: `Bearer ${c.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ repo: did, collection: "app.bsky.feed.post", record }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new BlueskyError(`Bluesky did not answer. ${MAY_BE_LIVE}`, false, false, true);
  }
  const body = await readJson(res);
  if (!res.ok) {
    const err = xrpcError(res.status, body, "Bluesky publish failed");
    if (res.status >= 500) throw new BlueskyError(`${err.message}. ${MAY_BE_LIVE}`, false, false, true);
    throw err;
  }
  const uri = String(body?.uri ?? "");
  if (!uri) throw new BlueskyError(`Bluesky sent no post address. ${MAY_BE_LIVE}`, false, false, true);
  return { id: uri, permalink: postPermalink(uri, handle) };
}
