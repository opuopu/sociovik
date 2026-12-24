// @ts-nocheck -- runs under Deno: deno test lib/help-articles_test.ts
import assert from 'node:assert/strict';
import { HELP_ARTICLES, HELP_AREAS, searchArticles } from '../supabase/functions/_shared/help_articles.ts';

Deno.test('help: ids are unique and every article has steps', () => {
  const ids = HELP_ARTICLES.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(HELP_ARTICLES.every((a) => a.steps.length >= 2));
});

Deno.test('help: every area has an article', () => {
  for (const area of HELP_AREAS) assert.ok(HELP_ARTICLES.some((a) => a.area === area.id), area.id);
});

Deno.test('help: search needs every word, ignores case, empty gives all', () => {
  assert.equal(searchArticles(HELP_ARTICLES, '').length, HELP_ARTICLES.length);
  assert.ok(searchArticles(HELP_ARTICLES, 'QUEUE slot').every((a) => /queue/i.test(a.title + a.summary + a.steps.join(' '))));
  assert.equal(searchArticles(HELP_ARTICLES, 'zzzzqq').length, 0);
});
