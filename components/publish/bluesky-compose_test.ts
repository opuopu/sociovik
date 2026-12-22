// @ts-nocheck -- runs under Deno: deno test components/publish/bluesky-compose_test.ts
import assert from 'node:assert/strict';
import { blueskyCardLink, blueskyMediaProblems, firstLink, graphemeCount } from './bluesky-compose.ts';

const MB = 1024 * 1024;

Deno.test('graphemeCount counts what a reader sees', () => {
  assert.equal(graphemeCount('hello'), 5);
  assert.equal(graphemeCount('👨‍👩‍👧‍👦'), 1);
  assert.equal(graphemeCount('🇧🇩 বাংলা'), 4);
  assert.equal(graphemeCount('e\u0301'), 1);
  assert.equal(graphemeCount(''), 0);
});

Deno.test('media: 4 images of 1 MB, or one video of 50 MB, never both', () => {
  const img = (size) => ({ video: false, sizeBytes: size });
  const vid = (size) => ({ video: true, sizeBytes: size });
  assert.deepEqual(blueskyMediaProblems([]), { blocking: [], warnings: [] });
  assert.deepEqual(blueskyMediaProblems([img(1_000_000), img(5), img(5), img(5)]).blocking, []);
  assert.match(blueskyMediaProblems([img(5), img(5), img(5), img(5), img(5)]).blocking[0], /at most 4 images/);
  assert.match(blueskyMediaProblems([img(1_000_001)]).blocking[0], /1 MB or smaller/);
  assert.deepEqual(blueskyMediaProblems([vid(50 * MB)]).blocking, []);
  assert.match(blueskyMediaProblems([vid(50 * MB + 1)]).blocking[0], /50 MB or smaller/);
  assert.match(blueskyMediaProblems([vid(5), vid(5)]).blocking[0], /one video/);
  assert.match(blueskyMediaProblems([vid(5), img(5)]).blocking[0], /images and a video/);
});

Deno.test('media: an unknown size is a warning, not a block', () => {
  const r = blueskyMediaProblems([{ video: false, sizeBytes: null }]);
  assert.deepEqual(r.blocking, []);
  assert.equal(r.warnings.length, 1);
  assert.deepEqual(blueskyMediaProblems([{ video: false, sizeBytes: 10 }]).warnings, []);
});

Deno.test('firstLink drops the punctuation after a link', () => {
  assert.equal(firstLink('Read https://example.com/a?b=1. Thanks'), 'https://example.com/a?b=1');
  assert.equal(firstLink('(see http://x.org/p)'), 'http://x.org/p');
  assert.equal(firstLink('no link here'), null);
});

Deno.test('link card: link field first, then the text, none with media', () => {
  assert.deepEqual(blueskyCardLink('see https://a.example/x', '', 0), { url: 'https://a.example/x', host: 'a.example' });
  assert.deepEqual(blueskyCardLink('see https://a.example/x', 'www.b.example/p', 0), { url: 'https://www.b.example/p', host: 'b.example' });
  assert.equal(blueskyCardLink('see https://a.example/x', '', 1), null);
  assert.equal(blueskyCardLink('plain text', '', 0), null);
  assert.equal(blueskyCardLink('', 'not a link at all', 0), null);
});
