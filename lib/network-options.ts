// Per-network post options of Compose (T-455): Instagram people tags and location,
// Facebook place, LinkedIn document. Kept in publishing_posts.metadata, read by
// supabase/functions/_shared/post_options.ts. Pure functions only.

export interface IgTag {
  username: string;
  /** 0 = left edge, 1 = right edge. */
  x: number;
  /** 0 = top, 1 = bottom. */
  y: number;
}
export interface PlaceRef { id: string; name: string }
export interface LinkedInDoc { url: string; title: string; name: string; sizeBytes: number | null }

export interface NetworkOptions {
  /** People tagged per image URL. */
  igTags: Record<string, IgTag[]>;
  igLocation: PlaceRef | null;
  fbPlace: PlaceRef | null;
  liDoc: LinkedInDoc | null;
}

export const EMPTY_NETWORK_OPTIONS: NetworkOptions = { igTags: {}, igLocation: null, fbPlace: null, liDoc: null };
export const IG_MAX_TAGS = 20;
export const IG_USERNAME = /^[A-Za-z0-9._]{1,30}$/;
export const PDF_MAX_BYTES = 100 * 1024 * 1024;
export const DOC_TITLE_MAX = 400;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

function place(v: unknown): PlaceRef | null {
  const o = obj(v);
  const id = str(o.id);
  return /^\d{1,30}$/.test(id) ? { id, name: str(o.name) || id } : null;
}

export const cleanUsername = (u: string): string => u.trim().replace(/^@+/, '');

/** Options of a saved post. */
export function networkOptionsFrom(metadata: unknown): NetworkOptions {
  const m = obj(metadata);
  const ig = obj(m.instagram);
  const igTags: Record<string, IgTag[]> = {};
  if (Array.isArray(ig.userTags)) {
    for (const e of ig.userTags) {
      const entry = obj(e);
      const url = str(entry.url);
      if (!url || !Array.isArray(entry.tags)) continue;
      igTags[url] = entry.tags.map(obj).map((t) => ({ username: str(t.username), x: Number(t.x), y: Number(t.y) }))
        .filter((t) => t.username && Number.isFinite(t.x) && Number.isFinite(t.y));
    }
  }
  const doc = obj(obj(m.linkedin).document);
  const url = str(doc.url);
  return {
    igTags,
    igLocation: place(ig.location),
    fbPlace: place(obj(m.facebook).place),
    liDoc: url ? { url, title: str(doc.title), name: str(doc.name) || 'Document.pdf', sizeBytes: typeof doc.sizeBytes === 'number' ? doc.sizeBytes : null } : null,
  };
}

const round = (n: number) => Math.round(Math.min(Math.max(n, 0), 1) * 1000) / 1000;

/**
 * The metadata to save: the other keys stay, the option keys of these three networks are
 * replaced. Options are kept only for networks that are selected, and tags only for images
 * that are still in the post.
 */
export function withNetworkMeta(meta: Obj, o: NetworkOptions, platforms: string[], imageUrls: string[]): Obj {
  const next: Obj = { ...meta };
  const set = (network: string, values: Obj) => {
    const { userTags: _t, location: _l, place: _p, document: _d, ...rest } = obj(meta[network]);
    const merged = { ...rest, ...values };
    if (Object.keys(merged).length) next[network] = merged; else delete next[network];
  };
  const on = (p: string) => platforms.includes(p);

  const userTags = on('instagram')
    ? imageUrls.filter((u, i) => imageUrls.indexOf(u) === i && (o.igTags[u]?.length ?? 0) > 0)
      .map((url) => ({ url, tags: o.igTags[url].map((t) => ({ username: cleanUsername(t.username), x: round(t.x), y: round(t.y) })) }))
    : [];
  set('instagram', {
    ...(userTags.length ? { userTags } : {}),
    ...(on('instagram') && o.igLocation ? { location: o.igLocation } : {}),
  });
  set('facebook', on('facebook') && o.fbPlace ? { place: o.fbPlace } : {});
  set('linkedin', on('linkedin') && o.liDoc
    ? { document: { url: o.liDoc.url, title: o.liDoc.title.trim().slice(0, DOC_TITLE_MAX), name: o.liDoc.name, sizeBytes: o.liDoc.sizeBytes } }
    : {});
  return next;
}

export interface OptionProblem { platform: string; message: string; blocking: boolean }

/** Problems with the options, per network. Blocking ones stop the post (not a draft). */
export function networkOptionProblems(o: NetworkOptions, platforms: string[], mediaUrls: string[], isVideo: (u: string) => boolean): OptionProblem[] {
  const out: OptionProblem[] = [];
  const on = (p: string) => platforms.includes(p);
  if (on('instagram')) {
    for (const url of mediaUrls.filter((u) => !isVideo(u))) {
      const tags = o.igTags[url] ?? [];
      const bad = tags.find((t) => !IG_USERNAME.test(cleanUsername(t.username)));
      if (bad) out.push({ platform: 'instagram', message: `"${bad.username || 'empty'}" is not an Instagram username. Use letters, numbers, dots and underscores.`, blocking: true });
      if (tags.length > IG_MAX_TAGS) out.push({ platform: 'instagram', message: `Tag up to ${IG_MAX_TAGS} people in one image.`, blocking: true });
      const names = tags.map((t) => cleanUsername(t.username).toLowerCase());
      if (names.some((n, i) => n && names.indexOf(n) !== i)) out.push({ platform: 'instagram', message: 'The same person is tagged twice in one image.', blocking: true });
    }
    const tagged = Object.entries(o.igTags).some(([u, t]) => t.length > 0 && mediaUrls.includes(u));
    if (tagged && mediaUrls.length === 1 && isVideo(mediaUrls[0])) {
      out.push({ platform: 'instagram', message: 'People tags work on images only. They are left out of the reel.', blocking: false });
    }
  }
  if (on('facebook') && o.fbPlace && mediaUrls.some(isVideo)) {
    out.push({ platform: 'facebook', message: 'Facebook does not take a place on video posts. The place is left out.', blocking: false });
  }
  if (on('linkedin') && o.liDoc) {
    if (!o.liDoc.title.trim()) out.push({ platform: 'linkedin', message: 'Add a title for the document.', blocking: true });
    if (mediaUrls.length > 0) out.push({ platform: 'linkedin', message: 'A document post shows only the document. Images and videos are left out on LinkedIn.', blocking: false });
  }
  return out;
}

/** A reason the file cannot be a LinkedIn document, or null. `head` is the first bytes of the file. */
export function pdfProblem(file: { name: string; size: number }, head: Uint8Array): string | null {
  const magic = String.fromCharCode(...Array.from(head.slice(0, 5)));
  if (magic !== '%PDF-') return `${file.name} is not a PDF file.`;
  if (file.size > PDF_MAX_BYTES) return `${file.name} is larger than 100 MB, the LinkedIn limit.`;
  if (file.size === 0) return `${file.name} is empty.`;
  return null;
}

/** Title shown on LinkedIn: the file name without ".pdf". */
export const titleFromFileName = (name: string): string => name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, DOC_TITLE_MAX);

/** Tag position from a click on the image, in 0-1 units. */
export function tagPosition(clientX: number, clientY: number, rect: { left: number; top: number; width: number; height: number }): { x: number; y: number } {
  return { x: round((clientX - rect.left) / (rect.width || 1)), y: round((clientY - rect.top) / (rect.height || 1)) };
}
