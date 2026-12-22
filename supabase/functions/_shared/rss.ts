// RSS feeds (ADR-019): a safe fetch for addresses typed by users, and a small parser
// for RSS 2.0, RSS 1.0 and Atom. No DTD or entity definitions are read, only the five
// XML entities and number references, so a feed cannot expand into a large document.

export const MAX_FEED_BYTES = 2 * 1024 * 1024;
export const FETCH_TIMEOUT_MS = 10_000;
export const MAX_REDIRECTS = 5;
export const MAX_ITEMS = 50;
const ALLOWED_PORTS = new Set(["", "80", "443", "8080", "8443"]);
const BLOCKED_HOSTS = /(^|\.)(localhost|local|internal|localdomain|home\.arpa|metadata\.google\.internal)$/i;

/** A reason the address may not be fetched, written for the person who typed it. */
export class FeedError extends Error {
  constructor(message: string, readonly kind: "address" | "blocked" | "network" | "http" | "size" | "format" = "network") {
    super(message);
  }
}

// ── Addresses ────────────────────────────────────────────────────────

function v4Bytes(ip: string): number[] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const out: number[] = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    out.push(n);
  }
  return out;
}

function v4Blocked([a, b, c]: number[]): boolean {
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || // shared address space
    (a === 169 && b === 254) || // link-local and cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113);
}

