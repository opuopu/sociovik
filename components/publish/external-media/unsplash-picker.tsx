'use client';

import { useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { externalSources } from './config';
import { importMedia } from './import-client';
import type { UploadedMedia } from '@/lib/media-upload';

interface Photo {
  id: string; alt: string; thumb_url: string; image_url: string; download_location: string;
  photo_url: string; author_name: string; author_url: string;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  onPick: (files: UploadedMedia[]) => void;
}

export function UnsplashPicker({ open, onOpenChange, workspaceId, onPick }: Props) {
  const [query, setQuery] = useState('');
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [busy, setBusy] = useState<'search' | string | null>(null);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState(false);
  if (!externalSources.unsplash) return null;

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    setBusy('search'); setError('');
    const { data, error: err } = await supabase.functions.invoke('unsplash-search', { body: { action: 'search', query } });
    setBusy(null); setSearched(true);
    if (err || !data?.photos) { setError(data?.error ?? 'Search failed. Try again.'); setPhotos([]); return; }
    setPhotos(data.photos);
  }

  async function choose(photo: Photo) {
    setBusy(photo.id); setError('');
    const result = await importMedia([{ url: photo.image_url, name: `Unsplash - ${photo.author_name}`, source: 'unsplash' }], workspaceId);
    if (result.errors.length) { setError(result.errors[0]); setBusy(null); return; }
    // Unsplash requires this call each time a photo is used.
    void supabase.functions.invoke('unsplash-search', { body: { action: 'download', download_location: photo.download_location } });
    setBusy(null);
    onPick(result.uploaded);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Photos from Unsplash</DialogTitle>
          <DialogDescription>Free to use. Photos are copied to your library with a credit to the photographer.</DialogDescription>
        </DialogHeader>
        <form onSubmit={search} className="flex gap-2">
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search photos, e.g. coffee shop" aria-label="Search Unsplash" maxLength={100} />
          <Button type="submit" disabled={busy === 'search' || !query.trim()}>
            {busy === 'search' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Search className="h-4 w-4" aria-hidden />}
            <span className="ml-2">Search</span>
          </Button>
        </form>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {searched && !photos.length && !error && <p className="text-sm text-muted-foreground">No photos found. Try another word.</p>}
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((p) => (
            <li key={p.id} className="space-y-1">
              <button
                type="button" onClick={() => choose(p)} disabled={busy !== null}
                className="relative block aspect-square w-full overflow-hidden rounded-md border focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
                aria-label={`Use photo: ${p.alt || 'untitled'} by ${p.author_name}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.thumb_url} alt={p.alt} loading="lazy" className="h-full w-full object-cover" />
                {busy === p.id && <span className="absolute inset-0 grid place-items-center bg-background/70"><Loader2 className="h-5 w-5 animate-spin" aria-hidden /></span>}
              </button>
              <p className="truncate text-xs text-muted-foreground">
                <a href={p.author_url} target="_blank" rel="noopener noreferrer" className="underline">{p.author_name}</a>
                {' on '}
                <a href="https://unsplash.com/?utm_source=sociovik&utm_medium=referral" target="_blank" rel="noopener noreferrer" className="underline">Unsplash</a>
              </p>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
