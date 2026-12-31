// @ts-nocheck -- runs under Deno: deno test --no-check --no-lock --node-modules-dir=manual lib/post-options_test.ts
import assert from 'node:assert/strict';
import {
  altTextMax, appendSaved, altMapFrom, buildAltTexts, buildRecurrence, checkFirstComment, checkSavedCaption, cleanThumbnail,
  describeRecurrence, repeatInputFrom, thumbnailProblem,
} from './post-options.ts';

const base = { freq: 'weekly', interval: '2', end: 'never', until: '', count: '5' };

Deno.test('buildRecurrence: none, never, count, date', () => {
  assert.deepEqual(buildRecurrence({ ...base, freq: 'none' }), { ok: true, value: null });
  assert.deepEqual(buildRecurrence(base), { ok: true, value: { freq: 'weekly', interval: 2 } });
  assert.deepEqual(buildRecurrence({ ...base, end: 'count', count: '10', timezone: 'Asia/Kolkata' }).value,
    { freq: 'weekly', interval: 2, count: 10, timezone: 'Asia/Kolkata' });
  assert.deepEqual(buildRecurrence({ ...base, end: 'date', until: '2027-06-30', startDate: '2027-03-01' }).value,
    { freq: 'weekly', interval: 2, until: '2027-06-30' });
});

Deno.test('buildRecurrence: numbers are numbers and ranges are enforced', () => {
  const v = buildRecurrence({ ...base, end: 'count', count: '3' }).value;
  assert.equal(typeof v.interval, 'number'); assert.equal(typeof v.count, 'number');
  for (const interval of ['0', '100', '', '1.5', 'x', '-1']) assert.equal(buildRecurrence({ ...base, interval }).ok, false);
  for (const count of ['1', '1001', '', 'x']) assert.equal(buildRecurrence({ ...base, end: 'count', count }).ok, false);
  assert.equal(buildRecurrence({ ...base, end: 'count', count: '1000' }).ok, true);
});

Deno.test('buildRecurrence: end date and time zone', () => {
  assert.equal(buildRecurrence({ ...base, end: 'date', until: '' }).ok, false);
  assert.equal(buildRecurrence({ ...base, end: 'date', until: '2027-02-30' }).ok, false);
  assert.equal(buildRecurrence({ ...base, end: 'date', until: '2027-01-01', startDate: '2027-03-01' }).ok, false);
  assert.equal('timezone' in buildRecurrence({ ...base, timezone: 'Nowhere/Bad' }).value, false);
  assert.equal('timezone' in buildRecurrence({ ...base, timezone: 'UTC' }).value, false);
  assert.deepEqual(Object.keys(buildRecurrence({ ...base, end: 'count', count: '4' }).value).sort(), ['count', 'freq', 'interval']);
});

Deno.test('describe and read back', () => {
  assert.equal(describeRecurrence(null), 'Does not repeat');
  assert.equal(describeRecurrence({ freq: 'daily', interval: 1 }), 'Every day');
  assert.equal(describeRecurrence({ freq: 'weekly', interval: 2, count: 10 }), 'Every 2 weeks, 10 times');
  assert.deepEqual(repeatInputFrom({ freq: 'monthly', interval: 3, until: '2027-12-31' }),
    { freq: 'monthly', interval: '3', end: 'date', until: '2027-12-31', count: '5' });
  assert.equal(repeatInputFrom(null).freq, 'none');
});

Deno.test('first comment checks', () => {
  assert.deepEqual(checkFirstComment('', ['facebook']), { error: null, warning: null });
  assert.ok(checkFirstComment('x'.repeat(2201), ['facebook']).error);
  assert.ok(checkFirstComment('x'.repeat(1251), ['linkedin']).warning);
  assert.equal(checkFirstComment('x'.repeat(1251), ['facebook']).warning, null);
  assert.ok(checkFirstComment('hi', ['twitter']).warning);
  assert.equal(checkFirstComment('hi', ['twitter', 'facebook']).warning, null);
  assert.ok(checkFirstComment('hi', ['youtube']).warning);
});

Deno.test('alt texts follow the media order', () => {
  const isVideo = (u) => u.endsWith('.mp4');
  assert.deepEqual(buildAltTexts(['a.jpg', 'v.mp4', 'b.jpg'], { 'a.jpg': ' A cat ', 'v.mp4': 'ignored' }, isVideo), ['A cat', '', '']);
  assert.deepEqual(buildAltTexts(['a.jpg'], {}, isVideo), []);
  assert.deepEqual(altMapFrom(['a', 'b'], ['x', '']), { a: 'x' });
});

Deno.test('thumbnail rules', () => {
  assert.equal(thumbnailProblem({ type: 'image/jpeg', size: 1000 }), null);
  assert.ok(thumbnailProblem({ type: 'image/webp', size: 1000 }));
  assert.ok(thumbnailProblem({ type: 'image/png', size: 2 * 1024 * 1024 + 1 }));
  assert.equal(cleanThumbnail('https://x/t.jpg', true), 'https://x/t.jpg');
  assert.equal(cleanThumbnail('https://x/t.jpg', false), null);
  assert.equal(cleanThumbnail('http://x/t.jpg', true), null);
});

Deno.test('saved captions', () => {
  assert.ok(checkSavedCaption('', 'a'));
  assert.ok(checkSavedCaption('n', '  '));
  assert.ok(checkSavedCaption('n'.repeat(101), 'a'));
  assert.ok(checkSavedCaption('n', 'a'.repeat(5001)));
  assert.equal(checkSavedCaption('n', 'a'), null);
  assert.equal(appendSaved('', '#a', 'hashtag_group'), '#a');
  assert.equal(appendSaved('Hi \n', '#a', 'hashtag_group'), 'Hi\n#a');
  assert.equal(appendSaved('Hi', 'Bye', 'caption'), 'Hi\n\nBye');
});

Deno.test('alt text limit per network', () => {
  assert.equal(altTextMax(['bluesky']), 2000);
  assert.equal(altTextMax(['bluesky', 'instagram']), 1000);
  assert.equal(altTextMax([]), 1000);
  const long = 'a'.repeat(1500);
  assert.equal(buildAltTexts(['x.jpg'], { 'x.jpg': long }, () => false, 2000)[0].length, 1500);
  assert.equal(buildAltTexts(['x.jpg'], { 'x.jpg': long }, () => false)[0].length, 1000);
});
