// Copies a file from an outside web address into our own storage (never hotlinked).
// Pure parts live here so they can be tested; media-import/index.ts does the storage work.
import { checkFeedUrl, denoResolver, FeedError, isBlockedIp, type Resolver } from "./rss.ts";

export const MAX_IMPORT_BYTES = 50 * 1024 * 1024; // buffered in memory, so well under the function limit
export const IMPORT_TIMEOUT_MS = 30_000;
export const MAX_IMPORT_REDIRECTS = 3;
export const SOURCES = ["unsplash", "google_drive", "dropbox", "canva"] as const;
export type ImportSource = (typeof SOURCES)[number];

/** Only these hosts may receive a bearer token (Google Drive downloads). */
const TOKEN_HOSTS = /(^|\.)googleapis\.com$/i;

export const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
  "video/mp4": "mp4", "video/quicktime": "mov",
};
const MP4_BRANDS = ["isom", "iso2", "iso3", "iso4", "iso5", "iso6", "iso7", "iso8", "iso9", "mp41", "mp42", "avc1", "M4V ", "M4VH", "M4VP", "MSNV", "dash"];

const ascii = (b: Uint8Array, s: number, e: number) => String.fromCharCode(...b.subarray(s, Math.min(e, b.length)));
const startsWith = (b: Uint8Array, sig: number[]) => b.length >= sig.length && sig.every((x, i) => b[i] === x);

/** The real type from the first bytes, or null when it is not an allowed image or video. */
export function detectMime(bytes: Uint8Array): string | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  const head = ascii(bytes, 0, 6);
  if (head === "GIF87a" || head === "GIF89a") return "image/gif";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return "image/webp";
  if (ascii(bytes, 4, 8) === "ftyp") {
    const brand = ascii(bytes, 8, 12);
    if (brand === "qt  ") return "video/quicktime";
    if (MP4_BRANDS.includes(brand)) return "video/mp4";
  }
  return null;
}

export interface ImportRequest {
  workspaceId: string;
  url: URL;
  name: string;
  source: ImportSource;
  bearerToken: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Checks the request body. Throws FeedError with a message for the person. */
export function validateImportRequest(body: Record<string, unknown>): ImportRequest {
  if (typeof body.workspace_id !== "string" || !UUID_RE.test(body.workspace_id)) throw new FeedError("Choose a workspace first", "address");
  const source = SOURCES.find((s) => s === body.source);
  if (!source) throw new FeedError("This source is not supported", "address");
  const url = checkImportUrl(String(body.url ?? ""));
  const bearer = typeof body.bearer_token === "string" && body.bearer_token ? body.bearer_token : null;
  if (bearer && (bearer.length > 4096 || /[\s\r\n]/.test(bearer) || !TOKEN_HOSTS.test(url.hostname))) {
    throw new FeedError("This file cannot be imported", "blocked");
  }
  const name = (typeof body.name === "string" ? body.name : "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 200) || "Imported file";
  return { workspaceId: body.workspace_id, url, name, source, bearerToken: bearer };
}

/** https only, default port, and the same address rules as feeds. */
export function checkImportUrl(raw: string): URL {
  const url = checkFeedUrl(raw);
  if (url.protocol !== "https:") throw new FeedError("Only https:// addresses can be imported", "address");
  if (url.port && url.port !== "443") throw new FeedError("This port cannot be used", "blocked");
  return url;
}

async function checkHost(url: URL, resolve: Resolver): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (/^[\d.]+$/.test(host) || host.includes(":")) return; // literal, already checked
  let ips: string[];
  try {
    ips = await resolve(host);
  } catch {
    throw new FeedError("This website could not be found", "network");
  }
  if (!ips.length) throw new FeedError("This website could not be found", "network");
  if (ips.some(isBlockedIp)) throw new FeedError("This address cannot be used", "blocked");
}

export interface ImportOptions {
  resolve?: Resolver;
  fetcher?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
  bearerToken?: string | null;
}

export interface Downloaded {
  bytes: Uint8Array;
  mime: string;
  ext: string;
  url: string;
}

async function readCapped(res: Response, max: number): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > max) throw new FeedError(`The file is larger than ${Math.round(max / 1048576)} MB`, "size");
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    let part: ReadableStreamReadResult<Uint8Array>;
    try {
      part = await reader.read();
    } catch {
      throw new FeedError("The file could not be read", "network");
    }
    if (part.done) break;
    total += part.value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      throw new FeedError(`The file is larger than ${Math.round(max / 1048576)} MB`, "size");
    }
    chunks.push(part.value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

/** Downloads one file. Every hop is checked; the type comes from the content, not the server's label. */
export async function downloadMedia(rawUrl: string, opts: ImportOptions = {}): Promise<Downloaded> {
  const resolve = opts.resolve ?? denoResolver;
  const fetcher = opts.fetcher ?? fetch;
  const max = opts.maxBytes ?? MAX_IMPORT_BYTES;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? IMPORT_TIMEOUT_MS);
  try {
    let url = checkImportUrl(rawUrl);
    for (let hop = 0; ; hop++) {
      await checkHost(url, resolve);
      const headers: Record<string, string> = { "User-Agent": "SocioVik-Import/1.0 (+https://sociovik.com)", Accept: "image/*,video/*" };
      // The token goes only to the host it was meant for, never along a redirect to another site.
      if (opts.bearerToken && TOKEN_HOSTS.test(url.hostname)) headers.Authorization = `Bearer ${opts.bearerToken}`;
      let res: Response;
      try {
        res = await fetcher(url.href, { redirect: "manual", signal: controller.signal, headers });
      } catch {
        throw new FeedError(controller.signal.aborted ? "The website took longer than 30 seconds" : "The website could not be reached", "network");
      }
      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel().catch(() => {});
        const next = res.headers.get("location");
        if (!next) throw new FeedError("The website sent a redirect without an address", "http");
        if (hop + 1 > MAX_IMPORT_REDIRECTS) throw new FeedError("The website redirected too many times", "http");
        url = checkImportUrl(new URL(next, url).href);
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        throw new FeedError(`The website answered with error ${res.status}`, "http");
      }
      const bytes = await readCapped(res, max);
      if (!bytes.length) throw new FeedError("The file is empty", "format");
      const mime = detectMime(bytes);
      if (!mime) throw new FeedError("This is not a supported image or video. Use JPEG, PNG, WebP, GIF, MP4 or MOV.", "format");
      return { bytes, mime, ext: EXTENSIONS[mime], url: url.href };
    }
  } finally {
    clearTimeout(timer);
  }
}