/** Eight 16-bit groups, or null when it is not an IPv6 address. */
function v6Groups(ip: string): number[] | null {
  let s = ip.replace(/^\[|\]$/g, "").toLowerCase();
  if (s.includes("%") || !s.includes(":")) return null;
  const v4 = s.match(/:(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const b = v4Bytes(v4[1]);
    if (!b) return null;
    s = s.slice(0, -v4[1].length) + `${((b[0] << 8) | b[1]).toString(16)}:${((b[2] << 8) | b[3]).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const parse = (h: string) => (h === "" ? [] : h.split(":").map((x) => (/^[0-9a-f]{1,4}$/.test(x) ? parseInt(x, 16) : NaN)));
  const head = parse(halves[0]);
  const rest = halves.length === 2 ? parse(halves[1]) : [];
  if (halves.length === 2 && head.length + rest.length > 7) return null;
  const groups = halves.length === 2 ? [...head, ...Array(8 - head.length - rest.length).fill(0), ...rest] : head;
  if (groups.length !== 8 || groups.some((g) => !Number.isInteger(g) || g < 0 || g > 0xffff)) return null;
  return groups;
}

/** True for every address that is not plainly on the public internet. Unknown text is blocked. */
export function isBlockedIp(ip: string): boolean {
  const b4 = v4Bytes(ip);
  if (b4) return v4Blocked(b4);
  const g = v6Groups(ip);
  if (!g) return true;
  const embedded = (hi: number, lo: number) => v4Blocked([hi >> 8, hi & 255, lo >> 8, lo & 255]);
  if (g.slice(0, 7).every((x) => x === 0)) return true; // :: and ::1
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return embedded(g[6], g[7]); // IPv4-mapped
  if (g.slice(0, 6).every((x) => x === 0)) return true; // old IPv4-compatible form
  if (g[0] === 0x64 && g[1] === 0xff9b) return embedded(g[6], g[7]); // NAT64
  if (g[0] === 0x2002) return embedded(g[1], g[2]); // 6to4
  if ((g[0] & 0xfe00) === 0xfc00) return true; // unique local, includes fd00:ec2::254
  if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0) return true; // link-local, site-local
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true; // discard
  if (g[0] === 0x2001 && g[1] < 0x0200) return true; // Teredo and other special use
  return false;
}

/** The URL when it may be tried at all (scheme, port, no login, no local names). */
export function checkFeedUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(String(raw ?? "").trim());
  } catch {
    throw new FeedError("Enter a full web address that starts with https:// or http://", "address");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new FeedError("Only https:// and http:// addresses can be used", "address");
  if (url.username || url.password) throw new FeedError("Addresses with a user name or password cannot be used", "address");
  if (!ALLOWED_PORTS.has(url.port)) throw new FeedError("This port cannot be used", "blocked");
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host || BLOCKED_HOSTS.test(host) || !/[.:]/.test(host)) throw new FeedError("This address cannot be used", "blocked");
  if ((v4Bytes(host) || v6Groups(host)) && isBlockedIp(host)) throw new FeedError("This address cannot be used", "blocked");
  if (url.href.length > 2000) throw new FeedError("The address is too long", "address");
  url.hash = "";
  return url;
}

export type Resolver = (host: string) => Promise<string[]>;

/** A and AAAA records. A name without any record is an error. */
export const denoResolver: Resolver = async (host) => {
  const [a, aaaa] = await Promise.allSettled([Deno.resolveDns(host, "A"), Deno.resolveDns(host, "AAAA")]);
  return [...(a.status === "fulfilled" ? a.value : []), ...(aaaa.status === "fulfilled" ? aaaa.value : [])];
};

async function checkHost(url: URL, resolve: Resolver): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (v4Bytes(host) || v6Groups(host)) return; // literal, already checked
  let ips: string[];
  try {
    ips = await resolve(host);
  } catch {
    throw new FeedError("This website could not be found", "network");
  }
  if (!ips.length) throw new FeedError("This website could not be found", "network");
  if (ips.some(isBlockedIp)) throw new FeedError("This address cannot be used", "blocked");
}

export interface FetchedFeed {
  status: 200 | 304;
  url: string; // after redirects
  body: string;
  etag: string | null;
  lastModified: string | null;
}

export interface FetchOptions {
  etag?: string | null;
  lastModified?: string | null;
  resolve?: Resolver;
  fetcher?: typeof fetch;
  timeoutMs?: number;
}

async function readCapped(res: Response, signal: AbortSignal): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > MAX_FEED_BYTES) throw new FeedError("The feed is larger than 2 MB", "size");
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    let part: ReadableStreamReadResult<Uint8Array>;
    try {
      part = await reader.read();
    } catch {
      throw new FeedError(signal.aborted ? "The website took longer than 10 seconds" : "The feed could not be read", "network");
    }
    if (part.done) break;
    total += part.value.byteLength;
    if (total > MAX_FEED_BYTES) {
      await reader.cancel().catch(() => {});
      throw new FeedError("The feed is larger than 2 MB", "size");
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

function decodeBody(bytes: Uint8Array, contentType: string | null): string {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 200));
  const label = contentType?.match(/charset="?([\w-]+)/i)?.[1] ?? head.match(/<\?xml[^>]*encoding=["']([\w-]+)["']/i)?.[1] ?? "utf-8";
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

/**
 * Fetches a feed. Every hop is checked: scheme, port, name and every resolved address.
 * At most 5 redirects, 2 MB and 10 seconds in all.
 * A name could in theory resolve differently between the check and the request; the
 * address and redirect checks still stop plain and redirect-based attempts (ADR-019).
 */
export async function fetchFeed(rawUrl: string, opts: FetchOptions = {}): Promise<FetchedFeed> {
  const resolve = opts.resolve ?? denoResolver;
  const fetcher = opts.fetcher ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? FETCH_TIMEOUT_MS);
  try {
    let url = checkFeedUrl(rawUrl);
    for (let hop = 0; ; hop++) {
      await checkHost(url, resolve);
      const headers: Record<string, string> = {
        "User-Agent": "SocioVik-Feeds/1.0 (+https://sociovik.com)",
        Accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.5",
      };
      if (hop === 0 && opts.etag) headers["If-None-Match"] = opts.etag;
      if (hop === 0 && opts.lastModified) headers["If-Modified-Since"] = opts.lastModified;
      let res: Response;
      try {
        res = await fetcher(url.href, { redirect: "manual", signal: controller.signal, headers });
      } catch {
        throw new FeedError(controller.signal.aborted ? "The website took longer than 10 seconds" : "The website could not be reached", "network");
      }
      if (res.status >= 300 && res.status < 400 && res.status !== 304) {
        await res.body?.cancel().catch(() => {});
        const next = res.headers.get("location");
        if (!next) throw new FeedError("The website sent a redirect without an address", "http");
        if (hop + 1 > MAX_REDIRECTS) throw new FeedError("The website redirected too many times", "http");
        url = checkFeedUrl(new URL(next, url).href);
        continue;
      }
      if (res.status === 304) {
        await res.body?.cancel().catch(() => {});
        return { status: 304, url: url.href, body: "", etag: opts.etag ?? null, lastModified: opts.lastModified ?? null };
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        throw new FeedError(`The website answered with error ${res.status}`, "http");
      }
      const bytes = await readCapped(res, controller.signal);
      return {
        status: 200,
        url: url.href,
        body: decodeBody(bytes, res.headers.get("content-type")),
        etag: res.headers.get("etag")?.slice(0, 200) ?? null,
        lastModified: res.headers.get("last-modified")?.slice(0, 100) ?? null,
      };
    }
  } finally {
    clearTimeout(timer);
  }
}

// ── XML ──────────────────────────────────────────────────────────────

interface XmlNode {
  name: string; // lower case, with prefix: "media:content"
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

const XML_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const HTML_ENTITIES: Record<string, string> = {
  ...XML_ENTITIES, nbsp: " ", ndash: "–", mdash: "—", hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
  laquo: "«", raquo: "»", copy: "©", reg: "®", trade: "™", middot: "·", bull: "•", euro: "€", pound: "£", rupee: "₹",
};

function fromCode(n: number): string {
  return Number.isInteger(n) && n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
}

function decodeEntities(s: string, table: Record<string, string>): string {
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (m, e: string) => {
    if (e[0] === "#") return fromCode(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return table[e.toLowerCase()] ?? m;
  });
}

const MAX_NODES = 20_000;
const MAX_DEPTH = 40;

/** A forgiving tree builder. Unknown or broken parts are skipped, never executed or expanded. */
export function parseXml(src: string): XmlNode {
  const root: XmlNode = { name: "#root", attrs: {}, children: [], text: "" };
  const stack: XmlNode[] = [root];
  let nodes = 0;
  let i = 0;
  const n = src.length;
  while (i < n) {
    const lt = src.indexOf("<", i);
    const top = stack[stack.length - 1];
    if (lt === -1 || lt > i) {
      const end = lt === -1 ? n : lt;
      if (stack.length > 1) top.text += decodeEntities(src.slice(i, end), XML_ENTITIES);
      i = end;
      continue;
    }
    if (src.startsWith("<![CDATA[", i)) {
      const end = src.indexOf("]]>", i + 9);
      const stop = end === -1 ? n : end;
      if (stack.length > 1) top.text += src.slice(i + 9, stop);
      i = stop + 3;
      continue;
    }
    if (src.startsWith("<!--", i)) {
      const end = src.indexOf("-->", i + 4);
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (src.startsWith("<!", i)) {
      // DOCTYPE, possibly with an internal subset in [ ]. Skipped, never read.
      let depth = 0;
      let j = i + 2;
      for (; j < n; j++) {
        const c = src[j];
        if (c === "[") depth++;
        else if (c === "]") depth--;
        else if (c === ">" && depth <= 0) break;
      }
      i = j + 1;
      continue;
    }
    if (src.startsWith("<?", i)) {
      const end = src.indexOf("?>", i + 2);
      i = end === -1 ? n : end + 2;
      continue;
    }
    const gt = findTagEnd(src, i + 1);
    if (gt === -1) break;
    const raw = src.slice(i + 1, gt);
    i = gt + 1;
    if (raw.startsWith("/")) {
      const name = raw.slice(1).trim().toLowerCase();
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].name === name) {
          stack.length = k;
          break;
        }
      }
      continue;
    }
    const selfClosing = raw.endsWith("/");
    const body = selfClosing ? raw.slice(0, -1) : raw;
    const nameMatch = body.match(/^\s*([^\s/>]+)/);
    if (!nameMatch) continue;
    if (++nodes > MAX_NODES) break;
    const node: XmlNode = { name: nameMatch[1].toLowerCase(), attrs: {}, children: [], text: "" };
    for (const m of body.slice(nameMatch[0].length).matchAll(/([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
      node.attrs[m[1].toLowerCase()] = decodeEntities(m[3] ?? m[4] ?? "", XML_ENTITIES);
    }
    top.children.push(node);
    if (!selfClosing && stack.length < MAX_DEPTH) stack.push(node);
  }
  return root;
}

function findTagEnd(src: string, from: number): number {
  let quote = "";
  for (let j = from; j < src.length; j++) {
    const c = src[j];
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'") quote = c;
    else if (c === ">") return j;
  }
  return -1;
}

const child = (n: XmlNode | undefined, ...names: string[]) => n?.children.find((c) => names.includes(c.name));
const childrenOf = (n: XmlNode | undefined, name: string) => n?.children.filter((c) => c.name === name) ?? [];
const textOf = (n: XmlNode | undefined, ...names: string[]) => child(n, ...names)?.text.trim() ?? "";

function findAll(n: XmlNode, name: string, out: XmlNode[] = [], depth = 0): XmlNode[] {
  if (depth > MAX_DEPTH) return out;
  for (const c of n.children) {
    if (c.name === name) out.push(c);
    else findAll(c, name, out, depth + 1);
  }
  return out;
}

// ── Text ─────────────────────────────────────────────────────────────

/** Plain text from HTML: no tags, scripts or styles, entities decoded, spaces collapsed. */
export function stripHtml(html: string, max = 500): string {
  const text = decodeEntities(
    String(html ?? "")
      .replace(/<(script|style|noscript|iframe|object|svg)\b[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6])\b[^>]*>/gi, " ")
      .replace(/<\/?[a-z!][^>]*>/gi, "")
      .replace(/<\/?[a-z!][^>]*$/i, ""),
    HTML_ENTITIES,
  )
    .replace(/[<>]/g, "")
    // deno-lint-ignore no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;
}

/** An absolute http(s) address, or null. */
export function safeLink(raw: string | undefined, base: string): string | null {
  if (!raw) return null;
  try {
    const u = new URL(decodeEntities(raw.trim(), HTML_ENTITIES), base);
    if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password) return null;
    return u.href.length <= 2000 ? u.href : null;
  } catch {
    return null;
  }
}

// ── Feeds ────────────────────────────────────────────────────────────

export interface FeedItem {
  guid: string; // de-duplication key: the guid or id, else the link, else the title and date
  title: string;
  link: string | null;
  summary: string;
  image_url: string | null;
  published_at: string | null;
}

export interface ParsedFeed {
  kind: "rss" | "atom";
  title: string;
  site_url: string | null;
  items: FeedItem[];
}

function parseDate(s: string): string | null {
  if (!s) return null;
  const t = Date.parse(s.trim());
  if (!Number.isFinite(t)) return null;
  const d = new Date(t);
  const year = d.getUTCFullYear();
  return year < 1990 || year > 2100 ? null : d.toISOString();
}

function imageOf(item: XmlNode, html: string, base: string): string | null {
  const isImage = (n: XmlNode) =>
    (n.attrs.type ?? "").toLowerCase().startsWith("image/") || (n.attrs.medium ?? "").toLowerCase() === "image";
  const candidates: (string | undefined)[] = [];
  for (const e of childrenOf(item, "enclosure")) if (isImage(e)) candidates.push(e.attrs.url);
  const group = child(item, "media:group");
  for (const holder of [item, group]) {
    for (const m of childrenOf(holder, "media:content")) {
      if (isImage(m) || (!m.attrs.type && !m.attrs.medium)) candidates.push(m.attrs.url);
    }
    candidates.push(child(holder, "media:thumbnail")?.attrs.url);
  }
  candidates.push(child(item, "itunes:image")?.attrs.href);
  for (const l of childrenOf(item, "link")) if (l.attrs.rel === "enclosure" && isImage(l)) candidates.push(l.attrs.href);
  candidates.push(html.match(/<img\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']/i)?.[1]);
  for (const c of candidates) {
    const link = safeLink(c, base);
    if (link) return link;
  }
  return null;
}

function finishItem(fields: { id: string; title: string; link: string | null; html: string; date: string; image: string | null }): FeedItem | null {
  const title = stripHtml(fields.title, 300);
  const summary = stripHtml(fields.html, 500);
  const published_at = parseDate(fields.date);
  const guid = (fields.id.trim() || fields.link || (title ? `${title}|${published_at ?? ""}` : "")).slice(0, 500);
  if (!guid || (!title && !fields.link && !summary)) return null;
  return { guid, title: title || summary.slice(0, 120) || "Untitled", link: fields.link, summary, image_url: fields.image, published_at };
}

/** Reads RSS 2.0, RSS 1.0 or Atom. Throws FeedError("format") for anything else. */
export function parseFeed(xml: string, feedUrl: string): ParsedFeed {
  if (typeof xml !== "string" || !/<(rss|feed|rdf:rdf)\b/i.test(xml.slice(0, 5000))) {
    throw new FeedError("This address is not an RSS or Atom feed", "format");
  }
  const doc = parseXml(xml);
  const top = doc.children.find((c) => c.name === "rss" || c.name === "feed" || c.name === "rdf:rdf");
  if (!top) throw new FeedError("This address is not an RSS or Atom feed", "format");
  const items: FeedItem[] = [];
  const seen = new Set<string>();
  const push = (it: FeedItem | null) => {
    if (it && !seen.has(it.guid) && items.length < MAX_ITEMS) {
      seen.add(it.guid);
      items.push(it);
    }
  };

  if (top.name === "feed") {
    const base = safeLink(top.attrs["xml:base"], feedUrl) ?? feedUrl;
    const altLink = (n: XmlNode) => {
      const links = childrenOf(n, "link");
      const l = links.find((x) => !x.attrs.rel || x.attrs.rel === "alternate") ?? links[0];
      return safeLink(l?.attrs.href, base);
    };
    for (const e of childrenOf(top, "entry")) {
      const html = textOf(e, "content") || textOf(e, "summary");
      push(finishItem({
        id: textOf(e, "id"),
        title: textOf(e, "title"),
        link: altLink(e),
        html,
        date: textOf(e, "published") || textOf(e, "updated"),
        image: imageOf(e, html, base),
      }));
    }
    return { kind: "atom", title: stripHtml(textOf(top, "title"), 200), site_url: altLink(top), items };
  }

  const channel = child(top, "channel");
  const rawItems = top.name === "rss" ? childrenOf(channel, "item") : findAll(top, "item");
  for (const it of rawItems) {
    const html = textOf(it, "content:encoded") || textOf(it, "description");
    const guidNode = child(it, "guid");
    const link = safeLink(textOf(it, "link"), feedUrl) ??
      (guidNode && guidNode.attrs.ispermalink !== "false" ? safeLink(guidNode.text.trim(), feedUrl) : null);
    push(finishItem({
      id: guidNode?.text.trim() || it.attrs["rdf:about"] || "",
      title: textOf(it, "title"),
      link,
      html,
      date: textOf(it, "pubdate") || textOf(it, "dc:date") || textOf(it, "published"),
      image: imageOf(it, html, feedUrl),
    }));
  }
  return {
    kind: "rss",
    title: stripHtml(textOf(channel, "title"), 200),
    site_url: safeLink(textOf(channel, "link"), feedUrl),
    items,
  };
}

/** Wait before the next try after `errors` failures in a row: 30 min, 1 h, 2 h ... up to 24 h. */
export function feedBackoffMinutes(errors: number): number {
  return Math.min(24 * 60, 30 * 2 ** Math.max(0, Math.min(errors, 10)));
}
