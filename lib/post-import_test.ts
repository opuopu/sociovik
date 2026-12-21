// @ts-nocheck -- runs under Deno: deno test lib/post-import_test.ts
import assert from 'node:assert/strict';
import {
  exampleCsv, fileProblem, matchAccountToken, normalizeHashtags, parsePostCsv, parseWhen, planPosts, runImport, summarize, toInsertRow, validateRows,
} from './post-import.ts';
import { detectDelimiter, parseCsv, parseCustomerCsv } from './csv-import.ts';

const acct = (id, platform, name, handle, status = 'connected') => ({ id, platform, name, handle, connection_status: status });
const ACCOUNTS = [
  acct('fb1', 'facebook', 'Bakery', 'bakery'),
  acct('ig1', 'instagram', 'Bakery', '@bakery_ig'),
  acct('tw1', 'twitter', 'Cafe', '@cafe'),
  acct('ig2', 'instagram', 'Gym', '@gym', 'expired'),
  acct('yt1', 'youtube', 'Studio', '@studio'),
];
const GROUPS = [{ id: 'g1', name: 'Food', accountIds: ['tw1', 'fb1', 'gone'] }, { id: 'g2', name: 'Cafe', accountIds: ['fb1'] }];
const NOW = new Date(2026, 11, 21, 12, 0).getTime();
const row = (o = {}) => ({ line: 2, date: '2026-12-25', time: '10:00', text: 'Hello', accounts: '@cafe', media: '', link: '', hashtags: '', ...o });

// ── Reading the file ──
Deno.test('semicolon file, BOM, quotes and line breaks in text', () => {
  const csv = '\ufeffdate;time;text;accounts;media link;link;hashtags\r\n2026-12-25;10:00;"Line one;\nline ""two""";@cafe;;;\r\n';
  assert.equal(detectDelimiter(csv), ';');
  const r = parsePostCsv(csv);
  assert.equal(r.error, null);
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].text, 'Line one;\nline "two"');
  assert.equal(r.rows[0].accounts, '@cafe');
});

Deno.test('comma file still works, a comma inside quotes is not a separator, customer import unchanged', () => {
  assert.equal(detectDelimiter('a,b;c\n1,2'), ',');
  assert.equal(detectDelimiter('"a;b;c",d,e'), ',');
  assert.deepEqual(parseCsv('a;b\n1;2', ';'), [['a', 'b'], ['1', '2']]);
  assert.equal(parseCustomerCsv('name\nAnn').customers.length, 1);
});

Deno.test('header problems and the 500 row limit', () => {
  assert.match(parsePostCsv('date,time,text\n1,2,3').error, /accounts/);
  assert.match(parsePostCsv('').error, /empty/);
  const many = 'date,time,text,accounts\n' + Array.from({ length: 501 }, () => '2026-12-25,10:00,x,@cafe').join('\n');
  assert.match(parsePostCsv(many).error, /501 rows/);
  const ok = 'Date,Time,Text,Accounts,Media Link\n' + Array.from({ length: 500 }, () => '2026-12-25,10:00,x,@cafe,').join('\n');
  assert.equal(parsePostCsv(ok).rows.length, 500);
});

Deno.test('the example file reads back without file errors', () => {
  const r = parsePostCsv(exampleCsv('My Page', new Date(2026, 11, 21)));
  assert.equal(r.error, null);
  assert.equal(r.rows.length, 2);
  assert.equal(r.rows[1].text, 'Two lines of text\nin one cell, in quotes.');
});

// ── Date and time ──
Deno.test('dates and times', () => {
  assert.ok(parseWhen('2026-12-25', '18:30'));
  assert.equal(parseWhen('25/12/2026', '6:30 PM'), parseWhen('2026-12-25', '18:30'));
  assert.equal(parseWhen('2026-02-31', '10:00'), null);
  assert.equal(parseWhen('2026-12-25', '25:00'), null);
  assert.equal(parseWhen('soon', '10:00'), null);
  assert.equal(parseWhen('2026-12-25', '13:00 pm'), null);
});

// ── Matching of accounts ──
Deno.test('match by @username, name, group; groups keep only usable accounts', () => {
  assert.deepEqual(matchAccountToken('@CAFE', ACCOUNTS, GROUPS), { ids: ['tw1'], error: null });
  assert.deepEqual(matchAccountToken('Studio', ACCOUNTS, GROUPS), { ids: ['yt1'], error: null });
  assert.deepEqual(matchAccountToken('food', ACCOUNTS, GROUPS).ids, ['tw1', 'fb1']);
});

