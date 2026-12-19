// Resumable (TUS) upload to Supabase Storage. No browser or Supabase imports, so it
// can be tested on its own.

/** Supabase Storage requires exactly this chunk size. */
export const CHUNK_BYTES = 6 * 1024 * 1024;
const MAX_FAILURES = 5;

export interface ResumableOptions {
  /** <project url>/storage/v1/upload/resumable */
  endpoint: string;
  bucket: string;
  path: string;
  contentType: string;
  apiKey: string;
  /** Called for every request, because a long upload can outlive one access token. */
  getToken: () => Promise<string>;
  /** Fraction from 0 to 1. */
  onProgress?: (done: number) => void;
  fetchFn?: typeof fetch;
  wait?: (ms: number) => Promise<void>;
}

function base64(text: string): string {
  return btoa(Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join(''));
}

function readOffset(res: Response, size: number): number | null {
  const raw = res.headers.get('upload-offset');
  const value = raw === null || raw === '' ? NaN : Number(raw);
  return Number.isInteger(value) && value >= 0 && value <= size ? value : null;
}

const canRetry = (status: number) => status === 409 || status === 423 || status === 429 || status >= 500;

/** Upload `file` in chunks. After a lost connection it continues from the last stored byte. */
export async function resumableUpload(file: Blob, o: ResumableOptions): Promise<void> {
  const send = o.fetchFn ?? ((url: RequestInfo | URL, init?: RequestInit) => fetch(url, init));
  const wait = o.wait ?? ((ms: number) => new Promise<void>((r) => { setTimeout(r, ms); }));
  const headers = async (extra: Record<string, string> = {}) => ({
    authorization: `Bearer ${await o.getToken()}`,
    apikey: o.apiKey,
    'Tus-Resumable': '1.0.0',
    ...extra,
  });
  const refuse = async (res: Response): Promise<Error> => {
    if (res.status === 413) return new Error('the file is too large for the server.');
    const text = (await res.text().catch(() => '')).slice(0, 200);
    return new Error(text || `the upload failed (HTTP ${res.status}).`);
  };

  const metadata = { bucketName: o.bucket, objectName: o.path, contentType: o.contentType, cacheControl: '3600' };
  const created = await send(o.endpoint, {
    method: 'POST',
    headers: await headers({
      'Upload-Length': String(file.size),
      'Upload-Metadata': Object.entries(metadata).map(([k, v]) => `${k} ${base64(v)}`).join(','),
    }),
  });
  if (!created.ok) throw await refuse(created);
  const location = created.headers.get('location');
  if (!location) throw new Error('the server did not start the upload.');
  const target = new URL(location, o.endpoint);
  // The access token goes to this address, so it must be our own server.
  if (target.origin !== new URL(o.endpoint).origin) throw new Error('the server returned an unexpected upload address.');

  let offset = 0;
  let failures = 0;
  let askOffset = false;
  while (offset < file.size) {
    let res: Response | null = null;
    try {
      res = askOffset
        ? await send(target.href, { method: 'HEAD', headers: await headers() })
        : await send(target.href, {
          method: 'PATCH',
          headers: await headers({ 'Upload-Offset': String(offset), 'Content-Type': 'application/offset+octet-stream' }),
          body: file.slice(offset, offset + CHUNK_BYTES),
        });
    } catch {
      // connection lost: handled below
    }
    if (res && !res.ok && !canRetry(res.status)) throw await refuse(res);

    const next = res?.ok ? readOffset(res, file.size) : null;
    if (next !== null && (askOffset || next > offset)) {
      if (next > offset) failures = 0;
      offset = next;
      askOffset = false;
      o.onProgress?.(offset / file.size);
      continue;
    }
    failures += 1;
    if (failures >= MAX_FAILURES) throw new Error('the connection was lost. Try again.');
    await wait(1000 * 2 ** (failures - 1));
    askOffset = true;
  }
}
