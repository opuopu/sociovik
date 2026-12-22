// @ts-nocheck -- runs under Deno: deno test lib/bulk-import_test.ts
import assert from 'node:assert/strict';
import {
  bulkFileProblem, isPublicHttpUrl, mediaListProblems, parseBulkCsv, parseDateTime, planBulkPosts, planLibrary, rowLimit,
  runLibraryImport, sampleCsv, summarizeBulk, tagsToCreate, toBulkInsertRow, validateBulkRows, zonedToUtc,
  addLibraryResults, addScheduleResults, countProblems, bulkPostKey, chunkRpcRows, emptyOutcome, toRpcRows,
} from './bulk-import.ts';

const acct = (id, platform, name, handle, status = 'connected') => ({ id, platform, name, handle, connection_status: status });
const ACCOUNTS = [acct('fb1', 'facebook', 'Bakery', 'bakery'), acct('tw1', 'twitter', 'Cafe', '@cafe'), acct('ig1', 'instagram', 'Gym', '@gym'), acct('ig2', 'instagram', 'Old', '@old', 'expired')];
const GROUPS = [{ id: 'g1', name: 'Food', accountIds: ['fb1', 'tw1'] }];
const NOW = Date.UTC(2026, 11, 21, 12, 0);
const ctx = (o = {}) => ({ mode: 'schedule', timeZone: 'UTC', now: NOW, accounts: ACCOUNTS, groups: GROUPS, defaultAccountIds: ['fb1'], requireAccounts: true, existingTags: ['Sale'], canCreateTags: true, ...o });
const row = (o = {}) => ({ line: 2, text: 'Hello', media: '', when: '2026-12-25 10:00', comment: '', tags: '', accounts: '', ...o });

// ── parser ──
Deno.test('parses the sample file with quotes, BOM and a line break in a cell', () => {
  const r = parseBulkCsv('\ufeff' + sampleCsv(new Date(2026, 11, 21)));
  assert.equal(r.error, null);
  assert.equal(r.rows.length, 3);
  assert.equal(r.rows[0].media, 'https://example.com/menu.jpg;https://example.com/menu-2.jpg');
  assert.equal(r.rows[0].when, '2026-12-23 10:00');
  assert.equal(r.rows[2].text, 'A text-only post.\nTwo lines in one cell, in quotes.');
  assert.equal(r.rows[1].line, 3);
});
Deno.test('old date + time columns join into one; semicolon file; blank lines skipped', () => {
  const r = parseBulkCsv('date;time;text\n2026-12-25;10:00;Hi\n;;\n');
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].when, '2026-12-25 10:00');
});
Deno.test('file errors', () => {
  assert.match(parseBulkCsv('').error, /empty/);
  assert.match(parseBulkCsv('a,b\n1,2').error, /"text" column/);
  assert.match(parseBulkCsv('text\n').error, /no rows/);
  assert.match(parseBulkCsv('text\na\nb\nc', 2).error, /limit is 2/);
});
Deno.test('row limit is 500 or the plan batch when lower', () => {
  assert.equal(rowLimit(null), 500);
  assert.equal(rowLimit(100), 100);
  assert.equal(rowLimit(2000), 500);
  assert.equal(rowLimit(0), 500);
});

// ── dates ──
Deno.test('date formats in a time zone', () => {
  assert.equal(parseDateTime('2026-12-25 10:00', 'UTC').iso, '2026-12-25T10:00:00.000Z');
  assert.equal(parseDateTime('2026-12-25T10:00', 'Asia/Kolkata').iso, '2026-12-25T04:30:00.000Z');
  assert.equal(parseDateTime('25/12/2026 6:30 PM', 'Asia/Kolkata').iso, '2026-12-25T13:00:00.000Z');
  assert.equal(parseDateTime('25-12-2026 18:30', 'UTC').iso, '2026-12-25T18:30:00.000Z');
  assert.equal(parseDateTime('25 Dec 2026 6pm', 'UTC').iso, '2026-12-25T18:00:00.000Z');
  assert.equal(parseDateTime('Dec 25, 2026 12:00 am', 'UTC').iso, '2026-12-25T00:00:00.000Z');
  assert.equal(parseDateTime('2026-12-25T10:00:00+05:30', 'UTC').iso, '2026-12-25T04:30:00.000Z');
  assert.equal(parseDateTime('2026-07-01 09:00', 'America/New_York').iso, '2026-07-01T13:00:00.000Z');
});
Deno.test('bad dates', () => {
  assert.match(parseDateTime('', 'UTC').error, /missing/);
  assert.match(parseDateTime('2026-12-25', 'UTC').error, /time is missing/);
  assert.match(parseDateTime('31/02/2026 10:00', 'UTC').error, /does not exist/);
  assert.match(parseDateTime('2026-12-25 25:00', 'UTC').error, /not valid|does not exist/);
  assert.match(parseDateTime('13:00 on Monday', 'UTC').error ?? '', /./);
  assert.equal(zonedToUtc(2026, 3, 8, 2, 30, 'America/New_York'), null); // skipped by the clock change
});

