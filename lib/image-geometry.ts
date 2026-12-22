// Pure maths for the image editor and the watermark. No browser APIs, so it is easy to test.

export interface Rect { x: number; y: number; w: number; h: number }
export interface Size { w: number; h: number }

export type AspectKey = 'free' | '1:1' | '4:5' | '16:9' | '9:16';
export const ASPECTS: { key: AspectKey; label: string; ratio: number | null }[] = [
  { key: 'free', label: 'Free', ratio: null },
  { key: '1:1', label: '1:1', ratio: 1 },
  { key: '4:5', label: '4:5', ratio: 4 / 5 },
  { key: '16:9', label: '16:9', ratio: 16 / 9 },
  { key: '9:16', label: '9:16', ratio: 9 / 16 },
];
export function aspectRatio(key: AspectKey): number | null {
  return ASPECTS.find((a) => a.key === key)?.ratio ?? null;
}

export const MIN_CROP = 16; // smallest crop side in pixels

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Size after a number of quarter turns (any integer, negative allowed). */
export function rotatedSize(size: Size, quarterTurns: number): Size {
  return Math.abs(((quarterTurns % 4) + 4) % 4) % 2 === 1 ? { w: size.h, h: size.w } : { ...size };
}

/** The largest centred rectangle of the given ratio (width / height) inside the bounds. Null ratio: the whole area. */
export function fitAspect(bounds: Size, ratio: number | null): Rect {
  if (!ratio || !(ratio > 0)) return { x: 0, y: 0, w: bounds.w, h: bounds.h };
  let w = bounds.w;
  let h = w / ratio;
  if (h > bounds.h) { h = bounds.h; w = h * ratio; }
  return { x: (bounds.w - w) / 2, y: (bounds.h - h) / 2, w, h };
}

/** Keep a rectangle inside the bounds and at least MIN_CROP wide and high. Size shrinks first, then it moves. */
export function clampRect(r: Rect, bounds: Size, min = MIN_CROP): Rect {
  const m = Math.min(min, bounds.w, bounds.h);
  const w = clamp(r.w, m, bounds.w);
  const h = clamp(r.h, m, bounds.h);
  return { x: clamp(r.x, 0, bounds.w - w), y: clamp(r.y, 0, bounds.h - h), w, h };
}

export function moveRect(r: Rect, dx: number, dy: number, bounds: Size): Rect {
  return clampRect({ ...r, x: r.x + dx, y: r.y + dy }, bounds);
}

export type Handle = 'nw' | 'ne' | 'sw' | 'se';

/**
 * Drag a corner. The opposite corner stays where it is. With a ratio the box keeps it
 * (the larger of the two moves decides) and stays inside the bounds.
 */
export function resizeRect(r: Rect, handle: Handle, dx: number, dy: number, bounds: Size, ratio: number | null, min = MIN_CROP): Rect {
  const left = handle === 'nw' || handle === 'sw';
  const top = handle === 'nw' || handle === 'ne';
  const ax = left ? r.x + r.w : r.x;         // anchor corner
  const ay = top ? r.y + r.h : r.y;
  let w = clamp(r.w + (left ? -dx : dx), min, Infinity);
  let h = clamp(r.h + (top ? -dy : dy), min, Infinity);
  // Room between the anchor and the edge of the image in the drag direction.
  const maxW = left ? ax : bounds.w - ax;
  const maxH = top ? ay : bounds.h - ay;
  if (ratio && ratio > 0) {
    // Follow whichever side moved more, in relative terms.
    if (Math.abs(w - r.w) / r.w >= Math.abs(h - r.h) / r.h) h = w / ratio; else w = h * ratio;
    const k = Math.min(1, maxW / w, maxH / h);
    w *= k; h *= k;
    if (w < min) { w = min; h = w / ratio; }
    if (h < min) { h = min; w = h * ratio; }
  } else {
    w = Math.min(w, maxW);
    h = Math.min(h, maxH);
  }
  return { x: left ? ax - w : ax, y: top ? ay - h : ay, w, h };
}

