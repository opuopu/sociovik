// @ts-nocheck -- runs under Deno: deno test lib/resumable-upload_test.ts
import assert from 'node:assert/strict';
import { CHUNK_BYTES, resumableUpload } from './resumable-upload.ts';

const ENDPOINT = 'https://x.supabase.co/storage/v1/upload/resumable';
const SIZE = CHUNK_BYTES * 2 + 10;

/** A small TUS server. `fail(n, method)` can replace the reply to request number n. */
function server(fail = () => undefined, location = `${ENDPOINT}/abc`) {
  const s = { stored: 0, calls: [], tokens: 0 };
  s.options = (extra = {}) => ({
    endpoint: ENDPOINT, bucket: 'post-media', path: 'u/1.mp4', contentType: 'video/mp4', apiKey: 'anon',
    getToken: () => Promise.resolve(`t${++s.tokens}`), wait: () => Promise.resolve(),
    fetchFn: (url, init) => {
      s.calls.push({ url: String(url), method: init.method, headers: init.headers });
      const forced = fail(s.calls.length, init.method, s, init);
      if (forced instanceof Error) return Promise.reject(forced);
      if (forced) return Promise.resolve(forced);
      if (init.method === 'POST') return Promise.resolve(new Response(null, { status: 201, headers: { location } }));
      if (init.method === 'PATCH') {
        assert.equal(Number(init.headers['Upload-Offset']), s.stored);
        s.stored += init.body.size;
      }
      return Promise.resolve(new Response(null, { status: init.method === 'HEAD' ? 200 : 204, headers: { 'upload-offset': String(s.stored) } }));
    },
    ...extra,
  });
  return s;
}
const blob = () => new Blob([new Uint8Array(SIZE)]);

Deno.test('sends 6 MB chunks, a fresh token each time, and reports progress', async () => {
  const s = server();
  const progress = [];
  await resumableUpload(blob(), s.options({ onProgress: (p) => progress.push(p) }));
  assert.equal(s.stored, SIZE);
  assert.deepEqual(s.calls.map((c) => c.method), ['POST', 'PATCH', 'PATCH', 'PATCH']);
  assert.equal(s.calls[3].headers.authorization, 'Bearer t4');
  assert.match(s.calls[0].headers['Upload-Metadata'], /bucketName cG9zdC1tZWRpYQ==/);
  assert.equal(progress.at(-1), 1);
});

Deno.test('continues after a lost connection', async () => {
  const s = server((n) => n === 3 ? new TypeError('Failed to fetch') : undefined);
  await resumableUpload(blob(), s.options());
  assert.equal(s.stored, SIZE);
  assert.deepEqual(s.calls.map((c) => c.method), ['POST', 'PATCH', 'PATCH', 'HEAD', 'PATCH', 'PATCH']);
});

Deno.test('does not resend a chunk that was stored when only the reply was lost', async () => {
  const s = server((n, _m, st, init) => {
    if (n !== 2) return undefined;
    st.stored += init.body.size;
    return new TypeError('Failed to fetch');
  });
  await resumableUpload(blob(), s.options());
  assert.equal(s.stored, SIZE);
});

Deno.test('gives up after repeated failures', async () => {
  const s = server((_n, m) => m === 'POST' ? undefined : new Response(null, { status: 503 }));
  await assert.rejects(resumableUpload(blob(), s.options()), /connection was lost/);
  assert.equal(s.calls.length, 6);
});

Deno.test('a working status check without progress does not loop forever', async () => {
  const s = server((_n, m) => m === 'PATCH' ? new Response(null, { status: 503 }) : undefined);
  await assert.rejects(resumableUpload(blob(), s.options()), /connection was lost/);
});

Deno.test('a refusal is not retried', async () => {
  const big = server(() => new Response('Maximum size exceeded', { status: 413 }));
  await assert.rejects(resumableUpload(blob(), big.options()), /too large/);
  assert.equal(big.calls.length, 1);
  const denied = server((n) => n === 2 ? new Response('new row violates row-level security', { status: 403 }) : undefined);
  await assert.rejects(resumableUpload(blob(), denied.options()), /row-level security/);
  assert.equal(denied.calls.length, 2);
});

Deno.test('never sends the token to another server', async () => {
  const s = server(undefined, 'https://evil.example/abc');
  await assert.rejects(resumableUpload(blob(), s.options()), /unexpected upload address/);
  assert.equal(s.calls.length, 1);
});
