// @ts-nocheck -- runs under Deno: deno test --no-check --no-lock --node-modules-dir=manual lib/post-list_test.ts
import assert from 'node:assert/strict';
import {
  bulkResult, canCancel, canDelete, canRetry, canSelect, dayStart, duplicateLink, editLink, hasFilter, lastPage, listArgs, NO_FILTER, openLink, pageLabel, tabFrom, whenText,
} from './post-list.ts';

const post = (over = {}) => ({
  id: 'p1', state: 'draft', status: 'draft', is_mine: true, author_id: 'u', author_name: null, account_id: 'a', account_name: 'Shop',
  platform: 'facebook', title: null, content: 'x', approval_status: 'none', approval_note: null, scheduled_at: null, published_at: null,
  created_at: '2026-12-01T00:00:00Z', permalink: null, error_message: null, ...over,
});

Deno.test('the tab comes from the address only when it exists', () => {
  assert.equal(tabFrom('rejected'), 'rejected');
  for (const x of [null, undefined, '', 'cancelled', 'nonsense']) assert.equal(tabFrom(x), 'all');
});

Deno.test('arguments: empty filters are no filter, the last day is included', () => {
  const none = listArgs('w', NO_FILTER, 0);
  assert.deepEqual([none.p_state, none.p_account_ids, none.p_group_ids, none.p_platforms, none.p_author_id, none.p_from, none.p_to, none.p_search, none.p_limit, none.p_offset],
    ['all', [], [], [], null, null, null, null, 100, 0]);
  const some = listArgs('w', { ...NO_FILTER, tab: 'failed', accountId: 'a', from: '2026-12-31', to: '2026-12-31', search: ' hi ' }, 2);
  assert.deepEqual([some.p_state, some.p_account_ids, some.p_search, some.p_offset], ['failed', ['a'], 'hi', 200]);
  assert.equal(some.p_from, new Date(2026, 11, 31).toISOString());
  assert.equal(some.p_to, new Date(2027, 0, 1).toISOString());
  assert.equal(dayStart('31.12.2026'), null);
});

Deno.test('filters in use', () => {
  assert.equal(hasFilter({ ...NO_FILTER, tab: 'draft', search: '  ' }), false);
  assert.equal(hasFilter({ ...NO_FILTER, platform: 'x' }), true);
});

Deno.test('paging', () => {
  assert.equal(pageLabel(0, 100, 220), '1-100 of 220');
  assert.equal(pageLabel(1, 20, 120), '101-120 of 120');
  assert.equal(pageLabel(0, 0, 0), '0 posts');
  assert.deepEqual([0, 1, 100, 101, 220].map(lastPage), [0, 0, 0, 1, 2]);
});

Deno.test('only the author changes a post, and only while it can be changed', () => {
  assert.ok(canDelete(post()));
  assert.ok(canCancel(post({ state: 'scheduled', status: 'scheduled' })));
  assert.ok(!canCancel(post({ state: 'scheduled', status: 'publishing' })));
  assert.ok(canRetry(post({ state: 'failed', status: 'failed' })));
  for (const state of ['waiting', 'published', 'failed', 'rejected', 'cancelled']) assert.ok(!canSelect(post({ state, status: state })), state);
  for (const p of [post(), post({ state: 'scheduled', status: 'scheduled' }), post({ state: 'failed', status: 'failed' })]) {
    const other = { ...p, is_mine: false };
    assert.ok(!canSelect(other) && !canRetry(other) && !editLink(other));
  }
});

Deno.test('links go to the pages that exist', () => {
  assert.equal(editLink(post()).href, '/dashboard/publish/compose?post=p1');
  assert.equal(editLink(post({ state: 'failed' })).href, '/dashboard/publish/failed');
  assert.equal(editLink(post({ state: 'waiting', is_mine: false })).href, '/dashboard/approvals');
  assert.equal(editLink(post({ state: 'published' })), null);
  // A post that waits for its time is edited in Compose. One that is being sent is not.
  assert.deepEqual(editLink(post({ state: 'scheduled', status: 'scheduled' })), { href: '/dashboard/publish/compose?post=p1', label: 'Edit' });
  assert.equal(editLink(post({ state: 'scheduled', status: 'queued' })).href, '/dashboard/publish/compose?post=p1');
  assert.equal(editLink(post({ state: 'scheduled', status: 'publishing' })).href, '/dashboard/schedule');
  assert.equal(duplicateLink(post({ id: 'a b', state: 'published' })), '/dashboard/publish/compose?copy=a%20b');
  assert.equal(openLink({ permalink: 'https://x.com/1' }), 'https://x.com/1');
  for (const bad of [null, '', 'javascript:alert(1)', '/x']) assert.equal(openLink({ permalink: bad }), null);
});

Deno.test('texts', () => {
  assert.deepEqual(bulkResult('deleted', 3, 3), { title: '3 posts deleted', ok: true });
  assert.deepEqual(bulkResult('cancelled', 1, 0), { title: '0 of 1 post cancelled', ok: false });
  assert.match(whenText(post({ state: 'published', published_at: '2026-12-05T10:00:00Z' })), /^Published 5 Dec 2026/);
  assert.match(whenText(post({ state: 'scheduled', scheduled_at: '2026-12-05T10:00:00Z' })), /^Goes out /);
  assert.match(whenText(post()), /^Created /);
});

Deno.test('listArgs sends the tag only when one is chosen', () => {
  assert.equal('p_tag_ids' in listArgs('w', NO_FILTER, 0), false);
  assert.deepEqual(listArgs('w', { ...NO_FILTER, tagId: 't1' }, 0).p_tag_ids, ['t1']);
  assert.equal(hasFilter({ ...NO_FILTER, tagId: 't1' }), true);
});
