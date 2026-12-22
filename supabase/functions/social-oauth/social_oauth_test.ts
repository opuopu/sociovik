import { assert, assertEquals } from "jsr:@std/assert@1";

// Runs the real handler against a small stand-in for the database API and the network.
for (const [k, v] of Object.entries({
  SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_ROLE_KEY: "service", SUPABASE_ANON_KEY: "anon", APP_URL: "https://app.test",
  TWITTER_CLIENT_ID: "id", TWITTER_CLIENT_SECRET: "secret",
  TOKEN_ENCRYPTION_KEY: "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
})) Deno.env.set(k, v);

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
const originalServe = Deno.serve;
let handler!: (req: Request) => Promise<Response>;
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: typeof handler) => void (handler = h);
await import("./index.ts");
// deno-lint-ignore no-explicit-any
(Deno as any).serve = originalServe;

const WS = "aaaaaaaa-0000-4000-8000-000000000001";
const ACC = "bbbbbbbb-0000-4000-8000-000000000001";
const UNKNOWN = "bbbbbbbb-0000-4000-8000-00000000000f";

function world(allowed = true) {
  return {
    allowed,
    /** Answer of can_use_account when it differs from can_connect_accounts. */
    mayUse: allowed,
    accounts: [{ id: ACC, user_id: "ann", workspace_id: WS, platform: "twitter", external_id: "e1", access_token_encrypted: "old", extra_data: {} }] as Row[],
    states: [] as Row[],
    network: [] as string[],
    externalId: "e1",
    /** The workspace asks for two-factor sign in. */
    requireMfa: false,
    /** Answer of social_account_limit. */
    limit: { allowed: null, used: 0, locked: false } as Row,
    limitChecks: 0,
  };
}

const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
/** A bearer token of a session that passed the code step. */
const AAL2 = `Bearer ${b64({ alg: "HS256" })}.${b64({ sub: "bob", aal: "aal2" })}.sig`;

async function call(w: ReturnType<typeof world>, path: string, body?: Row, authorization = "Bearer user"): Promise<Response> {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (url.host !== "db.test") {
      w.network.push(req.url);
      if (url.pathname.endsWith("/token")) return Response.json({ access_token: "SECRET-TOKEN", refresh_token: "SECRET-REFRESH" });
      if (url.host === "api.telegram.org") {
        const method = url.pathname.split("/").pop();
        return Response.json({ ok: true, result: method === "getChatMember" ? { status: "administrator" } : { id: method === "getMe" ? 7 : w.externalId } });
      }
      return Response.json({ data: { id: w.externalId, username: "u", name: "U" } });
    }
    if (url.pathname.startsWith("/auth/")) return Response.json({ id: "bob" });
    const table = url.pathname.replace("/rest/v1/", "");
    if (table === "rpc/check_rate_limit") return Response.json({ allowed: true });
    if (table === "rpc/can_use_account") return Response.json(w.allowed && w.mayUse);
    if (table.startsWith("rpc/can_")) return Response.json(w.allowed);
    if (table === "rpc/social_account_limit") { w.limitChecks++; return Response.json(w.limit); }
    if (table === "workspaces") return Response.json({ require_mfa: w.requireMfa });
    const rows = table === "social_accounts" ? w.accounts : w.states;
    const single = req.headers.get("accept")?.includes("object");
    if (req.method === "POST") {
      const created = { id: "new", ...(await req.json()) };
      rows.push(created);
      return Response.json(single ? created : [created], { status: 201 });
    }
    const found = rows.filter((r) => [...url.searchParams].every(([k, v]) => !v.startsWith("eq.") || String(r[k]) === v.slice(3)));
    if (req.method === "PATCH") { const v = await req.json(); found.forEach((r) => Object.assign(r, v)); }
    if (req.method === "DELETE") found.forEach((r) => rows.splice(rows.indexOf(r), 1));
    return Response.json(single ? found[0] ?? null : found);
  }) as typeof fetch;
  try {
    return await handler(new Request(`https://fn.test/social-oauth/${path}`, body
      ? { method: "POST", headers: { Authorization: authorization }, body: JSON.stringify(body) }
      : undefined));
  } finally {
    globalThis.fetch = original;
  }
}

