import { assert, assertEquals, assertFalse, assertNotEquals } from "jsr:@std/assert@1";
import {
  handleOAuth, isVerifier, type OAuthAnswer, type OAuthConfig, type OAuthDeps, oauthRoute, parseScope, pkceChallenge,
  redirectProblem, resourceMetadata, resourceMetadataUrl, sameResource, serverMetadata,
} from "./oauth.ts";
import { type DbAnswer, handleMcp } from "./protocol.ts";
import { hashKey, readCredential } from "./tokens.ts";

const CFG: OAuthConfig = { resource: "https://p.supabase.test/functions/v1/mcp", issuer: "https://app.test" };
const CLIENT = "00000000-0000-4000-8000-0000000000c1";
const OTHER_CLIENT = "00000000-0000-4000-8000-0000000000c2";
const REDIRECT = "https://chat.example/cb";
// RFC 7636, appendix B.
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const CODE = "svc_" + "a".repeat(64);

/**
 * Stands in for the database functions, with the rules of 20261224040000_mcp_oauth.sql: a code works
 * once, a refresh token works once and its second use ends the connection, a refresh never widens access.
 * It sees only hashes, like the database.
 */
function fakeDb(granted = ["read", "write_drafts"]) {
  const seen: string[] = [];
  const codes = new Map<string, { clientId: string; redirect: string; challenge: string; used: boolean }>();
  const refreshTokens = new Map<string, { used: boolean }>();
  const accessTokens = new Map<string, string[]>();
  let revoked = false;
  const bad: OAuthAnswer = { error: "invalid_grant", message: "no" };
  const end = () => {
    revoked = true;
    accessTokens.clear();
    refreshTokens.clear();
    return bad;
  };
  const issue = (accessHash: string, refreshHash: string, scopes: string[]) => {
    accessTokens.set(accessHash, scopes);
    refreshTokens.set(refreshHash, { used: false });
    return { scopes, expires_in: 3600 };
  };
  const deps: OAuthDeps = {
    register: (a) => {
      seen.push(JSON.stringify(a));
      return Promise.resolve({ client_id: CLIENT, client_name: a.name || "App without a name", redirect_uris: a.redirectUris, client_uri: a.clientUri, issued_at: 1 });
    },
    exchange: (a) => {
      seen.push(JSON.stringify(a));
      const c = codes.get(a.codeHash);
      if (!c || c.clientId !== a.clientId) return Promise.resolve(bad);
      if (c.used) return Promise.resolve(end());
      if ((a.redirectUri !== null && a.redirectUri !== c.redirect) || a.challenge !== c.challenge) return Promise.resolve(bad);
      c.used = true;
      return Promise.resolve(issue(a.accessHash, a.refreshHash, granted));
    },
    refresh: (a) => {
      seen.push(JSON.stringify(a));
      const r = refreshTokens.get(a.refreshHash);
      if (!r || revoked || a.clientId !== CLIENT) return Promise.resolve(bad);
      if (r.used) return Promise.resolve(end());
      const want = a.scopes ? Array.from(new Set([...a.scopes, "read"])) : granted;
      if (!want.every((s) => granted.includes(s))) return Promise.resolve({ error: "invalid_scope", message: "more than allowed" });
      r.used = true;
      return Promise.resolve(issue(a.accessHash, a.newRefreshHash, want));
    },
    revoke: (a) => {
      seen.push(JSON.stringify(a));
      if (refreshTokens.has(a.tokenHash)) end();
      accessTokens.delete(a.tokenHash);
      return Promise.resolve();
    },
  };
  return {
    deps, seen, accessTokens, refreshTokens,
    isRevoked: () => revoked,
    async addCode(code = CODE, challenge = CHALLENGE) {
      codes.set(await hashKey(code), { clientId: CLIENT, redirect: REDIRECT, challenge, used: false });
    },
  };
}

