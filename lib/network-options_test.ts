// @ts-nocheck -- runs under Deno: deno test lib/network-options_test.ts
import assert from 'node:assert/strict';
import {
  EMPTY_NETWORK_OPTIONS, networkOptionProblems, networkOptionsFrom, pdfProblem, tagPosition, titleFromFileName, withNetworkMeta,
} from './network-options.ts';

const A = 'https://x/a.jpg';
const B = 'https://x/b.jpg';
const V = 'https://x/v.mp4';
const isVideo = (u: string) => u.endsWith('.mp4');
const opts = {
  igTags: { [A]: [{ username: '@ana', x: 0.2, y: 1.4 }], [B]: [], 'https://gone': [{ username: 'old', x: 0, y: 0 }] },
  igLocation: { id: '123', name: 'Dhaka' },
  fbPlace: { id: '456', name: 'Cafe' },
  liDoc: { url: 'https://x/d.pdf', title: ' Plan ', name: 'Plan.pdf', sizeBytes: 10 },
};

Deno.test('metadata keeps other keys and stores options only for selected networks', () => {
  const meta = withNetworkMeta({ shortenLinks: true, tiktok: { privacyLevel: 'SELF_ONLY' }, instagram: { other: 1, location: { id: '9' } } },
    opts, ['instagram', 'linkedin'], [A, B]);
  assert.deepEqual(meta, {
    shortenLinks: true,
    tiktok: { privacyLevel: 'SELF_ONLY' },
    instagram: { other: 1, userTags: [{ url: A, tags: [{ username: 'ana', x: 0.2, y: 1 }] }], location: { id: '123', name: 'Dhaka' } },
    linkedin: { document: { url: 'https://x/d.pdf', title: 'Plan', name: 'Plan.pdf', sizeBytes: 10 } },
  });
  const cleared = withNetworkMeta(meta, EMPTY_NETWORK_OPTIONS, ['instagram', 'linkedin'], [A]);
  assert.deepEqual(cleared, { shortenLinks: true, tiktok: { privacyLevel: 'SELF_ONLY' }, instagram: { other: 1 } });
});

Deno.test('saved metadata reads back', () => {
  const meta = withNetworkMeta({}, opts, ['instagram', 'facebook', 'linkedin'], [A]);
  const back = networkOptionsFrom(meta);
  assert.deepEqual(back.igTags, { [A]: [{ username: 'ana', x: 0.2, y: 1 }] });
  assert.deepEqual(back.fbPlace, { id: '456', name: 'Cafe' });
  assert.equal(back.liDoc.title, 'Plan');
  assert.deepEqual(networkOptionsFrom({ instagram: { location: { id: 'abc' } } }).igLocation, null);
  assert.deepEqual(networkOptionsFrom(null), EMPTY_NETWORK_OPTIONS);
});

Deno.test('problems per network', () => {
  const bad = { ...opts, igTags: { [A]: [{ username: 'bad name', x: 0, y: 0 }, { username: 'ana', x: 0, y: 0 }, { username: '@ANA', x: 1, y: 1 }] }, liDoc: { ...opts.liDoc, title: ' ' } };
  const p = networkOptionProblems(bad, ['instagram', 'facebook', 'linkedin'], [A, V], isVideo);
  assert.ok(p.some((x) => x.platform === 'instagram' && x.blocking && x.message.includes('not an Instagram username')));
  assert.ok(p.some((x) => x.platform === 'instagram' && x.message.includes('twice')));
  assert.ok(p.some((x) => x.platform === 'facebook' && !x.blocking));
  assert.ok(p.some((x) => x.platform === 'linkedin' && x.blocking && x.message.includes('title')));
  assert.ok(p.some((x) => x.platform === 'linkedin' && !x.blocking && x.message.includes('left out')));
  assert.deepEqual(networkOptionProblems(opts, ['x'], [A], isVideo), []);
  assert.deepEqual(networkOptionProblems(opts, ['instagram', 'facebook', 'linkedin'], [A], isVideo).filter((x) => x.blocking), []);
});

Deno.test('pdf checks, title and tag position', () => {
  const pdf = new TextEncoder().encode('%PDF-1.7');
  assert.equal(pdfProblem({ name: 'a.pdf', size: 1000 }, pdf), null);
  assert.match(pdfProblem({ name: 'a.pdf', size: 1000 }, new TextEncoder().encode('PK\u0003\u0004')), /not a PDF/);
  assert.match(pdfProblem({ name: 'a.pdf', size: 101 * 1024 * 1024 }, pdf), /100 MB/);
  assert.equal(titleFromFileName('Q4_sales-report.pdf'), 'Q4 sales report');
  assert.deepEqual(tagPosition(150, 50, { left: 100, top: 0, width: 200, height: 100 }), { x: 0.25, y: 0.5 });
  assert.deepEqual(tagPosition(500, -5, { left: 100, top: 0, width: 200, height: 100 }), { x: 1, y: 0 });
});
