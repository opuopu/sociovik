// @ts-nocheck -- runs under Deno: deno test lib/demo-request_test.ts
import assert from 'node:assert/strict';
import { demoErrors, demoSlots, firstDemoDay, isDemoDay } from './demo-request.ts';

const NOW = new Date(2026, 11, 21, 15, 0); // a Monday
const form = { name: 'Asha', email: 'a@b.co', phone: '+91 98765 43210', company: '', note: '' };

Deno.test('demo days: weekdays from tomorrow, at most 60 days ahead', () => {
  assert.equal(isDemoDay(new Date(2026, 11, 21), NOW), false);
  assert.equal(isDemoDay(new Date(2026, 11, 22), NOW), true);
  assert.equal(isDemoDay(new Date(2026, 11, 26), NOW), false); // Saturday
  assert.equal(isDemoDay(new Date(2027, 1, 19), NOW), true);
  assert.equal(isDemoDay(new Date(2027, 1, 22), NOW), false);
});

Deno.test('demo days: the first free day skips the weekend', () => {
  assert.equal(firstDemoDay(NOW).getDate(), 22);
  assert.equal(firstDemoDay(new Date(2026, 11, 25, 10, 0)).getDate(), 28); // from a Friday
});

Deno.test('demo times: every half hour from 9:00 to 17:30', () => {
  const slots = demoSlots(new Date(2026, 11, 22), NOW);
  assert.equal(slots.length, 18);
  assert.deepEqual([slots[0].getHours(), slots[0].getMinutes()], [9, 0]);
  assert.deepEqual([slots[17].getHours(), slots[17].getMinutes()], [17, 30]);
  assert.deepEqual(demoSlots(new Date(2026, 11, 27), NOW), []);
});

Deno.test('demo form: company and note are optional', () => {
  assert.deepEqual(demoErrors(form), {});
  assert.deepEqual(Object.keys(demoErrors({ ...form, name: ' ', email: 'x', phone: '12' })), ['name', 'email', 'phone']);
});
