// @ts-nocheck -- runs under Deno: deno test components/publish/comment-mentions_test.ts
import assert from 'node:assert/strict';
import { applyMention, matchMentions, mentionedIds, mentionQuery, splitMentions } from './comment-mentions.ts';

const PEOPLE = [
  { user_id: 'a', name: 'Ana Roy', mine: false },
  { user_id: 'b', name: 'Ana', mine: false },
  { user_id: 'c', name: 'Me Myself', mine: true },
  { user_id: 'd', name: 'Joanna', mine: false },
];

Deno.test('mentionQuery finds the text after @ at the cursor', () => {
  assert.deepEqual(mentionQuery('hi @an', 6), { start: 3, query: 'an' });
  assert.deepEqual(mentionQuery('@', 1), { start: 0, query: '' });
  assert.deepEqual(mentionQuery('hi @Ana R', 9), { start: 3, query: 'Ana R' });
  assert.equal(mentionQuery('mail a@b', 8), null);
  assert.equal(mentionQuery('hi @an\nnext', 11), null);
  assert.equal(mentionQuery('no sign', 7), null);
  assert.equal(mentionQuery(`@${'x'.repeat(41)}`, 42), null);
});

Deno.test('matchMentions leaves the writer out and puts names that start with the text first', () => {
  assert.deepEqual(matchMentions(PEOPLE, 'an').map((p) => p.user_id), ['a', 'b', 'd']);
  assert.deepEqual(matchMentions(PEOPLE, 'me'), []);
  assert.equal(matchMentions(PEOPLE, '').length, 3);
  assert.equal(matchMentions(PEOPLE, '', 2).length, 2);
});

Deno.test('applyMention replaces the typed text and moves the cursor', () => {
  const r = applyMention('hi @an there', 3, 6, 'Ana Roy');
  assert.equal(r.text, 'hi @Ana Roy  there');
  assert.equal(r.cursor, 12);
});

Deno.test('mentionedIds keeps only picked people still in the text', () => {
  assert.deepEqual(mentionedIds('@Ana Roy look', [PEOPLE[0]]), ['a']);
  assert.deepEqual(mentionedIds('look', [PEOPLE[0]]), []);
  assert.deepEqual(mentionedIds('@Ana Royal', [PEOPLE[0]]), []);
  assert.deepEqual(mentionedIds('x@Ana Roy', [PEOPLE[0]]), []);
  assert.deepEqual(mentionedIds('@Ana, @Ana Roy.', [PEOPLE[0], PEOPLE[1], PEOPLE[1]]), ['a', 'b']);
  assert.deepEqual(mentionedIds('@Me Myself', [PEOPLE[2]]), []);
});

Deno.test('splitMentions marks known names, longest first', () => {
  assert.deepEqual(splitMentions('Hi @Ana Roy and @Ana!', ['Ana', 'Ana Roy']), [
    { text: 'Hi ', mention: false }, { text: '@Ana Roy', mention: true }, { text: ' and ', mention: false },
    { text: '@Ana', mention: true }, { text: '!', mention: false },
  ]);
  assert.deepEqual(splitMentions('a@Ana @Anabel', ['Ana']), [{ text: 'a@Ana @Anabel', mention: false }]);
  assert.deepEqual(splitMentions('', ['Ana']), []);
});
