import { supabase } from '@/lib/supabase';
import { checkMedia, mediaPath, ownMediaPath, rememberVideoDuration, SIGNATURE_BYTES } from '@/lib/media-checks';
import { CHUNK_BYTES, resumableUpload } from '@/lib/resumable-upload';

const BUCKET = 'post-media';

export interface UploadedMedia {
  id: string;
  name: string;
  file_url: string;
}

export interface UploadResult {
  uploaded: UploadedMedia[];
  errors: string[];
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String((err as { message?: unknown })?.message ?? err);
}

function storageError(err: unknown): string {
  const msg = message(err);
  if (/bucket not found/i.test(msg)) return 'uploads are not set up on the server yet.';
  if (/row-level security|unauthorized|jwt/i.test(msg)) return 'you are not allowed to upload. Log in again and retry.';
  if (/exceeded the maximum|maximum size exceeded|too large/i.test(msg)) return 'the file is too large for the server.';
  if (/failed to fetch|network/i.test(msg)) return 'the connection was lost. Try again.';
  return msg;
}

async function accessToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error('unauthorized');
  return data.session.access_token;
}

/** Length of a video file in seconds, or null when the browser cannot read it. */
function readVideoDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(file);
    let timer: ReturnType<typeof setTimeout>;
    const done = (seconds: number | null) => {
      clearTimeout(timer);
      video.removeAttribute('src');
      URL.revokeObjectURL(url);
      resolve(seconds);
    };
    timer = setTimeout(() => done(null), 10_000);
    video.preload = 'metadata';
    video.onloadedmetadata = () => done(Number.isFinite(video.duration) ? video.duration : null);
    video.onerror = () => done(null);
    video.src = url;
  });
}

async function uploadOne(
  file: File, userId: string, workspaceId: string, onProgress?: (done: number) => void,
): Promise<UploadedMedia> {
  const head = new Uint8Array(await file.slice(0, SIGNATURE_BYTES).arrayBuffer());
  const check = checkMedia(file, head);
  if (!check.ok) throw new Error(check.error);

  const duration = check.mime.startsWith('video/') ? await readVideoDuration(file) : null;

  const bucket = supabase.storage.from(BUCKET);
  const path = mediaPath(userId, check.mime, crypto.randomUUID());
  // The stored type is the detected one, never the one the browser claimed.
  if (file.size > CHUNK_BYTES) {
    await resumableUpload(file, {
      endpoint: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/upload/resumable`,
      apiKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      bucket: BUCKET,
      path,
      contentType: check.mime,
      getToken: accessToken,
      onProgress,
    });
  } else {
    const { error: upErr } = await bucket.upload(path, file.slice(0, file.size, check.mime), {
      contentType: check.mime,
      upsert: false,
    });
    if (upErr) throw new Error(`${file.name}: ${storageError(upErr)}`);
  }

  const { data, error } = await supabase.from('media_library').insert({
    workspace_id: workspaceId,
    name: file.name.slice(0, 200),
    file_url: bucket.getPublicUrl(path).data.publicUrl,
    file_type: check.mime.startsWith('video/') ? 'video' : 'image',
    mime_type: check.mime,
    file_size_bytes: file.size,
    uploaded_by: userId,
  }).select('id, name, file_url').single();
  if (error || !data) {
    // Do not leave a file behind that nobody can see or delete.
    const { error: undoErr } = await bucket.remove([path]);
    throw new Error(`${file.name}: could not be saved to the library (${error?.message ?? 'no reply'}).${undoErr ? ' The uploaded file could not be cleaned up.' : ''}`);
  }
  if (duration) rememberVideoDuration((data as UploadedMedia).file_url, duration);
  return data as UploadedMedia;
}

/**
 * Upload files one by one and add them to the workspace library. Never throws.
 * `onProgress` gets the percentage of all files together.
 */
export async function uploadMedia(
  files: File[], userId: string, workspaceId: string, onProgress?: (percent: number) => void,
): Promise<UploadResult> {
  const total = files.reduce((sum, f) => sum + f.size, 0) || 1;
  let finished = 0;
  const report = (bytes: number) => onProgress?.(Math.min(100, Math.round((bytes / total) * 100)));
  const result: UploadResult = { uploaded: [], errors: [] };
  for (const file of files) {
    try {
      result.uploaded.push(await uploadOne(file, userId, workspaceId, (done) => report(finished + done * file.size)));
    } catch (err) {
      const msg = message(err);
      result.errors.push(msg.startsWith(`${file.name}: `) ? msg : `${file.name}: ${storageError(err)}`);
    }
    finished += file.size;
    report(finished);
  }
  return result;
}

/**
 * Delete a library item and its uploaded file. Throws with a clear message.
 * Returns a notice when only the library entry could be removed: a user can
 * delete files only from their own folder.
 */
export async function deleteMedia(
  item: { id: string; file_url: string; uploaded_by: string | null },
  userId: string,
): Promise<string | null> {
  const bucket = supabase.storage.from(BUCKET);
  const publicBase = bucket.getPublicUrl('x').data.publicUrl.slice(0, -1);
  // Both must match, so an entry someone else made cannot be used to delete this user's file.
  const path = item.uploaded_by === userId ? ownMediaPath(item.file_url, publicBase, userId) : null;

  // File first: if the second step fails, the entry is still there to retry with.
  if (path) {
    const { data, error } = await bucket.remove([path]);
    if (error) throw new Error(`Could not delete the file: ${message(error)}`);
    if (!data?.length) {
      // Nothing removed: fine if it was already gone, an error if it is still stored.
      const { data: left, error: listErr } = await bucket.list(userId, { search: path.split('/')[1] });
      if (listErr || left?.length) throw new Error('Could not delete the file. It may be used by a post that is waiting for approval or scheduled.');
    }
  }

  const { data: rows, error } = await supabase.from('media_library').delete().eq('id', item.id).select('id');
  if (error) throw new Error(`Could not delete the library entry: ${error.message}`);
  if (!rows?.length) throw new Error('You can only delete media you added. Ask a workspace admin or manager.');

  return !path && item.file_url.startsWith(publicBase)
    ? 'Removed from the library. The file itself was uploaded by someone else, so its link still works.'
    : null;
}
