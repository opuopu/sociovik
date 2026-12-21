import { assertEquals } from "jsr:@std/assert@1";

// Runs the real handler against a small stand-in for the database API.
for (const [k, v] of Object.entries({
  SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_ROLE_KEY: "service", FACEBOOK_APP_SECRET: "s3cret", META_WEBHOOK_VERIFY_TOKEN: "verify-me",
})) Deno.env.set(k, v);

const originalServe = Deno.serve;
let handler!: (req: Request) => Promise<Response>;
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: typeof handler) => void (handler = h);
await import("./index.ts");
// deno-lint-ignore no-explicit-any
(Deno as any).serve = originalServe;

const URL_ = "https://fn.test/meta-webhook";

async function sign(body: string, secret = "s3cret"): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
  return `sha256=${Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

async function post(body: string, signature: string | null, dbStatus = 200) {
  const originals = { fetch: globalThis.fetch, error: console.error };
  // deno-lint-ignore no-explicit-any
  const stored: any[] = [];
  console.error = () => {};
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const req = new Request(input, init);
    assertEquals(new URL(req.url).pathname, "/rest/v1/rpc/store_inbox_events");
    stored.push(...(await req.json()).p_events);
    return Response.json(dbStatus === 200 ? 1 : { message: "down" }, { status: dbStatus });
  }) as typeof fetch;
  try {
    const res = await handler(new Request(URL_, { method: "POST", body, headers: signature ? { "x-hub-signature-256": signature } : {} }));
    await res.body?.cancel();
    return { status: res.status, stored };
  } finally {
    globalThis.fetch = originals.fetch;
    console.error = originals.error;
  }
}

const EVENT = JSON.stringify({ object: "page", entry: [{ id: "200", time: 1, messaging: [{ sender: { id: "5" }, recipient: { id: "200" }, timestamp: 1, message: { mid: "m1", text: "\u00e4 \u{1F600}" } }] }] });

Deno.test("verification: the challenge comes back only for the right token", async () => {
  const get = async (q: string) => {
    const res = await handler(new Request(`${URL_}?${q}`));
    return [res.status, await res.text()];
  };
  assertEquals(await get("hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=1158201444"), [200, "1158201444"]);
  assertEquals((await get("hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1"))[0], 403);
  assertEquals((await get("hub.verify_token=verify-me&hub.challenge=1"))[0], 403);
  assertEquals((await get("hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=%3Cscript%3E"))[0], 403);
  Deno.env.delete("META_WEBHOOK_VERIFY_TOKEN");
  assertEquals((await get("hub.mode=subscribe&hub.verify_token=&hub.challenge=1"))[0], 403);
  Deno.env.set("META_WEBHOOK_VERIFY_TOKEN", "verify-me");
});

Deno.test("events: a signed call is stored, anything else is refused before it is read", async () => {
  const good = await post(EVENT, await sign(EVENT));
  assertEquals([good.status, good.stored.length, good.stored[0].platform, good.stored[0].external_id, good.stored[0].payload.value.message.mid], [200, 1, "facebook", "200", "m1"]);
  for (const signature of [null, "sha256=00", await sign(EVENT, "other"), await sign(`${EVENT} `)]) {
    const r = await post(EVENT, signature);
    assertEquals([r.status, r.stored.length], [401, 0]);
  }
  assertEquals((await post("not json", "sha256=00")).status, 401);
  assertEquals((await post("not json", await sign("not json"))).status, 400);
});

Deno.test("events: unwanted ones are answered with 200, a database failure asks for a repeat", async () => {
  const other = JSON.stringify({ object: "page", entry: [{ id: "200", time: 1, changes: [{ field: "feed", value: { item: "reaction" } }] }] });
  assertEquals(await post(other, await sign(other)), { status: 200, stored: [] });
  assertEquals((await post(EVENT, await sign(EVENT), 500)).status, 500);
  const large = "x".repeat(5_000_001);
  assertEquals((await post(large, await sign(large))).status, 413);
});

Deno.test("without the app secret nothing is accepted", async () => {
  Deno.env.delete("FACEBOOK_APP_SECRET");
  const r = await post(EVENT, await sign(EVENT));
  assertEquals([r.status, r.stored.length], [500, 0]);
  Deno.env.set("FACEBOOK_APP_SECRET", "s3cret");
});
