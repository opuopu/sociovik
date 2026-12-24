// @ts-nocheck -- runs under Deno: deno test lib/media-checks_test.ts
import assert from 'node:assert/strict';
import {
  checkMedia, detectMediaType, instagramMediaWarning, isVideoUrl, MAX_MEDIA_BYTES, mediaPath, mediaProblems, ownMediaPath, rememberVideoDuration,
} from './media-checks.ts';

const text = (s: string) => new TextEncoder().encode(s);
const ftyp = (brand: string) => new Uint8Array([0, 0, 0, 0x18, ...text('ftyp' + brand), 0, 0, 2, 0]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const WEBP = new Uint8Array([...text('RIFF'), 1, 2, 3, 4, ...text('WEBPVP8 ')]);
const file = (type: string, size = 1000) => ({ name: 'a.bin', type, size });

Deno.test('detects each allowed type', () => {
  assert.equal(detectMediaType(JPEG), 'image/jpeg');
  assert.equal(detectMediaType(PNG), 'image/png');
  assert.equal(detectMediaType(WEBP), 'image/webp');
  assert.equal(detectMediaType(text('GIF87a..')), 'image/gif');
  assert.equal(detectMediaType(text('GIF89a..')), 'image/gif');
  assert.equal(detectMediaType(ftyp('isom')), 'video/mp4');
  assert.equal(detectMediaType(ftyp('mp42')), 'video/mp4');
  assert.equal(detectMediaType(ftyp('qt  ')), 'video/quicktime');
});

Deno.test('rejects other content', () => {
  const bad = [
    text('<svg xmlns="http://www.w3.org/2000/svg">'), text('<!doctype html><script>'), text('%PDF-1.7'), text('MZ......'),
    text('RIFF....WAVEfmt '), ftyp('heic'), ftyp('avif'), ftyp('M4A '), new Uint8Array(), JPEG.slice(0, 2), PNG.slice(0, 4),
  ];
  for (const bytes of bad) assert.equal(detectMediaType(bytes), null);
});

Deno.test('accepts a matching file and uses the detected type', () => {
  assert.deepEqual(checkMedia(file('image/jpeg'), JPEG), { ok: true, mime: 'image/jpeg' });
  assert.deepEqual(checkMedia(file(''), PNG), { ok: true, mime: 'image/png' });
  assert.deepEqual(checkMedia(file('video/mp4'), ftyp('qt  ')), { ok: true, mime: 'video/quicktime' });
});

Deno.test('refuses wrong type, disguised content and bad sizes', () => {
  const error = (f: ReturnType<typeof file>, head: Uint8Array) => {
    const r = checkMedia(f, head);
    assert.equal(r.ok, false);
    assert.ok(r.error.startsWith('a.bin: '));
    return r.error;
  };
  assert.match(error(file('image/svg+xml'), text('<svg')), /not supported/);
  assert.match(error(file('constructor'), JPEG), /not supported/);
  assert.match(error(file('image/png'), text('<script>alert(1)')), /not a supported image or video/);
  assert.match(error(file(''), text('<svg')), /not a supported image or video/);
  assert.match(error(file('image/png'), JPEG), /content is JPG/);
  assert.match(error(file('image/jpeg'), ftyp('isom')), /content is MP4/);
  assert.match(error(file('image/jpeg', 0), JPEG), /empty/);
  assert.match(error(file('image/jpeg', MAX_MEDIA_BYTES + 1), JPEG), /limit is 1 GB/);
  assert.equal(checkMedia(file('image/jpeg', MAX_MEDIA_BYTES), JPEG).ok, true);
});

Deno.test('only own uploads map back to a storage path', () => {
  const base = 'https://x.supabase.co/storage/v1/object/public/post-media/';
  const id = '11111111-2222-4333-8444-555555555555';
  const path = mediaPath('user-a', 'video/quicktime', id);
  assert.equal(path, `user-a/${id}.mov`);
  assert.equal(ownMediaPath(base + path, base, 'user-a'), path);
  assert.equal(ownMediaPath(base + path, base, 'user-b'), null);
  assert.equal(ownMediaPath(base + path, base, ''), null);
  assert.equal(ownMediaPath(`https://evil.example/${path}`, base, 'user-a'), null);
  assert.equal(ownMediaPath(`${base}user-a/../user-b/${id}.jpg`, base, 'user-a'), null);
  assert.equal(ownMediaPath(`${base}user-a/notes.txt`, base, 'user-a'), null);
});

Deno.test('Instagram warning', () => {
  assert.equal(instagramMediaWarning('https://x.example/a.JPG?w=1'), null);
  assert.equal(instagramMediaWarning('https://x.example/a.jpeg'), null);
  assert.match(instagramMediaWarning('https://x.example/a.png'), /PNG/);
  assert.equal(instagramMediaWarning('https://x.example/a.mp4'), null);
  assert.match(instagramMediaWarning('https://x.example/image?id=1'), /could not be confirmed/);
  assert.match(instagramMediaWarning('not a url'), /could not be confirmed/);
  assert.equal(isVideoUrl('https://x.example/a.mov#t=1'), true);
  assert.equal(isVideoUrl('https://x.example/a.png'), false);
});

const u = (name: string, sizeBytes?: number) => ({ url: `https://x.example/${name}`, sizeBytes });
const MB = 1024 * 1024;
const blocking = (platform: string, media: ReturnType<typeof u>[], captions = {}) =>
  mediaProblems([platform], media, captions)[platform]?.blocking ?? [];
const warnings = (platform: string, media: ReturnType<typeof u>[], captions = {}) =>
  mediaProblems([platform], media, captions)[platform]?.warnings ?? [];

Deno.test('no media and clean posts have no problems', () => {
  assert.deepEqual(mediaProblems(['instagram', 'twitter', 'telegram'], []), {});
  assert.deepEqual(mediaProblems(['facebook', 'linkedin'], [u('a.jpg'), u('b.png')]), {});
  assert.deepEqual(mediaProblems(['instagram'], [u('a.mp4')]), {});
});

Deno.test('size limits per network', () => {
  const at = (platform: string, name: string, mb: number) => {
    assert.deepEqual(blocking(platform, [u(name, mb * MB)]), [], `${platform} ${name} at the limit`);
    assert.equal(blocking(platform, [u(name, mb * MB + 1)]).length, 1, `${platform} ${name} over the limit`);
  };
  at('instagram', 'a.jpg', 8);
  at('instagram', 'a.mp4', 300);
  at('threads', 'a.jpg', 8);
  at('threads', 'a.mp4', 1024);
  at('facebook', 'a.jpg', 10);
  at('twitter', 'a.mp4', 512);
  at('linkedin', 'a.mp4', 5120);
  at('telegram', 'a.jpg', 10);
  at('telegram', 'a.mp4', 50);
  at('telegram', 'a.gif', 50);
  at('bluesky', 'a.jpg', 1);
  at('bluesky', 'a.mp4', 50);
  assert.deepEqual(blocking('instagram', [u('a.jpg')]), []); // unknown size
});

Deno.test('large videos sent by our server give a warning', () => {
  for (const p of ['youtube', 'tiktok', 'twitter', 'linkedin']) {
    assert.deepEqual(warnings(p, [u('a.mp4', 200 * MB)]), [], p);
    assert.equal(warnings(p, [u('a.mp4', 201 * MB)]).length, 1, p);
  }
  assert.deepEqual(warnings('facebook', [u('a.mp4', 900 * MB)]), []);
});

Deno.test('mixed image and video blocks Facebook, LinkedIn and X only', () => {
  const mixed = [u('a.jpg'), u('b.mp4')];
  for (const p of ['facebook', 'linkedin', 'twitter']) assert.equal(blocking(p, mixed).length, 1, p);
  assert.deepEqual(blocking('instagram', mixed), []);
  assert.deepEqual(blocking('telegram', mixed), []);
});

Deno.test('LinkedIn MOV and WebP among several images', () => {
  assert.equal(blocking('linkedin', [u('a.mov')]).length, 1);
  assert.equal(blocking('linkedin', [u('a.webp'), u('b.jpg')]).length, 1);
  assert.deepEqual(blocking('linkedin', [u('a.webp')]), []);
});

Deno.test('single-file platforms', () => {
  for (const p of ['threads', 'pinterest', 'tiktok', 'youtube']) {
    assert.equal(blocking(p, [u('a.mp4'), u('b.mp4')]).some((m) => /one file/.test(m)), true, p);
  }
  assert.deepEqual(blocking('threads', [u('a.jpg')]), []);
  assert.equal(blocking('pinterest', [u('a.mp4')]).length, 1);
  assert.deepEqual(blocking('pinterest', [u('a.jpg')]), []);
  assert.equal(blocking('tiktok', [u('a.jpg')]).length, 1);
  assert.equal(blocking('youtube', [u('a.png')]).length, 1);
  assert.deepEqual(blocking('youtube', [u('a.mp4')]), []);
});

Deno.test('item count limits', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => u(`${i}.jpg`));
  assert.deepEqual(blocking('instagram', many(10)), []);
  assert.equal(blocking('instagram', many(11)).length, 1);
  assert.equal(blocking('telegram', many(11)).length, 1);
  assert.deepEqual(blocking('linkedin', many(20)), []);
  assert.equal(blocking('linkedin', many(21)).length, 1);
  assert.equal(blocking('twitter', many(21)).length, 1);
});

