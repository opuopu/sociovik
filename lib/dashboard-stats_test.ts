// @ts-nocheck -- runs under Deno: deno test --no-check --no-lock --node-modules-dir=manual lib/dashboard-stats_test.ts
import assert from 'node:assert/strict';
import {
  ALL_PART_KEYS, CHECKLIST_STEPS, checklistProgress, dayLabel, hiddenPartsKey, layoutToSaved, movePart, parseHiddenParts, parseLayout,
  plannedUntilLabel, readChecklist, readFigures, readSummary, togglePart, trendSeries,
} from './dashboard-stats.ts';
import { countByDay, filterPosts, postEventDate, readAnalyticsPosts } from './real-analytics.ts';

const base = { days: 7, waiting: 2, reconnect_total: 0, reconnect: [] };

Deno.test('without the analytics option there are no post figures, not zeros', () => {
  const f = readFigures({ ...base, analytics: false });
  assert.equal(f.posts, null);
  assert.equal(f.waiting, 2);
});

Deno.test('with the option every figure is passed on, also a real zero', () => {
  const posts = { delivered: 0, failed: 1, scheduled: 3, by_day: [], account_total: 0, by_account: [], group_total: 0, by_group: [] };
  assert.deepEqual(readFigures({ ...base, analytics: true, ...posts }).posts, posts);
});

Deno.test('a day label never moves to the day before', () => {
  assert.match(dayLabel('2026-12-01', 30), /^0?1 Dec/);
  assert.match(dayLabel('2026-12-21', 7), /Mon/);
});

Deno.test('hidden parts: unknown names and broken values are ignored', () => {
  assert.deepEqual(parseHiddenParts(null), []);
  assert.deepEqual(parseHiddenParts('{broken'), []);
  assert.deepEqual(parseHiddenParts('"chart"'), []);
  assert.deepEqual(parseHiddenParts('["groups","gone","chart","chart"]'), ['chart', 'groups']);
});

Deno.test('hidden parts: a part can be hidden and shown again, per user', () => {
  assert.deepEqual(togglePart([], 'chart'), ['chart']);
  assert.deepEqual(togglePart(['chart', 'groups'], 'chart'), ['groups']);
  assert.notEqual(hiddenPartsKey('a'), hiddenPartsKey('b'));
});

const row = (id, over = {}) => ({
  id, social_account_id: 'acc', platform: 'facebook', content: null, title: null, content_type: null, hashtags: null,
  status: 'published', scheduled_at: null, published_at: '2026-12-10T12:00:00Z', failed_at: null, created_at: '2026-10-01T12:00:00Z',
  external_permalink: null, likes: null, comments: null, shares: null, views: null, synced_at: null, ...over,
});

Deno.test('analytics rows: a post that comes back on two pages counts once', () => {
  assert.deepEqual(readAnalyticsPosts([row('a'), row('b'), row('a')]).posts.map((p) => p.id), ['a', 'b']);
});

Deno.test('analytics rows: missing figures stay null and unread posts have no figures', () => {
  const { metrics } = readAnalyticsPosts([row('a', { likes: 0, synced_at: '2026-12-11T00:00:00Z' }), row('b')]);
  assert.deepEqual(metrics.get('a'), { post_id: 'a', likes: 0, comments: null, shares: null, views: null, synced_at: '2026-12-11T00:00:00Z' });
  assert.equal(metrics.has('b'), false);
});

Deno.test('a failed post counts on the day it failed, not the day it was written', () => {
  const window = { start: new Date(2026, 11, 1), end: new Date(2026, 11, 31, 23, 59, 59, 999) };
  const failed = row('f', { status: 'failed', published_at: null, failed_at: '2026-12-15T12:00:00Z' });
  assert.equal(postEventDate(failed).toISOString(), '2026-12-15T12:00:00.000Z');
  const inside = filterPosts([failed], { platform: 'all', window });
  assert.equal(countByDay(inside, window).reduce((n, d) => n + d.failed, 0), 1);
});

Deno.test('an empty or broken saved layout gives the default order, all shown', () => {
  for (const saved of [null, undefined, 'x', {}, []]) {
    const l = parseLayout(saved);
    assert.deepEqual(l.order, ALL_PART_KEYS);
    assert.deepEqual(l.hidden, []);
  }
});

Deno.test('a saved layout keeps its order and hidden parts, drops unknown and repeated keys', () => {
  const l = parseLayout([{ key: 'inbox', hidden: true }, { key: 'nope', hidden: false }, { key: 'summary', hidden: false }, { key: 'inbox', hidden: false }, null]);
  assert.ok(l.order.indexOf('inbox') < l.order.indexOf('summary'));
  assert.deepEqual(l.hidden, ['inbox']);
  assert.equal(l.order.length, ALL_PART_KEYS.length);
});

Deno.test('a part added later is shown and put after its neighbour of the default list', () => {
  const saved = layoutToSaved({ order: ALL_PART_KEYS.filter((k) => k !== 'trends'), hidden: [] });
  const l = parseLayout(saved);
  assert.equal(l.order.indexOf('trends'), l.order.indexOf('summary') + 1);
  assert.ok(!l.hidden.includes('trends'));
});

Deno.test('moving a part skips parts that the person does not have', () => {
  const order = ['summary', 'trends', 'counts', 'chart'] as const;
  const among = ['summary', 'counts', 'chart'] as const; // trends is not offered
  const down = movePart([...order], 'summary', 1, among);
  assert.deepEqual(down, ['counts', 'trends', 'summary', 'chart']);
  assert.deepEqual(movePart([...order], 'summary', -1, among), [...order]);
  assert.deepEqual(movePart([...order], 'chart', 1, among), [...order]);
});

Deno.test('summary is null without the analytics option and keeps real zeros', () => {
  assert.equal(readSummary({ analytics: false }), null);
  assert.equal(readSummary(null), null);
  assert.deepEqual(readSummary({ analytics: true, queued: 0, delivered: 4 }), { queued: 0, delivered: 4, drafts: 0, errors: 0 });
});

Deno.test('the trend lines up the previous period on the current days', () => {
  const t = {
    networks: [], current_total: 3, previous_total: 1,
    current: [{ day: '2026-12-01', delivered: 1, failed: 1 }, { day: '2026-12-02', delivered: 1, failed: 0 }],
    previous: [{ day: '2026-11-29', delivered: 1, failed: 0 }],
  };
  assert.deepEqual(trendSeries(t, true).map((p) => p.before), [1, 0]);
  assert.deepEqual(trendSeries(t, false).map((p) => p.before), [null, null]);
  assert.deepEqual(trendSeries(t, false).map((p) => p.total), [2, 1]);
});

Deno.test('planned until is a date in the given time zone, or a dash', () => {
  assert.equal(plannedUntilLabel(null, 'UTC'), '—');
  assert.match(plannedUntilLabel('2026-12-31T23:30:00Z', 'Asia/Dhaka'), /^0?1 Jan 2027$/);
  assert.match(plannedUntilLabel('2026-12-31T23:30:00Z', 'UTC'), /^31 Dec 2026$/);
});

Deno.test('checklist progress counts only the steps the member can do', () => {
  const state = readChecklist({ account: true, post: true });
  assert.ok(state);
  const steps = CHECKLIST_STEPS.filter((s) => s.key !== 'team');
  assert.deepEqual(checklistProgress(state!, steps), { done: 2, total: 6, percent: 33 });
  assert.equal(readChecklist(null), null);
});
