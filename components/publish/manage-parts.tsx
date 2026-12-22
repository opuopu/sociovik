'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PlatformTile } from '@/components/publish/post-row';
import { TagChip } from '@/components/publish/setup-parts';
import { localInputToUtcIso, toLocalInputValue } from '@/lib/publish';
import { setPostTags, type PostTag } from '@/lib/setup-data';

const VIDEO = /\.(mp4|mov|m4v|webm|avi)(\?|#|$)/i;

/** Small preview of the first media file. Falls back to the network tile. */
export function MediaThumb({ media, platform }: { media: string[]; platform: string }) {
  const [broken, setBroken] = useState(false);
  const url = media[0];
  if (!url || broken) return <PlatformTile platform={platform} className="h-14 w-14" />;
  return (
    <span className="relative block h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-muted">
      {VIDEO.test(url)
        ? <video src={url} muted preload="metadata" className="h-full w-full object-cover" onError={() => setBroken(true)} aria-hidden="true" />
        // eslint-disable-next-line @next/next/no-img-element
        : <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" onError={() => setBroken(true)} />}
      {media.length > 1 && (
        <span className="absolute bottom-0.5 right-0.5 rounded bg-foreground/80 px-1 text-[10px] font-semibold text-background">{media.length}</span>
      )}
    </span>
  );
}

/** Choose the tags of one post. */
export function TagDialog({ workspaceId, postId, tags, current, onClose }: {
  workspaceId: string; postId: string; tags: PostTag[]; current: string[]; onClose: (saved: string[] | null) => void;
}) {
  const [chosen, setChosen] = useState<string[]>(current);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setWorking(true);
    const err = await setPostTags(workspaceId, postId, chosen);
    setWorking(false);
    if (err) setError(err); else onClose(chosen);
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !working) onClose(null); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Tags</DialogTitle>
          <DialogDescription>Tags help you find posts later. A post can have up to 10.</DialogDescription>
        </DialogHeader>
        {tags.length === 0 ? (
          <p className="text-sm text-muted-foreground">There are no tags yet. Create them under Setup, Tags.</p>
        ) : (
          <ul className="max-h-64 space-y-1 overflow-y-auto">
            {tags.map((t) => (
              <li key={t.id}>
                <label className="flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-2 hover:bg-muted">
                  <input type="checkbox" className="h-5 w-5 rounded border-input accent-primary" checked={chosen.includes(t.id)}
                    onChange={() => setChosen((c) => (c.includes(t.id) ? c.filter((x) => x !== t.id) : [...c, t.id]))} />
                  <TagChip tag={t} />
                </label>
              </li>
            ))}
          </ul>
        )}
        {error && <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onClose(null)} disabled={working}>Cancel</Button>
          <Button onClick={save} pending={working} disabled={working || tags.length === 0}>Save tags</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Pick a new time for a queued post. */
export function RescheduleDialog({ initial, onClose }: { initial: string | null; onClose: (iso: string | null) => void }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { setValue(toLocalInputValue(new Date(initial && new Date(initial).getTime() > Date.now() ? initial : Date.now() + 3_600_000))); }, [initial]);
  const save = () => {
    const iso = value ? localInputToUtcIso(value) : null;
    if (!iso || new Date(iso).getTime() < Date.now() + 60_000) { setError('Pick a time in the future.'); return; }
    onClose(iso);
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(null); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reschedule</DialogTitle>
          <DialogDescription>Choose the new date and time.</DialogDescription>
        </DialogHeader>
        <label className="block text-sm font-semibold text-foreground" htmlFor="reschedule-time">New time</label>
        <input id="reschedule-time" type="datetime-local" value={value} min={toLocalInputValue(new Date())} onChange={(e) => { setValue(e.target.value); setError(''); }}
          className="h-11 w-full rounded-lg border border-input bg-background px-3 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm" />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onClose(null)}>Cancel</Button>
          <Button onClick={save}>Reschedule</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
