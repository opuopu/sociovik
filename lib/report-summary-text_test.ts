// @ts-nocheck -- runs under Deno: deno test -A --node-modules-dir=none lib/report-summary-text_test.ts
import assert from 'node:assert/strict';
import { buildReportText, REPORT_TEXT_MAX } from './report-summary-text.ts';

const t = (total, known = 1) => ({ total, known });
const base = (over = {}) => ({
  kind: 'post', name: 'May report', period: { label: 'May 2026' }, scope: 'All accounts', accounts: 2, notes: [],
  post_totals: { posts: 4, likes: t(10), comments: t(null, 0), shares: t(3), views: t(500), engagement: t(13) },
  profile_totals: null,
  charts: { by_platform: [{ label: 'instagram', value: 9 }], by_account: [], top_posts: [{ text: 'Big\nsale', account: 'a', engagement: 7 }] },
  ...over,
});

Deno.test('post report text lists the figures and marks missing ones', () => {
  const s = buildReportText(base());
  assert.match(s, /Posts: 4/);
  assert.match(s, /Likes: 10; Comments: no figure/);
  assert.match(s, /instagram 9/);
  assert.match(s, /1\. Big sale - 7/);
});

Deno.test('profile report text shows follower figures', () => {
  const s = buildReportText(base({
    kind: 'profile', post_totals: undefined,
    profile_totals: { accounts: 2, posts: 5, followersStart: t(100), followersEnd: t(150), change: t(50), views: t(null, 0), engagement: t(20) },
  }));
  assert.match(s, /Followers start: 100; end: 150; change: 50/);
  assert.match(s, /Views: no figure/);
});

Deno.test('text is capped at the request limit', () => {
  const s = buildReportText(base({ notes: ['x'.repeat(20000)] }));
  assert.equal(s.length, REPORT_TEXT_MAX);
});
