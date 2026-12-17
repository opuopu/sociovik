// @ts-nocheck -- runs under Deno: deno test lib/csv-import_test.ts
import assert from 'node:assert/strict';
import { parseCsv, parseCustomerCsv, splitTags } from './csv-import.ts';

Deno.test('quoted commas, doubled quotes and line breaks inside quotes', () => {
  const rows = parseCsv('name,note\r\n"Smith, John","said ""hi""\nthen left"\r\nAnn,ok\r\n');
  assert.deepEqual(rows, [['name', 'note'], ['Smith, John', 'said "hi"\nthen left'], ['Ann', 'ok']]);
});

Deno.test('handles LF, last line without newline, blank lines and BOM', () => {
  assert.deepEqual(parseCsv('﻿a,b\n\n1,2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv('a,,c'), [['a', '', 'c']]);
});

Deno.test('customer import reads email, phone and tags', () => {
  const r = parseCustomerCsv('Name,Email,Phone,Tags\n"Doe, Jane",jane@x.com,+91 98765 43210,"vip|loyal, new"\nBob,,,\n,nobody@x.com,,\n');
  assert.equal(r.error, null);
  assert.equal(r.skipped, 1);
  assert.deepEqual(r.customers, [
    { name: 'Doe, Jane', email: 'jane@x.com', phone: '+91 98765 43210', tags: ['vip', 'loyal', 'new'] },
    { name: 'Bob', email: null, phone: null, tags: [] },
  ]);
});

Deno.test('customer import needs a name column', () => {
  const r = parseCustomerCsv('email\na@b.com');
  assert.equal(r.customers.length, 0);
  assert.match(r.error, /name/);
  assert.match(parseCustomerCsv('   ').error, /empty/);
});

Deno.test('formula guard from export is removed on re-import', () => {
  const r = parseCustomerCsv("name,phone\nA,'+91 1");
  assert.equal(r.customers[0].phone, '+91 1');
});

Deno.test('tags are trimmed and de-duplicated', () => {
  assert.deepEqual(splitTags(' VIP ;vip| new '), ['VIP', 'new']);
});
