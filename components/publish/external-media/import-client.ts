import { supabase } from '@/lib/supabase';
import type { UploadedMedia } from '@/lib/media-upload';

export type ImportSource = 'unsplash' | 'google_drive' | 'dropbox' | 'canva';

export interface ImportItem {
  url: string;
  name: string;
  source: ImportSource;
  bearerToken?: string;
}

async function errorText(error: unknown, fallback: string): Promise<string> {
  const res = (error as { context?: Response })?.context;
  if (res && typeof res.json === 'function') {
    const body = await res.json().catch(() => null);
    if (body?.error) return String(body.error);
  }
  return fallback;
}

/** Copies each file into our storage on the server. Never throws. */
export async function importMedia(
  items: ImportItem[], workspaceId: string, onProgress?: (done: number, total: number) => void,
): Promise<{ uploaded: UploadedMedia[]; errors: string[] }> {
  const out = { uploaded: [] as UploadedMedia[], errors: [] as string[] };
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const { data, error } = await supabase.functions.invoke('media-import', {
      body: { workspace_id: workspaceId, url: item.url, name: item.name, source: item.source, bearer_token: item.bearerToken },
    });
    if (error || !data?.file_url) out.errors.push(`${item.name}: ${await errorText(error, 'could not be imported.')}`);
    else out.uploaded.push(data as UploadedMedia);
    onProgress?.(i + 1, items.length);
  }
  return out;
}
