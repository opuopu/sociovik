// Pure checks for uploaded media. No browser or Supabase imports, so they can be
// tested on their own. The bucket repeats the type and size limits on the server.

export const MAX_MEDIA_BYTES = 1024 * 1024 * 1024;
/** How many leading bytes detectMediaType() needs. */
export const SIGNATURE_BYTES = 16;

export type MediaMime =
  | 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'
  | 'video/mp4' | 'video/quicktime';

const EXTENSIONS: Record<MediaMime, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
};

/** Value for <input type="file" accept>. */
export const ACCEPTED_MEDIA = Object.keys(EXTENSIONS).join(',');

const ALLOWED_TEXT = 'Use JPEG, PNG, WebP, GIF, MP4 or MOV.';

// Other ISO media brands (HEIC, AVIF, M4A audio) share the same container, so
// only known video brands are accepted.
const MP4_BRANDS = ['isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6', 'iso7', 'iso8', 'iso9', 'mp41', 'mp42', 'avc1', 'M4V ', 'M4VH', 'M4VP', 'MSNV', 'dash'];

function ascii(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  for (let i = start; i < end && i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
  return out;
}

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  return bytes.length >= signature.length && signature.every((b, i) => bytes[i] === b);
}

/** The real type of a file from its first bytes, or null when it is not an allowed type. */
export function detectMediaType(bytes: Uint8Array): MediaMime | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  const head = ascii(bytes, 0, 6);
  if (head === 'GIF87a' || head === 'GIF89a') return 'image/gif';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return 'image/webp';
  if (ascii(bytes, 4, 8) === 'ftyp') {
    const brand = ascii(bytes, 8, 12);
    if (brand === 'qt  ') return 'video/quicktime';
    if (MP4_BRANDS.includes(brand)) return 'video/mp4';
  }
  return null;
}

export type MediaCheck = { ok: true; mime: MediaMime } | { ok: false; error: string };

/** Check one file. `head` is the first SIGNATURE_BYTES bytes of its content. */
export function checkMedia(file: { name: string; type: string; size: number }, head: Uint8Array): MediaCheck {
  const fail = (reason: string): MediaCheck => ({ ok: false, error: `${file.name}: ${reason}` });

  // Some systems report no type at all; the content check below still applies.
  const declared = file.type.toLowerCase();
  if (declared && !Object.prototype.hasOwnProperty.call(EXTENSIONS, declared)) {
    return fail(`this file type is not supported. ${ALLOWED_TEXT}`);
  }
  if (file.size <= 0) return fail('the file is empty.');
  if (file.size > MAX_MEDIA_BYTES) {
    return fail(`the file is ${(file.size / (1024 * 1024)).toFixed(1)} MB. The limit is 1 GB.`);
  }

  const mime = detectMediaType(head);
  if (!mime) return fail(`the content is not a supported image or video. ${ALLOWED_TEXT}`);
  // MP4 and MOV are one container family and are often mislabelled; the detected type is used.
  const bothVideo = declared.startsWith('video/') && mime.startsWith('video/');
  if (declared && declared !== mime && !bothVideo) {
    return fail(`the content is ${EXTENSIONS[mime].toUpperCase()} but the file is labelled ${declared}. Save it again in the right format.`);
  }
  return { ok: true, mime };
}

/** Storage path for a new upload. Nothing from the original file name is used. */
export function mediaPath(userId: string, mime: MediaMime, id: string): string {
  return `${userId}/${id}.${EXTENSIONS[mime]}`;
}

/**
 * The storage path when `url` is a file in the user's own folder, else null.
 * `publicBase` is the public URL of the bucket, ending in "/".
 */
export function ownMediaPath(url: string, publicBase: string, userId: string): string | null {
  if (!userId || !url.startsWith(publicBase)) return null;
  const parts = url.slice(publicBase.length).split('/');
  if (parts.length !== 2 || parts[0] !== userId) return null;
  return /^[0-9a-f-]{36}\.(jpg|png|webp|gif|mp4|mov)$/.test(parts[1]) ? parts.join('/') : null;
}

function urlExtension(url: string): string {
  try {
    return new URL(url).pathname.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
  } catch {
    return '';
  }
}

export function isVideoUrl(url: string): boolean {
  return ['mp4', 'mov', 'm4v', 'webm'].includes(urlExtension(url));
}