Deno.test("initiate: forbidden and unknown ids get the same 403 and no state is stored", async () => {
  const w = world(false);
  const answers = [];
  for (const ids of [{ workspaceId: WS }, { accountId: ACC }, { accountId: UNKNOWN }, { accountId: "x" }, { workspaceId: "" }]) {
    const res = await call(w, "initiate", { platform: "twitter", ...ids });
    answers.push([res.status, await res.text()]);
  }
  for (const a of answers) assertEquals(a, [403, JSON.stringify({ error: "Not allowed", code: "not_allowed" })]);
  assertEquals(w.states.length, 0);
  assertEquals((await call(w, "initiate", { platform: "twitter" })).status, 200);
});

Deno.test("reconnect by a teammate: ids travel next to the code verifier and the row is updated", async () => {
  const w = world();
  const { state } = await (await call(w, "initiate", { platform: "twitter", workspaceId: WS, accountId: ACC })).json();
  const { metadata } = w.states[0];
  assertEquals([metadata.workspace_id, metadata.account_id, typeof metadata.code_verifier], [WS, ACC, "string"]);
  const res = await call(w, `callback?code=c&state=${state}`);
  assertEquals(res.headers.get("location"), "https://app.test/dashboard/accounts?connected=twitter&shared=1");
  assertEquals([w.accounts.length, w.accounts[0].user_id, w.accounts[0].last_connected_by], [1, "ann", "bob"]);
  assert(!JSON.stringify(w.accounts).includes("SECRET"));
});

Deno.test("callback: another account, or rights lost meanwhile, saves nothing", async () => {
  const other = world();
  const first = await (await call(other, "initiate", { platform: "twitter", accountId: ACC })).json();
  other.externalId = "e2";
  assertEquals((await call(other, `callback?code=c&state=${first.state}`)).headers.get("location"), "https://app.test/dashboard/accounts?error=different_account");
  assertEquals([other.accounts.length, other.accounts[0].access_token_encrypted], [1, "old"]);

  const lost = world();
  const second = await (await call(lost, "initiate", { platform: "twitter", workspaceId: WS })).json();
  lost.allowed = false;
  assertEquals((await call(lost, `callback?code=c&state=${second.state}`)).headers.get("location"), "https://app.test/dashboard/accounts?error=not_allowed");
  assertEquals([lost.accounts.length, lost.accounts[0].access_token_encrypted, lost.network.length], [1, "old", 0]);
});

Deno.test("new connection: an account of the team that is not assigned to the user is left alone", async () => {
  const w = world();
  w.mayUse = false;
  const { state } = await (await call(w, "initiate", { platform: "twitter", workspaceId: WS })).json();
  assertEquals((await call(w, `callback?code=c&state=${state}`)).headers.get("location"), "https://app.test/dashboard/accounts?error=already_in_team");
  assertEquals([w.accounts.length, w.accounts[0].access_token_encrypted], [1, "old"]);

  w.accounts[0].platform = "telegram";
  const res = await call(w, "connect-token", { platform: "telegram", botToken: `123:${"a".repeat(30)}`, channelId: "@channel", workspaceId: WS });
  assertEquals([res.status, await res.json()], [409, { error: "This account is already in your team. Ask an admin to assign it to you.", code: "already_in_team" }]);
  assertEquals([w.accounts.length, w.accounts[0].access_token_encrypted], [1, "old"]);
});

Deno.test("telegram and disconnect: refused before anything is sent or changed", async () => {
  const w = world(false);
  const token = { platform: "telegram", botToken: `123:${"a".repeat(30)}`, channelId: "@channel" };
  assertEquals((await call(w, "connect-token", { ...token, workspaceId: WS })).status, 403);
  assertEquals((await call(w, "connect-token", { ...token, accountId: ACC })).status, 403);
  assertEquals((await call(w, "disconnect", { accountId: ACC })).status, 403);
  assertEquals((await call(w, "disconnect", { accountId: UNKNOWN })).status, 403);
  assertEquals([w.network.length, w.accounts[0].access_token_encrypted], [0, "old"]);
  w.allowed = w.mayUse = true;
  assertEquals((await call(w, "disconnect", { accountId: ACC })).status, 200);
  assertEquals(w.accounts[0].access_token_encrypted, "");
});