/** Change the ratio of an existing crop: keep its centre, fit inside the image. */
export function applyAspect(r: Rect, bounds: Size, ratio: number | null): Rect {
  if (!ratio) return clampRect(r, bounds);
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const area = Math.max(r.w * r.h, 1);
  let w = Math.sqrt(area * ratio);
  let h = w / ratio;
  const k = Math.min(1, bounds.w / w, bounds.h / h);
  w *= k; h *= k;
  return clampRect({ x: cx - w / 2, y: cy - h / 2, w, h }, bounds);
}

/** Crop in image pixels from a crop in on-screen pixels. Rounded, never outside the image. */
export function toImageRect(view: Rect, scale: number, image: Size): Rect {
  if (!(scale > 0)) return { x: 0, y: 0, w: image.w, h: image.h };
  const x = clamp(Math.round(view.x / scale), 0, image.w - 1);
  const y = clamp(Math.round(view.y / scale), 0, image.h - 1);
  const w = clamp(Math.round(view.w / scale), 1, image.w - x);
  const h = clamp(Math.round(view.h / scale), 1, image.h - y);
  return { x, y, w, h };
}

/** Shrink to fit a longest side, never enlarge. */
export function scaleToMax(size: Size, maxSide: number): Size {
  const longest = Math.max(size.w, size.h);
  if (longest <= maxSide || maxSide <= 0) return { ...size };
  const k = maxSide / longest;
  return { w: Math.max(1, Math.round(size.w * k)), h: Math.max(1, Math.round(size.h * k)) };
}

/** CSS filter value from brightness and contrast, both -100..100 (0 = unchanged). */
export function filterValue(brightness: number, contrast: number): string {
  const b = 1 + clamp(brightness, -100, 100) / 100;
  const c = 1 + clamp(contrast, -100, 100) / 100;
  return `brightness(${b.toFixed(2)}) contrast(${c.toFixed(2)})`;
}

// ---- Watermark ----

export type WatermarkPosition =
  | 'top-left' | 'top-center' | 'top-right'
  | 'middle-left' | 'center' | 'middle-right'
  | 'bottom-left' | 'bottom-center' | 'bottom-right';
export const WATERMARK_POSITIONS: WatermarkPosition[] = [
  'top-left', 'top-center', 'top-right',
  'middle-left', 'center', 'middle-right',
  'bottom-left', 'bottom-center', 'bottom-right',
];
export function isWatermarkPosition(v: unknown): v is WatermarkPosition {
  return typeof v === 'string' && (WATERMARK_POSITIONS as string[]).includes(v);
}

/**
 * Where to draw a mark on a base image. sizePct is the mark's width as a percent of the base width
 * (the height follows the mark's own ratio, and is reduced if it would not fit). The gap to the
 * edge is 2% of the shorter side.
 */
export function watermarkRect(base: Size, mark: Size, position: WatermarkPosition, sizePct: number): Rect {
  const pct = clamp(Number.isFinite(sizePct) ? sizePct : 20, 1, 100);
  const margin = Math.round(Math.min(base.w, base.h) * 0.02);
  const maxW = Math.max(1, base.w - margin * 2);
  const maxH = Math.max(1, base.h - margin * 2);
  let w = (base.w * pct) / 100;
  let h = mark.w > 0 ? (w * mark.h) / mark.w : w;
  const k = Math.min(1, maxW / w, maxH / h);
  w = Math.max(1, w * k); h = Math.max(1, h * k);
  const [row, col] = position === 'center' ? ['middle', 'center'] : position.split('-').length === 2 ? position.split('-') : ['middle', 'center'];
  const x = col === 'left' ? margin : col === 'right' ? base.w - margin - w : (base.w - w) / 2;
  const y = row === 'top' ? margin : row === 'bottom' ? base.h - margin - h : (base.h - h) / 2;
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

/** Font size in pixels for a text mark so that it is about sizePct of the base width wide. */
export function watermarkFontSize(base: Size, textLength: number, sizePct: number): number {
  const pct = clamp(Number.isFinite(sizePct) ? sizePct : 20, 1, 100);
  const chars = Math.max(1, textLength);
  // An average glyph is about 0.55 em wide.
  return Math.max(8, Math.round((base.w * pct) / 100 / (chars * 0.55)));
}

export function clampOpacity(pct: number): number {
  return clamp(Number.isFinite(pct) ? pct : 100, 5, 100) / 100;
}
