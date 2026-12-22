'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Segmented, segmentItem } from '@/components/ux/segmented';
import { Spinner } from '@/components/ux/spinner';
import { FlipHorizontal2, FlipVertical2, RotateCcw, RotateCw, AlertCircle } from 'lucide-react';
import {
  ASPECTS, WATERMARK_POSITIONS, aspectRatio, applyAspect, fitAspect, moveRect, resizeRect,
  type AspectKey, type Handle, type Rect, type Size, type WatermarkPosition,
} from '@/lib/image-geometry';
import {
  NO_EDITS, canvasToFile, editedName, loadImage, renderFinal, renderTurned, turnedSize, type Edits,
} from '@/lib/image-canvas';

/** What to edit: a library image by address, or a file that is attached but not uploaded yet. */
export interface EditorSource { name: string; url?: string; file?: File }

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  source: EditorSource | null;
  /** Gets the new file. The original is never changed. Throw an Error to show a message in the dialog. */
  onSave: (file: File) => Promise<void>;
}

type Tab = 'crop' | 'adjust' | 'text';
const KEY_STEP = 8; // image pixels per arrow key press

const cacheSafe = (url: string) => url + (url.includes('?') ? '&' : '?') + 'edit=1';
const POSITION_LABEL = (p: WatermarkPosition) => p.replace('-', ' ');