Deno.test('unknown and ambiguous accounts are refused', () => {
  assert.match(matchAccountToken('Nobody', ACCOUNTS, GROUPS).error, /not an account or group/);
  assert.match(matchAccountToken('@nobody', ACCOUNTS, GROUPS).error, /No account has/);
  const same = matchAccountToken('Bakery', ACCOUNTS, GROUPS);
  assert.deepEqual(same.ids, []);
  assert.match(same.error, /more than one/);
  const both = matchAccountToken('Cafe', ACCOUNTS, GROUPS); // an account and a group have this name
  assert.match(both.error, /more than one/);
});

Deno.test('a network in front picks one of two accounts with the same name', () => {
  assert.deepEqual(matchAccountToken('instagram:Bakery', ACCOUNTS, GROUPS), { ids: ['ig1'], error: null });
  const dup = [...ACCOUNTS, acct('ig3', 'instagram', 'Other', '@bakery_ig')];
  assert.match(matchAccountToken('@bakery_ig', dup, GROUPS).error, /instagram:@bakery_ig/);
});

// ── Validation ──
Deno.test('every row shows its errors', () => {
  const rows = validateRows([
    row(),
    row({ date: '2026-12-20' }),
    row({ accounts: 'Nobody; @gym' }),
    row({ text: 'x'.repeat(281) }),
    row({ accounts: 'Studio', media: '' }),
    row({ accounts: '@gym', media: 'https://x.com/a.jpg' }),
    row({ text: '' , date: 'x'}),
    row({ link: 'not a url', media: 'ftp://a' }),
  ], ACCOUNTS, GROUPS, 'schedule', NOW);
  assert.deepEqual(rows[0].errors, []);
  assert.match(rows[1].errors.join(), /in the past/);
  assert.match(rows[2].errors.join(), /not an account or group/);
  assert.match(rows[2].errors.join(), /not connected/);
  assert.match(rows[3].errors.join(), /too long for X \(Twitter\)/);
  assert.match(rows[4].errors.join(), /YouTube needs an image or video/);
  assert.match(rows[5].errors.join(), /not connected/);
  assert.match(rows[6].errors.join(), /text is missing/);
  assert.match(rows[6].errors.join(), /not valid/);
  assert.match(rows[7].errors.join(), /Link is not a web address/);
  assert.match(rows[7].errors.join(), /Media link is not a web address/);
  assert.deepEqual(summarize(rows), { total: 8, valid: 1, invalid: 7, posts: 1 });
});

Deno.test('hashtags count towards the limit, and media blocks that cannot work are shown', () => {
  const tags = '#' + 'a'.repeat(30);
  const r = validateRows([row({ text: 'x'.repeat(260), hashtags: 'a ' + tags })], ACCOUNTS, [], 'schedule', NOW);
  assert.match(r[0].errors.join(), /too long/);
  assert.equal(normalizeHashtags('a, #b  c'), '#a #b #c');
  const yt = validateRows([row({ accounts: 'Studio', media: 'https://x.com/a.jpg' })], ACCOUNTS, [], 'schedule', NOW);
  assert.match(yt[0].errors.join(), /needs a video/);
});

Deno.test('drafts may be long, have no media and a past time', () => {
  const r = validateRows([row({ date: '2026-12-20', text: 'x'.repeat(500), accounts: 'Studio' })], ACCOUNTS, [], 'draft', NOW);
  assert.deepEqual(r[0].errors, []);
});

Deno.test('too many posts in one file', () => {
  const rows = validateRows(Array.from({ length: 500 }, () => row({ accounts: 'Food' })), ACCOUNTS, GROUPS, 'schedule', NOW);
  assert.equal(fileProblem(rows), null);
  const big = rows.map((r) => ({ ...r, accountIds: ['a', 'b', 'c', 'd', 'e'] }));
  assert.match(fileProblem(big), /limit is 2000/);
});

// ── Plan and rows stored ──
Deno.test('plan: one post per row and account, invalid rows left out, stable keys', () => {
  const rows = validateRows([row({ accounts: 'Food' }), row({ date: '2026-12-20' }), row({ accounts: '@cafe', hashtags: 'x' })], ACCOUNTS, GROUPS, 'schedule', NOW);
  const plan = planPosts(rows, ACCOUNTS);
  assert.equal(plan.length, 3);
  assert.equal(new Set(plan.map((p) => p.key)).size, 3);
  assert.equal(plan[2].content, 'Hello\n\n#x');
  assert.deepEqual(planPosts(rows, ACCOUNTS).map((p) => p.key), plan.map((p) => p.key));
});

Deno.test('a repeated post in one file is refused and names the row it repeats', () => {
  const rows = validateRows([row(), row({ line: 3 })], ACCOUNTS, GROUPS, 'schedule', NOW);
  assert.deepEqual(rows[0].errors, []);
  assert.match(rows[1].errors.join(), /Same post as row 2/);
  assert.equal(planPosts(rows, ACCOUNTS).length, 1);
});

