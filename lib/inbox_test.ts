// @ts-nocheck -- runs under Deno: deno test lib/inbox_test.ts
import assert from 'node:assert/strict';
import {
  EMPTY_DRAFT, EMPTY_FILTERS, activeFilterCount, afterAttempt, afterQueued, appendPage, attachmentLinks, canSubmit, countsBytes,
  charLimit, cursorOf, filtersToJson, isMissingFunction, isNetworkError, makeGuard, mergeFirstPage, mergeMessages,
  olderMessagesCursor, submitMode, draftKey, kindFromParam, inboxHref, storageKey, saveStored, loadStored, clearStoredDrafts, parseTags, prependOlderMessages, requestIdFor, safeHttpUrl, sendLabel, shouldRefresh, textLength, usedLength,
  ALL_KINDS, NO_ACCOUNT, applyTab, networkName, replyBlockNotice, staysInTab, tabOf, toggleKind, typeLine, viewAccountIds, visibleRows, withKinds,
} from './inbox.ts';

const conv = (id, at, over = {}) => ({ id, last_message_at: at, ...over });
const msg = (id, at, over = {}) => ({ id, created_at: at, ...over });

Deno.test('filtersToJson leaves out empty values', () => {
  assert.deepEqual(filtersToJson(EMPTY_FILTERS), { status: 'open' });
  const j = filtersToJson({ ...EMPTY_FILTERS, accountIds: ['a'], kind: 'comment', unread: true, search: ' hi ', tag: 'vip', assignedTo: 'u1', from: '2026-12-01', to: '2026-12-02', status: 'done' });
  assert.equal(j.status, 'done');
  assert.deepEqual(j.account_ids, ['a']);
  assert.equal(j.kind, 'comment');
  assert.equal(j.unread, true);
  assert.equal(j.search, 'hi');
  assert.equal(j.assigned_to, 'u1');
  assert.ok(Date.parse(j.from) < Date.parse(j.to));
  assert.equal('starred' in j, false);
  assert.equal('from' in filtersToJson({ ...EMPTY_FILTERS, from: 'garbage' }), false);
});

Deno.test('activeFilterCount ignores open/done', () => {
  assert.equal(activeFilterCount({ ...EMPTY_FILTERS, status: 'done' }), 0);
  assert.equal(activeFilterCount({ ...EMPTY_FILTERS, search: 'q', tag: 'x', accountIds: ['a'] }), 3);
});

Deno.test('cursorOf takes the last row', () => {
  assert.deepEqual(cursorOf([conv('a', '2026-01-02T00:00:00Z'), conv('b', '2026-01-01T00:00:00Z')]), { before: '2026-01-01T00:00:00Z', before_id: 'b' });
  assert.deepEqual(cursorOf([]), { before: null, before_id: null });
});

Deno.test('refresh of a full page keeps older loaded rows and replaces updated ones', () => {
  const current = [conv('5', '2026-01-05T00:00:00Z'), conv('4', '2026-01-04T00:00:00Z'), conv('3', '2026-01-03T00:00:00Z'), conv('1', '2026-01-01T00:00:00Z')];
  // fresh page of 2: '6' is new, '4' updated, '5' is older than the page edge and stays
  const fresh = [conv('6', '2026-01-06T00:00:00Z'), conv('4', '2026-01-07T00:00:00Z', { is_read: true })];
  const merged = mergeFirstPage(current, fresh, 2);
  assert.deepEqual(merged.map((c) => c.id), ['4', '6', '5', '3', '1']);
  assert.equal(merged[0].is_read, true);
});

Deno.test('refresh of a short page is the whole list', () => {
  const current = [conv('1', '2026-01-01T00:00:00Z'), conv('2', '2026-01-02T00:00:00Z')];
  assert.deepEqual(mergeFirstPage(current, [conv('2', '2026-01-02T00:00:00Z')], 30).map((c) => c.id), ['2']);
  assert.deepEqual(mergeFirstPage(current, [], 30), []);
});

