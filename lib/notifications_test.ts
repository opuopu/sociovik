// @ts-nocheck -- runs under Deno: deno test --no-check --no-lock --node-modules-dir=manual lib/notifications_test.ts
import assert from 'node:assert/strict';
import { badgeText, bellLabel, dayLabel, groupByDay, notificationKind, notificationPath } from './notifications.ts';

const now = new Date(2026, 11, 22, 9, 0);
const at = (...parts) => new Date(...parts).toISOString();

Deno.test('links open only known pages of this site', () => {
  assert.equal(notificationPath('/dashboard/approvals'), '/dashboard/approvals');
  assert.equal(notificationPath('/dashboard/publish/posts?status=failed'), '/dashboard/publish/posts?status=failed');
  for (const bad of [null, undefined, '', 'https://evil.example', '//evil.example/dashboard', '/\\evil.example', 'javascript:alert(1)',
    '/logout', '/dashboard/unknown', '/dashboard/../admin/users', 'dashboard']) {
    assert.equal(notificationPath(bad), null, String(bad));
  }
});

Deno.test('days are named in local time', () => {
  assert.equal(dayLabel(at(2026, 11, 22, 0, 1), now), 'Today');
  assert.equal(dayLabel(at(2026, 11, 21, 23, 59), now), 'Yesterday');
  assert.equal(dayLabel(at(2026, 11, 20, 12, 0), now), '20 December');
  assert.equal(dayLabel(at(2025, 11, 22, 12, 0), now), '22 December 2025');
  assert.equal(dayLabel(at(2026, 11, 31, 12, 0), new Date(2027, 0, 1, 8, 0)), 'Yesterday');
});

Deno.test('groups keep the order', () => {
  const items = [{ id: 1, created_at: at(2026, 11, 22, 8) }, { id: 2, created_at: at(2026, 11, 22, 7) }, { id: 3, created_at: at(2026, 11, 21, 7) }];
  assert.deepEqual(groupByDay(items, now).map((g) => [g.label, g.items.map((i) => i.id)]), [['Today', [1, 2]], ['Yesterday', [3]]]);
  assert.deepEqual(groupByDay([], now), []);
});

Deno.test('badge', () => {
  assert.deepEqual([0, -1, 5, 99, 100].map(badgeText), ['', '', '5', '99', '99+']);
  assert.equal(bellLabel(0), 'Notifications');
  assert.equal(bellLabel(3), 'Notifications, 3 unread');
});

Deno.test('the event decides before the type', () => {
  assert.equal(notificationKind({ type: 'general', metadata: { event: 'account_reconnect' } }), 'reconnect');
  assert.equal(notificationKind({ type: 'general', metadata: { event: 'account_connected' } }), 'account');
  assert.equal(notificationKind({ type: 'publish_failed', metadata: null }), 'problem');
  assert.equal(notificationKind({ type: 'something new' }), 'other');
});