Deno.test('a corrected file gives the same keys: a fixed row never makes a second copy', () => {
  // First file: row 2 has a typo in the account, row 3 is fine.
  const first = validateRows([row({ line: 2, accounts: 'Nobody' }), row({ line: 3, accounts: '@cafe' })], ACCOUNTS, GROUPS, 'schedule', NOW);
  const keysFirst = planPosts(first, ACCOUNTS).map((p) => p.key);
  assert.equal(keysFirst.length, 1);
  // Corrected file: row 2 now names the same account as row 3.
  const second = validateRows([row({ line: 2, accounts: '@cafe' }), row({ line: 3, accounts: '@cafe' })], ACCOUNTS, GROUPS, 'schedule', NOW);
  const keysSecond = planPosts(second, ACCOUNTS).map((p) => p.key);
  assert.deepEqual(keysSecond, keysFirst);
  assert.match(second[1].errors.join(), /Same post as row 2/);
  // The same text on two different accounts stays two posts.
  const two = planPosts(validateRows([row({ accounts: '@cafe; Studio', media: 'https://x.com/a.mp4' })], ACCOUNTS, GROUPS, 'schedule', NOW), ACCOUNTS);
  assert.equal(new Set(two.map((p) => p.key)).size, 2);
});

Deno.test('stored rows follow the composer: approval makes a draft, never published at once', () => {
  const [p] = planPosts(validateRows([row()], ACCOUNTS, GROUPS, 'schedule', NOW), ACCOUNTS);
  const sched = toInsertRow(p, 'schedule', false, 'u', 'w');
  assert.equal(sched.status, 'scheduled');
  assert.equal(sched.scheduled_at, p.scheduledAt);
  assert.equal(sched.metadata.import_key, p.key);
  const appr = toInsertRow(p, 'schedule', true, 'u', 'w');
  assert.equal(appr.status, 'draft');
  assert.equal(appr.scheduled_at, p.scheduledAt);
  const draft = toInsertRow(p, 'draft', false, 'u', 'w');
  assert.equal(draft.status, 'draft');
  for (const r of [sched, appr, draft]) assert.notEqual(r.status, 'publishing');
});

// ── Saving in batches and retry ──
function fakeDb({ failInsertCall = -1, submitError = null } = {}) {
  const db = { rows: [], calls: 0, submitted: [], promoted: [] };
  const deps = {
    findExisting: async (keys) => db.rows.filter((r) => keys.includes(r.key)).map((r) => ({ key: r.key, id: r.id, approval_status: r.approval, status: r.status ?? 'scheduled' })),
    insertBatch: async (posts) => {
      db.calls++;
      if (db.calls === failInsertCall) throw new Error('network down');
      return posts.map((p) => { const r = { key: p.key, id: `id${db.rows.length}`, approval: null, status: 'draft' }; db.rows.push(r); return { key: r.key, id: r.id }; });
    },
    promote: async (items) => { for (const it of items) { db.promoted.push(it.id); db.rows.find((r) => r.id === it.id).status = 'scheduled'; } },
    submit: async (ids) => { if (submitError) return submitError; db.submitted.push(...ids); ids.forEach((id) => { db.rows.find((r) => r.id === id).approval = 'pending'; }); return null; },
  };
  return { db, deps };
}
const bigPlan = (n) => planPosts(validateRows(Array.from({ length: n }, (_, i) => row({ text: `Post ${i}` })), ACCOUNTS, [], 'schedule', NOW), ACCOUNTS);

Deno.test('a failed batch does not lose the others and a retry creates no duplicates', async () => {
  const plan = bigPlan(10);
  const { db, deps } = fakeDb({ failInsertCall: 2 });
  const seen = [];
  const first = await runImport(plan, { mode: 'schedule', needs: false, batchSize: 4 }, deps, (p) => seen.push(p.done));
  assert.equal(first.created, 6);
  assert.equal(first.failed.length, 1);
  assert.equal(first.failed[0].keys.length, 4);
  assert.match(first.failed[0].error, /network down/);
  assert.equal(db.rows.length, 6);
  assert.deepEqual(seen, [0, 4, 8, 10]);

  // Try again with the whole plan: only the missing four are created.
  const second = await runImport(plan, { mode: 'schedule', needs: false, batchSize: 4 }, deps);
  assert.equal(second.created, 4);
  assert.equal(second.alreadyThere, 6);
  assert.equal(db.rows.length, 10);
  assert.equal(new Set(db.rows.map((r) => r.key)).size, 10);

  // And a third time creates nothing.
  const third = await runImport(plan, { mode: 'schedule', needs: false, batchSize: 4 }, deps);
  assert.equal(third.created, 0);
  assert.equal(db.rows.length, 10);
});

