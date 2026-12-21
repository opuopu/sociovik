// @ts-nocheck -- runs under Deno: deno test lib/compose-autosave_test.ts
import assert from 'node:assert/strict';
import { composerInstanceKey, autosaveKey, isEmptySnapshot, parseSnapshot } from '../components/publish/compose-autosave.ts';

Deno.test('the key is per user and workspace', () => {
  assert.notEqual(autosaveKey('u1', 'w1'), autosaveKey('u2', 'w1'));
  assert.notEqual(autosaveKey('u1', 'w1'), autosaveKey('u1', 'w2'));
});

Deno.test('a stored value is read back, bad values are refused', () => {
  const ok = JSON.stringify({ content: 'Hi', hashtags: '#a', linkUrl: '', accountIds: ['x', 5], scheduleMode: 'schedule', scheduledAt: '2026-12-25T10:00', savedAt: 5 });
  assert.deepEqual(parseSnapshot(ok), { content: 'Hi', hashtags: '#a', linkUrl: '', accountIds: ['x'], scheduleMode: 'schedule', scheduledAt: '2026-12-25T10:00', savedAt: 5 });
  assert.equal(parseSnapshot('not json'), null);
  assert.equal(parseSnapshot(null), null);
  assert.equal(parseSnapshot('[1]')?.content ?? '', '');
  assert.equal(parseSnapshot(JSON.stringify({ content: '  ', accountIds: ['x'] })), null);
  assert.equal(parseSnapshot(JSON.stringify({ content: 'a', scheduleMode: 'bad' })).scheduleMode, 'now');
});

Deno.test('only accounts or a time are not worth keeping', () => {
  assert.equal(isEmptySnapshot({ content: ' ', hashtags: '', linkUrl: '' }), true);
  assert.equal(isEmptySnapshot({ content: '', hashtags: '#x', linkUrl: '' }), false);
});

Deno.test('the composer starts again when the workspace or user changes, and the storage key follows the same values', () => {
  assert.notEqual(composerInstanceKey('u1', 'A'), composerInstanceKey('u1', 'B'));
  assert.notEqual(composerInstanceKey('u1', 'A'), composerInstanceKey('u2', 'A'));
  assert.equal(composerInstanceKey('u1', 'A'), composerInstanceKey('u1', 'A'));
  assert.equal(autosaveKey('u1', 'A').endsWith(':u1:A'), true);
  assert.notEqual(autosaveKey('u1', 'A'), autosaveKey('u1', 'B'));
});
