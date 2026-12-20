// @ts-nocheck -- runs under Deno: deno test --no-check --no-lock --node-modules-dir=manual lib/analytics-counts_test.ts
import assert from 'node:assert/strict';
import { campaignSent, countRequests, reviewFigures, sentByChannel, SENT_STATUSES } from './review-stats.ts';
import { followersInWindow } from './real-analytics.ts';

const rows = (...statuses) => statuses.map((status) => ({ status }));

const campaign = (channel, sent_count, send_started_at = '2026-12-18T10:00:00Z') => ({ channel, sent_count, send_started_at });

Deno.test('sent includes later stages, but not pending, failed or bounced', () => {
  const c = countRequests(rows('pending', 'sent', 'delivered', 'opened', 'clicked', 'reviewed', 'bounced', 'failed', null));
  assert.deepEqual(c, { total: 9, sent: 5, opened: 3, clicked: 2, reviewed: 1, pending: 1 });
  for (const status of ['pending', 'failed', 'bounced']) assert.ok(!SENT_STATUSES.includes(status));
});

Deno.test('without request rows, sent comes from campaigns and the rest is unknown, not 0', () => {
  const f = reviewFigures([campaign('email', 3), campaign('email', 4), campaign('email', null)], countRequests([]));
  assert.equal(f.sent, 7);
  for (const key of ['opened', 'clicked', 'reviewed', 'pending', 'openRate', 'clickRate', 'reviewRate']) assert.equal(f[key], null, key);
});

Deno.test('counts from before sending existed are not real sends', () => {
  const old = campaign('whatsapp', 50, null);
  assert.equal(campaignSent(old), 0);
  assert.equal(reviewFigures([old, campaign('email', 2)], countRequests([])).sent, 2);
});

Deno.test('with request rows, they are used for every figure', () => {
  const f = reviewFigures([campaign('email', 99)], countRequests(rows('sent', 'opened', 'clicked', 'reviewed', 'failed', 'pending')));
  assert.deepEqual([f.sent, f.pending, f.openRate, f.clickRate, f.reviewRate], [4, 1, '75.0', '66.7', '25.0']);
});

Deno.test('request rows with nothing sent give 0, not a division error', () => {
  const f = reviewFigures([], countRequests(rows('pending', 'failed')));
  assert.deepEqual([f.sent, f.openRate, f.clickRate, f.reviewRate], [0, '0', '0', '0']);
});

Deno.test('channels add up real sends and leave out empty ones', () => {
  const list = [campaign('email', 3), campaign('email', 2), campaign('sms', 0), campaign('whatsapp', 50, null)];
  assert.deepEqual(sentByChannel(list), [{ name: 'email', value: 5 }]);
});

const account = (id, followers, lastSyncedAt) => ({ id, platform: 'facebook', name: id, followers, lastSyncedAt, connected: true });
const window = { start: new Date(2026, 10, 1), end: new Date(2026, 10, 30, 23, 59, 59, 999) };

Deno.test('followers: the newest count inside the range is used', () => {
  const daily = [
    { account_id: 'a', day: '2026-11-05', followers: 10 },
    { account_id: 'a', day: '2026-11-20', followers: 20 },
    { account_id: 'a', day: '2026-12-10', followers: 30 },
  ];
  const result = followersInWindow([account('a', 40, '2026-12-15T12:00:00Z')], daily, window);
  assert.deepEqual(result.map((r) => r.followers), [20]);
});

Deno.test('followers: the last sync counts only when it is inside the range', () => {
  const inside = followersInWindow([account('a', 40, '2026-11-15T12:00:00Z')], [], window);
  assert.deepEqual(inside.map((r) => r.followers), [40]);
  assert.deepEqual(followersInWindow([account('a', 40, '2026-12-15T12:00:00Z')], [], window), []);
  assert.deepEqual(followersInWindow([account('a', 40, null)], [], window), []);
});

Deno.test('followers: a real zero is kept, a missing count is not', () => {
  const daily = [{ account_id: 'zero', day: '2026-11-05', followers: 0 }];
  const result = followersInWindow([account('zero', null, null), account('none', null, '2026-11-15T12:00:00Z')], daily, window);
  assert.deepEqual(result.map((r) => [r.id, r.followers]), [['zero', 0]]);
});
