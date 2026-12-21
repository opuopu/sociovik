// @ts-nocheck -- runs under Deno: deno test --no-check --no-lock --node-modules-dir=manual lib/dashboard-stats_test.ts
import assert from 'node:assert/strict';
import { dayLabel, hiddenPartsKey, parseHiddenParts, readFigures, togglePart } from './dashboard-stats.ts';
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
