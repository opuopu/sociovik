// @ts-nocheck -- runs under Deno: deno test --no-check --no-lock --node-modules-dir=manual --allow-env=NODE_ENV lib/role-access_test.ts
import assert from 'node:assert/strict';
import { getNavGroups, getTopBarLinks } from '../components/shell/nav.ts';
import { adminAccess, invitableRoles, memberCan, pickWorkspace, roleLabel, workspaceLoadStep } from './permissions.ts';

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

Deno.test('an unknown role sees only the dashboard and resources links', () => {
  assert.deepEqual(hrefs(null), ['/dashboard', '/dashboard/resources']);
  assert.deepEqual(getTopBarLinks(null, { isOwner: false, canCreate: false }), { notifications: false, billing: false, createPost: false, workspaceSettings: false });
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
  const as = (isOwner, role, permissions = []) => ({ isOwner, canCreate: memberCan(role, { permissions, isOwner }, 'create_content') });
  assert.deepEqual(getTopBarLinks('master_admin', as(true, 'master_admin')), show(true, true, true, true));
  assert.deepEqual(getTopBarLinks('admin', as(true, 'admin')), show(true, true, true, true));
  assert.deepEqual(getTopBarLinks('admin', as(false, 'admin')), show(true, false, true, true));
  assert.deepEqual(getTopBarLinks('manager', as(false, 'manager')), show(true, false, true, false));
  assert.deepEqual(getTopBarLinks('content_creator', as(false, 'content_creator')), show(true, false, true, false));
  assert.deepEqual(getTopBarLinks('client', as(false, 'client')), show(false, false, false, false));
  assert.equal(getTopBarLinks('client', as(false, 'client', ['publish'])).createPost, true);
});

Deno.test('a user without any workspace can still open billing', () => {
  assert.equal(getTopBarLinks(null, { isOwner: false, canCreate: false, noWorkspace: true }).billing, true);
});

const can = (role, action, permissions = [], isOwner = false) => memberCan(role, { permissions, isOwner }, action);

Deno.test('billing is for the workspace owner only', () => {
  assert.ok(can('admin', 'manage_billing', [], true));
  assert.ok(!can('admin', 'manage_billing', [], false));
  assert.ok(!can('master_admin', 'manage_subscription', [], false));
  assert.ok(!can('manager', 'manage_billing', [], false));
});

Deno.test('admins keep every feature without options', () => {
  for (const action of ['view_analytics', 'view_reports', 'view_inbox', 'view_library', 'connect_accounts', 'manage_members', 'approve_content']) {
    assert.ok(can('admin', action), action);
  }
});

Deno.test('analytics and reports need the analytics option', () => {
  for (const role of ['manager', 'content_creator', 'client']) {
    for (const action of ['view_analytics', 'view_reports']) {
      assert.ok(!can(role, action, []), `${role} ${action} without`);
      assert.ok(can(role, action, ['analytics']), `${role} ${action} with`);
    }
  }
});

Deno.test('inbox and library need their options', () => {
  for (const role of ['manager', 'content_creator', 'client']) {
    assert.ok(!can(role, 'view_inbox', ['library']) && can(role, 'view_inbox', ['inbox']));
    assert.ok(!can(role, 'view_library', ['inbox']) && can(role, 'view_library', ['library']));
  }
});

Deno.test('a client publishes only with the publish option', () => {
  for (const action of ['create_content', 'publish_posts', 'schedule_posts']) {
    assert.ok(!can('client', action, []));
    assert.ok(can('client', action, ['publish']));
  }
  assert.ok(!can('content_creator', 'publish_posts', ['publish']));
});

Deno.test('approving: managers always, clients with approve_posts, content schedulers never', () => {
  assert.ok(can('manager', 'approve_content', []));
  assert.ok(!can('client', 'approve_content', []));
  assert.ok(can('client', 'approve_content', ['approve_posts']));
  assert.ok(!can('content_creator', 'approve_content', ['approve_posts']));
});

Deno.test('connecting accounts: managers always, clients with the option, content schedulers never', () => {
  assert.ok(can('manager', 'connect_accounts', []));
  assert.ok(!can('client', 'connect_accounts', []) && can('client', 'connect_accounts', ['connect_accounts']));
  assert.ok(!can('content_creator', 'connect_accounts', ['connect_accounts']));
});

Deno.test('no role means no permission', () => {
  assert.ok(!can(null, 'view_dashboard', ['analytics'], true));
});

Deno.test('menus follow the options', () => {
  const links = (role, permissions) => getNavGroups(role, (a) => memberCan(role, { permissions, isOwner: false }, a)).flatMap((g) => g.items.map((i) => i.href));
  assert.ok(!links('manager', []).includes('/dashboard/analytics'));
  assert.ok(links('manager', ['analytics']).includes('/dashboard/analytics'));
  assert.ok(!links('content_creator', []).includes('/dashboard/inbox'));
  assert.ok(links('content_creator', ['inbox']).includes('/dashboard/inbox'));
  assert.ok(!links('client', []).includes('/dashboard/approvals'));
  assert.ok(links('client', ['approve_posts']).includes('/dashboard/approvals'));
});

Deno.test('role labels', () => {
  assert.equal(roleLabel('content_creator'), 'Content scheduler');
  assert.equal(roleLabel('admin', true), 'Admin with billing');
  assert.equal(roleLabel('admin', false), 'Admin');
  assert.equal(roleLabel('manager', true), 'Manager');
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

Deno.test('Media library: managers always, clients only with the publish option', () => {
  const shown = (role, options) => getNavGroups(role, (a) => memberCan(role, { permissions: options, isOwner: false }, a))
    .some((g) => g.items.some((i) => i.href === '/dashboard/media'));
  assert.ok(shown('manager', []));
  assert.ok(!shown('client', []));
  assert.ok(shown('client', ['publish']));
});
