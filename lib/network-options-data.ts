import { supabase } from '@/lib/supabase';
import { CHUNK_BYTES, resumableUpload } from '@/lib/resumable-upload';
import { pdfProblem, titleFromFileName, type LinkedInDoc } from '@/lib/network-options';

const BUCKET = 'post-media';

export interface PlaceHit { id: string; name: string; where: string }

/** Places for an Instagram location or a Facebook place, searched with the account's token. */
export async function searchPlaces(accountId: string, q: string): Promise<{ places: PlaceHit[]; error: string | null }> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { places: [], error: 'Log in again to search places.' };
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/place-search`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        Apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ accountId, q }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { places: [], error: String(data?.error ?? `Place search failed (HTTP ${res.status}).`) };
    return { places: Array.isArray(data.places) ? data.places : [], error: null };
  } catch {
    return { places: [], error: 'Place search is not reachable. Check your connection.' };
  }
}

/** Uploads a PDF to the user's own media folder. */
export async function uploadPdf(file: File, userId: string, onProgress?: (done: number) => void): Promise<{ doc: LinkedInDoc | null; error: string | null }> {
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const problem = pdfProblem(file, head);
  if (problem) return { doc: null, error: problem };
  const path = `${userId}/${crypto.randomUUID()}.pdf`;
  const bucket = supabase.storage.from(BUCKET);
  try {
    if (file.size > CHUNK_BYTES) {
      await resumableUpload(file, {
        endpoint: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/upload/resumable`,
        apiKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        bucket: BUCKET,
        path,
        contentType: 'application/pdf',
        getToken: async () => {
          const { data } = await supabase.auth.getSession();
          if (!data.session) throw new Error('unauthorized');
          return data.session.access_token;
        },
        onProgress,
      });
    } else {
      const { error } = await bucket.upload(path, file.slice(0, file.size, 'application/pdf'), { contentType: 'application/pdf', upsert: false });
      if (error) throw error;
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e);
    if (/mime|not supported|invalid_mime/i.test(msg)) return { doc: null, error: 'PDF uploads are not switched on for this server yet.' };
    return { doc: null, error: `The upload failed: ${msg}` };
  }
  return {
    doc: { url: bucket.getPublicUrl(path).data.publicUrl, title: titleFromFileName(file.name), name: file.name.slice(0, 200), sizeBytes: file.size },
    error: null,
  };
}
