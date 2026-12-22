'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { ChevronDown, Loader2, Globe } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { UploadedMedia } from '@/lib/media-upload';
import { externalSources } from './config';
import { importMedia, type ImportItem } from './import-client';
import { UnsplashPicker } from './unsplash-picker';
import { pickFromGoogleDrive } from './google-drive-picker';
import { pickFromDropbox } from './dropbox-chooser';
import { connectCanva, exportCanvaDesign, startCanvaDesign } from './canva-design';

interface Props {
  workspaceId: string;
  /** Called with library items that are already copied into our storage. */
  onPick: (files: UploadedMedia[]) => void;
  disabled?: boolean;
}

/** "Add media from external sources". Always shown; sources without a key say so and show a toast. */
export function ExternalMediaMenu({ workspaceId, onPick, disabled }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [unsplash, setUnsplash] = useState(false);
  const [canvaDesign, setCanvaDesign] = useState<{ token: string; id: string } | null>(null);

  async function run(label: string, pick: () => Promise<ImportItem[]>) {
    setBusy(label);
    try {
      const items = await pick();
      if (!items.length) return;
      const result = await importMedia(items, workspaceId);
      if (result.uploaded.length) { onPick(result.uploaded); toast.success(`${result.uploaded.length} file${result.uploaded.length === 1 ? '' : 's'} added from ${label}`); }
      result.errors.forEach((m) => toast.error(m));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : `Could not use ${label}.`);
    } finally {
      setBusy(null);
    }
  }

  async function designInCanva() {
    setBusy('Canva');
    try {
      const token = await connectCanva();
      setCanvaDesign({ token, id: await startCanvaDesign(token) });
      toast.info('Finish your design in Canva, then choose "Import from Canva" here.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open Canva.');
    } finally {
      setBusy(null);
    }
  }

  const notSetUp = (name: string) => toast.error(`${name} is not connected yet. Ask your admin to add the key.`);
  const sources = [
    { name: 'Unsplash', label: 'Unsplash photos', on: externalSources.unsplash, action: () => setUnsplash(true) },
    { name: 'Google Drive', label: 'Google Drive', on: externalSources.googleDrive, action: () => void run('Google Drive', pickFromGoogleDrive) },
    { name: 'Dropbox', label: 'Dropbox', on: externalSources.dropbox, action: () => void run('Dropbox', pickFromDropbox) },
    { name: 'Canva', label: 'Design in Canva', on: externalSources.canva, action: () => void designInCanva() },
  ];

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" size="sm" disabled={disabled || busy !== null}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Globe className="mr-2 h-4 w-4" aria-hidden />}
            {busy ? `Adding from ${busy}…` : 'External media'}
            <ChevronDown className="ml-2 h-4 w-4" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {sources.map((src) => (
            <DropdownMenuItem key={src.name} onSelect={() => (src.on ? src.action() : notSetUp(src.name))}>
              {src.label}
              {!src.on && <span className="ml-2 text-xs text-muted-foreground">Not set up yet</span>}
            </DropdownMenuItem>
          ))}
          {externalSources.canva && canvaDesign && (
            <DropdownMenuItem onSelect={() => run('Canva', () => exportCanvaDesign(canvaDesign.token, canvaDesign.id))}>Import from Canva</DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <UnsplashPicker open={unsplash} onOpenChange={setUnsplash} workspaceId={workspaceId} onPick={onPick} />
    </>
  );
}
