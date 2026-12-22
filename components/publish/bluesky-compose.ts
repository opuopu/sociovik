// Pure rules for Bluesky in the composer. Same limits as supabase/functions/_shared/bluesky.ts. No database or React code.

export const BSKY_MAX_GRAPHEMES = 300;
export const BSKY_MAX_IMAGES = 4;
export const BSKY_MAX_IMAGE_BYTES = 1_000_000;
export const BSKY_MAX_VIDEO_BYTES = 50 * 1024 * 1024;

/** Characters as a reader sees them: one emoji or one letter with its marks counts once. */
export function graphemeCount(text: string): number {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(t: string): Iterable<unknown> } }).Segmenter;
  if (!Seg) return Array.from(text).length;
  return Array.from(new Seg(undefined, { granularity: 'grapheme' }).segment(text)).length;
}

export interface BskyMedia { video: boolean; sizeBytes?: number | null }

/** Why this media cannot go to Bluesky. Sizes that are not known are checked when the post is sent. */
export function blueskyMediaProblems(media: BskyMedia[]): { blocking: string[]; warnings: string[] } {
  const blocking: string[] = [];
  const warnings: string[] = [];
  const videos = media.filter((m) => m.video);
  const images = media.filter((m) => !m.video);
  if (videos.length > 0 && images.length > 0) blocking.push('Bluesky does not allow images and a video in the same post. Remove one kind.');
  if (videos.length > 1) blocking.push('Bluesky takes one video per post. Remove the others.');
  if (images.length > BSKY_MAX_IMAGES) blocking.push(`Bluesky allows at most ${BSKY_MAX_IMAGES} images per post. This post has ${images.length}.`);
  if (images.some((m) => (m.sizeBytes ?? 0) > BSKY_MAX_IMAGE_BYTES)) blocking.push('Bluesky images must be 1 MB or smaller.');
  if (videos.some((m) => (m.sizeBytes ?? 0) > BSKY_MAX_VIDEO_BYTES)) blocking.push('Bluesky videos must be 50 MB or smaller.');
  if (blocking.length === 0 && media.some((m) => !m.sizeBytes)) {
    warnings.push(`The size of a file is not known. Bluesky refuses images over 1 MB and videos over 50 MB.`);
  }
  return { blocking, warnings };
}

const TRAILING = /[.,;:!?'"’”)\]]+$/u;

/** The first http(s) link in the text, without the punctuation that ends a sentence. */
export function firstLink(text: string): string | null {
  const m = /https?:\/\/[^\s<>]+/iu.exec(text);
  if (!m) return null;
  const url = m[0].replace(TRAILING, '');
  try { new URL(url); return url; } catch { return null; }
}

/**
 * The link Bluesky shows as a card: the link field first, then the first link in the text.
 * A post with an image or a video gets no card.
 */
export function blueskyCardLink(text: string, linkUrl: string, mediaCount: number): { url: string; host: string } | null {
  if (mediaCount > 0) return null;
  const raw = linkUrl.trim() || firstLink(text);
  if (!raw) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return { url: u.toString(), host: u.hostname.replace(/^www\./, '') };
  } catch {
    return null;
  }
}
