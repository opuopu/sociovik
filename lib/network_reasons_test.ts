// @ts-nocheck -- runs under Deno: deno test --no-check --no-lock --unstable-sloppy-imports --import-map=<map with "@/" -> this folder> lib/network_reasons_test.ts
import assert from 'node:assert/strict';
import { emptyReason, NOT_READ_YET, postTable, sortPostTable } from './network-analytics.ts';

Deno.test('an empty figure always says why, in words for that network', () => {
  assert.equal(emptyReason('facebook', { reach: 'permission' }, 'reach'), 'Needs the Insights permission: reconnect this account');
  assert.equal(emptyReason('instagram', { impressions: 'permission' }, 'impressions'), 'Needs the Insights permission: reconnect this account');
  assert.equal(emptyReason('youtube', { video_plays: 'scope' }, 'video_plays'), 'Needs the YouTube Analytics permission: reconnect this channel');
  assert.equal(emptyReason('facebook', { sharers: 'not_offered' }, 'sharers'), 'Facebook does not offer this');
  assert.match(emptyReason('instagram', { audience_city: 'too_small' }, 'audience_city'), /100 or more followers/);
  // Known without a sync: the network never gives it.
  assert.equal(emptyReason('youtube', {}, 'reach'), 'YouTube does not offer this');
  assert.equal(emptyReason('instagram', {}, 'page_likes'), 'Instagram does not offer this');
  // A recorded reason wins over the fixed list; nothing known means it is simply not read yet.
  assert.match(emptyReason('youtube', { reach: 'unavailable' }, 'reach'), /no figure/);
  assert.equal(emptyReason('facebook', {}, 'reach'), NOT_READ_YET);
});

Deno.test('reach per post: shown only where known, unknown rows sort last', () => {
  const post = (id) => ({ id, social_account_id: 'a1', platform: 'facebook', content: 'x', title: null, content_type: 'image', hashtags: null,
    status: 'published', scheduled_at: null, published_at: '2026-12-20T10:00:00Z', failed_at: null, created_at: '2026-12-01T00:00:00Z', external_permalink: null });
  const rows = postTable([post('a'), post('b'), post('c')], new Map(), new Map([['b', 5], ['c', null]]));
  assert.deepEqual(rows.map((r) => r.reach), [null, 5, null]);
  assert.equal(postTable([post('a')], new Map())[0].reach, null);
  assert.equal(sortPostTable(rows, 'reach', 'asc')[0].id, 'b');
  assert.equal(sortPostTable(rows, 'reach', 'desc')[0].id, 'b');
});
