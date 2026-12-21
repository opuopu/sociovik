// @ts-nocheck -- runs under Deno: deno test -A --node-modules-dir=none lib/report-templates_test.ts
import assert from 'node:assert/strict';
import { resolvePeriod } from './performance-report.ts';
import { BUILT_IN_TEMPLATES, copyName, missingChoices, parseReportLink, parseSettings, relativeFor, startFromReport } from './report-templates.ts';

const rel = (relative, now) => { const p = resolvePeriod({ kind: 'relative', relative }, now); return `${p.startDay} ${p.endDay}`; };

Deno.test('relative periods', () => {
  const now = new Date(2027, 0, 3, 23, 30); // Sunday
  assert.equal(rel('last_7_days', now), '2026-12-28 2027-01-03');
  assert.equal(rel('last_30_days', now), '2026-12-05 2027-01-03');
  assert.equal(rel('last_week', now), '2026-12-21 2026-12-27');
  assert.equal(rel('last_week', new Date(2027, 0, 4)), '2026-12-28 2027-01-03'); // Monday
  assert.equal(rel('last_month', now), '2026-12-01 2026-12-31');
  assert.equal(rel('last_month', new Date(2028, 2, 31)), '2028-02-01 2028-02-29');
  assert.equal(rel('last_quarter', now), '2026-10-01 2026-12-31');
  assert.equal(rel('last_year', now), '2026-01-01 2026-12-31');
  assert.equal(rel('this_month', now), '2027-01-01 2027-01-03');
  assert.equal(resolvePeriod({ kind: 'relative' }), null);
});

Deno.test('built-in templates are three valid settings', () => {
  assert.equal(BUILT_IN_TEMPLATES.length, 3);
  for (const t of BUILT_IN_TEMPLATES) assert.deepEqual(parseSettings(JSON.parse(JSON.stringify(t.settings))), t.settings);
});

Deno.test('settings from the database: bad values are dropped, a bad selection is refused', () => {
  const ok = BUILT_IN_TEMPLATES[0].settings;
  for (const bad of [null, 'x', {}, { ...ok, kind: 'other' }, { ...ok, accounts: undefined }, { ...ok, accounts: { mode: 'x' } }]) assert.equal(parseSettings(bad), null);
  const s = parseSettings({ ...ok, columns: ['likes', 'token', 3], sections: ['x', 'table'], period: 'x', branding: { color: 'red;x', name: 5 } });
  assert.deepEqual([s.columns, s.sections, s.period, s.branding.color, s.branding.name], [['likes'], ['table'], 'last_month', '#2563eb', '']);
});

Deno.test('clone of a report', () => {
  const s = BUILT_IN_TEMPLATES[2].settings;
  const data = { kind: 'post', format: 'tabular', columns: ['likes'], sections: [], branding: {}, scope: '2 picked accounts',
    period: { start: '2026-11-01', end: '2026-11-30' }, rows: [{ accountId: 'a' }, { accountId: 'b' }, { accountId: 'a' }] };
  const old = startFromReport('1', 'R', data);
  assert.deepEqual(old.settings.accounts, { mode: 'accounts', platforms: [], groupIds: [], accountIds: ['a', 'b'] });
  assert.deepEqual(old.period, { kind: 'custom', start: '2026-11-01', end: '2026-11-30' });
  assert.ok(old.notice);
  assert.equal(startFromReport('1', 'R', { ...data, scope: 'All accounts' }).settings.accounts.mode, 'all');
  const now = startFromReport('1', 'R', { ...data, settings: s, period_input: { kind: 'monthly', month: '2026-11' } });
  assert.deepEqual([now.settings, now.period, now.name, now.notice], [s, { kind: 'monthly', month: '2026-11' }, 'R (copy)', undefined]);
  assert.equal(startFromReport('1', 'R', { ...data, settings: s, period_input: { kind: 'relative', relative: 'last_month' } }).period.kind, 'custom');
});

Deno.test('names, period choice, missing accounts and the mail link', () => {
  assert.equal(copyName('A', []), 'A (copy)');
  assert.equal(copyName('A (copy)', ['a (COPY)']), 'A (copy 2)');
  assert.equal(copyName('x'.repeat(100), []).length, 100);
  assert.deepEqual(['monthly', 'quarterly', 'yearly', 'custom'].map((kind) => relativeFor({ kind })), ['last_month', 'last_quarter', 'last_year', 'last_30_days']);
  const sel = { mode: 'accounts', platforms: [], groupIds: ['g'], accountIds: ['a', 'b'] };
  assert.equal(missingChoices(sel, ['a'], []), 1);
  assert.equal(missingChoices({ ...sel, mode: 'groups' }, [], ['g']), 0);
  assert.equal(missingChoices({ ...sel, mode: 'all' }, [], []), 0);
  const id = '11111111-1111-4111-8111-111111111111';
  assert.deepEqual(parseReportLink(`?schedule=${id}&from=2026-11-01&to=2026-11-30`), { scheduleId: id, from: '2026-11-01', to: '2026-11-30' });
  for (const bad of ['', '?schedule=1&from=2026-11-01&to=2026-11-30', `?schedule=${id}`]) assert.equal(parseReportLink(bad), null);
});
