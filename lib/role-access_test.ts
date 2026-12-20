// @ts-nocheck -- runs under Deno: deno test --no-check --no-lock --node-modules-dir=manual --allow-env=NODE_ENV lib/role-access_test.ts
import assert from 'node:assert/strict';
import { getNavGroups, getTopBarLinks } from '../components/shell/nav.ts';
import { adminAccess, invitableRoles, pickWorkspace, workspaceLoadStep } from './permissions.ts';

const hrefs = (role) => getNavGroups(role).flatMap((group) => group.items.map((item) => item.href));
const ALL_ROLES = ['master_admin', 'admin', 'manager', 'content_creator', 'client'];

Deno.test('only admins can invite, and they can invite every workspace role', () => {
  const everyRole = ['admin', 'manager', 'content_creator', 'client'];
  assert.deepEqual(invitableRoles('admin'), everyRole);
  assert.deepEqual(invitableRoles('master_admin'), everyRole);
  for (const role of ['manager', 'content_creator', 'client', null]) assert.deepEqual(invitableRoles(role), []);
});

Deno.test('nobody can invite a master admin', () => {
  for (const role of [...ALL_ROLES, null]) assert.ok(!invitableRoles(role).includes('master_admin'));
});

Deno.test('an unknown role sees only the dashboard link', () => {
  assert.deepEqual(hrefs(null), ['/dashboard']);
  assert.deepEqual(getTopBarLinks(null), { notifications: false, billing: false, createPost: false, workspaceSettings: false });
});

Deno.test('the unknown-role menu holds nothing that a known role lacks', () => {
  for (const role of ALL_ROLES) {
    for (const href of hrefs(null)) assert.ok(hrefs(role).includes(href), `${role} lacks ${href}`);
  }
});

Deno.test('Team is in the menu of workspace admins only', () => {
  assert.ok(hrefs('admin').includes('/dashboard/team'));
  for (const role of ['manager', 'content_creator', 'client']) assert.ok(!hrefs(role).includes('/dashboard/team'));
});

Deno.test('platform pages are in the master admin menu only', () => {
  const platform = (role) => hrefs(role).some((href) => href.startsWith('/admin'));
  assert.ok(platform('master_admin'));
  for (const role of ['admin', 'manager', 'content_creator', 'client', null]) assert.ok(!platform(role));
});

Deno.test('top bar links follow the role', () => {
  const show = (notifications, billing, createPost, workspaceSettings) => ({ notifications, billing, createPost, workspaceSettings });
  assert.deepEqual(getTopBarLinks('master_admin'), show(false, true, true, true));
  assert.deepEqual(getTopBarLinks('admin'), show(true, true, true, true));
  assert.deepEqual(getTopBarLinks('manager'), show(true, true, true, false));
  assert.deepEqual(getTopBarLinks('content_creator'), show(true, true, true, false));
  assert.deepEqual(getTopBarLinks('client'), show(false, false, false, false));
});

// Guards decide only at 'ready'. At every other step the provider reports `loading`.
const step = (userId, profileSettledFor, roleLoadedFor) => workspaceLoadStep({ userId, profileSettledFor, roleLoadedFor });

Deno.test('no user yet: still loading', () => {
  assert.equal(step(undefined, null, null), 'user');
  assert.equal(step(undefined, 'a', 'a'), 'user');
});

Deno.test('user known, profile not settled: still loading', () => {
  assert.equal(step('a', null, null), 'profile');
});

Deno.test('a settled profile, found or failed, moves on to the role and does not block', () => {
  assert.equal(step('a', 'a', null), 'role');
});

Deno.test('role looked up, found or missing: ready, so a guard can decide', () => {
  assert.equal(step('a', 'a', 'a'), 'ready');
});

Deno.test('after a user switch, nothing known about the old user counts', () => {
  assert.equal(step('b', 'a', 'a'), 'profile');
  assert.equal(step('b', 'b', 'a'), 'role');
  assert.equal(step('b', 'a', 'b'), 'profile');
});

const admin = (over) => adminAccess({ loading: false, userId: 'a', profileSettledFor: 'a', isAdmin: false, ...over });

Deno.test('admin area waits until the profile of this user is known', () => {
  assert.equal(admin({ loading: true, isAdmin: true }), 'wait');
  assert.equal(admin({ profileSettledFor: null }), 'wait');
  assert.equal(admin({ profileSettledFor: 'b', isAdmin: true }), 'wait');
});

Deno.test('admin area opens for a known admin only', () => {
  assert.equal(admin({ isAdmin: true }), 'allowed');
  assert.equal(admin({}), 'denied');
  assert.equal(admin({ userId: undefined, profileSettledFor: null }), 'signed-out');
});

Deno.test('a failed profile fetch settles without a profile, so it is refused and does not wait', () => {
  assert.equal(admin({ profileSettledFor: 'a', isAdmin: false }), 'denied');
});

const shops = [
  { id: 'newest', owner_id: 'customer' },
  { id: 'other', owner_id: 'customer' },
  { id: 'mine', owner_id: 'me' },
];

Deno.test('a platform admin opens their own workspace, not the newest customer', () => {
  assert.equal(pickWorkspace(shops, 'me')?.id, 'mine');
});

Deno.test('a platform admin keeps the open workspace, then the last one chosen', () => {
  assert.equal(pickWorkspace(shops, 'me', null, 'other')?.id, 'other');
  assert.equal(pickWorkspace(shops, 'me', 'newest', 'other')?.id, 'newest');
  assert.equal(pickWorkspace(shops, 'me', 'gone', 'deleted')?.id, 'mine');
});

Deno.test('a platform admin without a workspace still gets one, and an empty list gives none', () => {
  assert.equal(pickWorkspace(shops, 'nobody')?.id, 'newest');
  assert.equal(pickWorkspace([], 'me'), null);
});