Deno.test('Telegram GIF in an album', () => {
  assert.equal(blocking('telegram', [u('a.gif'), u('b.jpg')]).length, 1);
  assert.deepEqual(blocking('telegram', [u('a.gif')]), []);
});

Deno.test('X video, GIF and size limits', () => {
  assert.equal(blocking('twitter', [u('a.mp4'), u('b.mp4')]).length, 1);
  assert.equal(blocking('twitter', [u('a.gif'), u('b.gif')]).length, 1);
  assert.equal(blocking('twitter', [u('a.jpg', 5 * MB + 1)]).length, 1);
  assert.deepEqual(blocking('twitter', [u('a.jpg', 5 * MB)]), []);
  assert.equal(blocking('twitter', [u('a.gif', 15 * MB + 1)]).length, 1);
  assert.deepEqual(blocking('twitter', [u('a.gif', 10 * MB)]), []);
  assert.deepEqual(blocking('twitter', [u('a.jpg')]), []);
});

Deno.test('warnings do not block', () => {
  const long = 'x'.repeat(1025);
  assert.equal(warnings('telegram', [u('a.jpg')], { telegram: long }).length, 1);
  assert.equal(mediaProblems(['telegram'], [u('a.jpg')], { telegram: long }).telegram.blocking.length, 0);
  assert.deepEqual(mediaProblems(['telegram'], [], { telegram: long }), {});
  assert.deepEqual(warnings('telegram', [u('a.jpg')], { telegram: 'x'.repeat(1024) }), []);
  assert.equal(warnings('instagram', [u('a.png')]).length, 1);
  assert.deepEqual(warnings('instagram', [u('a.jpg')]), []);
  assert.deepEqual(blocking('instagram', [u('a.png')]), []);
});

