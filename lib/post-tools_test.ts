// @ts-nocheck -- runs under Deno: deno test --no-check --no-lock --node-modules-dir=manual lib/post-tools_test.ts
import assert from 'node:assert/strict';
import { canBulkEdit, duplicateRow, isFutureTime, nextDayAfter, shiftIso } from './post-tools.ts';
import { dateKey, holidaysOn, HOLIDAYS } from './holidays.ts';

const post = (over = {}) => ({
  id: 'p', title: 't', content: 'c', platform: 'facebook', status: 'scheduled', scheduled_at: '2027-03-01T10:00:00.000Z',
  media_urls: ['m.jpg'], social_account_id: 'a', workspace_id: 'w', user_id: 'u', ...over,
});

Deno.test('shiftIso moves later and earlier, rejects bad input', () => {
  assert.equal(shiftIso('2027-03-01T10:00:00.000Z', 90), '2027-03-01T11:30:00.000Z');
  assert.equal(shiftIso('2027-03-01T10:00:00.000Z', -60), '2027-03-01T09:00:00.000Z');
  assert.equal(shiftIso(null, 5), null);
  assert.equal(shiftIso('nope', 5), null);
  assert.equal(shiftIso('2027-03-01T10:00:00.000Z', NaN), null);
});

Deno.test('isFutureTime needs a minute of lead', () => {
  const now = Date.parse('2027-03-01T10:00:00Z');
  assert.equal(isFutureTime('2027-03-01T10:00:30Z', now), false);
  assert.equal(isFutureTime('2027-03-01T10:02:00Z', now), true);
  assert.equal(isFutureTime(null, now), false);
});

Deno.test('nextDayAfter adds a day, and more when still past', () => {
  const now = Date.parse('2027-02-01T00:00:00Z');
  assert.equal(nextDayAfter('2027-03-01T10:00:00.000Z', now), '2027-03-02T10:00:00.000Z');
  assert.equal(nextDayAfter('2027-01-30T10:00:00.000Z', now), '2027-02-01T10:00:00.000Z');
  assert.equal(nextDayAfter(null, now), null);
});

Deno.test('canBulkEdit: own scheduled posts only', () => {
  assert.equal(canBulkEdit({ status: 'scheduled', user_id: 'u' }, 'u'), true);
  assert.equal(canBulkEdit({ status: 'published', user_id: 'u' }, 'u'), false);
  assert.equal(canBulkEdit({ status: 'scheduled', user_id: 'x' }, 'u'), false);
  assert.equal(canBulkEdit({ status: 'scheduled', user_id: 'u' }, null), false);
});

Deno.test('duplicateRow copies content and sets status and time', () => {
  const now = Date.parse('2027-02-01T00:00:00Z');
  const d = duplicateRow(post(), 'draft', now);
  assert.equal(d.status, 'draft'); assert.equal(d.scheduled_at, null);
  assert.deepEqual(d.media_urls, ['m.jpg']); assert.equal(d.social_account_id, 'a'); assert.equal('id' in d, false);
  const s = duplicateRow(post(), 'scheduled', now);
  assert.equal(s.status, 'scheduled'); assert.equal(s.scheduled_at, '2027-03-02T10:00:00.000Z');
  assert.equal(duplicateRow(post({ scheduled_at: null }), 'scheduled', now), null);
});

Deno.test('duplicateRow copies post options, clears repeat, never copies server columns', () => {
  const src = post({
    recurrence: { freq: 'daily', interval: 1 }, first_comment: 'hi', media_alt_texts: ['a cat'], video_thumbnail_url: 'https://x/t.jpg',
    recurrence_parent_id: 'x', recurrence_index: 3, recurrence_anchor_at: '2027-01-01T00:00:00Z', publish_extras: { first_comment: { status: 'posted' } },
  });
  const d = duplicateRow(src, 'draft');
  assert.equal(d.recurrence, null); assert.equal(d.first_comment, 'hi');
  assert.deepEqual(d.media_alt_texts, ['a cat']); assert.equal(d.video_thumbnail_url, 'https://x/t.jpg');
  for (const k of ['recurrence_parent_id', 'recurrence_index', 'recurrence_anchor_at', 'publish_extras']) assert.equal(k in d, false);
  const plain = duplicateRow(post(), 'draft');
  assert.equal(plain.first_comment, null); assert.deepEqual(plain.media_alt_texts, []); assert.equal(plain.video_thumbnail_url, null);
});

Deno.test('holiday lookup', () => {
  assert.equal(dateKey(new Date(2027, 0, 26)), '2027-01-26');
  assert.equal(holidaysOn(new Date(2027, 0, 26))[0].name, 'Republic Day');
  assert.equal(holidaysOn('2027-08-15')[0].name, 'Independence Day');
  assert.deepEqual(holidaysOn('2027-06-10'), []);
  assert.equal(new Set(HOLIDAYS.map((h) => h.date + h.name)).size, HOLIDAYS.length);
});

import { whatsappLink } from './whatsapp.ts';
Deno.test('whatsappLink', () => {
  assert.equal(whatsappLink('+91 98765-43210'), 'https://wa.me/919876543210');
  assert.equal(whatsappLink(''), null);
  assert.equal(whatsappLink(undefined), null);
  assert.equal(whatsappLink('abc'), null);
});