Deno.test('equal times are ordered by id, newest first', () => {
  const at = '2026-01-01T00:00:00Z';
  assert.deepEqual(mergeFirstPage([], [conv('a', at), conv('c', at), conv('b', at)], 30).map((c) => c.id), ['c', 'b', 'a']);
});

Deno.test('appendPage skips ids already shown', () => {
  const r = appendPage([{ id: '1' }, { id: '2' }], [{ id: '2' }, { id: '3' }]);
  assert.deepEqual(r.map((x) => x.id), ['1', '2', '3']);
});

Deno.test('messages: oldest first, refresh keeps older pages, older page goes in front', () => {
  const current = [msg('m1', '2026-01-01T00:00:00Z'), msg('m2', '2026-01-02T00:00:00Z'), msg('m3', '2026-01-03T00:00:00Z')];
  const fresh = [msg('m4', '2026-01-04T00:00:00Z'), msg('m3', '2026-01-03T00:00:00Z', { send_status: 'sent' })];
  const merged = mergeMessages(current, fresh, 2);
  assert.deepEqual(merged.map((m) => m.id), ['m1', 'm2', 'm3', 'm4']);
  assert.equal(merged[2].send_status, 'sent');
  const withOlder = prependOlderMessages(merged, [msg('m0', '2025-12-31T00:00:00Z')]);
  assert.equal(withOlder[0].id, 'm0');
  assert.deepEqual(olderMessagesCursor(withOlder), { before: '2025-12-31T00:00:00Z', before_id: 'm0' });
});

Deno.test('one request id per written reply, kept on retry with the same text', () => {
  let n = 0;
  const make = () => `id${++n}`;
  let d = { ...EMPTY_DRAFT, text: 'Hello' };
  const id1 = requestIdFor(d, 'Hello', make);
  d = afterAttempt(d, 'Hello', id1);
  assert.equal(requestIdFor(d, 'Hello', make), id1); // retry after network error
  assert.equal(n, 1);
  assert.notEqual(requestIdFor(d, 'Hello there', make), id1); // edited text is a new reply
});

Deno.test('afterQueued clears only if the text did not change while sending', () => {
  const d = { text: 'Hello', requestId: 'x', sentText: 'Hello' };
  assert.deepEqual(afterQueued(d, 'Hello'), EMPTY_DRAFT);
  const typed = afterQueued({ ...d, text: 'Hello and more' }, 'Hello');
  assert.equal(typed.text, 'Hello and more');
  assert.equal(typed.requestId, null);
});

Deno.test('send states', () => {
  assert.deepEqual(sendLabel('failed').actions, ['retry']);
  assert.deepEqual(sendLabel('unknown').actions, ['mark_sent', 'send_again']);
  assert.equal(sendLabel('unknown').text, 'Check on the network first');
  assert.equal(sendLabel('sent').actions.length, 0);
  assert.equal(sendLabel(null), null);
});

Deno.test('limits count characters and block empty or long text', () => {
  assert.equal(charLimit('instagram', 'message', false), 1000);
  assert.equal(charLimit('facebook', 'comment', false), 8000);
  assert.equal(charLimit('instagram', 'message', true), 5000);
  assert.equal(textLength('a😊b'), 3);
  assert.equal(canSubmit('  ', 10, false), false);
  assert.equal(canSubmit('ok', 10, true), false);
  assert.equal(canSubmit('x'.repeat(11), 10, false), false);
  assert.equal(canSubmit('x'.repeat(10), 10, false), true);
  assert.equal(countsBytes('instagram', 'message', false), true);
  assert.equal(countsBytes('instagram', 'comment', false), false);
  assert.equal(usedLength('আমি', true), 9);
  assert.equal(canSubmit('আমি', 5, false, true), false);
});