function form(fields: Record<string, string>, path = "/oauth/token"): Request {
  return new Request(CFG.resource + path, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "x-forwarded-for": "203.0.113.9" },
    body: new URLSearchParams(fields).toString(),
  });
}
const codeGrant = (extra: Record<string, string> = {}) =>
  form({ grant_type: "authorization_code", code: CODE, code_verifier: VERIFIER, client_id: CLIENT, redirect_uri: REDIRECT, resource: CFG.resource, ...extra });
const refreshGrant = (token: string, extra: Record<string, string> = {}) =>
  form({ grant_type: "refresh_token", refresh_token: token, client_id: CLIENT, ...extra });
const tokenCall = (req: Request, deps: OAuthDeps) => handleOAuth("token", req, deps, CFG);

// ── Discovery ────────────────────────────────────────────────

Deno.test("addresses for sign-in are told apart from the MCP server", () => {
  assertEquals(oauthRoute("/functions/v1/mcp/.well-known/oauth-protected-resource"), "resource-metadata");
  assertEquals(oauthRoute("/mcp/.well-known/oauth-authorization-server"), "server-metadata");
  assertEquals(oauthRoute("/mcp/oauth/register"), "register");
  assertEquals(oauthRoute("/mcp/oauth/token/"), "token");
  assertEquals(oauthRoute("/mcp/oauth/revoke"), "revoke");
  assertEquals(oauthRoute("/mcp"), null);
  assertEquals(oauthRoute("/mcp/svk_" + "a".repeat(64)), null);
});

Deno.test("the server says where to sign in and that only S256 is taken", async () => {
  const res = await handleOAuth("resource-metadata", new Request(resourceMetadataUrl(CFG)), fakeDb().deps, CFG);
  assertEquals(res.status, 200);
  const prm = await res.json();
  assertEquals(prm, resourceMetadata(CFG));
  assertEquals(prm.resource, CFG.resource);
  assertEquals(prm.authorization_servers, ["https://app.test"]);
  assertEquals(prm.bearer_methods_supported, ["header"]);
  const as = serverMetadata(CFG);
  assertEquals(as.issuer, "https://app.test");
  assertEquals(as.authorization_endpoint, "https://app.test/oauth/authorize");
  assertEquals(as.token_endpoint, CFG.resource + "/oauth/token");
  assertEquals(as.registration_endpoint, CFG.resource + "/oauth/register");
  assertEquals(as.code_challenge_methods_supported, ["S256"]);
  assertEquals(as.token_endpoint_auth_methods_supported, ["none"]);
  assertEquals(as.grant_types_supported, ["authorization_code", "refresh_token"]);
  assertEquals((await handleOAuth("resource-metadata", new Request(resourceMetadataUrl(CFG), { method: "POST" }), fakeDb().deps, CFG)).status, 405);
});

Deno.test("a request without a key is told where to sign in", async () => {
  const deps = { call: (): Promise<DbAnswer> => Promise.resolve({ result: {} }) };
  const req = (headers: Record<string, string> = {}) =>
    new Request(CFG.resource, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: "{}" });
  const none = await handleMcp(req(), deps, { resourceMetadata: resourceMetadataUrl(CFG) });
  assertEquals(none.status, 401);
  const header = none.headers.get("www-authenticate") ?? "";
  assert(header.startsWith("Bearer "));
  assert(header.includes(`resource_metadata="${CFG.resource}/.well-known/oauth-protected-resource"`));
  assert(header.includes('scope="read write_drafts schedule"'));
  assertFalse(header.includes("error="), "no error code when nothing was sent (RFC 6750)");
  const wrong = await handleMcp(req({ Authorization: "Bearer nonsense" }), deps, { resourceMetadata: resourceMetadataUrl(CFG) });
  assertEquals(wrong.status, 401);
  assert((wrong.headers.get("www-authenticate") ?? "").includes('error="invalid_token"'));
});

