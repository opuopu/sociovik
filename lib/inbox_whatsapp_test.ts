// @ts-nocheck -- runs under Deno: deno test lib/inbox_whatsapp_test.ts
import assert from 'node:assert/strict';
import {
  charLimit, deliveryLabel, fillTemplate, templateChoice, templatePreview, templateValueProblem, windowLeft,
} from './inbox.ts';

const now = Date.parse('2026-12-22T12:00:00Z');
const tpl = { name: 'order_update', language: 'en_US', category: 'UTILITY', header: 'Order', body: 'Hi {{1}}, order {{ 2 }} is ready.', footer: 'Shop', params: ['1', '2'], named: false };

Deno.test('window countdown: hours and minutes left, null once closed', () => {
  assert.equal(windowLeft(new Date(now + (23 * 60 + 5) * 60000).toISOString(), now), '23h 5m left');
  assert.equal(windowLeft(new Date(now + 30 * 60000 + 10).toISOString(), now), '30m left');
  assert.equal(windowLeft(new Date(now + 5000).toISOString(), now), '1m left');
  assert.equal(windowLeft(new Date(now).toISOString(), now), null);
  assert.equal(windowLeft(null, now), null);
  assert.equal(windowLeft('nonsense', now), null);
});

Deno.test('templates: preview, values and what is stored', () => {
  assert.equal(fillTemplate(tpl.body, { 1: ' Ann ' }), 'Hi Ann, order {{ 2 }} is ready.');
  assert.equal(templatePreview(tpl, { 1: 'Ann', 2: 'A-17' }), 'Order\n\nHi Ann, order A-17 is ready.\n\nShop');
  assert.deepEqual(templateChoice(tpl, { 1: ' Ann ', 2: 'A-17' }),
    { name: 'order_update', language: 'en_US', named: false, params: [{ name: '1', text: 'Ann' }, { name: '2', text: 'A-17' }] });
  assert.equal(templateValueProblem('Ann'), null);
  assert.equal(templateValueProblem('  '), 'Fill in this value');
  assert.equal(templateValueProblem('a\nb'), 'No line breaks, tabs or long runs of spaces');
  assert.equal(templateValueProblem('a     b'), 'No line breaks, tabs or long runs of spaces');
  assert.equal(templateValueProblem('x'.repeat(1025)), 'Up to 1024 characters');
});

Deno.test('whatsapp: 4096 characters and delivery labels', () => {
  assert.equal(charLimit('whatsapp', 'message', false), 4096);
  assert.deepEqual(['sent', 'delivered', 'read', 'failed', null].map(deliveryLabel), [null, 'Delivered', 'Read', 'Not delivered', null]);
});
