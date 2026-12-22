// @ts-nocheck -- runs under Deno: deno test lib/mfa_test.ts
import assert from 'node:assert/strict';
import {
  cleanTotpCode,
  guardDecision,
  mfaErrorMessage,
  needsCodeStep,
  qrImageSrc,
  unverifiedTotpFactors,
  verifiedTotpFactor,
} from './mfa.ts';

Deno.test('code step only when a factor is verified and the session is still aal1', () => {
  assert.equal(needsCodeStep({ currentLevel: 'aal1', nextLevel: 'aal2' }), true);
  assert.equal(needsCodeStep({ currentLevel: 'aal1', nextLevel: 'aal1' }), false);
  assert.equal(needsCodeStep({ currentLevel: 'aal2', nextLevel: 'aal2' }), false);
  assert.equal(needsCodeStep({ currentLevel: null, nextLevel: null }), false);
  assert.equal(needsCodeStep(null), false);
});

Deno.test('the guard waits, sends to login, asks for the code or lets in', () => {
  const ok = { currentLevel: 'aal1', nextLevel: 'aal1' };
  assert.equal(guardDecision({ loading: true, userId: 'u', aalFor: 'u', aal: ok }), 'wait');
  assert.equal(guardDecision({ loading: false, userId: null, aalFor: null, aal: null }), 'login');
  assert.equal(guardDecision({ loading: false, userId: 'u', aalFor: null, aal: null }), 'wait');
  assert.equal(guardDecision({ loading: false, userId: 'u', aalFor: 'other', aal: ok }), 'wait');
  assert.equal(guardDecision({ loading: false, userId: 'u', aalFor: 'u', aal: ok }), 'allow');
  assert.equal(guardDecision({ loading: false, userId: 'u', aalFor: 'u', aal: { currentLevel: 'aal2', nextLevel: 'aal2' } }), 'allow');
  assert.equal(guardDecision({ loading: false, userId: 'u', aalFor: 'u', aal: { currentLevel: 'aal1', nextLevel: 'aal2' } }), 'code');
});

Deno.test('an unreadable level never lets the user in', () => {
  assert.equal(guardDecision({ loading: false, userId: 'u', aalFor: 'u', aal: null }), 'code');
});

Deno.test('only a verified totp factor counts', () => {
  const factors = [
    { id: 'p', factor_type: 'phone', status: 'verified' },
    { id: 'a', factor_type: 'totp', status: 'unverified' },
    { id: 'b', factor_type: 'totp', status: 'verified' },
  ];
  assert.equal(verifiedTotpFactor(factors)?.id, 'b');
  assert.equal(verifiedTotpFactor(factors.slice(0, 2)), null);
  assert.equal(verifiedTotpFactor(null), null);
  assert.deepEqual(unverifiedTotpFactors(factors).map((f) => f.id), ['a']);
  assert.deepEqual(unverifiedTotpFactors(undefined), []);
});

Deno.test('codes must be six digits', () => {
  assert.equal(cleanTotpCode('123456'), '123456');
  assert.equal(cleanTotpCode(' 123 456 '), '123456');
  assert.equal(cleanTotpCode('123-456'), '123456');
  assert.equal(cleanTotpCode('12345'), null);
  assert.equal(cleanTotpCode('1234567'), null);
  assert.equal(cleanTotpCode('12a456'), null);
  assert.equal(cleanTotpCode(''), null);
  assert.equal(cleanTotpCode(null), null);
});

Deno.test('qr code becomes an image source', () => {
  assert.equal(qrImageSrc('data:image/svg+xml;utf-8,<svg/>'), 'data:image/svg+xml;utf-8,<svg/>');
  assert.equal(qrImageSrc('<svg/>'), 'data:image/svg+xml;utf-8,<svg/>');
});

Deno.test('errors become plain messages without the raw text', () => {
  assert.match(mfaErrorMessage({ code: 'mfa_verification_failed', message: 'Invalid TOTP code entered' }), /not correct/);
  assert.match(mfaErrorMessage({ message: 'Invalid TOTP code entered' }), /not correct/);
  assert.match(mfaErrorMessage({ code: 'mfa_challenge_expired' }), /expired/);
  assert.match(mfaErrorMessage({ status: 429 }), /Too many/);
  assert.match(mfaErrorMessage({ code: 'mfa_totp_enroll_not_enabled' }), /not available/);
  assert.match(mfaErrorMessage({ code: 'insufficient_aal' }), /confirm/);
  const fallback = mfaErrorMessage({ message: 'secret ABCDEF leaked' });
  assert.equal(fallback.includes('ABCDEF'), false);
  assert.match(mfaErrorMessage(null), /try again/);
});
