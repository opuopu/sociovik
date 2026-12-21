// @ts-nocheck -- runs under Deno: deno test -A --node-modules-dir=none lib/performance-report_test.ts
import assert from 'node:assert/strict';
import {
  resolvePeriod, fetchAllPages, selectAccounts, engagementOf, buildPostRows, postTotals, buildProfileRows,
  profileTotals, followerStartNote, sortRows, csvFor, safeCsv, safeHttpUrl, engagementSeries, buildReportData,
  isPerformanceData, topPosts, MAX_SAVED_POSTS,
} from './performance-report.ts';

const acc = (id, platform = 'facebook', extra = {}) => ({
  id, platform, name: `Acc ${id}`, username: null, followers: null,
  followers_start: null, followers_start_day: null, followers_end: null, followers_end_day: null, ...extra,
});
const post = (id, account_id, extra = {}) => ({
  id, account_id, platform: 'facebook', published_at: '2026-12-10T10:00:00', title: 'T', content: null,
  content_type: 'image', permalink: null, likes: null, comments: null, shares: null, views: null, ...extra,
});

Deno.test('monthly period, leap year and year end', () => {
  const feb = resolvePeriod({ kind: 'monthly', month: '2028-02' });
  assert.equal(feb.startDay, '2028-02-01');
  assert.equal(feb.endDay, '2028-02-29');
  assert.equal(feb.days, 29);
  assert.equal(feb.bucket, 'day');
  assert.equal(resolvePeriod({ kind: 'monthly', month: '2027-02' }).endDay, '2027-02-28');
  const dec = resolvePeriod({ kind: 'monthly', month: '2026-12' });
  assert.equal(dec.endDay, '2026-12-31');
  assert.equal(new Date(dec.pEnd).getFullYear(), 2027);
  assert.equal(new Date(dec.pEnd).getHours(), 0);
  assert.equal(resolvePeriod({ kind: 'monthly', month: '2026-13' }), null);
});

Deno.test('quarters Q1 to Q4 and years', () => {
  const ends = [['2026-01-01', '2026-03-31'], ['2026-04-01', '2026-06-30'], ['2026-07-01', '2026-09-30'], ['2026-10-01', '2026-12-31']];
  ends.forEach(([s, e], i) => {
    const p = resolvePeriod({ kind: 'quarterly', quarter: i + 1, year: 2026 });
    assert.equal(p.startDay, s);
    assert.equal(p.endDay, e);
    assert.equal(p.bucket, 'month');
  });
  assert.equal(resolvePeriod({ kind: 'quarterly', quarter: 1, year: 2028 }).days, 91);
  assert.equal(resolvePeriod({ kind: 'quarterly', quarter: 5, year: 2026 }), null);
  const y = resolvePeriod({ kind: 'yearly', year: 2028 });
  assert.equal(y.days, 366);
  assert.equal(y.endDay, '2028-12-31');
});

Deno.test('custom period needs ordered, valid dates; p_end is the next local day', () => {
  assert.equal(resolvePeriod({ kind: 'custom', start: '2026-12-05', end: '2026-12-01' }), null);
  assert.equal(resolvePeriod({ kind: 'custom', start: 'x', end: '2026-12-01' }), null);
  const p = resolvePeriod({ kind: 'custom', start: '2026-12-30', end: '2026-12-31' });
  assert.equal(p.days, 2);
  const next = new Date(p.pEnd);
  assert.equal(`${next.getFullYear()}-${next.getMonth() + 1}-${next.getDate()}`, '2027-1-1');
  assert.equal(resolvePeriod({ kind: 'custom', start: '2026-01-01', end: '2026-03-01' }).bucket, 'month');
});

Deno.test('null figures stay unknown and engagement uses the known ones', () => {
  assert.equal(engagementOf({ likes: null, comments: null, shares: null, views: 9 }), null);
  assert.equal(engagementOf({ likes: 2, comments: null, shares: 3 }), 5);
  assert.equal(engagementOf({ likes: 0, comments: 0, shares: 0 }), 0);
  const rows = buildPostRows([post('1', 'a', { likes: 4, comments: 1 }), post('2', 'a'), post('3', 'a', { likes: 0 })], [acc('a')]);
  const t = postTotals(rows);
  assert.equal(t.posts, 3);
  assert.deepEqual(t.likes, { total: 4, known: 2 });
  assert.deepEqual(t.views, { total: null, known: 0 });
  assert.deepEqual(t.engagement, { total: 5, known: 2 });
});