Deno.test("an app token counts only in the header, never in the address", () => {
  const token = "svo_" + "b".repeat(64);
  assertEquals(readCredential(new Request(CFG.resource, { headers: { Authorization: `Bearer ${token}` } })).credential, { token, kind: "app" });
  assertEquals(readCredential(new Request(`${CFG.resource}/${token}`)).credential, null);
  assertEquals(readCredential(new Request(`${CFG.resource}?access_token=${token}`)).credential, null);
  const key = "svk_" + "b".repeat(64);
  assertEquals(readCredential(new Request(`${CFG.resource}/${key}`)).credential, { token: key, kind: "key" });
  assertEquals(readCredential(new Request(CFG.resource, { headers: { Authorization: "Bearer svr_" + "b".repeat(64) } })).credential, null);
});

Deno.test("an app without the access level gets 403 and the level to ask for; a key gets a plain refusal", async () => {
  const deps = { call: (): Promise<DbAnswer> => Promise.resolve({ error: "This app may not do this.", code: "scope" }) };
  const call = (bearer: string) =>
    handleMcp(new Request(CFG.resource, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "create_draft", arguments: { account_id: "00000000-0000-4000-8000-0000000000d1", content: "Hi" } } }),
    }), deps, { resourceMetadata: resourceMetadataUrl(CFG) });
  const app = await call("svo_" + "c".repeat(64));
  assertEquals(app.status, 403);
  const header = app.headers.get("www-authenticate") ?? "";
  assert(header.includes('error="insufficient_scope"'));
  assert(header.includes('scope="read write_drafts"'));
  assert(header.includes("resource_metadata="));
  const key = await call("svk_" + "c".repeat(64));
  assertEquals(key.status, 200);
  assertEquals((await key.json()).result.isError, true);
});

// ── PKCE ─────────────────────────────────────────────────────

Deno.test("PKCE: the S256 challenge of the RFC example", async () => {
  assertEquals(await pkceChallenge(VERIFIER), CHALLENGE);
  assertNotEquals(await pkceChallenge(VERIFIER + "x"), CHALLENGE);
  assertFalse((await pkceChallenge(VERIFIER)).includes("="));
});

Deno.test("PKCE: only verifiers of the right shape", () => {
  assert(isVerifier(VERIFIER));
  assert(isVerifier("a".repeat(128)));
  assertFalse(isVerifier("a".repeat(42)));
  assertFalse(isVerifier("a".repeat(129)));
  assertFalse(isVerifier("a".repeat(42) + " "));
  assertFalse(isVerifier("a".repeat(42) + "+"));
  assertFalse(isVerifier(undefined));
});

Deno.test("PKCE: the right proof gets tokens, and only hashes reach the database", async () => {
  const db = fakeDb();
  await db.addCode();
  const res = await tokenCall(codeGrant(), db.deps);
  assertEquals(res.status, 200);
  assertEquals(res.headers.get("cache-control"), "no-store");
  const body = await res.json();
  assert(/^svo_[0-9a-f]{64}$/.test(body.access_token));
  assert(/^svr_[0-9a-f]{64}$/.test(body.refresh_token));
  assertEquals(body.token_type, "Bearer");
  assertEquals(body.expires_in, 3600);
  assertEquals(body.scope, "read write_drafts");
  const sent = db.seen.join(" ");
  for (const secret of [CODE, VERIFIER, body.access_token, body.refresh_token, "203.0.113.9"]) assertFalse(sent.includes(secret));
  assert(db.accessTokens.has(await hashKey(body.access_token)));
  assert(sent.includes(CHALLENGE));
});