// ── urls ──
Deno.test('public web addresses only', () => {
  assert.equal(isPublicHttpUrl('https://example.com/a.jpg'), true);
  for (const u of ['ftp://example.com/a', 'javascript:alert(1)', 'http://localhost/a', 'http://127.0.0.1/a', 'http://10.0.0.5/a', 'http://192.168.1.1/a',
    'http://172.20.1.1/a', 'http://169.254.169.254/latest', 'https://user:pw@example.com/a', 'http://[::1]/a', 'http://intranet/a', 'data:image/png;base64,AA', 'not a url']) {
    assert.equal(isPublicHttpUrl(u), false, u);
  }
});
Deno.test('one video or several images', () => {
  assert.deepEqual(mediaListProblems(['https://e.com/a.jpg', 'https://e.com/b.png']), []);
  assert.deepEqual(mediaListProblems(['https://e.com/a.mp4']), []);
  assert.match(mediaListProblems(['https://e.com/a.mp4', 'https://e.com/b.mp4'])[0], /one video/);
  assert.match(mediaListProblems(['https://e.com/a.mp4', 'https://e.com/b.jpg'])[0], /Do not mix/);
  assert.match(mediaListProblems(['https://e.com/a.jpg', 'https://e.com/a.jpg'])[0], /twice/);
  assert.match(mediaListProblems(Array.from({ length: 11 }, (_, i) => `https://e.com/${i}.jpg`))[0], /10 images/);
  assert.match(mediaListProblems(['file:///etc/passwd'])[0], /public web address/);
});

// ── validation ──
Deno.test('a good row has no errors and uses the chosen accounts', () => {
  const [r] = validateBulkRows([row({ tags: 'sale;New', comment: 'See link' })], ctx());
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.accountIds, ['fb1']);
  assert.deepEqual(r.tagNames, ['Sale', 'New']);
  assert.deepEqual(r.newTags, ['New']);
});
Deno.test('missing fields, past time, and nothing to post', () => {
  const rs = validateBulkRows([row({ text: '' }), row({ when: '2020-01-01 10:00', text: 'b' }), row({ when: '', text: 'c' })], ctx());
  assert.match(rs[0].errors[0], /no text and no media/);
  assert.match(rs[1].errors[0], /in the past/);
  assert.match(rs[2].errors[0], /missing/);
});
Deno.test('tags: not allowed to create, too long, too many', () => {
  const [a] = validateBulkRows([row({ tags: 'Brand new' })], ctx({ canCreateTags: false }));
  assert.match(a.errors[0], /cannot create tags/);
  const [b] = validateBulkRows([row({ tags: 'x'.repeat(41) })], ctx());
  assert.match(b.errors[0], /longer than 40/);
  const [c] = validateBulkRows([row({ tags: Array.from({ length: 11 }, (_, i) => `t${i}`).join(';') })], ctx());
  assert.match(c.errors.join(' '), /10 tags at most/);
  const [d] = validateBulkRows([row({ tags: 'sale; #SALE' })], ctx({ canCreateTags: false }));
  assert.deepEqual(d.errors, []); // an existing tag matches in any case
});
Deno.test('row accounts: ids, names, groups; unknown and disconnected are refused', () => {
  const [a] = validateBulkRows([row({ accounts: 'tw1;Food' })], ctx());
  assert.deepEqual(a.accountIds.sort(), ['fb1', 'tw1']);
  const [b] = validateBulkRows([row({ accounts: 'nope-id' })], ctx());
  assert.match(b.errors[0], /not an account/);
  const [c] = validateBulkRows([row({ accounts: 'ig2' })], ctx());
  assert.match(c.errors.join(' '), /not connected/);
});
Deno.test('network limits: error with accounts, note before accounts are chosen', () => {
  const long = 'x'.repeat(300);
  const [a] = validateBulkRows([row({ text: long, accounts: 'tw1' })], ctx());
  assert.match(a.errors[0], /X \(Twitter\) \(300 of 280\)/);
  const [b] = validateBulkRows([row({ text: long })], ctx({ defaultAccountIds: [], requireAccounts: false }));
  assert.deepEqual(b.errors, []);
  assert.match(b.notes[0], /too long for/);
  const [c] = validateBulkRows([row()], ctx({ defaultAccountIds: [] }));
  assert.match(c.errors[0], /No account/);
});
Deno.test('Instagram needs media; first comment too long is an error', () => {
  const [a] = validateBulkRows([row({ accounts: 'ig1' })], ctx());
  assert.match(a.errors.join(' '), /needs an image or video/);
  const [b] = validateBulkRows([row({ comment: 'c'.repeat(2201) })], ctx());
  assert.match(b.errors[0], /first comment/);
});
Deno.test('same row twice is refused for the later one', () => {
  const rs = validateBulkRows([row(), row({ line: 3 })], ctx());
  assert.deepEqual(rs[0].errors, []);
  assert.match(rs[1].errors[0], /Same as row 2/);
});
Deno.test('library mode ignores date and accounts, needs text or media', () => {
  const rs = validateBulkRows([row({ when: 'garbage', accounts: 'zzz' }), row({ text: '', media: '', line: 3 }), row({ text: '', media: 'http://127.0.0.1/a.jpg', line: 4 })], ctx({ mode: 'library', defaultAccountIds: [], requireAccounts: false }));
  assert.deepEqual(rs[0].errors, []);
  assert.match(rs[1].errors[0], /no text and no media/);
  assert.match(rs[2].errors[0], /public web address/);
});
Deno.test('summary and file limits', () => {
  const rs = validateBulkRows([row(), row({ line: 3, text: '' })], ctx({ defaultAccountIds: ['fb1', 'tw1'] }));
  const s = summarizeBulk(rs);
  assert.deepEqual([s.valid, s.invalid, s.posts], [1, 1, 2]);
  assert.match(bulkFileProblem(rs, 'schedule', 1), /limit is 1/);
  assert.equal(bulkFileProblem(rs, 'schedule', 500), null);
  assert.match(bulkFileProblem(rs, 'schedule', 500, 1), /limit is 1/);
});

