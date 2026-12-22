// @ts-nocheck -- runs under Deno: deno test --no-check --no-lock --node-modules-dir=manual lib/calendar-tools_test.ts
import assert from 'node:assert/strict';
import {
  addDaysKey, canDrag, dayKey, dropProblem, fetchWindow, filterCount, formatClock, formatDay, formatTime, instantOf, keyOf, matchesFilter, monthGrid,
  movedTo, moreCount, NO_CALENDAR_FILTER, noteProblem, notesVisible, parseSettings, postType, stepAnchor, statusGroup, viewRange, weekStartKey, DEFAULT_SETTINGS,
} from './calendar-tools.ts';

const post = (o = {}) => ({ id: 'p1', status: 'scheduled', platform: 'facebook', content: 'Hello world', title: '', content_type: 'post', media_urls: [],
  social_account_id: 'a1', user_id: 'u1', scheduled_at: '2027-01-05T09:00:00Z', approval_status: 'none', ...o });
const none = { teamAccounts: {}, tagPosts: {} };

Deno.test('settings: bad or missing values fall back to the default', () => {
  assert.deepEqual(parseSettings(null), DEFAULT_SETTINGS);
  assert.deepEqual(parseSettings({ hour12: 'yes', weekStart: 3, timeZone: 'Nowhere/Land', dateFormat: 'x' }), DEFAULT_SETTINGS);
  const s = parseSettings({ hour12: false, weekStart: 1, timeZone: 'Asia/Kolkata', dateFormat: 'mdy', holidayCountry: 'none', confirmDrag: false });
  assert.deepEqual([s.hour12, s.weekStart, s.timeZone, s.dateFormat, s.holidayCountry, s.confirmDrag], [false, 1, 'Asia/Kolkata', 'mdy', 'none', false]);
});

Deno.test('time zones: the day and the clock follow the zone', () => {
  assert.equal(dayKey('2027-01-05T20:00:00Z', 'Asia/Kolkata'), '2027-01-06'); // 01:30 next day
  assert.equal(dayKey('2027-01-05T20:00:00Z', 'UTC'), '2027-01-05');
  const s = { ...DEFAULT_SETTINGS, timeZone: 'Asia/Kolkata', hour12: false };
  assert.equal(formatTime('2027-01-05T20:00:00Z', s), '01:30');
  assert.equal(formatTime('2027-01-05T20:00:00Z', { ...s, hour12: true }), '1:30 AM');
  assert.equal(formatClock(0, 5, true), '12:05 AM');
  assert.equal(formatClock(12, 0, true), '12:00 PM');
  assert.equal(formatDay('2027-01-05', DEFAULT_SETTINGS), '05/01/2027');
  assert.equal(formatDay('2027-01-05', { ...DEFAULT_SETTINGS, dateFormat: 'mdy' }), '01/05/2027');
  assert.equal(formatDay('2027-01-05', { ...DEFAULT_SETTINGS, dateFormat: 'ymd' }), '2027/01/05');
});

Deno.test('instantOf: wall time to instant, also across summer time', () => {
  assert.equal(instantOf({ y: 2027, m: 1, d: 5, h: 9, mi: 0 }, 'America/New_York').toISOString(), '2027-01-05T14:00:00.000Z');
  assert.equal(instantOf({ y: 2027, m: 7, d: 5, h: 9, mi: 0 }, 'America/New_York').toISOString(), '2027-07-05T13:00:00.000Z');
  assert.equal(instantOf({ y: 2027, m: 1, d: 5, h: 9, mi: 0 }, 'UTC').toISOString(), '2027-01-05T09:00:00.000Z');
});

Deno.test('weeks and months follow the first day of the week', () => {
  assert.equal(weekStartKey('2027-01-06', 0), '2027-01-03'); // Wednesday, week from Sunday
  assert.equal(weekStartKey('2027-01-06', 1), '2027-01-04');
  assert.equal(weekStartKey('2027-01-03', 1), '2026-12-28');
  assert.deepEqual(monthGrid(2027, 0, 0), { lead: 5, days: 31 }); // 1 Jan 2027 is a Friday
  assert.deepEqual(monthGrid(2027, 0, 1), { lead: 4, days: 31 });
  assert.deepEqual(monthGrid(2028, 1, 0), { lead: 2, days: 29 });
});

Deno.test('view ranges and steps', () => {
  assert.deepEqual(viewRange('day', '2027-01-31', 0), { from: '2027-01-31', to: '2027-02-01' });
  assert.deepEqual(viewRange('week', '2027-01-06', 1), { from: '2027-01-04', to: '2027-01-11' });
  assert.deepEqual(viewRange('month', '2027-12-15', 0), { from: '2027-12-01', to: '2028-01-01' });
  assert.equal(stepAnchor('month', '2027-01-31', 1), '2027-02-01');
  assert.equal(stepAnchor('month', '2027-01-15', -1), '2026-12-01');
  assert.equal(stepAnchor('week', '2027-01-03', -1), '2026-12-27');
  assert.equal(stepAnchor('day', '2027-03-01', -1), '2027-02-28');
  const w = fetchWindow({ from: '2027-01-01', to: '2027-02-01' }, 'UTC');
  assert.deepEqual([w.from, w.to], ['2026-12-31T00:00:00.000Z', '2027-02-02T00:00:00.000Z']);
});

