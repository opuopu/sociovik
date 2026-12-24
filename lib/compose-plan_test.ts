// @ts-nocheck -- runs under Deno: deno test lib/compose-plan_test.ts
import assert from 'node:assert/strict';
import {
  approvalLabel, approvalNotice, approvedMessage, canSendForApproval, chipView, editResetsApproval, filterPickerAccounts,
  isOwnDraft, isOwnEditable, moreMatchText, reviewDetails, pickerView, planRows, rowScheduledAt, rowStatus, selectShown, submitLabel, usesApproval, wantedTimePassed,
} from './compose-plan.ts';

const acct = (id: string, platform = 'facebook', name = id, status?: string) => ({ id, platform, name, connection_status: status });

Deno.test('picker search matches name and handle, platform narrows', () => {
  const list = [acct('a', 'facebook', 'Bakery Shop'), { ...acct('b', 'instagram', 'Cafe'), handle: '@bakery_cafe' }, acct('c', 'instagram', 'Gym')];
  assert.deepEqual(filterPickerAccounts(list, 'bakery', 'all').map((a) => a.id), ['a', 'b']);
  assert.deepEqual(filterPickerAccounts(list, '@BAKERY', 'instagram').map((a) => a.id), ['b']);
  assert.deepEqual(filterPickerAccounts(list, '  ', 'instagram').map((a) => a.id), ['b', 'c']);
  assert.equal(filterPickerAccounts(list, 'zzz', 'all').length, 0);
});

Deno.test('picker draws at most 200 rows and says how many are left', () => {
  const many = Array.from({ length: 1000 }, (_, i) => acct(`x${i}`));
  const v = pickerView(many);
  assert.equal(v.rows.length, 200);
  assert.equal(v.more, 800);
  assert.equal(moreMatchText(v.more), '800 more match. Search to see them.');
  assert.deepEqual(pickerView(many.slice(0, 5)), { rows: many.slice(0, 5), more: 0 });
});

Deno.test('select all shown skips accounts that need reconnecting and keeps the rest', () => {
  const rows = [acct('a'), acct('b', 'facebook', 'b', 'expired'), acct('c')];
  assert.deepEqual(selectShown(['z', 'a'], rows), ['z', 'a', 'c']);
});

Deno.test('chips stop at 20 and count the rest', () => {
  const ids = Array.from({ length: 27 }, (_, i) => `i${i}`);
  const v = chipView(ids);
  assert.equal(v.chips.length, 20);
  assert.equal(v.extra, 7);
  assert.deepEqual(chipView(['a']), { chips: ['a'], extra: 0 });
});

Deno.test('a post that needs approval is stored as a draft and the button says so', () => {
  for (const mode of ['now', 'schedule', 'queue']) {
    assert.equal(usesApproval(mode, true), true);
    assert.equal(rowStatus(mode, true), 'draft');
    assert.equal(submitLabel(mode, true, 3), 'Send for approval');
    assert.equal(approvalNotice(mode, true), 'Your post goes out after approval.');
  }
  assert.equal(usesApproval('draft', true), false);
  assert.equal(submitLabel('draft', true, 1), 'Save as draft');
  assert.equal(approvalNotice('draft', true), null);
});

Deno.test('without approval the usual status and button are used', () => {
  assert.equal(rowStatus('now', false), 'publishing');
  assert.equal(rowStatus('schedule', false), 'scheduled');
  assert.equal(rowStatus('queue', false), 'scheduled');
  assert.equal(rowStatus('draft', false), 'draft');
  assert.equal(submitLabel('now', false, 2), 'Publish to 2 Accounts');
  assert.equal(submitLabel('now', false, 1), 'Publish to 1 Account');
  assert.equal(submitLabel('now', false, 0), 'Publish');
  assert.equal(submitLabel('schedule', false, 1), 'Schedule post');
  assert.equal(submitLabel('queue', false, 1), 'Add to queue');
});

Deno.test('the wanted time is kept for schedule and queue only', () => {
  assert.equal(rowScheduledAt('now', 'T', 'S'), null);
  assert.equal(rowScheduledAt('draft', 'T', 'S'), null);
  assert.equal(rowScheduledAt('schedule', 'T', 'S'), 'T');
  assert.equal(rowScheduledAt('queue', 'T', 'S'), 'S');
});

Deno.test('only an own draft in the workspace can be opened', () => {
  const row = { user_id: 'u1', status: 'draft', workspace_id: 'w1' };
  assert.equal(isOwnDraft(row, 'u1', 'w1'), true);
  assert.equal(isOwnDraft({ ...row, workspace_id: null }, 'u1', 'w1'), true);
  assert.equal(isOwnDraft(row, 'u2', 'w1'), false);
  assert.equal(isOwnDraft({ ...row, status: 'scheduled' }, 'u1', 'w1'), false);
  assert.equal(isOwnDraft({ ...row, status: 'published' }, 'u1', 'w1'), false);
  assert.equal(isOwnDraft(row, 'u1', 'w2'), false);
  assert.equal(isOwnDraft(null, 'u1', 'w1'), false);
  assert.equal(isOwnDraft(row, null, 'w1'), false);
});

