import { assert, assertEquals, assertFalse, assertStringIncludes } from "jsr:@std/assert@1";
import { decryptToken } from "../_shared/crypto.ts";

// Runs the real handler against a small stand-in for the database API and for Tumblr.
for (const [k, v] of Object.entries({
  SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_ROLE_KEY: "service", SUPABASE_ANON_KEY: "anon", APP_URL: "https://app.test",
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

const BLOGS = [
  { name: "side", uuid: "t:side", title: "Side", url: "https://side.tumblr.com/" },
  { name: "main", uuid: "t:main", title: "Main blog", url: "https://main.tumblr.com/", primary: true, followers: 12 },
];

function world() {
  return { accounts: [] as Row[], states: [] as Row[], network: [] as { url: string; body: string; auth: string | null }[], blogs: BLOGS as Row[] };
}

async function call(w: ReturnType<typeof world>, path: string, body?: Row): Promise<Response> {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (url.host !== "db.test") {
      w.network.push({ url: req.url, body: req.method === "POST" ? await req.text() : "", auth: req.headers.get("authorization") });
      if (url.pathname.endsWith("/oauth2/token")) {
        return Response.json({ access_token: "SECRET-ACCESS", refresh_token: "SECRET-REFRESH", expires_in: 2520, token_type: "bearer", scope: "basic write offline_access" });
      }
      if (url.pathname.endsWith("/user/info")) return Response.json({ response: { user: { name: "me", blogs: w.blogs } } });
      return Response.json({}, { status: 404 });
    }
    if (url.pathname.startsWith("/auth/")) return Response.json({ id: "bob" });
    const table = url.pathname.replace("/rest/v1/", "");
    if (table === "rpc/check_rate_limit") return Response.json({ allowed: true });
    if (table.startsWith("rpc/can_")) return Response.json(true);
    if (table === "rpc/social_account_limit") return Response.json({ allowed: null, used: 0, locked: false });
    if (table === "workspaces") return Response.json({ require_mfa: false });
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
      ? { method: "POST", headers: { Authorization: "Bearer user" }, body: JSON.stringify(body) }
      : undefined));
  } finally {
    globalThis.fetch = original;
  }
}

const setKeys = (on: boolean) => {
  for (const k of ["TUMBLR_CLIENT_ID", "TUMBLR_CLIENT_SECRET"]) on ? Deno.env.set(k, k === "TUMBLR_CLIENT_ID" ? "tumblr-id" : "tumblr-secret") : Deno.env.delete(k);
};

Deno.test("tumblr initiate: without the app keys it says it is not set up and stores nothing", async () => {
  const w = world();
  setKeys(false);
  const none = await call(w, "initiate", { platform: "tumblr" });
  assertEquals([none.status, (await none.json()).code], [400, "not_set_up"]);
  Deno.env.set("TUMBLR_CLIENT_ID", "tumblr-id"); // the secret is still missing
  const half = await call(w, "initiate", { platform: "tumblr" });
  assertEquals([half.status, (await half.json()).code], [400, "not_set_up"]);
  assertEquals([w.states.length, w.network.length], [0, 0]);
});

Deno.test("tumblr initiate: sends the user to Tumblr with the three scopes and our callback", async () => {
  const w = world();
  setKeys(true);
  const res = await call(w, "initiate", { platform: "tumblr" });
  assertEquals(res.status, 200);
  const { authUrl, state } = await res.json();
  const url = new URL(authUrl);
  assertEquals(url.origin + url.pathname, "https://www.tumblr.com/oauth2/authorize");
  assertEquals(Object.fromEntries(url.searchParams), {
    client_id: "tumblr-id", redirect_uri: "https://db.test/functions/v1/social-oauth/callback",
    response_type: "code", scope: "basic write offline_access", state,
  });
  assertFalse(authUrl.includes("tumblr-secret"));
  assertEquals([w.states.length, w.states[0].platform], [1, "tumblr"]);
});

Deno.test("tumblr callback: the primary blog is saved as the account and both tokens are stored encrypted", async () => {
  const w = world();
  setKeys(true);
  const { state } = await (await call(w, "initiate", { platform: "tumblr" })).json();
  const res = await call(w, `callback?code=the-code&state=${state}`);
  assertEquals(res.headers.get("location"), "https://app.test/dashboard/accounts?connected=tumblr");

  const token = w.network.find((n) => n.url === "https://api.tumblr.com/v2/oauth2/token")!;
  assertEquals(Object.fromEntries(new URLSearchParams(token.body)), {
    client_id: "tumblr-id", client_secret: "tumblr-secret", code: "the-code",
    redirect_uri: "https://db.test/functions/v1/social-oauth/callback", grant_type: "authorization_code",
  });
  assertEquals(w.network.find((n) => n.url.endsWith("/user/info"))?.auth, "Bearer SECRET-ACCESS");

  assertEquals(w.accounts.length, 1);
  const a = w.accounts[0];
  assertEquals([a.platform, a.external_id, a.account_username, a.account_display_name, a.profile_url, a.followers_count],
    ["tumblr", "t:main", "main", "Main blog", "https://main.tumblr.com/", 12]);
  assertEquals(a.extra_data, { blog: "main", blog_uuid: "t:main" });
  assertEquals([a.access_token, a.refresh_token, a.connection_status], ["", "", "connected"]);
  assertFalse(JSON.stringify(w.accounts).includes("SECRET"));
  assert(a.access_token_encrypted.startsWith("v1:") && a.refresh_token_encrypted.startsWith("v1:"));
  assertEquals(await decryptToken(a.access_token_encrypted), "SECRET-ACCESS");
  assertEquals(await decryptToken(a.refresh_token_encrypted), "SECRET-REFRESH");
  assert(Date.parse(a.token_expires_at) > Date.now() + 2000_000);
  assertEquals(w.states.length, 0);
});

Deno.test("tumblr callback: a login without a blog saves nothing", async () => {
  const w = world();
  w.blogs = [];
  setKeys(true);
  const { state } = await (await call(w, "initiate", { platform: "tumblr" })).json();
  const res = await call(w, `callback?code=c&state=${state}`);
  assertStringIncludes(res.headers.get("location") ?? "", "error=no_tumblr_blog_found");
  assertEquals(w.accounts.length, 0);
});
