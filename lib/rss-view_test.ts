// @ts-nocheck -- runs under Deno: deno test --no-check --no-lock lib/rss-view_test.ts
import assert from 'node:assert/strict';
import { composeHref, feedInputProblem, feedStatus, quotaFull, quotaText } from './rss-view.ts';

Deno.test('composeHref fills text and link for the composer', () => {
  assert.equal(composeHref({ title: 'A & B', link: 'https://n.example/x?y=1' }), '/dashboard/publish/compose?text=A+%26+B&link=https%3A%2F%2Fn.example%2Fx%3Fy%3D1');
  assert.equal(composeHref({ title: 'Only title', link: null }), '/dashboard/publish/compose?text=Only+title');
});

Deno.test('quota text and full state', () => {
  assert.equal(quotaText({ used: 3, limit: 10, locked: false, can_manage: true }), '3 of 10 feeds used');
  assert.equal(quotaText({ used: 1, limit: null, locked: false, can_manage: true }), '1 feed');
  assert.equal(quotaFull({ used: 10, limit: 10, locked: false, can_manage: true }), true);
  assert.equal(quotaFull({ used: 9, limit: 10, locked: false, can_manage: true }), false);
  assert.equal(quotaFull({ used: 0, limit: null, locked: true, can_manage: true }), true);
  assert.equal(quotaFull(null), false);
});

Deno.test('feed status', () => {
  assert.equal(feedStatus({ is_paused: true, last_error: 'x', error_count: 2, last_fetched_at: null }).tone, 'paused');
  assert.deepEqual(feedStatus({ is_paused: false, last_error: 'Timeout', error_count: 1, last_fetched_at: null }), { label: 'Timeout', tone: 'error' });
  assert.equal(feedStatus({ is_paused: false, last_error: null, error_count: 0, last_fetched_at: '2026-12-22' }).tone, 'ok');
});

Deno.test('form problems', () => {
  const base = { url: 'https://n.example/rss', name: '', mode: 'review', accountIds: [], groupId: null };
  assert.equal(feedInputProblem(base), null);
  assert.equal(feedInputProblem({ ...base, url: '' }), 'Enter the feed address');
  assert.equal(feedInputProblem({ ...base, url: 'ftp://x.example' }), 'The address must start with https:// or http://');
  assert.equal(feedInputProblem({ ...base, url: 'news site' }), 'Enter a full web address that starts with https:// or http://');
  assert.equal(feedInputProblem({ ...base, mode: 'auto_queue' }), 'Choose at least one account or group for automatic posting');
  assert.equal(feedInputProblem({ ...base, mode: 'auto_queue', groupId: 'g' }), null);
  assert.equal(feedInputProblem({ ...base, mode: 'auto_queue', accountIds: ['a'] }), null);
});