// ── plans ──
Deno.test('post plan: one per row and account, same keys on a repeat, never publishes at once', () => {
  const rs = validateBulkRows([row({ comment: 'Hi', tags: 'sale', media: 'https://e.com/a.jpg;https://e.com/b.jpg' })], ctx({ defaultAccountIds: ['fb1', 'tw1'] }));
  const plan = planBulkPosts(rs, ACCOUNTS);
  assert.equal(plan.length, 2);
  assert.equal(new Set(plan.map((p) => p.key)).size, 2);
  assert.deepEqual(planBulkPosts(rs, ACCOUNTS).map((p) => p.key), plan.map((p) => p.key));
  const ins = toBulkInsertRow(plan[0], false, 'u1', 'w1');
  assert.equal(ins.status, 'scheduled');
  assert.equal(ins.first_comment, 'Hi');
  assert.equal(ins.scheduled_at, '2026-12-25T10:00:00.000Z');
  assert.deepEqual(ins.media_urls, ['https://e.com/a.jpg', 'https://e.com/b.jpg']);
  const needs = toBulkInsertRow(plan[0], true, 'u1', 'w1');
  assert.equal(needs.status, 'draft'); // waits for approval, still not published
  for (const n of [true, false]) assert.notEqual(toBulkInsertRow(plan[0], n, 'u', 'w').status, 'publishing');
});
Deno.test('library plan and saving in batches', async () => {
  const rs = validateBulkRows([
    row({ text: 'Caption one', media: 'https://e.com/a.jpg;https://e.com/b.jpg', tags: 'sale' }),
    row({ line: 3, text: '', media: 'https://e.com/a.jpg' }),
    row({ line: 4, text: 'Caption two' }),
    row({ line: 5, text: '', media: '' }),
  ], ctx({ mode: 'library', defaultAccountIds: [], requireAccounts: false }));
  const plan = planLibrary(rs);
  assert.equal(plan.captions.length, 2);
  assert.equal(plan.media.length, 2); // the repeated link is saved once
  assert.deepEqual(tagsToCreate(rs), []);
  const calls = [];
  const out = await runLibraryImport(plan, { userId: 'u', workspaceId: 'w', folderId: 'f1', batchSize: 1 }, {
    insertCaptions: async (r) => { calls.push(['c', r]); },
    insertMedia: async (r) => { if (r[0].file_url.endsWith('b.jpg')) throw new Error('boom'); calls.push(['m', r]); },
  });
  assert.deepEqual([out.captions, out.media, out.failed.length], [2, 1, 1]);
  assert.equal(out.failed[0].error, 'boom');
  assert.equal(calls[0][1][0].folder_id, 'f1');
  assert.equal(calls[0][1][0].workspace_id, 'w');
  assert.equal(calls.find((c) => c[0] === 'm')[1][0].file_type, 'image');
});

