// @ts-nocheck -- runs under Deno: deno test lib/compose-queue_test.ts
import assert from 'node:assert/strict';
import { groupByOwner, hasPrefill, missingSlots, modeOfKind, parsePrefill, slotLabel, tabIsCustom, tabText } from './compose-queue.ts';

const BASE = 'https://x.supabase.co/storage/v1/object/public/post-media/';

Deno.test('prefill takes text and an http link, and drops other schemes', () => {
  const f = parsePrefill('?text=Hello%20there&link=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1', BASE);
  assert.equal(f.text, 'Hello there');
  assert.equal(f.link, 'https://example.com/a?b=1');
  assert.equal(parsePrefill('?link=javascript:alert(1)', BASE).link, '');
  assert.equal(parsePrefill('?link=not a link', BASE).link, '');
  assert.equal(parsePrefill('?link=ftp://example.com', BASE).link, '');
});

Deno.test('prefill limits text and accepts only our own media', () => {
  assert.equal(parsePrefill('?text=' + 'a'.repeat(6000), BASE).text.length, 5000);
  assert.equal(parsePrefill('?media=' + encodeURIComponent(BASE + 'a.png'), BASE).media, BASE + 'a.png');
  assert.equal(parsePrefill('?media=https://evil.example/a.png', BASE).media, null);
  assert.equal(parsePrefill('?media=' + encodeURIComponent(BASE + 'a.png'), '').media, null);
});

Deno.test('prefill is detected for draft, post, media, text and link', () => {
  assert.equal(hasPrefill(parsePrefill('', BASE)), false);
  for (const q of ['?draft=1', '?post=1', '?text=a', '?link=https://a.co']) assert.equal(hasPrefill(parsePrefill(q, BASE)), true);
});

Deno.test('slot label uses the given time zone and survives a bad one', () => {
  assert.match(slotLabel('2026-12-28T14:00:00Z', 'America/New_York'), /9:00/);
  assert.match(slotLabel('2026-12-28T14:00:00Z', 'Not/AZone'), /\d/);
  assert.equal(slotLabel('nope', 'UTC'), 'nope');
});

Deno.test('accounts without a slot are listed', () => {
  const slots = { a: { iso: '2026-12-28T09:00:00Z', error: null }, b: { iso: null, error: null }, c: { iso: null, error: 'x' } };
  assert.deepEqual(missingSlots(['a', 'b', 'c', 'd'], slots), ['b', 'c', 'd']);
});

Deno.test('accounts group under the person who connected them', () => {
  const g = groupByOwner([{ id: '1', connected_by_name: 'Zed' }, { id: '2', connected_by_name: 'Amy' }, { id: '3', connected_by_name: null }, { id: '4', connected_by_name: 'Amy' }]);
  assert.deepEqual(g.map((x) => [x.name, x.accounts.length]), [['Amy', 2], ['Unknown', 1], ['Zed', 1]]);
});

Deno.test('network tab shows its own caption or the original', () => {
  assert.equal(tabText('x', 'main', {}), 'main');
  assert.equal(tabText('x', 'main', { x: 'own' }), 'own');
  assert.equal(tabIsCustom('x', 'main', { x: 'main' }), false);
  assert.equal(tabIsCustom('x', 'main', { x: 'own' }), true);
});

Deno.test('review is saved as a draft', () => {
  assert.equal(modeOfKind('review'), 'draft');
  assert.equal(modeOfKind('queue'), 'queue');
});