Deno.test('post type from content type and media', () => {
  assert.equal(postType({ content_type: 'post', media_urls: [] }), 'text');
  assert.equal(postType({ content_type: 'post', media_urls: ['https://x/a.jpg'] }), 'image');
  assert.equal(postType({ content_type: 'post', media_urls: ['https://x/a.mp4?x=1'] }), 'video');
  assert.equal(postType({ content_type: 'post', media_urls: ['https://x/a.jpg', 'https://x/b.jpg'] }), 'carousel');
  assert.equal(postType({ content_type: 'reel', media_urls: [] }), 'video');
  assert.equal(postType({ content_type: 'story', media_urls: ['https://x/a.jpg'] }), 'story');
  assert.equal(postType({ content_type: 'pdf', media_urls: null }), 'document');
  assert.equal(postType({ content_type: 'post', media_urls: ['https://x/a.pdf'] }), 'document');
});

Deno.test('status groups', () => {
  assert.equal(statusGroup({ status: 'published' }), 'delivered');
  assert.equal(statusGroup({ status: 'draft', approval_status: 'pending' }), 'pending');
  assert.equal(statusGroup({ status: 'pending_approval' }), 'pending');
  assert.equal(statusGroup({ status: 'draft', approval_status: 'none' }), 'draft');
  assert.equal(statusGroup({ status: 'scheduled' }), 'queued');
  assert.equal(statusGroup({ status: 'failed' }), 'queued');
});

Deno.test('filter: every section limits, empty sections do not', () => {
  assert.equal(matchesFilter(post(), NO_CALENDAR_FILTER, none), true);
  assert.equal(matchesFilter(post(), { ...NO_CALENDAR_FILTER, accounts: ['a2'] }, none), false);
  assert.equal(matchesFilter(post(), { ...NO_CALENDAR_FILTER, accounts: ['a1', 'a2'] }, none), true);
  assert.equal(matchesFilter(post({ social_account_id: null }), { ...NO_CALENDAR_FILTER, accounts: ['a1'] }, none), false);
  const ctx = { teamAccounts: { t1: ['a1'] }, tagPosts: { p1: ['g1'] } };
  assert.equal(matchesFilter(post(), { ...NO_CALENDAR_FILTER, teams: ['t1'] }, ctx), true);
  assert.equal(matchesFilter(post({ social_account_id: 'a9' }), { ...NO_CALENDAR_FILTER, teams: ['t1'] }, ctx), false);
  assert.equal(matchesFilter(post(), { ...NO_CALENDAR_FILTER, tags: ['g1'] }, ctx), true);
  assert.equal(matchesFilter(post(), { ...NO_CALENDAR_FILTER, tags: ['g2'] }, ctx), false);
  assert.equal(matchesFilter(post(), { ...NO_CALENDAR_FILTER, clients: ['u2'] }, none), false);
  assert.equal(matchesFilter(post(), { ...NO_CALENDAR_FILTER, platforms: ['x'] }, none), false);
  assert.equal(matchesFilter(post(), { ...NO_CALENDAR_FILTER, statuses: ['queued'] }, none), true);
  assert.equal(matchesFilter(post(), { ...NO_CALENDAR_FILTER, statuses: ['delivered'] }, none), false);
  assert.equal(matchesFilter(post(), { ...NO_CALENDAR_FILTER, statuses: ['note'] }, none), false);
  assert.equal(matchesFilter(post(), { ...NO_CALENDAR_FILTER, types: ['image'] }, none), false);
  assert.equal(matchesFilter(post(), { ...NO_CALENDAR_FILTER, search: ' WORLD ' }, none), true);
  assert.equal(matchesFilter(post(), { ...NO_CALENDAR_FILTER, search: 'nothing' }, none), false);
});

Deno.test('filter: count and notes switch', () => {
  assert.equal(filterCount(NO_CALENDAR_FILTER), 0);
  assert.equal(filterCount({ ...NO_CALENDAR_FILTER, accounts: ['a'], types: ['image'], search: 'x' }), 2);
  assert.equal(notesVisible(NO_CALENDAR_FILTER), true);
  assert.equal(notesVisible({ ...NO_CALENDAR_FILTER, statuses: ['queued'] }), false);
  assert.equal(notesVisible({ ...NO_CALENDAR_FILTER, statuses: ['queued', 'note'] }), true);
});

Deno.test('drag and drop keeps the clock time in the zone', () => {
  assert.equal(movedTo('2027-01-05T09:00:00Z', '2027-01-05', 'UTC'), null);
  assert.equal(movedTo('2027-01-05T09:00:00Z', '2027-01-08', 'UTC').toISOString(), '2027-01-08T09:00:00.000Z');
  // 14:30 in Kolkata stays 14:30 there
  assert.equal(movedTo('2027-01-05T09:00:00Z', '2027-01-08', 'Asia/Kolkata').toISOString(), '2027-01-08T09:00:00.000Z');
  // summer time: 09:00 in New York is 14:00 UTC in winter and 13:00 UTC in summer
  assert.equal(movedTo('2027-03-01T14:00:00Z', '2027-04-01', 'America/New_York').toISOString(), '2027-04-01T13:00:00.000Z');
  assert.equal(canDrag({ status: 'scheduled' }), true);
  assert.equal(canDrag({ status: 'published' }), false);
  assert.equal(canDrag({ status: 'failed' }), false);
  assert.match(dropProblem(new Date(Date.now() - 1000)), /passed/);
  assert.equal(dropProblem(new Date(Date.now() + 3_600_000)), null);
});

Deno.test('notes and the +N more count', () => {
  assert.equal(noteProblem('Sale', '2027-01-05'), null);
  assert.ok(noteProblem('   ', '2027-01-05'));
  assert.ok(noteProblem('x'.repeat(501), '2027-01-05'));
  assert.ok(noteProblem('x', ''));
  assert.deepEqual([moreCount(2, 3), moreCount(3, 3), moreCount(7, 3)], [0, 0, 4]);
  assert.equal(addDaysKey('2027-12-31', 1), '2028-01-01');
  assert.equal(keyOf(2027, 1, 5), '2027-01-05');
});
