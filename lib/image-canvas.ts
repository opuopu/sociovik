// Browser-only canvas work for the image editor and the watermark. The maths is in image-geometry.ts.
import {
  clampOpacity, filterValue, rotatedSize, scaleToMax, toImageRect, watermarkFontSize, watermarkRect,
  type Rect, type Size, type WatermarkPosition,
} from '@/lib/image-geometry';

export const MAX_SIDE = 4096; // longest side we will draw; larger photos are scaled down
const FONT = '700 {px}px Montserrat, system-ui, sans-serif';

export interface TextMark { text: string; color: string; position: WatermarkPosition; sizePct: number }

export interface Edits {
  turns: number;          // quarter turns, clockwise
  flipH: boolean;
  flipV: boolean;
  brightness: number;     // -100..100
  contrast: number;       // -100..100
  text: TextMark | null;
  crop: Rect | null;      // in pixels of the turned image (see turnedSize), null = whole image
}

export const NO_EDITS: Edits = { turns: 0, flipH: false, flipV: false, brightness: 0, contrast: 0, text: null, crop: null };

export function loadImage(src: Blob | string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    let objectUrl: string | null = null;
    // Library files come from storage on another address: the canvas must not be tainted.
    if (typeof src === 'string') img.crossOrigin = 'anonymous';
    else objectUrl = URL.createObjectURL(src);
    img.onload = () => { if (objectUrl) URL.revokeObjectURL(objectUrl); resolve(img); };
    img.onerror = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      reject(new Error('The image could not be opened. It may be blocked from editing or damaged.'));
    };
    img.src = objectUrl ?? (src as string);
  });
}

export function sourceSize(img: HTMLImageElement): Size {
  return scaleToMax({ w: img.naturalWidth || img.width, h: img.naturalHeight || img.height }, MAX_SIDE);
}

export function turnedSize(img: HTMLImageElement, turns: number): Size {
  return rotatedSize(sourceSize(img), turns);
}

function newCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/** Safari without ctx.filter: change brightness and contrast on the pixels. */
function adjustPixels(ctx: CanvasRenderingContext2D, w: number, h: number, brightness: number, contrast: number) {
  const data = ctx.getImageData(0, 0, w, h);
  const b = 1 + brightness / 100;
  const c = 1 + contrast / 100;
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    for (let k = 0; k < 3; k++) px[i + k] = Math.max(0, Math.min(255, (px[i + k] * b - 128) * c + 128));
  }
  ctx.putImageData(data, 0, 0);
}

export function drawTextMark(
  ctx: CanvasRenderingContext2D, base: Size, text: string, color: string,
  position: WatermarkPosition, sizePct: number, opacity = 1,
) {
  const clean = text.trim();
  if (!clean) return;
  let fs = watermarkFontSize(base, clean.length, sizePct);
  ctx.font = FONT.replace('{px}', String(fs));
  const measured = ctx.measureText(clean).width || 1;
  // Make the text exactly sizePct of the width (within the limits of the watermark maths).
  fs = Math.max(8, Math.round(fs * ((base.w * sizePct) / 100 / measured)));
  ctx.font = FONT.replace('{px}', String(fs));
  const w = ctx.measureText(clean).width;
  const rect = watermarkRect(base, { w, h: fs * 1.2 }, position, (w / base.w) * 100);
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = Math.max(2, fs / 10);
  ctx.fillStyle = color;
  ctx.fillText(clean, rect.x, rect.y + rect.h / 2);
  ctx.restore();
}

/** The image turned, flipped, adjusted and with the text on it, not yet cropped. */
export function renderTurned(img: HTMLImageElement, edits: Edits, maxSide?: number): HTMLCanvasElement {
  const src = sourceSize(img);
  const turned = rotatedSize(src, edits.turns);
  const k = maxSide ? Math.min(1, maxSide / Math.max(turned.w, turned.h)) : 1;
  const canvas = newCanvas(turned.w * k, turned.h * k);
  const ctx = canvas.getContext('2d')!;
  const hasFilter = edits.brightness !== 0 || edits.contrast !== 0;
  const filterOk = 'filter' in ctx;
  if (hasFilter && filterOk) ctx.filter = filterValue(edits.brightness, edits.contrast);
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((((edits.turns % 4) + 4) % 4) * (Math.PI / 2));
  ctx.scale(edits.flipH ? -1 : 1, edits.flipV ? -1 : 1);
  const dw = src.w * k;
  const dh = src.h * k;
  ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();
  if (hasFilter && !filterOk) adjustPixels(ctx, canvas.width, canvas.height, edits.brightness, edits.contrast);
  if (edits.text) {
    ctx.filter = 'none';
    drawTextMark(ctx, { w: canvas.width, h: canvas.height }, edits.text.text, edits.text.color, edits.text.position, edits.text.sizePct);
  }
  return canvas;
}

