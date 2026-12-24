// @ts-nocheck -- runs under Deno: deno test lib/support-bot_test.ts
import assert from 'node:assert/strict';
import { askBot, BOT_MAX_CHARS, BOT_MAX_MESSAGES, historyFor, replyParts, showBotOn } from './support-bot.ts';

const turns = (n) => Array.from({ length: n }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` }));

Deno.test('bot client: history keeps the last ten turns, starts with the visitor, ends with the newest', () => {
  const out = historyFor(turns(15));
  assert.ok(out.length <= BOT_MAX_MESSAGES);
  assert.equal(out[0].role, 'user');
  assert.equal(out[out.length - 1].content, 'm14');
  assert.deepEqual(historyFor([{ role: 'assistant', content: 'hello' }, { role: 'user', content: ' hi ' }]), [{ role: 'user', content: 'hi' }]);
});

Deno.test('bot client: long turns are cut to the limit and empty ones dropped', () => {
  const out = historyFor([{ role: 'user', content: '😀'.repeat(BOT_MAX_CHARS + 50) }, { role: 'assistant', content: '  ' }, { role: 'user', content: 'x' }]);
  assert.equal(out.length, 2);
  assert.equal(Array.from(out[0].content).length, BOT_MAX_CHARS);
});

Deno.test('bot client: sends the history and returns the reply', async () => {
  let sent;
  const answer = await askBot(turns(3), {
    url: 'https://x.test/functions/v1/support-bot', anonKey: 'anon',
    fetch: (url, init) => { sent = { url, init }; return Promise.resolve(new Response(JSON.stringify({ reply: ' Hello ' }))); },
  });
  assert.deepEqual(answer, { reply: 'Hello' });
  assert.equal(sent.init.method, 'POST');
  assert.equal(sent.init.headers.apikey, 'anon');
  assert.deepEqual(JSON.parse(sent.init.body), { messages: turns(3) });
});

Deno.test('bot client: shows our own error text only, never throws', async () => {
  const ask = (response) => askBot(turns(1), { url: 'u', anonKey: 'k', fetch: response });
  const limit = await ask(() => Promise.resolve(new Response(JSON.stringify({ error: 'Please wait a few minutes.', code: 'RATE_LIMIT' }), { status: 429 })));
  assert.deepEqual(limit, { error: 'Please wait a few minutes.' });
  for (const response of [
    () => Promise.resolve(new Response('<html>Bad gateway</html>', { status: 502 })),
    () => Promise.resolve(new Response(JSON.stringify({ message: 'Invalid JWT' }), { status: 401 })),
    () => Promise.resolve(new Response(JSON.stringify({ reply: 5 }))),
    () => Promise.reject(new Error('offline')),
  ]) {
    assert.match((await ask(response)).error, /could not answer/);
  }
});

Deno.test('bot client: no bubble on sign-in and admin pages; the live chat keeps its pages', () => {
  for (const path of ['/', '/pricing', '/features/x', '/contact', '/dashboard', '/dashboard/accounts', '/billing', '/support', null]) {
    assert.equal(showBotOn(path, false), true, String(path));
  }
  for (const path of ['/login', '/signup', '/admin', '/admin/users', '/oauth/authorize', '/approve/abc', '/s/abc', '/invite/x', '/onboarding']) {
    assert.equal(showBotOn(path, false), false, path);
    assert.equal(showBotOn(path, true), false, path);
  }
  assert.equal(showBotOn('/contact', true), false);
  assert.equal(showBotOn('/dashboard/inbox', true), false);
  assert.equal(showBotOn('/pricing', true), true);
  assert.equal(showBotOn('/contact-us', true), true);
});

Deno.test('bot client: only paths of our own pages become links', () => {
  assert.deepEqual(replyParts('Open /dashboard/accounts, then see (/pricing).'), [
    { text: 'Open ' }, { text: '/dashboard/accounts', href: '/dashboard/accounts' }, { text: ', then see (' },
    { text: '/pricing', href: '/pricing' }, { text: ').' },
  ]);
  for (const text of [
    'Go to https://evil.example/pricing now', 'see //evil.example', 'visit evil.example/dashboard', 'javascript:alert(1)',
    '/unknown/page', 'a/pricing', '/pricing?next=//evil.example', '/dashboard/../x',
  ]) {
    assert.ok(replyParts(text).every((p) => !p.href || /^\/(dashboard|pricing)(\/[a-z0-9-]+)*$/.test(p.href)), text);
    assert.equal(replyParts(text).map((p) => p.text).join(''), text);
  }
  assert.ok(replyParts('Go to https://evil.example/pricing now').every((p) => !p.href));
  assert.ok(replyParts('see //evil.example').every((p) => !p.href));
});
