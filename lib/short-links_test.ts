// @ts-nocheck -- runs under Deno: deno test --no-check --no-lock --node-modules-dir=manual lib/short-links_test.ts
import assert from 'node:assert/strict';
import { cleanExcluded, countryFromHeaders, displayTarget, isValidCode, referrerHost, safeTarget, shortLinkUrl, urlProblem } from './short-links.ts';

Deno.test('codes are seven letters or digits', () => {
  assert.ok(isValidCode('aB3dE9z'));
  assert.ok(!isValidCode('aB3dE9'));
  assert.ok(!isValidCode('aB3dE9z1'));
  assert.ok(!isValidCode('aB3dE9-'));
  assert.ok(!isValidCode('../etc/'));
});

Deno.test('only http and https targets', () => {
  assert.equal(safeTarget('https://a.com/x?utm_source=1'), 'https://a.com/x?utm_source=1');
  assert.equal(safeTarget('http://a.com'), 'http://a.com/');
  assert.equal(safeTarget('javascript:alert(1)'), null);
  assert.equal(safeTarget('data:text/html,hi'), null);
  assert.equal(safeTarget('ftp://a.com'), null);
  assert.equal(safeTarget('not a url'), null);
  assert.equal(safeTarget(null), null);
  assert.equal(safeTarget('https://a.com/' + 'x'.repeat(2100)), null);
});

Deno.test('referrer keeps the host only', () => {
  assert.equal(referrerHost('https://News.Example.com/a/b?token=secret#x'), 'news.example.com');
  assert.equal(referrerHost(''), null);
  assert.equal(referrerHost(null), null);
  assert.equal(referrerHost('garbage'), null);
});

Deno.test('country from the host header', () => {
  const h = (m) => (n) => m[n] ?? null;
  assert.equal(countryFromHeaders(h({ 'x-vercel-ip-country': 'bd' })), 'BD');
  assert.equal(countryFromHeaders(h({ 'cf-ipcountry': 'IN' })), 'IN');
  assert.equal(countryFromHeaders(h({ 'cf-ipcountry': 'XX' })), null);
  assert.equal(countryFromHeaders(h({ 'x-vercel-ip-country': 'Bangladesh' })), null);
  assert.equal(countryFromHeaders(h({})), null);
});

Deno.test('short address, display and input checks', () => {
  assert.equal(shortLinkUrl('https://sociovik.com/', 'aB3dE9z'), 'https://sociovik.com/s/aB3dE9z');
  assert.equal(displayTarget('https://example.com/'), 'example.com');
  assert.equal(displayTarget('https://example.com/' + 'a'.repeat(100), 20).length, 20);
  assert.ok(urlProblem(''));
  assert.ok(urlProblem('example.com'));
  assert.ok(urlProblem('javascript:alert(1)'));
  assert.equal(urlProblem(' https://example.com '), null);
});

Deno.test('excluded networks are cleaned', () => {
  assert.deepEqual(cleanExcluded(['twitter', 'twitter', 'myspace', 'telegram']), ['twitter', 'telegram']);
  assert.deepEqual(cleanExcluded([]), []);
});
