// @ts-nocheck -- runs under Deno: deno test --no-check --no-lock --node-modules-dir=manual lib/setup-rules_test.ts
import assert from 'node:assert/strict';
import { canManageSetup, cleanHandles, fieldKeyProblem, handlesProblem, mentionText, parseHandles, tagProblem, textOn, toFieldKey } from './setup-rules.ts';

Deno.test('field keys', () => {
  assert.equal(fieldKeyProblem('phone_2'), null);
  assert.ok(fieldKeyProblem(''));
  assert.ok(fieldKeyProblem('2phone'));
  assert.ok(fieldKeyProblem('Phone'));
  assert.ok(fieldKeyProblem('a'.repeat(41)));
  assert.equal(toFieldKey(' Phone Number! '), 'phone_number');
  assert.equal(toFieldKey('123'), '123');
});

Deno.test('handles are split and de-duplicated', () => {
  assert.deepEqual(parseHandles('@a, @b\n@A  @c;'), ['@a', '@b', '@c']);
  assert.deepEqual(parseHandles('  '), []);
  assert.equal(handlesProblem({ x: Array(51).fill('@a') }) !== null, true);
  assert.deepEqual(cleanHandles({ x: [], instagram: ['@a'] }), { instagram: ['@a'] });
});

Deno.test('mention text for the chosen networks', () => {
  const g = { instagram: ['@a', '@b'], twitter: ['@c'], facebook: ['@a'] };
  assert.equal(mentionText(g, ['instagram']), '@a @b');
  assert.equal(mentionText(g, ['x']), '@c');
  assert.equal(mentionText(g, ['instagram', 'facebook', 'x']), '@a @b @c');
  assert.equal(mentionText(g, ['linkedin']), '');
});

Deno.test('tags and rights', () => {
  assert.equal(tagProblem('Sale', '#112233'), null);
  assert.ok(tagProblem(' ', '#112233'));
  assert.ok(tagProblem('x', 'red'));
  assert.ok(tagProblem('x'.repeat(41), '#112233'));
  assert.equal(textOn('#ffffff'), '#0f172a');
  assert.equal(textOn('#000000'), '#ffffff');
  assert.equal(canManageSetup('manager', false), true);
  assert.equal(canManageSetup('content_creator', false), false);
  assert.equal(canManageSetup('client', true), true);
  assert.equal(canManageSetup(null, false), false);
});
