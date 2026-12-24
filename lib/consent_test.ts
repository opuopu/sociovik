// @ts-nocheck -- runs under Deno: deno test lib/consent_test.ts
import assert from 'node:assert/strict';
import { ACCEPT_ALL, CONSENT_VERSION, parseConsent, REJECT_ALL, serializeConsent } from './consent.ts';

const cookie = (value) => `sv_consent=${encodeURIComponent(JSON.stringify(value))}`;

Deno.test('a saved choice is read back, among other cookies', () => {
  const pair = serializeConsent({ analytics: true, marketing: false }, true, 123).split(';')[0];
  assert.deepEqual(parseConsent(`a=1; ${pair}; b=2`), { v: CONSENT_VERSION, analytics: true, marketing: false, ts: 123 });
});

Deno.test('cookie attributes: a year, Lax, Secure only on https', () => {
  const secure = serializeConsent(ACCEPT_ALL, true);
  assert.match(secure, /; Path=\/; Max-Age=31536000; SameSite=Lax; Secure$/);
  assert.doesNotMatch(serializeConsent(REJECT_ALL, false), /Secure/);
});

Deno.test('no cookie, broken value or another version: ask again', () => {
  for (const text of ['', 'a=1', 'sv_consent=', 'sv_consent=%', 'sv_consent=null', 'xsv_consent=1',
    cookie({ v: CONSENT_VERSION + 1, analytics: true, marketing: true })]) {
    assert.equal(parseConsent(text), null, text);
  }
});

Deno.test('anything but true stays off', () => {
  assert.deepEqual(parseConsent(cookie({ v: CONSENT_VERSION, analytics: 'yes' })), {
    v: CONSENT_VERSION, analytics: false, marketing: false, ts: 0,
  });
});
