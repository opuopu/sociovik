// @ts-nocheck -- runs under Deno: deno test --no-check --no-lock --node-modules-dir=manual lib/localisation_test.ts
import assert from 'node:assert/strict';
import { dayKeyOf, formatDate, formatStamp, formatClockTime, LANGUAGES } from './localisation.ts';
import { DEFAULT_SETTINGS } from './calendar-tools.ts';

const base = { ...DEFAULT_SETTINGS, timeZone: 'UTC' };
const iso = '2027-01-05T14:05:00Z';

Deno.test('date formats', () => {
  assert.equal(formatDate(iso, { ...base, dateFormat: 'dmy' }), '5 Jan 2027');
  assert.equal(formatDate(iso, { ...base, dateFormat: 'mdy' }), 'Jan 5, 2027');
  assert.equal(formatDate(iso, { ...base, dateFormat: 'ymd' }), '2027 Jan 5');
});

Deno.test('12 and 24 hour clock', () => {
  assert.equal(formatClockTime(iso, { ...base, hour12: true }), '2:05 PM');
  assert.equal(formatClockTime(iso, { ...base, hour12: false }), '14:05');
  assert.equal(formatStamp(iso, { ...base, hour12: false }), '5 Jan 2027, 14:05');
});

Deno.test('time zone moves the day', () => {
  const s = { ...base, timeZone: 'Asia/Dhaka' };
  assert.equal(dayKeyOf('2027-01-05T20:00:00Z', s), '2027-01-06');
  assert.equal(formatStamp('2027-01-05T20:00:00Z', s), '6 Jan 2027, 2:00 AM');
  assert.equal(formatStamp(null, s), '');
});

Deno.test('only English is on', () => {
  assert.deepEqual(LANGUAGES.filter((l) => l.enabled).map((l) => l.value), ['en']);
});
