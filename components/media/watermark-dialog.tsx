'use client';

import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Segmented, segmentItem } from '@/components/ux/segmented';
import { AlertCircle } from 'lucide-react';
import { WATERMARK_POSITIONS, type WatermarkPosition } from '@/lib/image-geometry';
import { drawWatermark, loadImage, watermarkReady, type WatermarkSettings } from '@/lib/image-canvas';
import { DEFAULT_WATERMARK, removeWatermark, saveWatermark } from '@/lib/watermark';

export interface LibraryImage { id: string; name: string; file_url: string }

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  settings: WatermarkSettings | null;
  images: LibraryImage[];
  canEdit: boolean;
  onSaved: (s: WatermarkSettings) => void;
}

const label = (p: WatermarkPosition) => p.replace('-', ' ');

export function WatermarkDialog({ open, onOpenChange, workspaceId, settings, images, canEdit, onSaved }: Props) {
  const [s, setS] = useState<WatermarkSettings>(settings ?? DEFAULT_WATERMARK);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [previewNote, setPreviewNote] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const preview = useRef<HTMLCanvasElement>(null);

  useEffect(() => { if (open) { setS(settings ?? DEFAULT_WATERMARK); setError(''); setConfirmRemove(false); } }, [open, settings]);

  // A sample picture with the mark on it, so the settings can be judged before saving.
  useEffect(() => {
    const c = preview.current;
    if (!open || !c) return;
    let alive = true;
    (async () => {
      setPreviewNote('');
      const ctx = c.getContext('2d')!;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.fillStyle = '#5b7083';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.fillStyle = '#7f95a8';
      ctx.fillRect(0, c.height * 0.55, c.width, c.height * 0.45);
      if (!watermarkReady(s)) { setPreviewNote(s.mode === 'text' ? 'Type a text to see it here.' : 'Pick an image to see it here.'); return; }
      let mark = null;
      if (s.mode === 'image') {
        try { mark = await loadImage(s.image_url!); } catch { if (alive) setPreviewNote('This image cannot be used as a watermark.'); return; }
      }
      if (alive) await drawWatermark(ctx, { w: c.width, h: c.height }, s, mark);
    })();
    return () => { alive = false; };
  }, [open, s]);

  const set = (p: Partial<WatermarkSettings>) => setS((v) => ({ ...v, ...p }));

  const save = async () => {
    if (!canEdit) return;
    if (!watermarkReady(s) && s.apply_by_default) { setError(s.mode === 'text' ? 'Type the watermark text first.' : 'Pick the watermark image first.'); return; }
    setSaving(true); setError('');
    try { if (!watermarkReady(s)) { await removeWatermark(workspaceId); onSaved({ ...DEFAULT_WATERMARK }); } else { await saveWatermark(workspaceId, s); onSaved(s); } onOpenChange(false); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not save the watermark.'); }
    setSaving(false);
  };

  const remove = async () => {
    if (!canEdit) return;
    setSaving(true); setError('');
    try { await removeWatermark(workspaceId); onSaved({ ...DEFAULT_WATERMARK }); onOpenChange(false); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not remove the watermark.'); }
    setSaving(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!saving) onOpenChange(o); }}>
      <DialogContent className="max-h-[92dvh] w-[calc(100vw-1rem)] max-w-xl overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle>Watermark</DialogTitle>
          <DialogDescription>
            {canEdit ? 'Added to your images in the browser before they are uploaded.' : 'Only the owner or an admin can change this. You can still turn it on for an upload.'}
          </DialogDescription>
        </DialogHeader>

        <div className="relative mx-auto w-full max-w-sm overflow-hidden rounded-lg border border-border">
          <canvas ref={preview} width={480} height={300} className="block h-auto w-full" role="img" aria-label="Watermark preview" />
          {previewNote && <p className="absolute inset-x-0 top-1/2 -translate-y-1/2 px-4 text-center text-sm text-white">{previewNote}</p>}
        </div>

        <fieldset disabled={!canEdit || saving} className="space-y-4 disabled:opacity-70">
          <Segmented label="Watermark type">
            <button type="button" aria-pressed={s.mode === 'text'} onClick={() => set({ mode: 'text' })} className={segmentItem(s.mode === 'text')}>Text</button>
            <button type="button" aria-pressed={s.mode === 'image'} onClick={() => set({ mode: 'image' })} className={segmentItem(s.mode === 'image')}>Image</button>
          </Segmented>

          {s.mode === 'text' ? (
            <label className="block text-sm font-medium text-foreground">
              Text
              <Input value={s.text_value} maxLength={60} placeholder="Your brand name" onChange={(e) => set({ text_value: e.target.value })} className="mt-1.5" />
            </label>
          ) : (
            <div>
              <p className="mb-1.5 text-sm font-medium text-foreground">Image from your library</p>
              {images.length === 0 ? (
                <p className="text-sm text-muted-foreground">Upload a logo to the library first. A PNG with a clear background works best.</p>
              ) : (
                <div role="radiogroup" aria-label="Watermark image" className="grid max-h-40 grid-cols-4 gap-2 overflow-y-auto sm:grid-cols-5">
                  {images.slice(0, 40).map((im) => (
                    <button key={im.id} type="button" role="radio" aria-checked={s.image_url === im.file_url} aria-label={im.name} onClick={() => set({ image_url: im.file_url })}
                      className={`aspect-square overflow-hidden rounded-md border-2 bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${s.image_url === im.file_url ? 'border-primary' : 'border-transparent'}`}>
                      <img src={im.file_url} alt="" className="h-full w-full object-contain" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-start">
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium text-foreground">Place</legend>
              <div className="grid w-40 grid-cols-3 gap-1.5">
                {WATERMARK_POSITIONS.map((p) => (
                  <button key={p} type="button" aria-pressed={s.mark_position === p} aria-label={label(p)} onClick={() => set({ mark_position: p })}
                    className={`h-10 rounded-md border text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${s.mark_position === p ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:bg-muted'}`}>
                    <span aria-hidden="true">{s.mark_position === p ? 'WM' : ''}</span>
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="space-y-4">
              <label className="block text-sm font-medium text-foreground">
                <span className="flex justify-between"><span>Size</span><span className="text-muted-foreground">{s.size_pct}% of width</span></span>
                <input type="range" min={5} max={60} step={1} value={s.size_pct} onChange={(e) => set({ size_pct: Number(e.target.value) })} className="mt-2 h-6 w-full accent-primary" />
              </label>
              <label className="block text-sm font-medium text-foreground">
                <span className="flex justify-between"><span>Opacity</span><span className="text-muted-foreground">{s.opacity_pct}%</span></span>
                <input type="range" min={10} max={100} step={1} value={s.opacity_pct} onChange={(e) => set({ opacity_pct: Number(e.target.value) })} className="mt-2 h-6 w-full accent-primary" />
              </label>
            </div>
          </div>

          <label className="flex items-center justify-between gap-3 text-sm font-medium text-foreground">
            Turn it on for every upload by default
            <Switch checked={s.apply_by_default} onCheckedChange={(v) => set({ apply_by_default: v })} />
          </label>
        </fieldset>

        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-lg bg-destructive-soft p-3 text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {error}
          </div>
        )}

        {confirmRemove && (
          <div role="alertdialog" aria-label="Remove watermark" className="space-y-2 rounded-lg border border-border p-3 text-sm">
            <p>Remove the watermark? New uploads will not get a mark. Files already uploaded keep theirs.</p>
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setConfirmRemove(false)} disabled={saving}>Keep it</Button>
              <Button type="button" size="sm" variant="destructive" onClick={remove} disabled={saving}>{saving ? 'Removing…' : 'Remove'}</Button>
            </div>
          </div>
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {canEdit && settings && watermarkReady(settings) && !confirmRemove && (
            <Button type="button" variant="ghost" className="text-destructive sm:mr-auto" onClick={() => setConfirmRemove(true)} disabled={saving}>Remove watermark</Button>
          )}
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>{canEdit ? 'Cancel' : 'Close'}</Button>
          {canEdit && <Button type="button" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save watermark'}</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