Deno.test("two-factor workspace: refused before anything is sent or stored, and it tells nothing to people without rights", async () => {
  const token = { platform: "telegram", botToken: `123:${"a".repeat(30)}`, channelId: "@channel" };
  const refused = [403, JSON.stringify({ error: "Two-factor sign in is required in this workspace. Set it up in Settings.", code: "mfa_required" })];
  const w = world();
  w.requireMfa = true;
  // With the workspace id, and with the id of a shared account alone.
  for (const ids of [{ workspaceId: WS }, { accountId: ACC }, { workspaceId: WS, accountId: ACC }]) {
    const res = await call(w, "initiate", { platform: "twitter", ...ids });
    assertEquals([res.status, await res.text()], refused);
  }
  w.accounts[0].platform = "telegram";
  assertEquals((await call(w, "connect-token", { ...token, workspaceId: WS })).status, 403);
  assertEquals((await call(w, "connect-token", { ...token, accountId: ACC })).status, 403);
  w.accounts[0].platform = "bluesky";
  const bluesky = { handle: "ann.bsky.social", appPassword: "abcd-efgh-ijkl-mnop" };
  assertEquals((await call(w, "connect-bluesky", { ...bluesky, workspaceId: WS })).status, 403);
  assertEquals((await call(w, "connect-bluesky", { ...bluesky, accountId: ACC })).status, 403);
  w.accounts[0].platform = "twitter";
  assertEquals([w.states.length, w.network.length, w.limitChecks, w.accounts[0].access_token_encrypted], [0, 0, 0, "old"]);

  // Someone without rights gets the usual answer, for a real id and an unknown one alike.
  const closed = world(false);
  closed.requireMfa = true;
  for (const ids of [{ workspaceId: WS }, { accountId: ACC }, { accountId: UNKNOWN }]) {
    const res = await call(closed, "initiate", { platform: "twitter", ...ids });
    assertEquals([res.status, await res.text()], [403, JSON.stringify({ error: "Not allowed", code: "not_allowed" })]);
  }
  assertEquals(closed.limitChecks, 0);

  // A session that passed the code step goes on; a private connection is not affected.
  assertEquals((await call(w, "initiate", { platform: "twitter", workspaceId: WS }, AAL2)).status, 200);
  assertEquals((await call(w, "initiate", { platform: "twitter" })).status, 200);
});

Deno.test("account limit: a new account over the plan is refused at the start and again before saving; a reconnect never counts", async () => {
  const full = { allowed: 1, used: 1, locked: false };
  const message = "Your plan allows 1 accounts. Remove an account or upgrade the plan to connect more.";
  const w = world();
  w.limit = full;
  const res = await call(w, "initiate", { platform: "twitter", workspaceId: WS });
  assertEquals([res.status, await res.json()], [403, { error: message, code: "account_limit" }]);
  assertEquals([w.states.length, w.network.length], [0, 0]);

  // Reconnect of an account the team has: allowed, and the plan is not asked.
  const { state } = await (await call(w, "initiate", { platform: "twitter", workspaceId: WS, accountId: ACC })).json();
  assertEquals((await call(w, `callback?code=c&state=${state}`)).headers.get("location"), "https://app.test/dashboard/accounts?connected=twitter&shared=1");
  assertEquals([w.limitChecks, w.accounts.length], [1, 1]);

  // The plan filled up between the start and the return from the network: nothing is saved.
  const late = world();
  late.externalId = "e2";
  const started = await (await call(late, "initiate", { platform: "twitter", workspaceId: WS })).json();
  late.limit = full;
  assertEquals((await call(late, `callback?code=c&state=${started.state}`)).headers.get("location"), `https://app.test/dashboard/accounts?error=${encodeURIComponent(message)}`);
  assertEquals([late.accounts.length, late.accounts[0].access_token_encrypted], [1, "old"]);

  // An answer that cannot be read counts as no room.
  const odd = world();
  odd.limit = { id: "new" };
  assertEquals((await call(odd, "initiate", { platform: "twitter" })).status, 403);
  assertEquals(odd.states.length, 0);
});
