// Shorten the links in a post at publish time (ADR-028). Pure rules plus one loader.

// An address runs to the next space or bracket; sentence punctuation at its end is not part of it.
const URL_PATTERN = /https?:\/\/[^\s<>"'`]+/gi;
const TRAILING = /[.,;:!?)\]}]+$/;

/** Every http(s) address in the text, in order, without closing punctuation. */
export function findUrls(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(URL_PATTERN)) {
    let url = m[0];
    // Keep a closing ")" that belongs to the address, e.g. .../wiki/Dune_(film)
    for (;;) {
      const cut = url.replace(TRAILING, "");
      if (cut === url) break;
      const tail = url.slice(cut.length);
      if (tail[0] === ")" && (cut.match(/\(/g)?.length ?? 0) > (cut.match(/\)/g)?.length ?? 0)) {
        url = cut + ")";
        if (tail.length === 1) break;
        continue;
      }
      url = cut;
    }
    if (isHttpUrl(url)) out.push(url);
  }
  return out;
}

export function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return (u.protocol === "http:" || u.protocol === "https:") && value.length <= 2048;
  } catch {
    return false;
  }
}

export function shortUrl(base: string, code: string): string {
  return `${base.replace(/\/+$/, "")}/${code}`;
}

/** True for a link that already points at our own short-link address. */
export function isShortUrl(url: string, base: string): boolean {
  return url.toLowerCase().startsWith(base.replace(/\/+$/, "").toLowerCase() + "/");
}

/**
 * Replaces each address with the short one that `shorten` returns. The full address, including its
 * UTM parameters, is what the short link points to. A link stays as written when it is already short,
 * when `shorten` gives nothing, or when the short address would not be shorter.
 */
export async function shortenText(
  text: string,
  base: string,
  shorten: (url: string) => Promise<string | null>,
): Promise<string> {
  const urls = [...new Set(findUrls(text))].filter((u) => !isShortUrl(u, base));
  if (urls.length === 0) return text;
  const map = new Map<string, string>();
  for (const url of urls) {
    const code = await shorten(url);
    if (!code) continue;
    const short = shortUrl(base, code);
    if (short.length < url.length) map.set(url, short);
  }
  if (map.size === 0) return text;
  // Longest first, so an address that starts like another one is not cut.
  const ordered = [...map.keys()].sort((a, b) => b.length - a.length);
  const escaped = ordered.map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return text.replace(new RegExp(escaped.join("|"), "g"), (u) => map.get(u) ?? u);
}

export interface ShortLinkSettings {
  auto_shorten: boolean;
  excluded_platforms: string[];
}

/** The per-post choice saved in metadata.shortenLinks: true, false, or null when the post has none. */
export function postOverride(post: { metadata?: unknown }): boolean | null {
  const m = post.metadata;
  if (m && typeof m === "object" && !Array.isArray(m)) {
    const v = (m as Record<string, unknown>).shortenLinks;
    if (typeof v === "boolean") return v;
  }
  return null;
}

/** Off when the setting is off, the network is excluded, or no base address is configured. */
export function shouldShorten(settings: ShortLinkSettings | null | undefined, platform: string, base: string): boolean {
  if (!base || !settings?.auto_shorten) return false;
  const p = (platform === "x" ? "twitter" : platform).toLowerCase();
  const excluded = (settings.excluded_platforms ?? []).map((x) => (x === "x" ? "twitter" : x.toLowerCase()));
  return !excluded.includes(p);
}

// deno-lint-ignore no-explicit-any
type Admin = any;

/**
 * Returns the post with the links in its text (and first comment) replaced by short links when the
 * workspace has the setting on. Never throws: when shortening fails, the post goes out with its own links.
 */
export async function withShortLinks<T extends Record<string, unknown>>(
  admin: Admin,
  post: T,
  platform: string,
  base: string = Deno.env.get("SHORT_LINK_BASE") ?? "",
): Promise<T> {
  try {
    if (!base || !post.workspace_id) return post;
    const content = String(post.content ?? "");
    const comment = typeof post.first_comment === "string" ? post.first_comment : "";
    if (findUrls(content).length === 0 && findUrls(comment).length === 0) return post;

    const override = postOverride(post);
    if (override === false) return post;

    const { data: settings, error } = await admin.from("short_link_settings")
      .select("auto_shorten, excluded_platforms").eq("workspace_id", post.workspace_id).maybeSingle();
    if (error) return post;
    // The post's own choice comes first. "On" still keeps the network exclusions of the workspace.
    const effective = override === true
      ? { auto_shorten: true, excluded_platforms: settings?.excluded_platforms ?? [] }
      : settings;
    if (!shouldShorten(effective, platform, base)) return post;

    const shorten = async (url: string): Promise<string | null> => {
      const { data, error: rpcErr } = await admin.rpc("create_short_link_internal", {
        p_workspace_id: post.workspace_id,
        p_url: url,
        p_post_id: post.id ?? null,
        p_user: post.user_id ?? null,
      });
      if (rpcErr || typeof data !== "string") return null;
      return data;
    };
    const next: Record<string, unknown> = { ...post, content: await shortenText(content, base, shorten) };
    if (comment) next.first_comment = await shortenText(comment, base, shorten);
    return next as T;
  } catch (e) {
    console.warn("[publisher] link shortening skipped:", e instanceof Error ? e.message : "error");
    return post;
  }
}