/** Why Instagram may refuse this image, or null when it is a JPEG or a video. */
export function instagramMediaWarning(url: string): string | null {
  const ext = urlExtension(url);
  if (ext === 'jpg' || ext === 'jpeg' || isVideoUrl(url)) return null;
  if (['png', 'webp', 'gif'].includes(ext)) {
    return `Instagram accepts only JPEG images. This one is ${ext.toUpperCase()}, so Instagram may reject the post.`;
  }
  return 'Instagram accepts only JPEG images. The type of this link could not be confirmed, so check that it is a JPEG.';
}

export interface PostMedia {
  url: string;
  /** Size in bytes when known (uploads and library items). Size limits are skipped without it. */
  sizeBytes?: number | null;
  /** Video length in seconds when known. Falls back to what rememberVideoDuration() stored. */
  durationSec?: number | null;
}

// Lengths of videos read in this browser session, by media URL.
const videoDurations = new Map<string, number>();

export function rememberVideoDuration(url: string, seconds: number): void {
  if (Number.isFinite(seconds) && seconds > 0) videoDurations.set(url, seconds);
}

export interface PlatformProblems {
  /** Publishing to this platform would fail. */
  blocking: string[];
  /** Publishing may work but the result can differ from what is expected. */
  warnings: string[];
}

const MB = 1024 * 1024;
/**
 * Largest file each network takes, in MB, from its API documentation. Uploads here
 * stop at MAX_MEDIA_BYTES (1 GB), so higher limits only matter for external links.
 * LinkedIn documents (100 MB, 300 pages) are checked in network-options.ts and by the publisher.
 */
export const SIZE_LIMITS: Record<string, { image?: number; video?: number }> = {
  instagram: { image: 8, video: 300 },
  threads: { image: 8, video: 1024 },
  facebook: { image: 10, video: 4096 },
  twitter: { video: 512 }, // images and GIFs have their own checks below
  linkedin: { image: 8, video: 5120 },
  telegram: { image: 10, video: 50 },
  bluesky: { image: 1, video: 50 },
  youtube: { video: 256 * 1024 },
  tiktok: { video: 4096 },
  pinterest: { image: 20, video: 2048 },
  tumblr: { image: 20, video: 50 },
};

/** Shortest and longest video each network takes, in seconds. */
export const DURATION_LIMITS: Record<string, { min?: number; max: number }> = {
  instagram: { min: 3, max: 15 * 60 },
  threads: { max: 5 * 60 },
  facebook: { max: 240 * 60 },
  twitter: { min: 0.5, max: 140 },
  linkedin: { min: 3, max: 30 * 60 },
  bluesky: { max: 3 * 60 },
  youtube: { max: 12 * 60 * 60 },
  tiktok: { max: 10 * 60 },
  pinterest: { min: 4, max: 15 * 60 },
  tumblr: { max: 10 * 60 },
};

function durationText(seconds: number): string {
  if (seconds < 1) return `${seconds} seconds`;
  const total = Math.round(seconds);
  const parts: [number, string][] = [[Math.floor(total / 3600), 'hour'], [Math.floor(total / 60) % 60, 'minute'], [total % 60, 'second']];
  return parts.filter(([n]) => n > 0).map(([n, unit]) => `${n} ${unit}${n === 1 ? '' : 's'}`).join(' ');
}

const sizeText = (mb: number) => (mb >= 1024 ? `${mb / 1024} GB` : `${mb} MB`);

/** Videos for these networks pass through our server, which has a time limit. */
const SENT_BY_SERVER = ['youtube', 'tiktok', 'twitter', 'linkedin'];
const SLOW_VIDEO_MB = 200;
const MAX_ITEMS: Record<string, number> = { instagram: 10, telegram: 10, linkedin: 20, twitter: 20, bluesky: 4, tumblr: 10 };
const SINGLE_FILE = ['threads', 'pinterest', 'tiktok', 'youtube'];
const NO_MIXING = ['facebook', 'linkedin', 'twitter', 'bluesky'];
const TELEGRAM_CAPTION_LIMIT = 1024;

const NAMES: Record<string, string> = {
  instagram: 'Instagram', facebook: 'Facebook', twitter: 'X', linkedin: 'LinkedIn', threads: 'Threads',
  bluesky: 'Bluesky', pinterest: 'Pinterest', tiktok: 'TikTok', youtube: 'YouTube', telegram: 'Telegram', tumblr: 'Tumblr',
};

/**
 * Problems with this media for each chosen platform. Only platforms with a problem
 * appear in the result. `captions` maps a platform to the text that will be posted there.
 */
