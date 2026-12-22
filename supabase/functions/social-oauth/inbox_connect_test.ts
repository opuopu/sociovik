import { assertEquals } from "jsr:@std/assert@1";

// Connecting a Facebook Page with and without the inbox switch, through the real handler.
for (const [k, v] of Object.entries({
  SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_ROLE_KEY: "service", SUPABASE_ANON_KEY: "anon", APP_URL: "https://app.test",
  FACEBOOK_APP_ID: "42", FACEBOOK_APP_SECRET: "secret", TOKEN_ENCRYPTION_KEY: "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
})) Deno.env.set(k, v);

const originalServe = Deno.serve;
let handler!: (req: Request) => Promise<Response>;
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: typeof handler) => void (handler = h);
await import("./index.ts");
// deno-lint-ignore no-explicit-any
(Deno as any).serve = originalServe;

/** `inboxAnswer` replaces the answers to the two requests of the inbox setup. */
async function connect(inboxAnswer?: () => Response) {
  const original = globalThis.fetch;
  // deno-lint-ignore no-explicit-any
  const setups: any[] = [];
  const meta: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/v[\d.]+\//, "");
    if (url.host === "graph.facebook.com") {
      meta.push(`${req.method} ${path}`);
      if (path === "oauth/access_token") return Response.json({ access_token: "user-token" });
      if (path === "me/accounts") return Response.json({ data: [{ id: "200", name: "My Page", access_token: "page-token" }] });
      if (inboxAnswer) return inboxAnswer();
      if (path === "me/permissions") return Response.json({ data: ["pages_messaging", "pages_manage_metadata", "pages_manage_engagement"].map((permission) => ({ permission, status: "granted" })) });
      return Response.json(req.method === "POST" ? { success: true } : { data: [] });
    }
    const table = url.pathname.replace("/rest/v1/", "");
    if (table === "rpc/save_inbox_setup") {
      setups.push(await req.json());
      return new Response(null, { status: 204 });
    }
    if (table === "rpc/social_account_limit") return Response.json({ allowed: null, used: 0, locked: false });
    if (table === "platform_oauth_state") return Response.json(req.method === "GET" ? { platform: "facebook", user_id: "ann", brand_id: null, metadata: null } : []);
    if (req.method === "POST") return Response.json({ id: "acc" }, { status: 201 });
    return Response.json([]);
  }) as typeof fetch;
  try {
    const res = await handler(new Request("https://fn.test/social-oauth/callback?code=c&state=s"));
    return { location: res.headers.get("location"), meta, setups };
  } finally {
    globalThis.fetch = original;
  }
}

const CONNECTED = "https://app.test/dashboard/accounts?connected=facebook";

Deno.test("connect: without the switch the inbox is not touched", async () => {
  Deno.env.delete("META_INBOX_ENABLED");
  const r = await connect();
  assertEquals([r.location, r.setups.length, r.meta.includes("GET me/permissions")], [CONNECTED, 0, false]);
});

Deno.test("connect: with the switch the page is subscribed, and a failure does not stop the connection", async () => {
  Deno.env.set("META_INBOX_ENABLED", "true");
  try {
    const r = await connect();
    assertEquals([r.location, r.meta.at(-1), r.setups], [CONNECTED, "POST 200/subscribed_apps", [{ p_account_id: "acc", p_enabled: true, p_missing: [], p_window_hours: 24, p_error: null }]]);
    const broken = await connect(() => Response.json({ error: { code: 200 } }, { status: 403 }));
    assertEquals([broken.location, broken.setups[0].p_enabled], [CONNECTED, false]);
  } finally {
    Deno.env.delete("META_INBOX_ENABLED");
  }
});