Deno.test('only http(s) links are used', () => {
  assert.equal(safeHttpUrl('https://a.com/x'), 'https://a.com/x');
  assert.equal(safeHttpUrl('javascript:alert(1)'), null);
  assert.equal(safeHttpUrl('data:text/html,hi'), null);
  assert.equal(safeHttpUrl(5), null);
  const links = attachmentLinks([{ url: 'https://a.com/i.png', type: 'image' }, 'ftp://x', { url: 'javascript:1' }, 'http://b.com']);
  assert.deepEqual(links.map((l) => l.url), ['https://a.com/i.png', 'http://b.com/']);
  assert.equal(links[0].label, 'Link to a.com (image)');
  assert.equal(links[1].label, 'Link to b.com');
  assert.deepEqual(attachmentLinks(null), []);
});

Deno.test('error kinds', () => {
  assert.equal(isMissingFunction({ code: 'PGRST202' }), true);
  assert.equal(isMissingFunction({ message: 'Could not find the function public.x' }), true);
  assert.equal(isMissingFunction({ code: '42501' }), false);
  assert.equal(isNetworkError({ message: 'Failed to fetch' }), true);
  assert.equal(isNetworkError({ message: 'not allowed' }), false);
});

Deno.test('refresh only while visible and idle; guard drops late answers', () => {
  assert.equal(shouldRefresh('visible', false), true);
  assert.equal(shouldRefresh('hidden', false), false);
  assert.equal(shouldRefresh('visible', true), false);
  const g = makeGuard();
  const a = g.next();
  const b = g.next();
  assert.equal(g.isCurrent(a), false);
  assert.equal(g.isCurrent(b), true);
  assert.equal(g.peek(), b);
});

Deno.test('parseTags', () => {
  assert.deepEqual(parseTags(' vip, , refund,vip '), ['vip', 'refund']);
});

Deno.test('a note never becomes a reply, a blocked reply is never sent', () => {
  assert.equal(submitMode('note', false), 'note');
  assert.equal(submitMode('note', true), 'note'); // can_reply turned true by a refresh
  assert.equal(submitMode('reply', true), 'reply');
  assert.equal(submitMode('reply', false), 'blocked');
  assert.notEqual(draftKey('c1', 'note'), draftKey('c1', 'reply'));
});

Deno.test('type in the address is the kind filter', () => {
  assert.equal(kindFromParam('comment'), 'comment');
  assert.equal(kindFromParam('review'), '');
  assert.equal(kindFromParam(null), '');
  assert.equal(inboxHref('mention'), '/dashboard/inbox?type=mention');
  assert.equal(inboxHref(''), '/dashboard/inbox');
});

Deno.test('stored drafts: per user, empty removes, sign-out clears', () => {
  const m = new Map();
  const store = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k), get length() { return m.size; }, key: (i) => Array.from(m.keys())[i] ?? null };
  const a = storageKey('u1', 'w', 'c', 'note');
  const b = storageKey('u2', 'w', 'c', 'note');
  saveStored(store, a, 'hello'); saveStored(store, b, 'other');
  assert.equal(loadStored(store, a), 'hello');
  saveStored(store, a, '');
  assert.equal(loadStored(store, a), '');
  saveStored(store, a, 'again');
  clearStoredDrafts(store, 'u1');
  assert.equal(loadStored(store, a), '');
  assert.equal(loadStored(store, b), 'other');
  assert.equal(loadStored(null, a), '');
});

// ── Inboxes, tabs, types, reply window (ADR-023) ──────────────────────────────

Deno.test('tabs set the server filters and read them back', () => {
  for (const t of ['inbox', 'unread', 'starred', 'done']) assert.equal(tabOf(applyTab(EMPTY_FILTERS, t)), t);
  assert.deepEqual(filtersToJson(applyTab(EMPTY_FILTERS, 'starred')), { starred: true }); // open and done
  assert.deepEqual(filtersToJson(applyTab(EMPTY_FILTERS, 'unread')), { status: 'open', unread: true });
  assert.deepEqual(filtersToJson(applyTab(EMPTY_FILTERS, 'done')), { status: 'done' });
  assert.equal(activeFilterCount(applyTab(EMPTY_FILTERS, 'unread')), 0);
});