Deno.test('duplicate post rows count once', () => {
  assert.equal(buildPostRows([post('1', 'a'), post('1', 'a')], [acc('a')]).length, 1);
});

Deno.test('an account in two groups counts once', () => {
  const accounts = [acc('a'), acc('b', 'instagram'), acc('c', 'youtube')];
  const groups = [{ id: 'g1', name: 'North', accounts: [{ id: 'a' }, { id: 'b' }] }, { id: 'g2', name: 'Hindi', accounts: [{ id: 'b' }, { id: 'c' }] }];
  const base = { platforms: [], groupIds: [], accountIds: [] };
  assert.deepEqual(selectAccounts(accounts, { ...base, mode: 'groups', groupIds: ['g1', 'g2'] }, groups).map((a) => a.id), ['a', 'b', 'c']);
  assert.deepEqual(selectAccounts(accounts, { ...base, mode: 'groups', groupIds: ['g2'] }, groups).map((a) => a.id), ['b', 'c']);
  assert.deepEqual(selectAccounts(accounts, { ...base, mode: 'platform', platforms: ['instagram'] }, groups).map((a) => a.id), ['b']);
  assert.deepEqual(selectAccounts(accounts, { ...base, mode: 'accounts', accountIds: ['c', 'a'] }, groups).map((a) => a.id), ['a', 'c']);
  assert.equal(selectAccounts(accounts, { ...base, mode: 'all' }, groups).length, 3);
  assert.equal(selectAccounts(accounts, { ...base, mode: 'groups' }, groups).length, 0);
});

Deno.test('an account without posts still has a profile row', () => {
  const accounts = [acc('a', 'facebook', { followers_start: 100, followers_end: 90 }), acc('b')];
  const posts = buildPostRows([post('1', 'a', { likes: 3, comments: 1 }), post('2', 'a', { likes: 1 })], accounts);
  const rows = buildProfileRows(accounts, posts);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].change, -10);
  assert.equal(rows[0].posts, 2);
  assert.equal(rows[0].engagement, 5);
  assert.equal(rows[0].engagementPerPost, 2.5);
  assert.equal(rows[1].posts, 0);
  assert.equal(rows[1].likes, null);
  assert.equal(rows[1].engagementPerPost, null);
  assert.equal(rows[1].change, null);
  const t = profileTotals(rows);
  assert.equal(t.accounts, 2);
  assert.deepEqual(t.followersEnd, { total: 90, known: 1 });
  assert.deepEqual(t.likes, { total: 4, known: 2 });
  assert.equal(t.views.total, null);
});

Deno.test('totals with no posts at all', () => {
  const t = postTotals([]);
  assert.equal(t.posts, 0);
  assert.equal(t.engagement.total, null);
  assert.deepEqual(engagementSeries([], { startDay: '2026-12-01', endDay: '2026-12-03', bucket: 'day' }).map((p) => p.value), [0, 0, 0]);
});

Deno.test('follower data that starts after the period start is named', () => {
  const a = [acc('a', 'facebook', { followers_start_day: '2026-12-15' }), acc('b', 'facebook', { followers_start_day: '2026-12-18' })];
  assert.match(followerStartNote(a, '2026-12-01'), /2026-12-15/);
  assert.equal(followerStartNote(a, '2026-12-15'), null);
  assert.equal(followerStartNote([acc('a')], '2026-12-01'), null);
});

Deno.test('CSV: injection guarded, negative numbers kept, unknown empty', () => {
  const accounts = [acc('a', 'facebook', { name: '=SUM(A1)' })];
  const posts = buildPostRows([post('1', 'a', { title: '+cmd|x', likes: 2 })], accounts);
  const csv = csvFor('post', posts, ['account', 'text', 'likes', 'views']);
  const [head, line] = csv.split('\r\n');
  assert.equal(head, 'Account,Post text,Likes,Views');
  assert.equal(line, "'=SUM(A1),'+cmd|x,2,");
  const prof = buildProfileRows([acc('a', 'facebook', { followers_start: 10, followers_end: 4 })], []);
  assert.equal(csvFor('profile', prof, ['change', 'likes']).split('\r\n')[1], '-6,');
  assert.equal(safeCsv([['@a', '\tb', '\rc', '-d', 'ok', -3, null]])[0], "'");
  assert.equal(safeCsv([['-d', -3, null, 'a,b']]), `'-d,-3,,"a,b"`);
});

Deno.test('logo and link accept only http(s)', () => {
  assert.equal(safeHttpUrl('javascript:alert(1)'), null);
  assert.equal(safeHttpUrl('data:text/html,x'), null);
  assert.equal(safeHttpUrl('not a url'), null);
  assert.ok(safeHttpUrl('https://x.com/a.png'));
  assert.ok(safeHttpUrl('http://x.com/a.png'));
});

