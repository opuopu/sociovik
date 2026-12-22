// @ts-nocheck -- runs under Deno: deno test --allow-env=NEXT_PUBLIC_MCP_OAUTH_ISSUER lib/mcp-oauth-ask_test.ts
import assert from 'node:assert/strict';
import { offeredScopes, readAsk, returnPlace, returnUrl } from './mcp-oauth-ask.ts';

const SERVER = 'https://p.supabase.test/functions/v1/mcp';
const CLIENT = '00000000-0000-4000-8000-0000000000c1';
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const query = (over: Record<string, string | null> = {}) => {
  const base: Record<string, string | null> = {
    response_type: 'code', client_id: CLIENT, redirect_uri: 'https://chat.example/cb', code_challenge: CHALLENGE,
    code_challenge_method: 'S256', state: 'abc', scope: 'read schedule', resource: SERVER, ...over,
  };
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(base)) if (v !== null) p.set(k, v);
  return '?' + p.toString();
};

Deno.test('a complete request is read', () => {
  const { ask, problem } = readAsk(query(), SERVER);
  assert.equal(problem, null);
  assert.deepEqual(ask, {
    clientId: CLIENT, redirectUri: 'https://chat.example/cb', codeChallenge: CHALLENGE, state: 'abc', scopes: ['read', 'schedule'], resource: SERVER,
  });
  assert.equal(readAsk(query({ scope: null, state: null, resource: null }), SERVER).ask?.scopes, null);
  assert.deepEqual(readAsk(query({ scope: 'admin read' }), SERVER).ask?.scopes, ['read']);
  assert.equal(readAsk(query({ resource: 'HTTPS://P.supabase.test/functions/v1/mcp/' }), SERVER).ask?.resource, SERVER);
});

Deno.test('PKCE with S256 is required', () => {
  for (const over of [{ code_challenge_method: 'plain' }, { code_challenge_method: null }, { code_challenge: null }, { code_challenge: 'short' }, { code_challenge: CHALLENGE + '=' }]) {
    assert.match(readAsk(query(over), SERVER).problem ?? '', /proof/);
  }
});

Deno.test('other wrong requests are refused', () => {
  assert.ok(readAsk(query({ response_type: 'token' }), SERVER).problem);
  assert.ok(readAsk(query({ client_id: 'chatgpt' }), SERVER).problem);
  assert.ok(readAsk(query({ redirect_uri: null }), SERVER).problem);
  assert.ok(readAsk(query({ resource: 'https://other.example/mcp' }), SERVER).problem);
  assert.ok(readAsk(query({ resource: SERVER + '/more' }), SERVER).problem);
  assert.ok(readAsk(query() + '&redirect_uri=https%3A%2F%2Fevil.example%2Fcb', SERVER).problem);
  assert.ok(readAsk(query() + '&client_id=' + CLIENT, SERVER).problem);
});

Deno.test('nobody is sent to an address that could run code or hide its host', () => {
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///c:/x', 'http://chat.example/cb', 'https://user:pw@chat.example/cb', 'myapp://cb', 'not a url', '']) {
    assert.equal(returnPlace(bad), null, bad);
    assert.equal(returnUrl(bad, { code: 'svc_x' }, 's'), null, bad);
  }
  assert.deepEqual(returnPlace('https://chat.example:8443/cb'), { label: 'chat.example:8443', local: false });
  assert.deepEqual(returnPlace('https://chat.example@evil.example/cb'), null);
  assert.deepEqual(returnPlace('http://127.0.0.1:51234/cb'), { label: '127.0.0.1:51234', local: true });
  assert.equal(returnPlace('http://localhost.evil.example/cb'), null);
  assert.equal(returnPlace('cursor://anysphere.cursor-mcp/oauth/callback')?.local, true);
});

Deno.test('the way back carries the code, the state and who answered', () => {
  const yes = new URL(returnUrl('https://chat.example/cb?keep=1&code=old', { code: 'svc_new' }, 'a b&c')!);
  assert.equal(yes.origin + yes.pathname, 'https://chat.example/cb');
  assert.equal(yes.searchParams.get('keep'), '1');
  assert.deepEqual(yes.searchParams.getAll('code'), ['svc_new']);
  assert.equal(yes.searchParams.get('state'), 'a b&c');
  assert.equal(yes.searchParams.get('iss'), 'https://www.sociovik.com');
  const no = new URL(returnUrl('http://127.0.0.1:5000/cb', { error: 'access_denied' }, null)!);
  assert.equal(no.searchParams.get('error'), 'access_denied');
  assert.equal(no.searchParams.has('code'), false);
  assert.equal(no.searchParams.has('state'), false);
});

Deno.test('only what the app asked for is offered, and writing only to people who may write', () => {
  assert.deepEqual(offeredScopes(['read', 'schedule'], true), { offered: ['read', 'schedule'], ticked: ['read', 'schedule'] });
  assert.deepEqual(offeredScopes(['schedule'], true), { offered: ['read', 'schedule'], ticked: ['read', 'schedule'] });
  assert.deepEqual(offeredScopes(['read', 'write_drafts', 'schedule'], false), { offered: ['read'], ticked: ['read'] });
  assert.deepEqual(offeredScopes(null, true), { offered: ['read', 'write_drafts', 'schedule'], ticked: ['read'] });
  assert.deepEqual(offeredScopes([], false), { offered: ['read'], ticked: ['read'] });
});