Deno.test('problems are reported per platform', () => {
  const r = mediaProblems(['facebook', 'tiktok', 'instagram'], [u('a.jpg'), u('b.mp4')]);
  assert.deepEqual(Object.keys(r).sort(), ['facebook', 'tiktok']);
});

Deno.test('Bluesky: 4 images or one video', () => {
  assert.deepEqual(blocking('bluesky', [u('a.jpg'), u('b.jpg'), u('c.jpg'), u('d.jpg')]), []);
  assert.equal(blocking('bluesky', [u('a.jpg'), u('b.jpg'), u('c.jpg'), u('d.jpg'), u('e.jpg')]).length, 1);
  assert.equal(blocking('bluesky', [u('a.mp4'), u('b.mp4')]).length, 1);
  assert.equal(blocking('bluesky', [u('a.jpg'), u('b.mp4')]).length, 1);
});

Deno.test('video length per network', () => {
  const clip = (durationSec: number) => [{ url: 'https://cdn.example.com/len.mp4', durationSec }];
  const cases: [string, number, number?][] = [
    ['instagram', 900, 3], ['threads', 300], ['facebook', 14400], ['twitter', 140, 0.5], ['linkedin', 1800, 3],
    ['bluesky', 180], ['youtube', 43200], ['tiktok', 600], ['tumblr', 600],
  ];
  for (const [p, max, min] of cases) {
    assert.equal(mediaProblems([p], clip(max))[p]?.blocking.length ?? 0, 0, `${p} at max`);
    assert.match(mediaProblems([p], clip(max + 1))[p].blocking[0], /at most/);
    if (min) assert.match(mediaProblems([p], clip(min / 2))[p].blocking[0], /at least/);
  }
  assert.deepEqual(mediaProblems(['twitter'], [{ url: 'https://cdn.example.com/unknown.mp4' }]), {});
});

Deno.test('a remembered length is used, and new size limits apply', () => {
  const url = 'https://cdn.example.com/remembered.mp4';
  rememberVideoDuration(url, 200);
  assert.match(mediaProblems(['twitter'], [{ url }]).twitter.blocking[0], /2 minutes 20 seconds.*3 minutes 20 seconds/);
  const over = (p: string, name: string, mb: number) =>
    mediaProblems([p], [{ url: `https://cdn.example.com/${name}`, sizeBytes: mb * 1024 * 1024 + 1 }])[p]?.blocking.length ?? 0;
  assert.equal(over('linkedin', 'a.jpg', 8), 1);
  assert.equal(over('pinterest', 'a.jpg', 20), 1);
  assert.equal(over('tumblr', 'a.jpg', 20), 1);
  assert.equal(over('facebook', 'a.mp4', 4096), 1);
  assert.equal(over('tiktok', 'a.mp4', 4096), 1);
  assert.equal(over('tumblr', 'a.mp4', 500), 1);
});
