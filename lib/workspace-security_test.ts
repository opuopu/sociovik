// @ts-nocheck -- runs under Deno: deno test lib/workspace-security_test.ts
import assert from 'node:assert/strict';
import { canChangeMfaSetting, mfaSettingError, workspaceMfaGate, workspaceRequiresMfa } from './workspace-security.ts';

const aal1 = { currentLevel: 'aal1', nextLevel: 'aal1' };
const aal2 = { currentLevel: 'aal2', nextLevel: 'aal2' };

Deno.test('only a workspace that asks for two-factor is gated', () => {
  assert.equal(workspaceRequiresMfa({ require_mfa: true }), true);
  for (const w of [null, undefined, {}, { require_mfa: false }, { require_mfa: 'true' }]) assert.equal(workspaceRequiresMfa(w), false);
  assert.equal(workspaceMfaGate({ require_mfa: false }, aal1), 'allow');
  assert.equal(workspaceMfaGate(null, null), 'allow');
});

Deno.test('a gated workspace needs the code step', () => {
  const ws = { require_mfa: true };
  assert.equal(workspaceMfaGate(ws, aal1), 'setup');
  assert.equal(workspaceMfaGate(ws, null), 'setup');
  assert.equal(workspaceMfaGate(ws, { currentLevel: null, nextLevel: null }), 'setup');
  assert.equal(workspaceMfaGate(ws, aal2), 'allow');
});

Deno.test('the owner cannot turn it on without two-factor of their own', () => {
  assert.deepEqual(canChangeMfaSetting('admin', true, aal1), { allowed: false, reason: 'Turn on two-factor for your own sign in first.' });
  assert.deepEqual(canChangeMfaSetting('admin', true, aal2), { allowed: true, reason: null });
  assert.deepEqual(canChangeMfaSetting('admin', false, aal2), { allowed: true, reason: null });
  assert.equal(canChangeMfaSetting('manager', false, aal2).allowed, false);
  assert.equal(canChangeMfaSetting(null, false, aal2).allowed, false);
});

Deno.test('database refusals become short messages', () => {
  assert.equal(mfaSettingError('Turn on two-factor for your own sign in first'), 'Turn on two-factor for your own sign in first.');
  assert.equal(mfaSettingError('Not allowed'), 'Only the owner and admins can change this.');
  assert.equal(mfaSettingError(undefined), 'Could not save. Try again.');
});