/** The finished image: turned, adjusted, text added, then cropped. */
export function renderFinal(img: HTMLImageElement, edits: Edits): HTMLCanvasElement {
  const turned = renderTurned(img, edits);
  if (!edits.crop) return turned;
  const r = toImageRect(edits.crop, 1, { w: turned.width, h: turned.height });
  const out = newCanvas(r.w, r.h);
  out.getContext('2d')!.drawImage(turned, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  return out;
}

export function canvasToFile(canvas: HTMLCanvasElement, name: string, keepPng: boolean): Promise<File> {
  const mime = keepPng ? 'image/png' : 'image/jpeg';
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) { reject(new Error('The edited image could not be saved. Try a smaller image.')); return; }
      resolve(new File([blob], name, { type: mime }));
    }, mime, 0.92);
  });
}

/** "photo.jpg" -> "photo-edited.jpg". The extension follows the new type. */
export function editedName(name: string, keepPng: boolean, suffix = 'edited'): string {
  const base = name.replace(/\.[A-Za-z0-9]{1,5}$/, '').slice(0, 150) || 'image';
  return `${base}-${suffix}.${keepPng ? 'png' : 'jpg'}`;
}

// ---- Watermark ----

export interface WatermarkSettings {
  mode: 'text' | 'image';
  text_value: string;
  image_url: string | null;
  mark_position: WatermarkPosition;
  size_pct: number;
  opacity_pct: number;
  apply_by_default: boolean;
}

/** True when the settings contain something to draw. */
export function watermarkReady(s: WatermarkSettings | null): boolean {
  if (!s) return false;
  return s.mode === 'text' ? s.text_value.trim().length > 0 : !!s.image_url;
}

export async function drawWatermark(
  ctx: CanvasRenderingContext2D, base: Size, s: WatermarkSettings, markImage?: HTMLImageElement | null,
) {
  const opacity = clampOpacity(s.opacity_pct);
  if (s.mode === 'text') {
    drawTextMark(ctx, base, s.text_value, '#ffffff', s.mark_position, s.size_pct, opacity);
    return;
  }
  if (!markImage) return;
  const rect = watermarkRect(base, { w: markImage.naturalWidth, h: markImage.naturalHeight }, s.mark_position, s.size_pct);
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.drawImage(markImage, rect.x, rect.y, rect.w, rect.h);
  ctx.restore();
}

const isPng = (f: File) => f.type === 'image/png';

/**
 * Put the watermark on one image file and return a new file. Files that are not still pictures
 * (video, GIF) come back unchanged. Throws a plain message if the mark cannot be drawn.
 */
export async function watermarkFile(file: File, s: WatermarkSettings, markImage?: HTMLImageElement | null): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  const img = await loadImage(file);
  const size = sourceSize(img);
  const canvas = newCanvas(size.w, size.h);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  await drawWatermark(ctx, { w: canvas.width, h: canvas.height }, s, markImage);
  const png = isPng(file);
  return canvasToFile(canvas, png ? file.name.replace(/\.[A-Za-z0-9]{1,5}$/, '') + '.png' : file.name.replace(/\.[A-Za-z0-9]{1,5}$/, '') + '.jpg', png);
}

/** Watermark a list of files. Returns the new list and a list of plain error messages. */
export async function watermarkFiles(files: File[], s: WatermarkSettings): Promise<{ files: File[]; errors: string[] }> {
  const out: File[] = [];
  const errors: string[] = [];
  let mark: HTMLImageElement | null = null;
  if (s.mode === 'image' && s.image_url) {
    try { mark = await loadImage(s.image_url); }
    catch { return { files: [], errors: ['The watermark image could not be loaded, so nothing was uploaded. Check the watermark setting.'] }; }
  }
  for (const f of files) {
    try { out.push(await watermarkFile(f, s, mark)); }
    catch (err) { errors.push(`${f.name}: ${err instanceof Error ? err.message : 'the watermark could not be added.'}`); }
  }
  return { files: out, errors };
}
