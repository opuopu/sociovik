// Rules for short links (ADR-028). Pure: no database or React code.

export const CODE_PATTERN = /^[0-9A-Za-z]{7}$/;

/** Networks a post can be sent to, for the "leave out" list. Values match publishing_posts.platform. */
export const SHORTEN_NETWORKS: { value: string; label: string }[] = [
  { value: 'facebook', label: 'Facebook' },
  { value: 'instagram', label: 'Instagram' },
  { value: 'linkedin', label: 'LinkedIn' },
  { value: 'twitter', label: 'X' },
  { value: 'threads', label: 'Threads' },
  { value: 'pinterest', label: 'Pinterest' },
  { value: 'tiktok', label: 'TikTok' },
  { value: 'youtube', label: 'YouTube' },
  { value: 'telegram', label: 'Telegram' },
];

export const isValidCode = (code: string): boolean => CODE_PATTERN.test(code);

/** The address a visitor is sent to: only http and https. Anything else gives null. */
export function safeTarget(url: unknown): string | null {
  if (typeof url !== 'string' || url.length > 2048) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Only the host of the page the visitor came from (no path, no query). Null when there is none. */
export function referrerHost(referer: string | null | undefined): string | null {
  if (!referer) return null;
  try {
    const host = new URL(referer).hostname.toLowerCase();
    return host ? host.slice(0, 253) : null;
  } catch {
    return null;
  }
}

/** Two-letter country from the host's header (Vercel or Cloudflare). Null when missing or odd. */
export function countryFromHeaders(get: (name: string) => string | null): string | null {
  const raw = (get('x-vercel-ip-country') ?? get('cf-ipcountry') ?? '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(raw) && raw !== 'XX' && raw !== 'T1' ? raw : null;
}

/** The short address to show and copy. */
export function shortLinkUrl(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, '')}/s/${code}`;
}

/** The address without the scheme, for a narrow list row. */
export function displayTarget(url: string, max = 70): string {
  const bare = url.replace(/^https?:\/\//i, '').replace(/\/$/, '');
  return bare.length > max ? `${bare.slice(0, max - 1)}…` : bare;
}

/** Why an address cannot be shortened, or null. */
export function urlProblem(raw: string): string | null {
  const value = raw.trim();
  if (!value) return 'Paste a link.';
  if (value.length > 2048) return 'This link is too long.';
  return safeTarget(value) ? null : 'Use a link that starts with http:// or https://';
}

/** Turns the ticked networks into the list that is saved: known networks only, no repeats. */
export function cleanExcluded(list: string[]): string[] {
  const known = new Set(SHORTEN_NETWORKS.map((n) => n.value));
  return list.filter((x, i) => known.has(x) && list.indexOf(x) === i);
}
