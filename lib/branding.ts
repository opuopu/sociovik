// White label helpers (T-445). Pure functions only: no browser or Supabase imports, so they can be tested on their own.

export interface Branding {
  workspace_id: string;
  brand_name: string | null;
  primary_color: string | null;
  secondary_color: string | null;
  sidebar_color: string | null;
  login_bg_color: string | null;
  logo_url: string | null;
  favicon_url: string | null;
  login_image_url: string | null;
  custom_domain: string | null;
  domain_status: 'none' | 'pending_verification' | 'verified';
  sender_email: string | null;
  privacy_url: string | null;
  terms_url: string | null;
  gtm_id: string | null;
}

/** The columns a person can write. domain_status is set by the database. */
export type BrandingForm = Omit<Branding, 'workspace_id' | 'domain_status'>;

export const EMPTY_FORM: BrandingForm = {
  brand_name: null, primary_color: null, secondary_color: null, sidebar_color: null, login_bg_color: null,
  logo_url: null, favicon_url: null, login_image_url: null, custom_domain: null, sender_email: null,
  privacy_url: null, terms_url: null, gtm_id: null,
};

/** Our own colours, shown in the pickers and the preview when nothing is set. */
export const DEFAULT_COLORS = {
  primary: '#1d5fc4', secondary: '#dff0f5', sidebar: '#02303f', loginBg: '#f4f7f8',
} as const;

export const BRANDING_EVENT = 'sociovik:branding-changed';
export const BRANDING_BUCKET = 'branding';
/** Where customers point their domain. Set by infrastructure; shown in the DNS help. */
export const CNAME_TARGET = 'cname.sociovik.com';

// ── Colours ──────────────────────────────────────────────

