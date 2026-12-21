// @ts-nocheck -- runs under Deno: deno test lib/account-list_test.ts
import assert from 'node:assert/strict';
import {
  allows, canConnectAccounts, chunk, csvRows, growingLists, oauthErrorText, rangeLabel, runInParts, splitByAction,
} from './account-list.ts';

const acct = (over = {}) => ({
  id: 'a', platform: 'facebook', name: 'Shop', username: 'shop', connection_status: 'connected',
  is_mine: false, is_shared: true, connected_by_name: 'Ana', last_connected_at: null, followers: 10,
  group_ids: [], member_count: null, can_manage: false, ...over,
});

Deno.test('chunk splits in parts of 200', () => {
  const ids = Array.from({ length: 450 }, (_, i) => String(i));
  assert.deepEqual(chunk(ids).map((p) => p.length), [200, 200, 50]);
  assert.deepEqual(chunk([]), []);
});

Deno.test('rangeLabel', () => {
  assert.equal(rangeLabel(0, 50, 1026), '1-50 of 1026');
  assert.equal(rangeLabel(1000, 26, 1026), '1001-1026 of 1026');
  assert.equal(rangeLabel(0, 0, 0), '0 accounts');
});

Deno.test('actions follow can_manage, is_mine and is_shared', () => {
  assert.equal(allows('share', acct({ is_mine: true, is_shared: false })), true);
  assert.equal(allows('share', acct({ is_mine: true, is_shared: true })), false);
  assert.equal(allows('private', acct({ is_mine: true, is_shared: true })), true);
  assert.equal(allows('private', acct({ is_mine: false, is_shared: true })), false);
  assert.equal(allows('disconnect', acct({ can_manage: true })), true);
  assert.equal(allows('group', acct({ is_shared: false })), false);
  assert.equal(allows('group', acct(), { canGroup: false }), false);
});

Deno.test('splitByAction counts the left out', () => {
  const sel = [acct({ id: '1', can_manage: true }), acct({ id: '2' }), acct({ id: '3', can_manage: true })];
  const r = splitByAction('disconnect', sel);
  assert.deepEqual(r.allowed.map((a) => a.id), ['1', '3']);
  assert.equal(r.leftOut, 1);
});

Deno.test('runInParts goes one after another and stops at an error', async () => {
  const ids = Array.from({ length: 450 }, (_, i) => String(i));
  const seen = [];
  let running = 0;
  const ok = await runInParts(ids, async (p) => {
    running++; assert.equal(running, 1);
    seen.push(p.length);
    await Promise.resolve();
    running--;
    return null;
  });
  assert.deepEqual(seen, [200, 200, 50]);
  assert.deepEqual(ok, { done: 450, error: null });

  let n = 0;
  const bad = await runInParts(ids, async () => (++n === 2 ? 'Not allowed' : null));
  assert.deepEqual(bad, { done: 200, error: 'Not allowed' });

  const thrown = await runInParts(['x'], async () => { throw new Error('offline'); });
  assert.deepEqual(thrown, { done: 0, error: 'offline' });
});

Deno.test('growingLists keeps the existing members and skips duplicates', () => {
  const add = Array.from({ length: 250 }, (_, i) => `n${i}`);
  const lists = growingLists(['old', 'n0'], [...add, 'n1']);
  assert.deepEqual(lists.map((l) => l.length), [202, 251 + 0]);
  assert.equal(lists[0][0], 'old');
  assert.equal(new Set(lists[1]).size, lists[1].length);
  assert.deepEqual(growingLists(['a'], ['a']), []);
});

Deno.test('csvRows has no token column and respects the admin column', () => {
  const opts = { groupNames: new Map([['g1', 'Delhi'], ['g2', 'Hindi']]), platformLabel: (p) => p.toUpperCase(), showAssigned: true };
  const rows = csvRows([acct({ group_ids: ['g1', 'g2', 'gone'], member_count: 3, is_shared: false })], opts);
  assert.equal(rows[0].length, rows[1].length);
  assert.ok(!rows[0].join(',').toLowerCase().includes('token'));
  assert.equal(rows[1][4], 'Private');
  assert.equal(rows[1][5], 'Delhi; Hindi');
  assert.equal(rows[1][6], 3);
  const plain = csvRows([acct()], { ...opts, showAssigned: false });
  assert.ok(!plain[0].includes('Assigned people'));
  assert.equal(plain[0].length, plain[1].length);
});

Deno.test('callback error texts and connect right', () => {
  assert.equal(oauthErrorText('different_account'),
    'You signed in with a different account. Sign in with the account you want to reconnect.');
  assert.ok(oauthErrorText('not_allowed'));
  for (const c of ['already_in_team', 'platform_mismatch', 'access_check_failed', 'save_failed']) assert.ok(oauthErrorText(c));
  assert.equal(oauthErrorText('access_check_failed'), 'Could not check your access. Try again.');
  assert.equal(oauthErrorText('other'), null);
  assert.equal(canConnectAccounts('manager', []), true);
  assert.equal(canConnectAccounts('client', []), false);
  assert.equal(canConnectAccounts('client', ['connect_accounts']), true);
  assert.equal(canConnectAccounts('content_creator', ['connect_accounts']), false);
  assert.equal(canConnectAccounts(null, []), false);
});
