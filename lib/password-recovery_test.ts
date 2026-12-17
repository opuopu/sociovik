// @ts-nocheck -- runs under Deno: deno test lib/password-recovery_test.ts
import assert from 'node:assert/strict';
import { isRecoverySession, recoveryTokenFromHash, resetRequestNotSent } from './password-recovery.ts';

Deno.test('only a recovery link gives a token', () => {
  assert.equal(recoveryTokenFromHash('#access_token=abc&refresh_token=r&type=recovery'), 'abc');
  assert.equal(recoveryTokenFromHash('#access_token=abc&type=signup'), null);
  assert.equal(recoveryTokenFromHash('#access_token=abc'), null);
  assert.equal(recoveryTokenFromHash('#type=recovery'), null);
  assert.equal(recoveryTokenFromHash('#error=access_denied&error_code=otp_expired&error_description=expired'), null);
  assert.equal(recoveryTokenFromHash(''), null);
});

Deno.test('a normal session is not a recovery session', () => {
  assert.equal(isRecoverySession('abc', 'abc'), true);
  assert.equal(isRecoverySession(null, 'abc'), false);
  assert.equal(isRecoverySession('abc', 'other'), false);
  assert.equal(isRecoverySession('abc', undefined), false);
  assert.equal(isRecoverySession(null, undefined), false);
});

Deno.test('only a request that was not sent is reported', () => {
  assert.equal(resetRequestNotSent(null), false);
  assert.equal(resetRequestNotSent({ status: 429 }), false);
  assert.equal(resetRequestNotSent({ status: 500 }), false);
  assert.equal(resetRequestNotSent({ status: 0 }), true);
  assert.equal(resetRequestNotSent({}), true);
});
