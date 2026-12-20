// @ts-nocheck -- runs under Deno: deno test lib/publish_test.ts
import assert from 'node:assert/strict';
import { buildPostText, calendarRange, captionFor, partialResult, showCaptionBoxes, textLimitProblem, textUsage, textWarning } from './publish.ts';

Deno.test('hashtags are part of the counted text', () => {
  assert.equal(buildPostText('Hello', '  #a #b '), 'Hello\n\n#a #b');
  assert.equal(buildPostText('Hello ', '   '), 'Hello ');

  const caption = 'x'.repeat(275);
  assert.deepEqual(textUsage('twitter', buildPostText(caption, '')), { length: 275, limit: 280, over: false });
  assert.deepEqual(textUsage('twitter', buildPostText(caption, '#abc')), { length: 281, limit: 280, over: true });
  assert.equal(textUsage('twitter', buildPostText(caption, '#ab')).over, false);
});

Deno.test('a custom caption replaces the main text only where one exists', () => {
  const custom = { twitter: 'short', threads: '' };
  assert.equal(captionFor('twitter', 'main', custom, true), 'short');
  assert.equal(captionFor('threads', 'main', custom, true), '');
  assert.equal(captionFor('linkedin', 'main', custom, true), 'main');
  assert.equal(captionFor('twitter', 'main', custom, false), 'main');
});

Deno.test('X is counted in the same units the server cuts at', () => {
  const text = '😀'.repeat(141);
  const u = textUsage('twitter', text);
  assert.equal(u.length, 282);
  assert.equal(u.over, text.slice(0, 280) !== text);
});

Deno.test('LinkedIn blocks on visible text and only warns about escapes', () => {
  assert.equal(textUsage('linkedin', 'a (b) #c @d_e\\').length, 14);
  const escapedOver = 'x'.repeat(2999) + '(';
  assert.equal(textUsage('linkedin', escapedOver).over, false);
  assert.equal(textLimitProblem('linkedin', escapedOver), null);
  assert.match(textWarning('linkedin', escapedOver), /3001 of 3000/);
  assert.equal(textWarning('linkedin', 'x'.repeat(2998) + '('), null);
  assert.equal(textWarning('facebook', escapedOver), null);
  const over = 'x'.repeat(3000) + '(';
  assert.match(textLimitProblem('linkedin', over), /has 3001/);
  assert.equal(textWarning('linkedin', over), null);
});

Deno.test('a caption that is sent always has a visible box', () => {
  assert.equal(showCaptionBoxes(['twitter', 'linkedin'], {}), true);
  assert.equal(showCaptionBoxes(['twitter'], { twitter: 'own' }), true);
  assert.equal(showCaptionBoxes(['twitter'], { twitter: '' }), true);
  assert.equal(showCaptionBoxes(['linkedin'], { twitter: 'own' }), false);
  assert.equal(captionFor('linkedin', 'main', { twitter: 'own' }, true), 'main');
  assert.equal(showCaptionBoxes([], { twitter: 'own' }), false);
});

Deno.test('Telegram captions on media have a lower limit', () => {
  const text = 'x'.repeat(1025);
  assert.equal(textUsage('telegram', text).over, false);
  assert.equal(textUsage('telegram', text, true).over, true);
  assert.equal(textUsage('facebook', text, true).over, false);
});

Deno.test('a limit problem names the network and the excess', () => {
  assert.equal(textLimitProblem('twitter', 'x'.repeat(280)), null);
  assert.equal(
    textLimitProblem('twitter', 'x'.repeat(283)),
    'X (Twitter) allows 280 characters. This text has 283, so remove at least 3.',
  );
  const text = 'x'.repeat(1025);
  assert.equal(textLimitProblem('telegram', text), null);
  assert.match(textLimitProblem('telegram', text, true), /allows 1024 characters/);
});

Deno.test('Pinterest descriptions may have 800 characters', () => {
  assert.equal(textUsage('pinterest', 'x'.repeat(800)).over, false);
  assert.equal(textUsage('pinterest', 'x'.repeat(801)).over, true);
});

Deno.test('a partial result names what worked and what failed', () => {
  assert.deepEqual(partialResult('Published', ['Facebook (Shop)', 'LinkedIn (Ana)'], ['X (Twitter) (shop): token expired']), {
    title: 'Published: 2 of 3 accounts',
    description: 'Worked: Facebook (Shop), LinkedIn (Ana). Failed: X (Twitter) (shop): token expired',
  });
});

const base = { year: 2026, month: 11, today: new Date(2026, 11, 31, 18, 30), weekOffset: 0 };

Deno.test('month and list cover the whole local month', () => {
  for (const view of ['month', 'list']) {
    const r = calendarRange({ ...base, view });
    assert.deepEqual(r, { from: new Date(2026, 11, 1), to: new Date(2027, 0, 1) });
  }
  const feb = calendarRange({ ...base, view: 'month', year: 2028, month: 1 });
  assert.ok(new Date(2028, 1, 29, 23, 59, 59, 999) < feb.to);
});

Deno.test('week runs Sunday to Sunday, across month and year ends', () => {
  const week = calendarRange({ ...base, view: 'week' });
  assert.deepEqual(week, { from: new Date(2026, 11, 27), to: new Date(2027, 0, 3) });
  const next = calendarRange({ ...base, view: 'week', weekOffset: 1 });
  assert.deepEqual(next.from, week.to);
  const prev = calendarRange({ ...base, view: 'week', weekOffset: -1 });
  assert.deepEqual(prev.to, week.from);
  assert.equal(calendarRange({ ...base, view: 'week', today: new Date(2026, 11, 27) }).from.getTime(), week.from.getTime());
});