Deno.test("PKCE: a wrong, missing or plain proof gets nothing", async () => {
  const db = fakeDb();
  await db.addCode();
  const wrong = await tokenCall(codeGrant({ code_verifier: VERIFIER.slice(0, -1) + "A" }), db.deps);
  assertEquals(wrong.status, 400);
  assertEquals((await wrong.json()).error, "invalid_grant");
  const fields = { grant_type: "authorization_code", code: CODE, client_id: CLIENT, redirect_uri: REDIRECT };
  const missing = await tokenCall(form(fields), db.deps);
  assertEquals((await missing.json()).error, "invalid_request");
  // "plain" would mean the verifier is the challenge itself.
  const plain = await tokenCall(codeGrant({ code_verifier: CHALLENGE }), db.deps);
  assertEquals((await plain.json()).error, "invalid_grant");
  assertEquals(db.accessTokens.size, 0);
  // The code is still good for the app that holds the proof.
  assertEquals((await tokenCall(codeGrant(), db.deps)).status, 200);
});

Deno.test("a code works once; a second use ends what the first use gave", async () => {
  const db = fakeDb();
  await db.addCode();
  const first = await (await tokenCall(codeGrant(), db.deps)).json();
  const again = await tokenCall(codeGrant(), db.deps);
  assertEquals(again.status, 400);
  assertEquals((await again.json()).error, "invalid_grant");
  assert(db.isRevoked());
  assertFalse(db.accessTokens.has(await hashKey(first.access_token)));
});

Deno.test("a code of one app is no use to another", async () => {
  const db = fakeDb();
  await db.addCode();
  assertEquals((await (await tokenCall(codeGrant({ client_id: OTHER_CLIENT }), db.deps)).json()).error, "invalid_grant");
  const none = await tokenCall(codeGrant({ client_id: "chatgpt" }), db.deps);
  assertEquals(none.status, 401);
  assertEquals((await none.json()).error, "invalid_client");
});

// ── Return addresses ─────────────────────────────────────────

Deno.test("return addresses: what an app may register", () => {
  for (const ok of [
    "https://chat.example/cb", "https://chat.example:8443/a/b?x=1", "https://claude.ai/api/mcp/auth_callback",
    "http://localhost:3334/callback", "http://127.0.0.1/cb", "http://[::1]:9000/cb", "cursor://anysphere.cursor-mcp/oauth/callback",
    "vscode://vscode.github-authentication/did-authenticate",
  ]) assertEquals(redirectProblem(ok), null, ok);
  for (const bad of [
    "http://chat.example/cb", "http://localhost.evil.example/cb", "http://127.0.0.1.evil.example/cb", "https://user:pw@chat.example/cb",
    "https://chat.example@evil.example/cb", "https://chat.example/cb#frag", "https://chat.example/a b", "https://chat.example\\@evil.example",
    "javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", "myapp://cb", "//evil.example/cb", "https://", "https:///cb",
    "https://chat.example/" + "a".repeat(500), "", 7, null,
  ]) assert(redirectProblem(bad) !== null, String(bad));
});