export function mediaProblems(
  platforms: string[],
  media: PostMedia[],
  captions: Record<string, string> = {},
): Record<string, PlatformProblems> {
  const out: Record<string, PlatformProblems> = {};
  const items = media.map((m) => {
    const ext = urlExtension(m.url);
    return { ...m, ext, video: isVideoUrl(m.url), gif: ext === 'gif', webp: ext === 'webp' };
  });
  const videos = items.filter((m) => m.video);
  const images = items.filter((m) => !m.video);
  const gifs = items.filter((m) => m.gif);
  const count = items.length;

  for (const platform of Array.from(new Set(platforms))) {
    const name = NAMES[platform] ?? platform;
    const blocking: string[] = [];
    const warnings: string[] = [];

    if (count > 0) {
      if (NO_MIXING.includes(platform) && images.length > 0 && videos.length > 0) {
        blocking.push(`${name} does not allow images and a video in the same post. Remove one kind.`);
      }
      if (platform === 'linkedin') {
        if (items.some((m) => m.ext === 'mov')) blocking.push('LinkedIn does not accept MOV files. Use MP4.');
        if (images.length > 1 && images.some((m) => m.webp)) blocking.push('LinkedIn does not accept WebP images in a multi-image post. Use JPEG or PNG.');
      }
      if (SINGLE_FILE.includes(platform) && count > 1) blocking.push(`${name} takes one file per post. Remove the others.`);
      if (platform === 'pinterest' && videos.length > 0) blocking.push('Pinterest video posts are not supported. Use one image.');
      if ((platform === 'tiktok' || platform === 'youtube') && images.length > 0) blocking.push(`${name} needs a video. Images are not supported.`);
      const max = MAX_ITEMS[platform];
      if (max && count > max) blocking.push(`${name} allows at most ${max} files per post. This post has ${count}.`);
      if (platform === 'telegram' && count > 1 && gifs.length > 0) blocking.push('Telegram albums cannot contain a GIF. Send the GIF on its own.');
      const limit = SIZE_LIMITS[platform];
      // Telegram sends a GIF as an animation, which has the video limit.
      const asVideo = (m: { video: boolean; gif: boolean }) => m.video || (platform === 'telegram' && m.gif);
      if (limit?.image && items.some((m) => !asVideo(m) && (m.sizeBytes ?? 0) > (limit.image ?? 0) * MB)) {
        blocking.push(`${name} images must be ${limit.image} MB or smaller.`);
      }
      if (limit?.video && items.some((m) => asVideo(m) && (m.sizeBytes ?? 0) > (limit.video ?? 0) * MB)) {
        blocking.push(`${name} videos must be ${sizeText(limit.video)} or smaller.`);
      }
      const length = DURATION_LIMITS[platform];
      for (const v of length ? videos : []) {
        const seconds = v.durationSec ?? videoDurations.get(v.url);
        if (!seconds) continue;
        if (seconds > length.max) {
          blocking.push(`${name} videos can be at most ${durationText(length.max)}. This one is ${durationText(seconds)}.`);
          break;
        }
        if (length.min && seconds < length.min) {
          blocking.push(`${name} videos must be at least ${durationText(length.min)}. This one is ${durationText(seconds)}.`);
          break;
        }
      }
      if (SENT_BY_SERVER.includes(platform) && videos.some((m) => (m.sizeBytes ?? 0) > SLOW_VIDEO_MB * MB)) {
        warnings.push(`Videos over ${SLOW_VIDEO_MB} MB may take too long to send to ${name}. If the post fails, use a smaller file.`);
      }
      if (platform === 'bluesky' && videos.length > 1) blocking.push('Bluesky allows only one video per post.');
      if (platform === 'twitter') {
        if (videos.length > 1) blocking.push('X allows only one video per post.');
        if (gifs.length > 1) blocking.push('X allows only one GIF per post.');
        if (images.some((m) => !m.gif && (m.sizeBytes ?? 0) > 5 * MB)) blocking.push('X images must be 5 MB or smaller.');
        if (gifs.some((m) => (m.sizeBytes ?? 0) > 15 * MB)) blocking.push('X GIFs must be 15 MB or smaller.');
      }
      if (platform === 'telegram' && (captions[platform] ?? '').length > TELEGRAM_CAPTION_LIMIT) {
        warnings.push(`Telegram captions on media are limited to ${TELEGRAM_CAPTION_LIMIT} characters, so the text may be cut or sent as a separate message.`);
      }
      if (platform === 'instagram') {
        const odd = images.map((m) => instagramMediaWarning(m.url)).find((w) => w !== null);
        if (odd) warnings.push(odd);
      }
    }
    if (blocking.length || warnings.length) out[platform] = { blocking, warnings };
  }
  return out;
}