/** '#abc' or 'ABCDEF' (with or without #) to '#aabbcc', or null. */
export function normalizeHex(input: string | null | undefined): string | null {
  const v = (input ?? '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(v)) return '#' + v.split('').map((c) => c + c).join('').toLowerCase();
  if (/^[0-9a-fA-F]{6}$/.test(v)) return '#' + v.toLowerCase();
  return null;
}

type Rgb = [number, number, number];

function toRgb(hex: string): Rgb {
  const h = normalizeHex(hex) ?? '#000000';
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

function toHex([r, g, b]: Rgb): string {
  return '#' + [r, g, b].map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('');
}

function rgbToHsl([r, g, b]: Rgb): [number, number, number] {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
  const l = (max + min) / 2;
  if (d === 0) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  h = (h * 60 + 360) % 360;
  return [h, s * 100, l * 100];
}

/** "217 73% 45.5%": the form the theme variables use. */
export function hslTriplet(hex: string): string {
  const [h, s, l] = rgbToHsl(toRgb(hex));
  const r = (n: number) => Math.round(n * 10) / 10;
  return `${r(h)} ${r(s)}% ${r(l)}%`;
}

export function mix(a: string, b: string, weightOfB: number): string {
  const x = toRgb(a), y = toRgb(b);
  return toHex([0, 1, 2].map((i) => x[i] * (1 - weightOfB) + y[i] * weightOfB) as Rgb);
}

export function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const LIGHT_TEXT = '#ffffff';
const DARK_TEXT = '#02303f';

/** White or dark teal, whichever reads better on the colour. */
export function readableOn(bg: string): string {
  return contrastRatio(bg, LIGHT_TEXT) >= contrastRatio(bg, DARK_TEXT) ? LIGHT_TEXT : DARK_TEXT;
}

/** A warning when text on this colour is hard to read, otherwise null. */
export function contrastWarning(label: string, bg: string | null): string | null {
  const hex = normalizeHex(bg);
  if (!hex) return null;
  const best = Math.max(contrastRatio(hex, LIGHT_TEXT), contrastRatio(hex, DARK_TEXT));
  if (best >= 4.5) return null;
  return `${label}: text on this colour is hard to read (contrast ${best.toFixed(1)}:1, 4.5:1 is the minimum). Pick a lighter or darker colour.`;
}

export type ColorKind = 'primary' | 'secondary' | 'sidebar' | 'login';

/**
 * Inline warning for one colour field, or null. Primary is used for buttons and links on white, so it is
 * checked against white; the other colours only need readable text on top of them.
 */
export function colorWarning(kind: ColorKind, label: string, hex: string | null): string | null {
  const c = normalizeHex(hex);
  if (!c) return null;
  if (kind === 'primary') {
    const onWhite = contrastRatio(c, '#ffffff');
    if (onWhite < 4.5) {
      return `${label}: buttons and links will be hard to see on a white page (contrast ${onWhite.toFixed(1)}:1, 4.5:1 is the minimum). Pick a darker colour.`;
    }
    return null;
  }
  return contrastWarning(label, c);
}

function darkenUntil(color: string, bg: string, min: number): string {
  let c = color;
  for (let i = 0; i < 20 && contrastRatio(c, bg) < min; i++) c = mix(c, '#000000', 0.15);
  return c;
}

/**
 * CSS variables for one workspace. Only the colours that are set are returned, so our default theme stays
 * when nothing is set. Values use the same "H S% L%" form as globals.css.
 */
export function themeVars(b: Pick<Branding, 'primary_color' | 'secondary_color' | 'sidebar_color'> & { login_bg_color?: string | null } | null): Record<string, string> {
  const vars: Record<string, string> = {};
  const primary = normalizeHex(b?.primary_color);
  const secondary = normalizeHex(b?.secondary_color);
  const sidebar = normalizeHex(b?.sidebar_color);
  const loginBg = normalizeHex(b?.login_bg_color);
  if (loginBg) vars['--login-bg'] = hslTriplet(loginBg);
  if (primary) {
    vars['--primary'] = hslTriplet(primary);
    vars['--ring'] = hslTriplet(primary);
    vars['--primary-hover'] = hslTriplet(mix(primary, '#000000', 0.15));
    vars['--primary-foreground'] = hslTriplet(readableOn(primary));
  }
  if (secondary) {
    const soft = mix(secondary, '#ffffff', 0.82);
    vars['--accent'] = hslTriplet(soft);
    vars['--accent-foreground'] = hslTriplet(darkenUntil(secondary, soft, 4.5));
  }
  if (sidebar) {
    const text = readableOn(sidebar);
    const dark = text === LIGHT_TEXT;
    vars['--sidebar'] = hslTriplet(sidebar);
    vars['--sidebar-foreground'] = hslTriplet(dark ? '#e6eef1' : DARK_TEXT);
    vars['--sidebar-muted'] = hslTriplet(mix(sidebar, text, dark ? 0.68 : 0.72));
    vars['--sidebar-accent'] = hslTriplet(mix(sidebar, text, 0.14));
    vars['--sidebar-border'] = hslTriplet(mix(sidebar, text, 0.2));
  }
  return vars;
}

// ── Text fields ──────────────────────────────────────────

export function isGtmId(v: string | null | undefined): boolean {
  return /^GTM-[A-Z0-9]{4,10}$/.test((v ?? '').trim());
}

/** 'https://App.Acme.com/' to 'app.acme.com', or null when it is not a valid domain. */
export function normalizeDomain(input: string | null | undefined): string | null {
  const v = (input ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (v.length > 253) return null;
  return /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(v) ? v : null;
}

export function isEmail(v: string | null | undefined): boolean {
  const s = (v ?? '').trim();
  return s.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);
}

export function isHttpUrl(v: string | null | undefined): boolean {
  const s = (v ?? '').trim();
  if (s.length > 500 || !/^https?:\/\//i.test(s)) return false;
  try { return !!new URL(s).hostname.includes('.'); } catch { return false; }
}

export function senderDomain(email: string | null | undefined): string | null {
  const s = (email ?? '').trim();
  return isEmail(s) ? s.split('@')[1].toLowerCase() : null;
}

export interface DnsRecord { type: string; name: string; value: string; note: string }

/** The records a customer adds at their DNS provider. */
export function dnsRecords(domain: string | null, sender: string | null): DnsRecord[] {
  const out: DnsRecord[] = [];
  const d = normalizeDomain(domain);
  if (d) {
    out.push({ type: 'CNAME', name: d, value: CNAME_TARGET, note: 'Points your domain to SocioVik.' });
  }
  const sd = senderDomain(sender);
  if (sd) {
    out.push({ type: 'TXT', name: sd, value: 'v=spf1 include:_spf.sociovik.com ~all', note: 'Allows SocioVik to send email for this domain.' });
  }
  return out;
}

/** Fields that fail validation, as field name to message. Empty fields are fine. */
export function validateForm(f: BrandingForm): Record<string, string> {
  const e: Record<string, string> = {};
  const name = (f.brand_name ?? '').trim();
  if (name.length > 60) e.brand_name = 'Use 60 characters or fewer.';
  for (const k of ['primary_color', 'secondary_color', 'sidebar_color', 'login_bg_color'] as const) {
    if (f[k] && !normalizeHex(f[k])) e[k] = 'Use a hex colour such as #1d5fc4.';
  }
  if (f.custom_domain && !normalizeDomain(f.custom_domain)) e.custom_domain = 'Enter a valid domain, for example app.yourbrand.com.';
  if (f.sender_email && !isEmail(f.sender_email)) e.sender_email = 'Enter a valid email address.';
  if (f.privacy_url && !isHttpUrl(f.privacy_url)) e.privacy_url = 'Enter a full link starting with https://.';
  if (f.terms_url && !isHttpUrl(f.terms_url)) e.terms_url = 'Enter a full link starting with https://.';
  if (f.gtm_id && !isGtmId(f.gtm_id)) e.gtm_id = 'Use the format GTM-XXXXXXX';
  return e;
}

/** The row to save: trimmed, normalised, empty to null. */
export function toRow(f: BrandingForm): BrandingForm {
  const t = (v: string | null) => { const s = (v ?? '').trim(); return s === '' ? null : s; };
  return {
    brand_name: t(f.brand_name),
    primary_color: normalizeHex(f.primary_color), secondary_color: normalizeHex(f.secondary_color),
    sidebar_color: normalizeHex(f.sidebar_color), login_bg_color: normalizeHex(f.login_bg_color),
    logo_url: t(f.logo_url), favicon_url: t(f.favicon_url), login_image_url: t(f.login_image_url),
    custom_domain: normalizeDomain(f.custom_domain), sender_email: t(f.sender_email)?.toLowerCase() ?? null,
    privacy_url: t(f.privacy_url), terms_url: t(f.terms_url), gtm_id: t(f.gtm_id)?.toUpperCase() ?? null,
  };
}

/** Status shown in the form: only a saved domain can be pending or verified. */
export function domainStatusFor(saved: Pick<Branding, 'custom_domain' | 'domain_status'> | null, typed: string | null): Branding['domain_status'] {
  const d = normalizeDomain(typed);
  return saved?.custom_domain && d && saved.custom_domain === d ? saved.domain_status : 'none';
}

export function statusLabel(s: Branding['domain_status'] | undefined): string {
  return s === 'verified' ? 'Verified' : s === 'pending_verification' ? 'Not verified' : 'Not set';
}

// ── Images ───────────────────────────────────────────────

export type ImageKind = 'logo' | 'favicon' | 'login';

export const IMAGE_RULES: Record<ImageKind, { maxBytes: number; mimes: string[]; label: string; hint: string }> = {
  logo: { maxBytes: 3 * 1024 * 1024, mimes: ['image/png', 'image/jpeg', 'image/webp'], label: 'Logo', hint: 'PNG, JPG or WebP, up to 3 MB.' },
  favicon: { maxBytes: 100 * 1024, mimes: ['image/png', 'image/x-icon'], label: 'Favicon', hint: '32x32 pixels, ICO or PNG, up to 100 KB.' },
  login: { maxBytes: 3 * 1024 * 1024, mimes: ['image/png', 'image/jpeg', 'image/webp'], label: 'Login page image', hint: 'PNG, JPG or WebP, up to 3 MB.' },
};

/** How many leading bytes checkImage() needs. */
export const IMAGE_HEAD_BYTES = 64;

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/x-icon': 'ico' };

function starts(b: Uint8Array, sig: number[]): boolean {
  return b.length >= sig.length && sig.every((v, i) => b[i] === v);
}

/** The real type from the first bytes. The browser's claimed type is never trusted. */
export function detectImage(head: Uint8Array): { mime: string; width?: number; height?: number } | null {
  if (starts(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    const dv = new DataView(head.buffer, head.byteOffset, head.byteLength);
    return head.length >= 24 ? { mime: 'image/png', width: dv.getUint32(16), height: dv.getUint32(20) } : { mime: 'image/png' };
  }
  if (starts(head, [0xff, 0xd8, 0xff])) return { mime: 'image/jpeg' };
  if (starts(head, [0x52, 0x49, 0x46, 0x46]) && head.length >= 12 && String.fromCharCode(head[8], head[9], head[10], head[11]) === 'WEBP') return { mime: 'image/webp' };
  if (starts(head, [0, 0, 1, 0]) && head.length >= 22 && head[4] >= 1) {
    // First directory entry: width, height (0 means 256).
    return { mime: 'image/x-icon', width: head[6] || 256, height: head[7] || 256 };
  }
  return null;
}

export type ImageCheck = { ok: true; mime: string; ext: string } | { ok: false; error: string };

export function checkImage(kind: ImageKind, size: number, head: Uint8Array): ImageCheck {
  const rule = IMAGE_RULES[kind];
  if (size <= 0) return { ok: false, error: 'The file is empty.' };
  if (size > rule.maxBytes) {
    const limit = rule.maxBytes >= 1024 * 1024 ? `${rule.maxBytes / 1024 / 1024} MB` : `${rule.maxBytes / 1024} KB`;
    return { ok: false, error: `${rule.label} is too large. The limit is ${limit}.` };
  }
  const found = detectImage(head);
  if (!found || !rule.mimes.includes(found.mime)) return { ok: false, error: `${rule.label} must be ${rule.hint.split(',')[0].replace(/ up to.*/, '')}.` };
  if (kind === 'favicon' && (found.width !== 32 || found.height !== 32)) {
    return { ok: false, error: 'Favicon must be exactly 32x32 pixels.' };
  }
  return { ok: true, mime: found.mime, ext: EXT[found.mime] };
}

/** Object path in the branding bucket: <workspace id>/<kind>-<random>.<ext>. */
export function brandingPath(workspaceId: string, kind: ImageKind, random: string, ext: string): string {
  return `${workspaceId}/${kind}-${random}.${ext}`;
}