export function ImageEditorDialog({ open, onOpenChange, source, onSave }: Props) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [loadError, setLoadError] = useState('');
  const [edits, setEdits] = useState<Edits>(NO_EDITS);
  const [aspect, setAspect] = useState<AspectKey>('free');
  const [crop, setCrop] = useState<Rect>({ x: 0, y: 0, w: 1, h: 1 });
  const [tab, setTab] = useState<Tab>('crop');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [shownWidth, setShownWidth] = useState(0);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const bounds: Size = useMemo(() => (img ? turnedSize(img, edits.turns) : { w: 1, h: 1 }), [img, edits.turns]);
  const scale = shownWidth > 0 ? shownWidth / bounds.w : 1; // screen pixels per image pixel

  // Load the picture each time the dialog opens.
  useEffect(() => {
    if (!open || !source) return;
    let alive = true;
    setImg(null); setLoadError(''); setError(''); setEdits(NO_EDITS); setAspect('free'); setTab('crop');
    loadImage(source.file ?? cacheSafe(source.url ?? '')).then((loaded) => {
      if (!alive) return;
      const size = turnedSize(loaded, 0);
      setCrop({ x: 0, y: 0, w: size.w, h: size.h });
      setImg(loaded);
    }).catch((e) => { if (alive) setLoadError(e instanceof Error ? e.message : 'The image could not be opened.'); });
    return () => { alive = false; };
  }, [open, source]);

  // Draw the preview whenever the picture or the look changes (the crop frame is a separate layer).
  const { turns, flipH, flipV, brightness, contrast, text } = edits;
  useEffect(() => {
    const target = previewRef.current;
    if (!img || !target) return;
    const drawn = renderTurned(img, { ...NO_EDITS, turns, flipH, flipV, brightness, contrast, text }, 1000);
    target.width = drawn.width; target.height = drawn.height;
    target.getContext('2d')!.drawImage(drawn, 0, 0);
  }, [img, turns, flipH, flipV, brightness, contrast, text, shownWidth]);

  // Follow the width of the preview so the crop frame lines up with it.
  useEffect(() => {
    const el = previewRef.current;
    if (!el || !img) return;
    const measure = () => setShownWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [img]);

  const patch = (p: Partial<Edits>) => setEdits((e) => ({ ...e, ...p }));

  const turn = (dir: 1 | -1) => {
    if (!img) return;
    const next = turns + dir;
    const size = turnedSize(img, next);
    patch({ turns: next });
    setCrop(fitAspect(size, aspectRatio(aspect)));
  };

  const chooseAspect = (key: AspectKey) => {
    setAspect(key);
    setCrop((c) => applyAspect(c, bounds, aspectRatio(key)));
  };

  // Pointer drag on the frame or a corner.
  const drag = useRef<{ kind: 'move' | Handle; sx: number; sy: number; start: Rect } | null>(null);
  const onPointerDown = (kind: 'move' | Handle) => (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { kind, sx: e.clientX, sy: e.clientY, start: crop };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.sx) / scale;
    const dy = (e.clientY - d.sy) / scale;
    setCrop(d.kind === 'move' ? moveRect(d.start, dx, dy, bounds) : resizeRect(d.start, d.kind, dx, dy, bounds, aspectRatio(aspect)));
  };
  const onPointerUp = () => { drag.current = null; };

  const onFrameKey = (e: React.KeyboardEvent) => {
    const dir: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const d = dir[e.key];
    if (!d) return;
    e.preventDefault();
    const dx = d[0] * KEY_STEP;
    const dy = d[1] * KEY_STEP;
    setCrop((c) => (e.shiftKey ? resizeRect(c, 'se', dx, dy, bounds, aspectRatio(aspect)) : moveRect(c, dx, dy, bounds)));
  };

  const cropped = img != null && (Math.round(crop.w) < bounds.w || Math.round(crop.h) < bounds.h);
  const changed = cropped || turns % 4 !== 0 || flipH || flipV || brightness !== 0 || contrast !== 0 || !!text?.text.trim();

  const save = useCallback(async () => {
    if (!img || !source || saving) return;
    setSaving(true); setError('');
    try {
      const keepPng = (source.file?.type ?? '') === 'image/png' || /\.png(\?|$)/i.test(source.url ?? source.name);
      const canvas = renderFinal(img, { ...edits, crop: cropped ? crop : null });
      const file = await canvasToFile(canvas, editedName(source.name, keepPng), keepPng);
      await onSave(file);
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the image.');
    }
    setSaving(false);
  }, [img, source, saving, edits, cropped, crop, onSave, onOpenChange]);

  const textMark = edits.text ?? { text: '', color: '#ffffff', position: 'bottom-center' as WatermarkPosition, sizePct: 40 };
  const setText = (p: Partial<typeof textMark>) => patch({ text: { ...textMark, ...p } });

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!saving) onOpenChange(o); }}>
      <DialogContent className="max-h-[92dvh] w-[calc(100vw-1rem)] max-w-3xl overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle>Edit image</DialogTitle>
          <DialogDescription>Your changes are saved as a new image. The original stays in the library.</DialogDescription>
        </DialogHeader>

        {loadError ? (
          <div role="alert" className="flex items-start gap-2 rounded-lg bg-destructive-soft p-3 text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {loadError}
          </div>
        ) : !img ? (
          <div className="flex justify-center py-16"><Spinner label="Opening image" className="h-6 w-6" /></div>
        ) : (
          <>
            <div ref={stageRef} className="relative mx-auto w-fit max-w-full select-none overflow-hidden rounded-lg bg-muted">
              <canvas ref={previewRef} className="block max-h-[46dvh] max-w-full" aria-label="Image preview" role="img" />
              {tab === 'crop' && shownWidth > 0 && (
                <div
                  tabIndex={0}
                  role="group"
                  aria-label={`Crop area, ${Math.round(crop.w)} by ${Math.round(crop.h)} pixels. Arrow keys move it. Shift and arrow keys change its size.`}
                  onKeyDown={onFrameKey}
                  onPointerDown={onPointerDown('move')}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={onPointerUp}
                  className="absolute cursor-move touch-none border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.5)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  style={{ left: crop.x * scale, top: crop.y * scale, width: crop.w * scale, height: crop.h * scale }}
                >
                  {(['nw', 'ne', 'sw', 'se'] as Handle[]).map((h) => (
                    <span
                      key={h}
                      aria-hidden="true"
                      onPointerDown={onPointerDown(h)}
                      onPointerMove={onPointerMove}
                      onPointerUp={onPointerUp}
                      onPointerCancel={onPointerUp}
                      className={`absolute h-6 w-6 touch-none rounded-sm border-2 border-white bg-primary ${h === 'nw' ? '-left-3 -top-3 cursor-nwse-resize' : h === 'ne' ? '-right-3 -top-3 cursor-nesw-resize' : h === 'sw' ? '-bottom-3 -left-3 cursor-nesw-resize' : '-bottom-3 -right-3 cursor-nwse-resize'}`}
                    />
                  ))}
                </div>
              )}
            </div>

            <Segmented label="Editor tools" className="mx-auto">
              {([['crop', 'Crop and turn'], ['adjust', 'Light'], ['text', 'Text']] as [Tab, string][]).map(([k, label]) => (
                <button key={k} type="button" onClick={() => setTab(k)} aria-pressed={tab === k} className={segmentItem(tab === k)}>{label}</button>
              ))}
            </Segmented>

            {tab === 'crop' && (
              <div className="space-y-4">
                <Segmented label="Crop shape" className="max-w-full">
                  {ASPECTS.map((a) => (
                    <button key={a.key} type="button" onClick={() => chooseAspect(a.key)} aria-pressed={aspect === a.key} className={segmentItem(aspect === a.key, 'px-2.5 sm:px-3')}>{a.label}</button>
                  ))}
                </Segmented>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" onClick={() => turn(-1)} aria-label="Turn left"><RotateCcw className="mr-1.5 h-4 w-4" aria-hidden="true" />Left</Button>
                  <Button type="button" variant="outline" onClick={() => turn(1)} aria-label="Turn right"><RotateCw className="mr-1.5 h-4 w-4" aria-hidden="true" />Right</Button>
                  <Button type="button" variant="outline" aria-pressed={flipH} onClick={() => patch({ flipH: !flipH })} aria-label="Flip left to right"><FlipHorizontal2 className="mr-1.5 h-4 w-4" aria-hidden="true" />Flip</Button>
                  <Button type="button" variant="outline" aria-pressed={flipV} onClick={() => patch({ flipV: !flipV })} aria-label="Flip top to bottom"><FlipVertical2 className="mr-1.5 h-4 w-4" aria-hidden="true" />Flip</Button>
                </div>
                <p className="text-xs text-muted-foreground">Drag the frame or its corners. With the keyboard: arrow keys move it, Shift and arrow keys change its size.</p>
              </div>
            )}

            {tab === 'adjust' && (
              <div className="space-y-4">
                {([['Brightness', brightness, (v: number) => patch({ brightness: v })], ['Contrast', contrast, (v: number) => patch({ contrast: v })]] as [string, number, (v: number) => void][]).map(([label, value, set]) => (
                  <label key={label} className="block text-sm font-medium text-foreground">
                    <span className="flex justify-between"><span>{label}</span><span className="text-muted-foreground">{value}</span></span>
                    <input type="range" min={-100} max={100} step={1} value={value} onChange={(e) => set(Number(e.target.value))} className="mt-2 h-6 w-full accent-primary" />
                  </label>
                ))}
                <Button type="button" variant="outline" onClick={() => patch({ brightness: 0, contrast: 0 })} disabled={brightness === 0 && contrast === 0}>Reset light</Button>
              </div>
            )}

            {tab === 'text' && (
              <div className="space-y-4">
                <label className="block text-sm font-medium text-foreground">
                  Text on the image
                  <Input value={textMark.text} maxLength={80} placeholder="Type a short text" onChange={(e) => setText({ text: e.target.value })} className="mt-1.5" />
                </label>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-medium text-foreground">
                    <span className="flex justify-between"><span>Size</span><span className="text-muted-foreground">{textMark.sizePct}% of width</span></span>
                    <input type="range" min={10} max={90} step={1} value={textMark.sizePct} onChange={(e) => setText({ sizePct: Number(e.target.value) })} className="mt-2 h-6 w-full accent-primary" />
                  </label>
                  <label className="flex items-center gap-3 text-sm font-medium text-foreground">
                    Colour
                    <input type="color" value={textMark.color} onChange={(e) => setText({ color: e.target.value })} aria-label="Text colour" className="h-10 w-14 cursor-pointer rounded-md border border-border bg-background p-1" />
                  </label>
                </div>
                <fieldset>
                  <legend className="mb-1.5 text-sm font-medium text-foreground">Place</legend>
                  <div className="grid w-40 grid-cols-3 gap-1.5">
                    {WATERMARK_POSITIONS.map((p) => (
                      <button key={p} type="button" aria-pressed={textMark.position === p} aria-label={POSITION_LABEL(p)} onClick={() => setText({ position: p })}
                        className={`h-10 rounded-md border text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${textMark.position === p ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:bg-muted'}`}>
                        <span aria-hidden="true">{textMark.position === p ? 'Aa' : ''}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>
              </div>
            )}
          </>
        )}

        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-lg bg-destructive-soft p-3 text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {error}
          </div>
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button type="button" onClick={save} disabled={!img || !changed || saving}>
            {saving ? 'Saving…' : 'Save as new image'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
