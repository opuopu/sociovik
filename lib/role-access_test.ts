// @ts-nocheck -- runs under Deno: deno test --no-check --no-lock --node-modules-dir=manual --allow-env=NODE_ENV lib/role-access_test.ts
import assert from 'node:assert/strict';
import { getNavGroups, getTopBarLinks } from '../components/shell/nav.ts';
import { invitableRoles } from './permissions.ts';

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
  assert.deepEqual(getTopBarLinks(null), { notifications: false, billing: false, workspaceSettings: false });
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
  const show = (notifications, billing, workspaceSettings) => ({ notifications, billing, workspaceSettings });
  assert.deepEqual(getTopBarLinks('master_admin'), show(false, true, true));
  assert.deepEqual(getTopBarLinks('admin'), show(true, true, true));
  assert.deepEqual(getTopBarLinks('manager'), show(true, true, false));
  assert.deepEqual(getTopBarLinks('content_creator'), show(true, true, false));
  assert.deepEqual(getTopBarLinks('client'), show(false, false, false));
});