Deno.test('paging reads until a short page and reports progress', async () => {
  const data = Array.from({ length: 2500 }, (_, i) => i);
  const calls = [];
  const seen = [];
  const r = await fetchAllPages(async (o, l) => { calls.push(o); return { data: data.slice(o, o + l), error: null }; }, (n) => seen.push(n));
  assert.equal(r.ok, true);
  assert.equal(r.rows.length, 2500);
  assert.deepEqual(calls, [0, 1000, 2000]);
  assert.deepEqual(seen, [1000, 2000, 2500]);
  // an exact multiple needs one more, empty, page
  const r2 = await fetchAllPages(async (o, l) => ({ data: data.slice(0, 2000).slice(o, o + l), error: null }));
  assert.equal(r2.rows.length, 2000);
});

Deno.test('a failing page gives an error and no rows', async () => {
  const r = await fetchAllPages(async (o) => (o >= 1000 ? { data: null, error: { message: 'Not allowed' } } : { data: new Array(1000).fill(1), error: null }));
  assert.equal(r.ok, false);
  assert.equal(r.error, 'Not allowed');
  assert.equal(r.rows, undefined);
  const t = await fetchAllPages(async () => { throw new Error('offline'); });
  assert.deepEqual(t, { ok: false, error: 'offline' });
});

Deno.test('sorting puts empty figures last and does not change the input', () => {
  const rows = [{ v: null }, { v: 2 }, { v: 9 }];
  assert.deepEqual(sortRows(rows, 'v', 'asc').map((r) => r.v), [2, 9, null]);
  assert.deepEqual(sortRows(rows, 'v', 'desc').map((r) => r.v), [9, 2, null]);
  assert.equal(rows[0].v, null);
});

Deno.test('top posts and the saved data keep 1000 rows with full totals', () => {
  const accounts = [acc('a')];
  const many = Array.from({ length: 1200 }, (_, i) => post(String(i), 'a', { likes: 1 }));
  const rows = buildPostRows(many, accounts);
  assert.equal(topPosts(rows, 10).length, 10);
  const period = resolvePeriod({ kind: 'monthly', month: '2026-12' });
  const data = buildReportData({
    kind: 'post', format: 'tabular', name: 'R', period, scope: 'All accounts', accounts, posts: rows,
    columns: ['date'], branding: { logo: 'javascript:x', color: 'red', name: '', notes: '' }, sections: [],
    now: new Date('2026-12-21T00:00:00Z'),
  });
  assert.equal(data.version, 2);
  assert.equal(data.data_source, 'real');
  assert.equal(data.rows.length, MAX_SAVED_POSTS);
  assert.equal(data.rows_total, 1200);
  assert.equal(data.rows_truncated, true);
  assert.equal(data.post_totals.posts, 1200);
  assert.equal(data.post_totals.likes.total, 1200);
  assert.equal(data.branding.logo, '');
  assert.equal(data.branding.color, '#2563eb');
  assert.ok(isPerformanceData(data));
  assert.equal(isPerformanceData({ data_source: 'real', totals: {} }), false);
  assert.equal(isPerformanceData(null), false);
});

Deno.test('engagement by month for a quarter', () => {
  const accounts = [acc('a')];
  const rows = buildPostRows([
    post('1', 'a', { likes: 2, published_at: '2026-01-05T10:00:00' }),
    post('2', 'a', { likes: 3, published_at: '2026-03-31T23:00:00' }),
  ], accounts);
  const s = engagementSeries(rows, { startDay: '2026-01-01', endDay: '2026-03-31', bucket: 'month' });
  assert.deepEqual(s.map((p) => p.value), [2, 0, 3]);
});

Deno.test('the CSV date is the local day, and a day without any known figure is empty', () => {
  const at = new Date(2026, 11, 1, 0, 30).toISOString(); // half past midnight, local time
  const rows = buildPostRows([{
    id: 'late', account_id: 'x', platform: 'x', published_at: at, title: 'T', content: null, content_type: null,
    permalink: null, likes: null, comments: null, shares: null, views: null,
  }], []);
  assert.equal(csvFor('post', rows, ['date']).split('\r\n')[1], '2026-12-01');
  const s = engagementSeries(rows, { startDay: '2026-12-01', endDay: '2026-12-02', bucket: 'day' });
  assert.deepEqual(s.map((p) => p.value), [null, 0]);
});