// ── saving through the server ──
Deno.test('rows for the server: valid rows only, key without the account, same key as before with it', () => {
  const rs = validateBulkRows([row({ accounts: 'fb1;tw1', tags: 'Sale', comment: ' hi ' }), row({ line: 3, when: 'garbage' })], ctx());
  const items = toRpcRows(rs, 'schedule');
  assert.equal(items.length, 1);
  assert.equal(items[0].posts, 2);
  assert.deepEqual(items[0].row.account_ids, ['fb1', 'tw1']);
  assert.equal(items[0].row.status, 'scheduled');
  assert.equal(items[0].row.scheduled_at, '2026-12-25T10:00:00.000Z');
  assert.match(items[0].row.key, /^bulk-[0-9a-f]{16}$/);
  assert.equal(bulkPostKey(rs[0], 'fb1'), `${items[0].row.key}-fb1`);
  const lib = toRpcRows(validateBulkRows([row({ media: 'https://example.com/a.jpg' }), row({ line: 3, text: '', media: 'https://example.com/b.jpg' })],
    ctx({ mode: 'library', defaultAccountIds: [], requireAccounts: false })), 'library', 'folder-1');
  assert.deepEqual(lib.map((i) => [i.posts, i.row.folder_id, i.row.account_ids]), [[2, 'folder-1', undefined], [1, 'folder-1', undefined]]);
  assert.notEqual(lib[0].row.key, lib[1].row.key);
});
Deno.test('calls are cut by rows and by posts', () => {
  const item = (posts) => ({ line: 2, posts, row: { key: 'k', text: '', media_urls: [], tags: [] } });
  assert.deepEqual(chunkRpcRows(Array.from({ length: 120 }, () => item(1))).map((c) => c.length), [50, 50, 20]);
  assert.deepEqual(chunkRpcRows([item(60), item(60), item(30), item(300), item(1)]).map((c) => c.length), [1, 2, 1, 1]);
});
Deno.test('the answer of the server is counted: saved, already there, refused rows, a failed call', () => {
  const sent = [1, 2, 3].map((n) => ({ line: n + 1, posts: 1, row: { key: `key-${n}`, text: '', media_urls: [], tags: [] } }));
  const out = addScheduleResults(emptyOutcome(), sent, [
    { key: 'key-1', error: null, items: [{ result: 'created', status: 'scheduled' }, { result: 'existing', status: 'scheduled', changed: true }, { result: 'existing', status: 'published' }] },
    { key: 'key-2', error: 'You cannot post to this account', items: [] },
  ], null);
  assert.equal(out.created, 1);
  assert.equal(out.alreadyThere, 2);
  assert.equal(out.promoted, 1);
  assert.deepEqual(out.blocked, [{ status: 'published', count: 1 }]);
  assert.deepEqual(out.failed.map((f) => [f.lines, f.error]), [[[3], 'You cannot post to this account'], [[4], 'No answer for this row. Try again.']]);
  const failed = addScheduleResults(emptyOutcome(), sent, null, 'You can import 100 rows at a time');
  assert.deepEqual(failed.failed, [{ keys: ['key-1', 'key-2', 'key-3'], lines: [2, 3, 4], error: 'You can import 100 rows at a time' }]);
  const lib = addLibraryResults({ captions: 0, media: 0, existing: 0, failed: [] }, sent.slice(0, 1),
    [{ key: 'key-1', error: null, items: [{ kind: 'caption', result: 'created' }, { kind: 'media', result: 'created' }, { kind: 'media', result: 'existing' }] }], null);
  assert.deepEqual([lib.captions, lib.media, lib.existing], [1, 1, 1]);
});

Deno.test('C: unreadable date says so, a date without time says the time is missing', () => {
  const bad = parseDateTime('not a date', 'UTC').error;
  assert.match(bad, /Could not read the date "not a date"/);
  assert.match(bad, /2027-01-10 10:00/);
  assert.doesNotMatch(bad, /time is missing/);
  assert.match(parseDateTime('2026-12-25', 'UTC').error, /time is missing/);
  assert.match(parseDateTime('hello 10:00', 'UTC').error, /Could not read the date/);
});

Deno.test('B: step 2 and step 3 count the same problem rows; removing a row re-counts', () => {
  const rows = [row({ line: 2 }), row({ line: 3, text: 'Two', when: 'not a date' }), row({ line: 4, text: 'Three', when: '' })];
  const step2 = countProblems(validateBulkRows(rows, ctx({ requireAccounts: false, defaultAccountIds: [] })));
  const step3 = countProblems(validateBulkRows(rows, ctx({ requireAccounts: true, defaultAccountIds: [] })));
  assert.equal(step2.problems, 2);
  assert.equal(step3.problems, 2); // same list, same count
  assert.equal(step3.noAccount, 1); // the good row only lacks an account
  const left = rows.filter((r) => r.line === 2);
  const after = countProblems(validateBulkRows(left, ctx({ requireAccounts: true, defaultAccountIds: [] })));
  assert.deepEqual(after, { problems: 0, noAccount: 1 });
  assert.deepEqual(countProblems(validateBulkRows(left, ctx({ requireAccounts: true }))), { problems: 0, noAccount: 0 });
});
