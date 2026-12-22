// @ts-nocheck -- runs under Deno: deno test --no-check --no-lock --node-modules-dir=manual lib/notification-prefs_test.ts
import assert from 'node:assert/strict';
import { DEFAULT_PREFS, digestDue, groupOfEvent, parsePrefs, routeFor } from './notification-prefs.ts';

Deno.test('defaults keep today\'s behaviour: in-app only, no email', () => {
  const p = parsePrefs(null);
  assert.deepEqual(routeFor(p, 'post_failed'), { inApp: true, email: null });
  assert.deepEqual(routeFor(p, 'post_waiting'), { inApp: true, email: null });
  assert.deepEqual(routeFor(p, 'approval_reminder'), { inApp: false, email: null }); // off by default
  assert.deepEqual(routeFor(p, 'plan_renewed'), { inApp: true, email: null }); // not in a group
});

Deno.test('off writes nothing, channel decides email', () => {
  const p = parsePrefs({ posting_errors: { on: false }, account_disconnected: { channel: 'both', frequency: 'daily' }, inbox_messages: { channel: 'email' } });
  assert.deepEqual(routeFor(p, 'post_failed'), { inApp: false, email: null });
  assert.deepEqual(routeFor(p, 'account_disconnected'), { inApp: true, email: 'daily' });
  assert.deepEqual(routeFor(p, 'inbox_message'), { inApp: false, email: 'hourly' });
});

Deno.test('review switches and reconnect reminder', () => {
  const p = parsePrefs({ pending_review: { channel: 'email', sent_back: false }, account_disconnected: { reconnect_reminder: 'email' } });
  assert.deepEqual(routeFor(p, 'post_waiting'), { inApp: false, email: 'instant' });
  assert.deepEqual(routeFor(p, 'post_rejected'), { inApp: false, email: null });
  assert.deepEqual(routeFor(p, 'account_reconnect'), { inApp: true, email: 'instant' });
  assert.deepEqual(routeFor(p, 'account_disconnected'), { inApp: true, email: null });
});

Deno.test('bad data falls back', () => {
  const p = parsePrefs({ posting_errors: { on: 'yes', channel: 'sms', frequency: 'hourly' }, inbox_messages: 5 });
  assert.deepEqual(p.posting_errors, DEFAULT_PREFS.posting_errors);
  assert.deepEqual(p.inbox_messages, DEFAULT_PREFS.inbox_messages);
  assert.equal(groupOfEvent('nope'), null);
});

Deno.test('daily summary: one per 23 hours, only when something waits', () => {
  const now = new Date('2026-12-23T10:00:00Z');
  assert.equal(digestDue(0, null, now), false);
  assert.equal(digestDue(2, null, now), true);
  assert.equal(digestDue(2, '2026-12-23T00:00:00Z', now), false);
  assert.equal(digestDue(2, '2026-12-22T09:00:00Z', now), true);
});
