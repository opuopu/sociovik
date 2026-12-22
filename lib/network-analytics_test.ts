// @ts-nocheck -- runs under Deno: deno test --no-check --no-lock --unstable-sloppy-imports --import-map=<map with "@/" -> this folder> lib/network-analytics_test.ts
import assert from 'node:assert/strict';
import {
  accountPosts, cleanHidden, dailyTrend, dayLabel, validateCustomRange, followerFigures, mediansByType, pctChange, changeLabel, popularHashtags,
  previousWindow, publishingByType, resolveNetworkWindow, sortPostTable, postTable, postKpis, toggleHidden, median,
} from './network-analytics.ts';

const NOW = new Date(2026, 11, 22, 12);
const post = (id, day, over = {}) => ({
  id, social_account_id: 'a1', platform: 'facebook', content: 'x', title: null, content_type: 'image', hashtags: null,
  status: 'published', scheduled_at: null, published_at: new Date(2026, 11, day, 10).toISOString(), failed_at: null,
  created_at: '2026-12-01T00:00:00Z', external_permalink: null, ...over,
});
const m = (id, likes, comments, shares, views) => [id, { post_id: id, likes, comments, shares, views, synced_at: '2026-12-22T00:00:00Z' }];

Deno.test('presets cover 7, 30 and 90 days and the previous period is the same length just before', () => {
  for (const [r, n] of [['last_7', 7], ['last_30', 30], ['last_90', 90]]) {
    const w = resolveNetworkWindow(r, '', '', NOW);
    const p = previousWindow(w);
    assert.equal(Math.round((w.end - w.start) / 86400000), n);
    assert.equal(Math.round((p.end - p.start) / 86400000), n);
    assert.equal(new Date(p.end.getTime() + 1).getDate(), w.start.getDate());
  }
});

Deno.test('custom range swaps reversed dates and keeps the span bounded', () => {
  const w = resolveNetworkWindow('custom', '2026-12-10', '2026-12-01', NOW);
  assert.equal(w.start.getDate(), 1);
  assert.equal(w.end.getDate(), 10);
  const long = resolveNetworkWindow('custom', '2020-01-01', '2026-12-01', NOW);
  assert.ok((long.end - long.start) / 86400000 < 401);
});

Deno.test('change is null when a side is unknown or the earlier value is 0', () => {
  assert.equal(pctChange(null, 5), null);
  assert.equal(pctChange(5, null), null);
  assert.equal(pctChange(5, 0), null);
  assert.equal(pctChange(150, 100), 50);
  assert.equal(pctChange(0, 100), -100);
});

Deno.test('changeLabel: one rule for every card', () => {
  assert.deepEqual(changeLabel(5, 0), { kind: 'new' });
  assert.deepEqual(changeLabel(5, null), { kind: 'new' });
  assert.deepEqual(changeLabel(0, 0), { kind: 'none' });
  assert.deepEqual(changeLabel(null, null), { kind: 'none' });
  assert.deepEqual(changeLabel(null, 0), { kind: 'none' });
  assert.deepEqual(changeLabel(150, 100), { kind: 'percent', pct: 50 });
  assert.deepEqual(changeLabel(50, 100), { kind: 'percent', pct: -50 });
  assert.deepEqual(changeLabel(100, 100), { kind: 'percent', pct: 0 });
  assert.deepEqual(changeLabel(null, 100), { kind: 'none' });
});

Deno.test('followers: needs two days for growth, one day for the count', () => {
  const w = resolveNetworkWindow('last_7', '', '', NOW);
  assert.deepEqual(followerFigures([], w), { followers: null, gained: null });
  assert.deepEqual(followerFigures([{ day: '2026-12-20', followers: 10 }], w), { followers: 10, gained: null });
  assert.deepEqual(followerFigures([{ day: '2026-12-20', followers: 10 }, { day: '2026-12-22', followers: 15 }, { day: '2026-11-01', followers: 1 }], w), { followers: 15, gained: 5 });
});

Deno.test('KPIs sum known figures only; unknown stays null, not 0', () => {
  const posts = [post('p1', 20), post('p2', 21)];
  const metrics = new Map([m('p1', 3, 1, null, null), m('p2', null, null, null, null)]);
  const k = postKpis(posts, metrics);
  assert.equal(k.posts, 2);
  assert.equal(k.reactions, 3);
  assert.equal(k.engagement, 4);
  assert.equal(k.views, null);
  assert.equal(k.shares, null);
});