Deno.test('type checkboxes: empty means all, the last box stays, one type goes to the server', () => {
  assert.deepEqual(toggleKind([], 'mention'), ['comment', 'message']);
  assert.deepEqual(toggleKind(['comment', 'message'], 'mention'), []);
  assert.deepEqual(toggleKind(['comment'], 'comment'), ['comment']);
  assert.deepEqual(toggleKind(['comment'], 'message'), ['comment', 'message']);
  assert.deepEqual(toggleKind(['comment', 'message'], 'comment'), ['message']);
  const one = withKinds(EMPTY_FILTERS, ['message']);
  assert.equal(filtersToJson(one).kind, 'message');
  const two = withKinds(EMPTY_FILTERS, ['comment', 'message']);
  assert.equal('kind' in filtersToJson(two), false);
  assert.equal(activeFilterCount(two), 1);
  assert.equal(activeFilterCount(withKinds(EMPTY_FILTERS, [])), 0);
  assert.equal(ALL_KINDS.length, 3);
});

Deno.test('visibleRows cuts two types and sorts oldest first', () => {
  const rows = [
    { id: 'c', kind: 'comment', last_message_at: '2026-01-03T00:00:00Z' },
    { id: 'm', kind: 'mention', last_message_at: '2026-01-02T00:00:00Z' },
    { id: 'd', kind: 'message', last_message_at: '2026-01-01T00:00:00Z' },
  ];
  assert.deepEqual(visibleRows(rows, { kinds: [], sort: 'newest' }).map((r) => r.id), ['c', 'm', 'd']);
  assert.deepEqual(visibleRows(rows, { kinds: ['comment', 'message'], sort: 'newest' }).map((r) => r.id), ['c', 'd']);
  assert.deepEqual(visibleRows(rows, { kinds: [], sort: 'oldest' }).map((r) => r.id), ['d', 'm', 'c']);
  assert.deepEqual(rows.map((r) => r.id), ['c', 'm', 'd']); // the input is not changed
});

Deno.test('a row stays in a tab only while it still matches', () => {
  assert.equal(staysInTab({ status: 'done', is_starred: false }, { status: 'open', starred: false }), false);
  assert.equal(staysInTab({ status: 'done', is_starred: true }, { status: '', starred: true }), true);
  assert.equal(staysInTab({ status: 'open', is_starred: false }, { status: '', starred: true }), false);
});

Deno.test('inbox views: an empty inbox matches no account', () => {
  assert.deepEqual(viewAccountIds({ account_ids: ['a', 'b'] }), ['a', 'b']);
  assert.deepEqual(viewAccountIds({ account_ids: [] }), [NO_ACCOUNT]);
});

Deno.test('type line of a row', () => {
  assert.equal(typeLine({ kind: 'message', account_name: 'Acme' }), 'DM Acme');
  assert.equal(typeLine({ kind: 'comment', account_name: 'Acme' }), "Commented on Acme's post");
  assert.equal(typeLine({ kind: 'mention', account_name: null }, 'Instagram'), 'Mentioned Instagram');
});

Deno.test('reply notice: closed windows, also one that ended after loading', () => {
  const now = Date.parse('2026-12-23T12:00:00Z');
  const base = { can_reply: true, reply_block_reason: null, kind: 'message', reply_until: '2026-12-24T12:00:00Z', platform: 'facebook' };
  assert.equal(replyBlockNotice(base, now), null);
  assert.equal(replyBlockNotice({ ...base, reply_until: '2026-12-23T11:00:00Z' }, now), 'The 7-day reply window has closed. Reply in Facebook instead.');
  assert.equal(replyBlockNotice({ ...base, platform: 'whatsapp', reply_until: '2026-12-22T11:00:00Z' }, now), 'The 24-hour reply window has closed. Reply in WhatsApp instead.');
  assert.equal(replyBlockNotice({ ...base, can_reply: false, reply_block_reason: 'Server text' }, now), 'Server text');
  assert.equal(replyBlockNotice({ ...base, kind: 'comment', reply_until: '2026-12-01T00:00:00Z' }, now), null);
  assert.equal(networkName('instagram'), 'Instagram');
});
