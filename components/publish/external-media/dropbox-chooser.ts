import { loadScript } from './config';
import type { ImportItem } from './import-client';

interface DropboxFile { name: string; link: string }
declare global {
  interface Window { Dropbox?: { choose(o: { success(f: DropboxFile[]): void; cancel(): void; linkType: 'direct'; multiselect: boolean; extensions: string[]; sizeLimit: number }): void } }
}

/** Opens the Dropbox Chooser. Resolves with the chosen files (temporary direct links), or [] when closed. */
export async function pickFromDropbox(): Promise<ImportItem[]> {
  await loadScript('https://www.dropbox.com/static/api/2/dropins.js', {
    id: 'dropboxjs', 'data-app-key': process.env.NEXT_PUBLIC_DROPBOX_APP_KEY!,
  });
  return new Promise<ImportItem[]>((resolve) => {
    window.Dropbox!.choose({
      linkType: 'direct', multiselect: true, sizeLimit: 50 * 1024 * 1024,
      extensions: ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.mp4', '.mov'],
      success: (files) => resolve(files.map((f) => ({ url: f.link, name: f.name, source: 'dropbox' as const }))),
      cancel: () => resolve([]),
    });
  });
}
