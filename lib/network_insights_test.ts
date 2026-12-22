// @ts-nocheck -- runs under Deno: deno test --no-check --no-lock --unstable-sloppy-imports --import-map=<map with "@/" -> this folder> lib/network_insights_test.ts
import assert from 'node:assert/strict';
import { gapText, insightTotal, insightTrend, pageLikes, parseInsights, reachByPost, resolveNetworkWindow, topAudience, topFans } from './network-analytics.ts';

const NOW = new Date(2026, 11, 22, 12);
const W = resolveNetworkWindow('last_7', '', '', NOW);
const day = (d, over = {}) => ({ day: `2026-12-${d}`, reach: null, impressions: null, page_views: null, video_plays: null, page_likes: null, ...over });

Deno.test('totals use known days only; no known day gives null, never 0', () => {
  const daily = [day('20', { reach: 5 }), day('21', { reach: 7, page_likes: 40 }), day('01', { reach: 100 }), day('22', { page_likes: 41 })];
  assert.equal(insightTotal(daily, 'reach', W), 12);
  assert.equal(insightTotal(daily, 'impressions', W), null);
  assert.equal(pageLikes(daily, W), 41);
  assert.equal(pageLikes([day('20')], W), null);
  assert.equal(insightTrend(daily, 'impressions', W), null);
  assert.equal(insightTrend(daily, 'reach', W).length, 7);
});

Deno.test('parseInsights drops bad rows and keeps gaps; garbage becomes no data', () => {
  const p = parseInsights({
    daily: [{ day: '2026-12-20', reach: '9', impressions: null }],
    audience: [{ kind: 'country', name: 'IN', value: 3, unit: 'views' }, { kind: 'planet', name: 'X', value: 1 }, { kind: 'city', name: 'Y', value: 'no' }],
    fans: [{ role: 'commenter', name: 'A', interactions: 2 }, { role: 'boss', name: 'B', interactions: 1 }],
    post_reach: [{ post_id: 'p1', reach: 4, video_plays: null }],
    gaps: { sharers: 'not_offered', reach: 'weird' },
  });
  assert.equal(p.daily[0].reach, 9);
  assert.equal(p.daily[0].impressions, null);
  assert.equal(p.audience.length, 1);
  assert.equal(p.fans.length, 1);
  assert.deepEqual(p.gaps, { sharers: 'not_offered' });
  assert.equal(reachByPost(p.post_reach).get('p1'), 4);
  assert.deepEqual(parseInsights(null).daily, []);
  assert.deepEqual(parseInsights('x').gaps, {});
});

Deno.test('top lists are sorted and limited; gap text says why', () => {
  const a = [{ kind: 'country', name: 'B', value: 2, unit: 'followers' }, { kind: 'country', name: 'A', value: 2, unit: 'followers' }, { kind: 'city', name: 'C', value: 9, unit: 'followers' }];
  assert.deepEqual(topAudience(a, 'country').map((x) => x.name), ['A', 'B']);
  assert.equal(topFans([{ role: 'liker', name: 'Z', interactions: 1 }, { role: 'liker', name: 'Y', interactions: 3 }], 'liker', 1)[0].name, 'Y');
  assert.match(gapText({ reach: 'scope' }, 'reach'), /YouTube Analytics/);
  assert.equal(gapText({}, 'reach'), null);
});
