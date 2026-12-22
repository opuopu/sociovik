// @ts-nocheck -- runs under Deno: deno test --no-check --no-lock lib/org-users-rules_test.ts
import assert from 'node:assert/strict';
import {
  allowedAccountSort, ariaSort, directIds, nextSort, normalizeWebsite, parseUsage, peopleKind, shortId, usageText,
  BUSINESS_TYPES, COMPANY_SIZES,
} from './org-users-rules.ts';

Deno.test('clicking a column head: same column flips, a new one starts at its own default', () => {
  assert.deepEqual(nextSort({ key: 'name', desc: false }, 'name'), { key: 'name', desc: true });
  assert.deepEqual(nextSort({ key: 'name', desc: true }, 'name'), { key: 'name', desc: false });
  assert.deepEqual(nextSort({ key: 'name', desc: true }, 'platform'), { key: 'platform', desc: false });
  assert.deepEqual(nextSort({ key: 'name', desc: false }, 'team', ['team', 'clients']), { key: 'team', desc: true });
});

Deno.test('aria-sort follows the current sort', () => {
  assert.equal(ariaSort({ key: 'name', desc: false }, 'name'), 'ascending');
  assert.equal(ariaSort({ key: 'name', desc: true }, 'name'), 'descending');
  assert.equal(ariaSort({ key: 'name', desc: true }, 'status'), 'none');
});

Deno.test('only owner and admins sort by team or client counts', () => {
  assert.equal(allowedAccountSort('team', false), 'name');
  assert.equal(allowedAccountSort('clients', false), 'name');
  assert.equal(allowedAccountSort('team', true), 'team');
  assert.equal(allowedAccountSort('platform', false), 'platform');
});

Deno.test('short id is 8 upper-case characters of the uuid', () => {
  assert.equal(shortId('0a1b2c3d-0000-4000-8000-000000000001'), '0A1B2C3D');
});

Deno.test('usage is read safely', () => {
  assert.deepEqual(parseUsage({ used: 4, limit: 10, locked: false }), { used: 4, limit: 10, locked: false });
  assert.deepEqual(parseUsage({ used: 4, limit: null }), { used: 4, limit: null, locked: false });
  assert.equal(parseUsage(null), null);
  assert.equal(parseUsage({ used: 'x' }), null);
});

Deno.test('usage badge text and tone', () => {
  assert.deepEqual(usageText({ used: 1045, limit: 1050, locked: false }), { text: '1,045 / 1,050 accounts', tone: 'warning' });
  assert.equal(usageText({ used: 10, limit: 10, locked: false }).tone, 'destructive');
  assert.equal(usageText({ used: 3, limit: 0, locked: true }).tone, 'destructive');
  assert.equal(usageText({ used: 2, limit: 10, locked: false }).tone, 'neutral');
  assert.deepEqual(usageText({ used: 12, limit: null, locked: false }), { text: '12 accounts, no limit', tone: 'neutral' });
});

Deno.test('website: empty is fine, bare domain gets https, bad input is refused', () => {
  assert.deepEqual(normalizeWebsite('  '), { value: null, error: null });
  assert.equal(normalizeWebsite('example.com').value, 'https://example.com');
  assert.equal(normalizeWebsite('http://shop.example.in/about/').value, 'http://shop.example.in/about');
  assert.ok(normalizeWebsite('javascript:alert(1)').error);
  assert.ok(normalizeWebsite('localhost').error);
  assert.ok(normalizeWebsite('ftp://example.com').error);
});

Deno.test('people kind per role: owner and admins have none', () => {
  assert.equal(peopleKind('client'), 'client');
  assert.equal(peopleKind('manager'), 'team');
  assert.equal(peopleKind('content_creator'), 'team');
  assert.equal(peopleKind('admin'), null);
  assert.equal(peopleKind('owner'), null);
});

Deno.test('only ticked people are saved as direct assignments', () => {
  const rows = [{ user_id: 'a', direct: true }, { user_id: 'b', direct: false }, { user_id: 'c', direct: true }];
  assert.deepEqual(directIds(rows, new Set(['a', 'b'])), ['a', 'b']);
  assert.deepEqual(directIds(rows, new Set(['z'])), []);
});

Deno.test('select values match the database lists', () => {
  assert.deepEqual(BUSINESS_TYPES.map((b) => b.value), ['agency', 'small_business', 'enterprise', 'freelancer', 'creator', 'nonprofit', 'other']);
  assert.deepEqual(COMPANY_SIZES.map((c) => c.value), ['1', '2-10', '11-50', '51-200', '201-500', '501-1000', '1000+']);
});