Deno.test('approval: posts are sent after saving; a failed send is repeated without new rows', async () => {
  const plan = bigPlan(3);
  const bad = fakeDb({ submitError: 'not allowed' });
  const first = await runImport(plan, { mode: 'schedule', needs: true }, bad.deps);
  assert.equal(first.created, 3);
  assert.equal(first.submitError, 'not allowed');
  assert.equal(first.unsentIds.length, 3);

  const good = { ...bad.deps, submit: async (ids) => { bad.db.submitted.push(...ids); ids.forEach((id) => { bad.db.rows.find((r) => r.id === id).approval = 'pending'; }); return null; } };
  const again = await runImport(plan, { mode: 'schedule', needs: true }, good);
  assert.equal(again.created, 0);
  assert.equal(bad.db.rows.length, 3);
  assert.equal(bad.db.submitted.length, 3);
  const third = await runImport(plan, { mode: 'schedule', needs: true }, good);
  assert.equal(bad.db.submitted.length, 3); // already pending, not sent twice
  assert.equal(third.unsentIds.length, 0);
});

Deno.test('drafts are never sent for approval', async () => {
  const { db, deps } = fakeDb();
  const out = await runImport(bigPlan(2), { mode: 'draft', needs: true }, deps);
  assert.equal(out.created, 2);
  assert.equal(db.submitted.length, 0);
});

Deno.test('a failed lookup fails only its batch', async () => {
  const { deps } = fakeDb();
  let n = 0;
  const flaky = { ...deps, findExisting: async (k) => { if (++n === 1) throw new Error('timeout'); return deps.findExisting(k); } };
  const out = await runImport(bigPlan(6), { mode: 'schedule', needs: false, batchSize: 3 }, flaky);
  assert.equal(out.created, 3);
  assert.equal(out.failed.length, 1);
});

Deno.test('a time that passes before a batch is saved is not saved and is reported', async () => {
  const plan = bigPlan(6);
  const { db, deps } = fakeDb();
  const when = Date.parse(plan[0].scheduledAt);
  let call = 0;
  // First batch: still in time. Second batch: the clock is past the post time.
  const now = () => (++call === 1 ? when - 3_600_000 : when + 1);
  const out = await runImport(plan, { mode: 'schedule', needs: false, batchSize: 3, now }, deps);
  assert.equal(out.created, 3);
  assert.equal(db.rows.length, 3);
  assert.equal(out.expired.keys.length, 3);
  assert.deepEqual(out.expired.lines, [2]);
  // Drafts have no such check.
  const d = fakeDb();
  const dr = await runImport(plan, { mode: 'draft', needs: false, batchSize: 3, now: () => when + 1 }, d.deps);
  assert.equal(dr.created, 6);
  assert.equal(dr.expired.keys.length, 0);
});

Deno.test('drafts of an earlier import are scheduled by a second run, the same way Compose does', async () => {
  const plan = bigPlan(4);
  const { db, deps } = fakeDb();
  const drafts = await runImport(plan, { mode: 'draft', needs: false }, deps);
  db.rows.forEach((r) => { r.status = 'draft'; }); // the fake saves everything as scheduled; make them drafts
  assert.equal(drafts.created, 4);
  const out = await runImport(plan, { mode: 'schedule', needs: false, now: () => NOW }, deps);
  assert.equal(out.created, 0);
  assert.equal(out.promoted, 4);
  assert.equal(db.promoted.length, 4);
  assert.ok(db.rows.every((r) => r.status === 'scheduled'));
  // A third run changes nothing.
  const again = await runImport(plan, { mode: 'schedule', needs: false, now: () => NOW }, deps);
  assert.equal(again.promoted, 0);
});

Deno.test('with approval, drafts of an earlier import are sent for approval, not scheduled', async () => {
  const plan = bigPlan(2);
  const { db, deps } = fakeDb();
  await runImport(plan, { mode: 'draft', needs: true }, deps);
  db.rows.forEach((r) => { r.status = 'draft'; });
  const out = await runImport(plan, { mode: 'schedule', needs: true, now: () => NOW }, deps);
  assert.equal(out.promoted, 0);
  assert.equal(db.promoted.length, 0);
  assert.equal(db.submitted.length, 2);
});

Deno.test('posts that were cancelled or already published are reported, not touched', async () => {
  const plan = bigPlan(3);
  const { db, deps } = fakeDb();
  await runImport(plan, { mode: 'draft', needs: false }, deps);
  db.rows[0].status = 'cancelled';
  db.rows[1].status = 'published';
  db.rows[2].status = 'draft';
  const out = await runImport(plan, { mode: 'schedule', needs: false, now: () => NOW }, deps);
  assert.equal(out.created, 0);
  assert.equal(out.promoted, 1);
  assert.deepEqual(out.blocked.sort((a, b) => a.status.localeCompare(b.status)), [{ status: 'cancelled', count: 1 }, { status: 'published', count: 1 }]);
  assert.equal(db.rows[0].status, 'cancelled');
  assert.equal(db.rows[1].status, 'published');
});