Deno.test('account posts: only published, this account, inside the period', () => {
  const w = resolveNetworkWindow('last_7', '', '', NOW);
  const rows = [post('in', 20), post('old', 1), post('other', 20, { social_account_id: 'a2' }), post('draft', 20, { status: 'draft' })];
  assert.deepEqual(accountPosts(rows, 'a1', w).map((p) => p.id), ['in']);
});

Deno.test('trend is null without any figure, and has one entry per day otherwise', () => {
  const w = resolveNetworkWindow('last_7', '', '', NOW);
  const posts = [post('p1', 20)];
  assert.equal(dailyTrend(posts, new Map(), w, (x) => x?.views ?? null), null);
  const t = dailyTrend(posts, new Map([m('p1', 1, 1, 1, 9)]), w, (x) => x?.views ?? null);
  assert.equal(t.length, 7);
  assert.equal(t.find((d) => d.day === '2026-12-20').value, 9);
});

Deno.test('publishing by type counts per day and per type', () => {
  const w = resolveNetworkWindow('last_7', '', '', NOW);
  const r = publishingByType([post('a', 20), post('b', 20, { content_type: 'video' }), post('c', 21)], w);
  assert.deepEqual(r.types, ['image', 'video']);
  assert.equal(r.rows.find((x) => x.day === '2026-12-20').image, 1);
  assert.equal(r.rows.find((x) => x.day === '2026-12-21').video, 0);
});

Deno.test('median handles odd, even and empty lists; by type ignores unknown figures', () => {
  assert.equal(median([]), null);
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  const posts = [post('a', 20), post('b', 21), post('c', 21, { content_type: 'video' })];
  const metrics = new Map([m('a', 1, 0, 0, 10), m('b', 3, 0, 0, null)]);
  const r = mediansByType(posts, metrics);
  assert.equal(r[0].type, 'image');
  assert.equal(r[0].medianViews, 10);
  assert.equal(r[0].medianEngagement, 2);
  assert.equal(r[1].medianEngagement, null);
});

Deno.test('table sorts by a figure and puts rows without it last in both directions', () => {
  const posts = [post('a', 20), post('b', 21), post('c', 22)];
  const rows = postTable(posts, new Map([m('a', 5, 0, 0, null), m('b', 9, 0, 0, null)]));
  assert.deepEqual(sortPostTable(rows, 'engagement', 'desc').map((r) => r.id), ['b', 'a', 'c']);
  assert.deepEqual(sortPostTable(rows, 'engagement', 'asc').map((r) => r.id), ['a', 'b', 'c']);
  assert.deepEqual(sortPostTable(rows, 'published', 'desc').map((r) => r.id), ['c', 'b', 'a']);
});

Deno.test('hashtags: most used first, engagement only from known figures', () => {
  const posts = [post('a', 20, { hashtags: ['Sale'] }), post('b', 21, { content: 'hi #sale #new' })];
  const r = popularHashtags(posts, new Map([m('a', 2, 0, 0, null)]));
  assert.deepEqual(r.map((t) => [t.tag, t.posts, t.engagement]), [['#sale', 2, 2], ['#new', 1, null]]);
});

Deno.test('hidden sections: unknown ids are dropped, toggle adds and removes', () => {
  assert.deepEqual(cleanHidden(['growth', 'nope', 3]), ['growth']);
  assert.deepEqual(cleanHidden(null), []);
  assert.deepEqual(toggleHidden(['growth'], 'growth'), []);
  assert.deepEqual(toggleHidden([], 'table'), ['table']);
});

Deno.test('dayLabel uses Sep, never Sept', () => {
  assert.equal(dayLabel('2026-09-24'), '24 Sep');
});

Deno.test('validateCustomRange: from <= to, not future, max 1 year', () => {
  assert.deepEqual(validateCustomRange('2026-12-01', '2026-12-10', NOW), {});
  assert.ok(validateCustomRange('2026-12-10', '2026-12-01', NOW).end);
  assert.ok(validateCustomRange('2026-12-01', '2026-12-30', NOW).end);
  assert.ok(validateCustomRange('2027-01-01', '2027-01-05', NOW).start);
  assert.ok(validateCustomRange('2025-01-01', '2026-12-10', NOW).end);
  assert.ok(validateCustomRange('', '2026-12-10', NOW).start);
});

Deno.test('postKpis: no posts gives no figures, not zero', () => {
  const k = postKpis([], new Map());
  assert.equal(k.posts, 0);
  assert.equal(k.views, null);
});