Deno.test("return addresses: registering refuses a bad one and never asks the database", async () => {
  const db = fakeDb();
  const reg = (body: unknown) =>
    handleOAuth("register", new Request(CFG.resource + "/oauth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), db.deps, CFG);
  for (const uris of [["https://ok.example/cb", "javascript:alert(1)"], [], "https://ok.example/cb", Array(11).fill("https://ok.example/cb")]) {
    const res = await reg({ client_name: "X", redirect_uris: uris });
    assertEquals(res.status, 400);
    assertEquals((await res.json()).error, "invalid_redirect_uri");
  }
  assertEquals(db.seen.length, 0);
  const ok = await reg({ client_name: "ChatGPT", redirect_uris: [REDIRECT], token_endpoint_auth_method: "client_secret_post" });
  assertEquals(ok.status, 201);
  const body = await ok.json();
  assertEquals(body.client_id, CLIENT);
  assertEquals(body.redirect_uris, [REDIRECT]);
  assertEquals(body.token_endpoint_auth_method, "none");
  assertFalse("client_secret" in body);
  assertEquals((await reg({ redirect_uris: [REDIRECT], grant_types: ["client_credentials"] })).status, 400);
});

Deno.test("return addresses: the token request must name the one the code was given for", async () => {
  const db = fakeDb();
  await db.addCode();
  for (const other of [REDIRECT + "/", REDIRECT + "?x=1", "https://chat.example/CB", "https://evil.example/cb"]) {
    const res = await tokenCall(codeGrant({ redirect_uri: other }), db.deps);
    assertEquals((await res.json()).error, "invalid_grant", other);
  }
  assertEquals(db.accessTokens.size, 0);
  assertEquals((await tokenCall(codeGrant(), db.deps)).status, 200);
});

Deno.test("tokens are only for this server", async () => {
  const db = fakeDb();
  await db.addCode();
  const res = await tokenCall(codeGrant({ resource: "https://other.example/mcp" }), db.deps);
  assertEquals((await res.json()).error, "invalid_target");
  assertEquals(db.seen.length, 0);
  assert(sameResource(CFG.resource, "HTTPS://P.Supabase.Test/functions/v1/mcp/"));
  assertFalse(sameResource(CFG.resource, CFG.resource + "/other"));
  assertFalse(sameResource(CFG.resource, CFG.resource + "#x"));
  assertFalse(sameResource(CFG.resource, "p.supabase.test/functions/v1/mcp"));
});

// ── Refresh: rotation, replay, less access ───────────────────

async function connected(granted?: string[]) {
  const db = fakeDb(granted);
  await db.addCode();
  const first = await (await tokenCall(codeGrant(), db.deps)).json();
  return { db, first };
}

Deno.test("rotation: every refresh gives a new pair and the old refresh token stops", async () => {
  const { db, first } = await connected();
  const res = await tokenCall(refreshGrant(first.refresh_token), db.deps);
  assertEquals(res.status, 200);
  const second = await res.json();
  assertNotEquals(second.refresh_token, first.refresh_token);
  assertNotEquals(second.access_token, first.access_token);
  assert(/^svr_[0-9a-f]{64}$/.test(second.refresh_token));
  assertEquals(db.refreshTokens.get(await hashKey(first.refresh_token))?.used, true);
  const third = await (await tokenCall(refreshGrant(second.refresh_token), db.deps)).json();
  assertNotEquals(third.refresh_token, second.refresh_token);
  assertFalse(db.seen.join(" ").includes(second.refresh_token));
});

Deno.test("replay: an old refresh token ends the connection, also for the newest token", async () => {
  const { db, first } = await connected();
  const second = await (await tokenCall(refreshGrant(first.refresh_token), db.deps)).json();
  const replay = await tokenCall(refreshGrant(first.refresh_token), db.deps);
  assertEquals(replay.status, 400);
  assertEquals((await replay.json()).error, "invalid_grant");
  assert(db.isRevoked());
  assertEquals(db.accessTokens.size, 0);
  const after = await tokenCall(refreshGrant(second.refresh_token), db.deps);
  assertEquals((await after.json()).error, "invalid_grant");
});

Deno.test("refresh: an access token, a made-up token or another app gets nothing", async () => {
  const { db, first } = await connected();
  for (const token of [first.access_token, "svr_" + "0".repeat(64), "", "svr_short"]) {
    assertEquals((await (await tokenCall(refreshGrant(token), db.deps)).json()).error, "invalid_grant");
  }
  assertEquals((await (await tokenCall(refreshGrant(first.refresh_token, { client_id: OTHER_CLIENT }), db.deps)).json()).error, "invalid_grant");
  assertFalse(db.isRevoked());
  assertEquals((await tokenCall(refreshGrant(first.refresh_token), db.deps)).status, 200);
});

Deno.test("less access: a refresh may ask for less, and read stays", async () => {
  const { db, first } = await connected(["read", "write_drafts", "schedule"]);
  assertEquals(first.scope, "read write_drafts schedule");
  const less = await (await tokenCall(refreshGrant(first.refresh_token, { scope: "write_drafts" }), db.deps)).json();
  assertEquals(less.scope, "read write_drafts");
  assertEquals(db.accessTokens.get(await hashKey(less.access_token)), ["write_drafts", "read"]);
  // Asking for nothing gives back all the person allowed, not the smaller set of last time.
  const full = await (await tokenCall(refreshGrant(less.refresh_token), db.deps)).json();
  assertEquals(full.scope, "read write_drafts schedule");
});

Deno.test("less access: a refresh never gets more than the person allowed", async () => {
  const { db, first } = await connected(["read"]);
  const more = await tokenCall(refreshGrant(first.refresh_token, { scope: "read schedule" }), db.deps);
  assertEquals(more.status, 400);
  assertEquals((await more.json()).error, "invalid_scope");
  const unknown = await tokenCall(refreshGrant(first.refresh_token, { scope: "read publish_now" }), db.deps);
  assertEquals((await unknown.json()).error, "invalid_scope");
  // Refused requests do not use up the refresh token.
  assertFalse(db.isRevoked());
  assertEquals((await (await tokenCall(refreshGrant(first.refresh_token), db.deps)).json()).scope, "read");
  assertEquals(parseScope("read  schedule read"), ["read", "schedule"]);
  assertEquals(parseScope(undefined), []);
  assertEquals(parseScope("admin"), null);
});

// ── The token address itself ─────────────────────────────────

Deno.test("the token address takes only a form, each field once, and known grants", async () => {
  const db = fakeDb();
  const jsonReq = new Request(CFG.resource + "/oauth/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  assertEquals((await (await tokenCall(jsonReq, db.deps)).json()).error, "invalid_request");
  const twice = new Request(CFG.resource + "/oauth/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=refresh_token&client_id=${CLIENT}&client_id=${OTHER_CLIENT}&refresh_token=x`,
  });
  assertEquals((await (await tokenCall(twice, db.deps)).json()).error, "invalid_request");
  assertEquals((await (await tokenCall(form({ grant_type: "password", client_id: CLIENT }), db.deps)).json()).error, "unsupported_grant_type");
  assertEquals((await (await tokenCall(form({ grant_type: "client_credentials", client_id: CLIENT }), db.deps)).json()).error, "unsupported_grant_type");
  assertEquals((await tokenCall(new Request(CFG.resource + "/oauth/token"), db.deps)).status, 405);
  assertEquals(db.seen.length, 0);
});

Deno.test("too many tries and a database failure are told apart", async () => {
  const limited: OAuthDeps = { ...fakeDb().deps, refresh: () => Promise.resolve({ error: "rate", message: "Wait" }) };
  const res = await tokenCall(refreshGrant("svr_" + "1".repeat(64)), limited);
  assertEquals(res.status, 429);
  assertEquals(res.headers.get("retry-after"), "60");
  const down: OAuthDeps = { ...fakeDb().deps, refresh: () => Promise.reject(new Error("down")) };
  const failed = await tokenCall(refreshGrant("svr_" + "1".repeat(64)), down);
  assertEquals(failed.status, 500);
  assertEquals((await failed.json()).error, "server_error");
});

Deno.test("an app can end its own connection; unknown tokens are no error", async () => {
  const { db, first } = await connected();
  const revoke = (token: string) => handleOAuth("revoke", form({ token, client_id: CLIENT }, "/oauth/revoke"), db.deps, CFG);
  assertEquals((await revoke("nonsense")).status, 200);
  assertFalse(db.isRevoked());
  assertEquals((await revoke(first.refresh_token)).status, 200);
  assert(db.isRevoked());
  assertEquals((await (await tokenCall(refreshGrant(first.refresh_token), db.deps)).json()).error, "invalid_grant");
  assertFalse(db.seen.join(" ").includes(first.refresh_token));
});