Deno.test('the opened row is updated once, the other accounts are inserted', () => {
  assert.deepEqual(planRows(['a', 'b'], null), { updateAccountId: null, insertAccountIds: ['a', 'b'] });
  assert.deepEqual(planRows(['b', 'a', 'c'], { accountId: 'a' }), { updateAccountId: 'a', insertAccountIds: ['b', 'c'] });
  assert.deepEqual(planRows(['b', 'c'], { accountId: 'a' }), { updateAccountId: 'b', insertAccountIds: ['c'] });
  assert.deepEqual(planRows(['a'], { accountId: null }), { updateAccountId: 'a', insertAccountIds: [] });
  assert.deepEqual(planRows([], { accountId: 'a' }), { updateAccountId: null, insertAccountIds: [] });
});

Deno.test('approval state text of a draft', () => {
  assert.deepEqual(approvalLabel({ approval_status: 'pending' }), { text: 'Waiting for approval', tone: 'warning' });
  assert.deepEqual(approvalLabel({ approval_status: 'rejected', approval_note: ' Fix the link ' }), { text: 'Rejected: Fix the link', tone: 'destructive' });
  assert.deepEqual(approvalLabel({ approval_status: 'rejected', approval_note: null }), { text: 'Rejected', tone: 'destructive' });
  assert.equal(approvalLabel({ approval_status: 'none' }), null);
  assert.equal(approvalLabel({}), null);
});

Deno.test('who can send a draft for approval, and when an edit resets it', () => {
  assert.equal(canSendForApproval({ approval_status: 'none' }), true);
  assert.equal(canSendForApproval({}), true);
  assert.equal(canSendForApproval({ approval_status: 'rejected' }), true);
  assert.equal(canSendForApproval({ approval_status: 'pending' }), false);
  assert.equal(canSendForApproval({ approval_status: 'approved' }), false);
  assert.equal(editResetsApproval({ approval_status: 'approved' }), true);
  assert.equal(editResetsApproval({ approval_status: 'pending' }), true);
  assert.equal(editResetsApproval({ approval_status: 'none' }), false);
});

Deno.test('a past or missing wanted time is published now', () => {
  const now = Date.parse('2026-12-21T10:00:00Z');
  assert.equal(wantedTimePassed(null, now), true);
  assert.equal(wantedTimePassed('2026-12-21T09:00:00Z', now), true);
  assert.equal(wantedTimePassed('2026-12-21T11:00:00Z', now), false);
  assert.equal(approvedMessage('scheduled', null, now), 'Approved. Status: scheduled. It will be published now.');
  assert.equal(approvedMessage('scheduled', '2026-12-22T11:00:00Z', now), 'Approved. Status: scheduled. It goes out at the wanted time.');
});

Deno.test('the approver sees title, privacy and outside files', () => {
  const own = 'https://x.supabase.co/storage/v1/object/public/post-media/u/a.mp4';
  assert.deepEqual(reviewDetails({ platform: 'facebook', media_urls: [own] }), []);
  assert.deepEqual(reviewDetails({ platform: 'youtube', title: 'My video', media_urls: [own], metadata: { youtube: { privacyStatus: 'unlisted' } } }),
    ['Video title: My video', 'Privacy: unlisted']);
  assert.deepEqual(reviewDetails({ platform: 'tiktok', metadata: { tiktok: { privacyLevel: 'SELF_ONLY' } } }), ['Privacy: self only']);
  assert.equal(reviewDetails({ platform: 'facebook', media_urls: ['https://other.example/a.jpg'] }).length, 1);
});

Deno.test('isOwnEditable: own drafts and posts that wait for their time, never sent or foreign ones', () => {
  const row = { user_id: 'u1', status: 'scheduled', workspace_id: 'w1' };
  assert.equal(isOwnEditable(row, 'u1', 'w1'), true);
  assert.equal(isOwnEditable({ ...row, status: 'draft' }, 'u1', 'w1'), true);
  assert.equal(isOwnEditable({ ...row, status: 'queued' }, 'u1', 'w1'), true);
  for (const status of ['publishing', 'published', 'failed', 'cancelled', null]) {
    assert.equal(isOwnEditable({ ...row, status }, 'u1', 'w1'), false);
  }
  assert.equal(isOwnEditable(row, 'u2', 'w1'), false);
  assert.equal(isOwnEditable(row, 'u1', 'w2'), false);
  assert.equal(isOwnEditable(null, 'u1', 'w1'), false);
  assert.equal(isOwnEditable(row, null, 'w1'), false);
});
