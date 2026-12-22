import { assert, assertEquals } from "jsr:@std/assert@1";
import { encryptToken } from "../_shared/crypto.ts";
import { count, googleErrorKind, metaErrorKind, metaUsage } from "./metrics.ts";

// Runs the real handler against an in-memory stand-in for the database API and the networks.
Deno.env.set("SUPABASE_URL", "https://db.test");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service");
Deno.env.set("CRON_SECRET", "cron");
Deno.env.set("TOKEN_ENCRYPTION_KEY", "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff");
Deno.env.set("GOOGLE_CLIENT_ID", "gid");
Deno.env.set("GOOGLE_CLIENT_SECRET", "gsecret");
Deno.env.set("SYNC_INSIGHTS", "off"); // the extra reads have their own tests (insights_test.ts)

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
type Handler = (req: Request) => Promise<Response>;

const originalServe = Deno.serve;
let handler!: Handler;
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: Handler) => void (handler = h);
await import("./index.ts");
// deno-lint-ignore no-explicit-any
(Deno as any).serve = originalServe;

const TOKEN = "tok-very-secret";

interface World {
  accounts: Row[];
  /** external ids per account */
  posts: Record<string, string[]>;
  network: (url: URL) => Response | Promise<Response>;
  hits?: number;
  clock?: number;
}

const account = async (id: string, platform: string, over: Row = {}): Promise<Row> => ({
  id,
  user_id: `user-${id}`,
  platform,
  is_active: true,
  connection_status: "connected",
  access_token_encrypted: await encryptToken(TOKEN),
  refresh_token_encrypted: await encryptToken("refresh-secret"),
  token_expires_at: null,
  external_id: "100",
  page_id: platform === "youtube" ? "" : "200",
  extra_data: {},
  ...over,
});

async function run(w: World, secret = "cron") {
  const originals = { fetch: globalThis.fetch, now: Date.now, log: console.log, warn: console.warn, error: console.error };
  const sent: URL[] = [];
  const logs: string[] = [];
  const writes: { table: string; method: string; rows: Row[] }[] = [];
  const waiting = [...w.accounts];

  for (const level of ["log", "warn", "error"] as const) console[level] = (...a: unknown[]) => void logs.push(a.map(String).join(" "));
  Date.now = () => originals.now() + (w.clock ?? 0);
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.host !== "db.test") {
      sent.push(url);
      if (url.host !== "oauth2.googleapis.com") assertEquals(request.headers.get("authorization"), `Bearer ${TOKEN}`);
      assert(!url.href.includes(TOKEN), "the token must not be in the URL");
      return await w.network(url);
    }
    const table = url.pathname.replace("/rest/v1/", "");
    const text = await request.text();
    const body = text ? JSON.parse(text) : {};
    if (table === "rpc/claim_metric_account") {
      const i = waiting.findIndex((a) => body.p_platforms.includes(a.platform));
      return Response.json(i < 0 ? [] : [{ account_id: waiting.splice(i, 1)[0].id, rate_limit_hits: w.hits ?? 0 }]);
    }
    if (table === "rpc/metric_posts_for_account") {
      return Response.json((w.posts[body.p_account_id] ?? []).map((external_id) => ({ post_id: `p-${external_id}`, external_id })));
    }
    if (request.method === "GET") {
      const id = url.searchParams.get("id")?.slice(3);
      return Response.json(w.accounts.filter((a) => a.id === id)[0] ?? null);
    }
    const key = url.searchParams.get("account_id")?.slice(3) ?? url.searchParams.get("id")?.slice(3);
    writes.push({ table, method: request.method, rows: (Array.isArray(body) ? body : [body]).map((r) => (key ? { key, ...r } : r)) });
    return new Response(null, { status: 204 });
  }) as typeof fetch;

  try {
    const res = await handler(new Request("https://fn.test/", { method: "POST", headers: { "x-cron-secret": secret } }));
    const rows = (table: string) => writes.filter((x) => x.table === table).flatMap((x) => x.rows);
    const leaked = JSON.stringify([logs, writes]);
    assert(!leaked.includes(TOKEN) && !leaked.includes("refresh-secret"), "a token was logged or stored");
    return { status: res.status, body: await res.json(), sent, rows, post: (id: string) => rows("post_metrics").find((r) => r.post_id === `p-${id}`) };
  } finally {
    globalThis.fetch = originals.fetch;
    Date.now = originals.now;
    Object.assign(console, { log: originals.log, warn: originals.warn, error: originals.error });
  }
}

const metaError = (code: number, status = 400, extra: Row = {}) => Response.json({ error: { code, message: "private detail", ...extra } }, { status });
const fieldsOf = (u: URL) => u.searchParams.get("fields") ?? "";
const counts = (r?: Row) => r && [r.likes, r.comments, r.shares, r.views];
const total = (n: number) => ({ data: [], summary: { total_count: n } });

Deno.test("a wrong or missing secret is refused and nothing is read", async () => {
  const w = { accounts: [await account("a", "facebook")], posts: {}, network: () => Response.json({}) };
  for (const secret of ["", "nope"]) {
    const r = await run(w, secret);
    assertEquals([r.status, r.sent.length], [401, 0]);
  }
});

Deno.test("count: only whole numbers are accepted", () => {
  assertEquals([0, "0", 12, "34"].map(count), [0, 0, 12, 34]);
  assertEquals([undefined, null, "", "x", -1, 1.5, true, {}].map(count), Array(8).fill(null));
});

Deno.test("error codes and usage headers are understood", () => {
  const meta = (code: number, sub?: number) => metaErrorKind(400, { error: { code, error_subcode: sub } });
  assertEquals([4, 17, 32, 613, 80001, 80002, 190, 10, 200, 100, 2].map((c) => meta(c)), [
    "app_limit", "account_limit", "account_limit", "account_limit", "account_limit", "account_limit",
    "auth", "permission", "permission", "field", "temporary",
  ]);
  assertEquals(meta(100, 33), "missing");
  const google = (status: number, reason: string) => googleErrorKind(status, { error: { errors: [{ reason }] } });
  assertEquals([google(403, "quotaExceeded"), google(403, "rateLimitExceeded"), google(403, "forbidden"), google(503, "")],
    ["app_limit", "account_limit", "permission", "temporary"]);
  assertEquals(metaUsage(new Headers({ "x-app-usage": '{"call_count":28}' })), null);
  assertEquals(metaUsage(new Headers({ "x-app-usage": "broken" })), null);
  assertEquals(metaUsage(new Headers({ "x-app-usage": '{"total_time":95}' }))?.kind, "app_limit");
  const busy = metaUsage(new Headers({ "x-business-use-case-usage": '{"1":[{"call_count":97,"estimated_time_to_regain_access":90}]}' }));
  assertEquals([busy?.kind, busy?.waitMinutes], ["account_limit", 90]);
});

Deno.test("facebook: counts are stored, a missing share count and views stay null", async () => {
  const r = await run({
    accounts: [await account("a", "facebook")],
    posts: { a: ["200_1", "200_2", "300"] },
    network: (u) => {
      if (u.pathname.endsWith("/200")) return Response.json({ followers_count: 42 });
      if (u.pathname.endsWith("/300")) {
        assert(!fieldsOf(u).includes("shares") && !fieldsOf(u).includes("views"));
        return Response.json({ id: "300", likes: total(3), comments: total(1) });
      }
      const body = { id: "x", reactions: total(7), comments: total(0) };
      return Response.json(u.pathname.endsWith("200_1") ? { ...body, shares: { count: 2 } } : body);
    },
  });
  assertEquals(counts(r.post("200_1")), [7, 0, 2, null]);
  assertEquals(counts(r.post("200_2")), [7, 0, null, null]);
  assertEquals(counts(r.post("300")), [3, 1, null, null]);
  assertEquals(r.post("200_1")?.user_id, "user-a");
  assertEquals(r.rows("post_metrics_daily").length, 3);
  assertEquals(r.rows("account_metrics")[0].followers, 42);
  assertEquals(r.rows("account_metrics_daily")[0].followers, 42);
  assertEquals(r.body, { success: true, accounts: 1, accountsWithProblems: 0, posts: 3 });
});

Deno.test("facebook: a field refused by permissions is null, the rest is read and it is not asked again", async () => {
  const r = await run({
    accounts: [await account("a", "facebook")],
    posts: { a: ["200_1", "200_2"] },
    network: (u) => {
      if (u.pathname.endsWith("/200")) return metaError(10);
      if (fieldsOf(u).includes("comments")) return metaError(10);
      return Response.json({ reactions: total(5), shares: { count: 1 } });
    },
  });
  assertEquals(counts(r.post("200_1")), [5, null, 1, null]);
  assertEquals(counts(r.post("200_2")), [5, null, 1, null]);
  assertEquals(r.sent.length, 1 + 4 + 1);
  // The follower count was refused: unknown, and no snapshot is made up.
  assertEquals("followers" in r.rows("account_metrics")[0], false);
  assertEquals(r.rows("account_metrics")[0].sync_error, "permission");
  assertEquals(r.rows("account_metrics_daily"), []);
  assertEquals(r.rows("social_accounts"), []);
});

Deno.test("instagram: views are read for videos only, hidden counts are null", async () => {
  const r = await run({
    accounts: [await account("a", "instagram")],
    posts: { a: ["1", "2"] },
    network: (u) => {
      if (u.pathname.endsWith("/100")) return Response.json({ followers_count: 0 });
      if (fieldsOf(u) === "total_views_count") return Response.json({ total_views_count: 900 });
      return Response.json(u.pathname.endsWith("/1")
        ? { media_type: "VIDEO", like_count: 4, comments_count: 2, shares_count: 0 }
        : { media_type: "IMAGE", comments_count: 1 });
    },
  });
  assertEquals(counts(r.post("1")), [4, 2, 0, 900]);
  assertEquals(counts(r.post("2")), [null, 1, null, null]);
  assertEquals(r.sent.length, 4);
  assertEquals(r.rows("account_metrics")[0].followers, 0);
});

Deno.test("instagram: refused views do not lose the other counts", async () => {
  const r = await run({
    accounts: [await account("a", "instagram")],
    posts: { a: ["1"] },
    network: (u) => fieldsOf(u) === "total_views_count" ? metaError(10) : Response.json({ media_type: "VIDEO", like_count: 4, comments_count: 2 }),
  });
  assertEquals(counts(r.post("1")), [4, 2, null, null]);
});

Deno.test("youtube: one request for all videos, no share count, removed videos keep their old counts", async () => {
  const r = await run({
    accounts: [await account("a", "youtube")],
    posts: { a: ["video-aaaa1", "video-aaaa2", "video-gone1", "../bad?x=1"] },
    network: (u) => {
      if (u.pathname.endsWith("/channels")) return Response.json({ items: [{ statistics: { subscriberCount: "1230" } }] });
      assertEquals(u.searchParams.get("id"), "video-aaaa1,video-aaaa2,video-gone1");
      return Response.json({
        items: [
          { id: "video-aaaa1", statistics: { viewCount: "10", likeCount: "2", commentCount: "0" } },
          { id: "video-aaaa2", statistics: { viewCount: "5" } },
        ],
      });
    },
  });
  assertEquals(counts(r.post("video-aaaa1")), [2, 0, null, 10]);
  assertEquals(counts(r.post("video-aaaa2")), [null, null, null, 5]);
  for (const id of ["video-gone1", "../bad?x=1"]) {
    assertEquals(r.post(id)?.sync_error, "missing");
    assertEquals(["likes", "synced_at"].some((k) => k in r.post(id)!), false);
  }
  assertEquals(r.sent.length, 2);
});

Deno.test("one bad account does not stop the others", async () => {
  const r = await run({
    accounts: [
      await account("bad", "facebook", { access_token_encrypted: "v1:broken" }),
      await account("revoked", "facebook", { page_id: "666" }),
      await account("down", "facebook", { page_id: "777" }),
      await account("good", "facebook"),
    ],
    posts: { revoked: ["666_1"], down: ["777_1"], good: ["200_1"] },
    network: (u) => {
      if (u.pathname.includes("/666")) return metaError(190, 401);
      if (u.pathname.includes("/777")) return Promise.reject(new TypeError("reset"));
      return Response.json({ followers_count: 1, reactions: total(1), comments: total(1) });
    },
  });
  assertEquals(r.body, { success: true, accounts: 4, accountsWithProblems: 3, posts: 1 });
  assertEquals(counts(r.post("200_1")), [1, 1, null, null]);
  const result = Object.fromEntries(r.rows("account_metrics").map((x) => [x.key, x]));
  assertEquals([result.bad.sync_error, result.revoked.sync_error, result.down.sync_error, result.good.sync_error], ["failed", "auth", "temporary", null]);
  assert(result.revoked.next_sync_at);
  // A reading problem never disconnects an account.
  assert(!r.rows("social_accounts").some((x) => "connection_status" in x));
});

Deno.test("a failed token refresh does not disconnect the account", async () => {
  const r = await run({
    accounts: [await account("a", "youtube", { token_expires_at: "2020-01-01T00:00:00Z" })],
    posts: {},
    network: () => new Response("busy", { status: 503 }),
  });
  assertEquals(r.sent.length, 1);
  assertEquals(r.rows("social_accounts"), []);
  assertEquals(r.rows("account_metrics")[0].sync_error, "auth");
});

Deno.test("an account limit stops that account, saves what was read and backs off longer each time", async () => {
  const limited = (hits: number) => async () =>
    await run({
      accounts: [await account("a", "facebook"), await account("b", "facebook", { page_id: "201" })],
      posts: { a: ["200_1", "200_2", "200_3"], b: ["201_1"] },
      hits,
      network: (u) => u.pathname.endsWith("200_2") ? metaError(80001) : Response.json({ followers_count: 1, reactions: total(1), comments: total(1) }),
    });
  const hours = (r: Awaited<ReturnType<typeof run>>) =>
    Math.round((Date.parse(r.rows("account_metrics").find((x) => x.key === "a")!.next_sync_at) - Date.now()) / 3_600_000);

  const first = await limited(0)();
  assert(first.post("200_1") && first.post("201_1"));
  assertEquals([first.post("200_2"), first.post("200_3")], [undefined, undefined]);
  assertEquals(first.rows("account_metrics").find((x) => x.key === "a")!.rate_limit_hits, 1);
  assertEquals([hours(first), hours(await limited(2)()), hours(await limited(9)())], [1, 4, 24]);
});

Deno.test("an app limit stops Facebook and Instagram but not YouTube", async () => {
  const r = await run({
    accounts: [
      await account("a", "facebook"),
      ...(await Promise.all(["y1", "y2", "y3"].map((id) => account(id, "youtube")))),
      await account("i1", "instagram"),
      await account("i2", "instagram"),
    ],
    posts: {},
    network: async (u) => {
      if (u.host === "graph.facebook.com") return metaError(4, 403);
      // Accounts are read side by side. YouTube answers later, so the limit is known before the next claim.
      await new Promise((done) => setTimeout(done, 50));
      return Response.json({ items: [{ statistics: { subscriberCount: "1" } }] });
    },
  });
  assertEquals(r.sent.filter((u) => u.host === "graph.facebook.com").length, 1);
  assertEquals(r.rows("account_metrics").filter((x) => x.followers === 1).length, 3);
});

Deno.test("calls stop before the limit when the usage header says it is close", async () => {
  const r = await run({
    accounts: [await account("a", "facebook")],
    posts: { a: ["200_1", "200_2"] },
    network: (u) =>
      Response.json({ followers_count: 1, reactions: total(1), comments: total(1) }, {
        headers: u.pathname.endsWith("200_1") ? { "x-business-use-case-usage": '{"200":[{"call_count":95,"estimated_time_to_regain_access":0}]}' } : {},
      }),
  });
  assert(r.post("200_1"));
  assertEquals([r.post("200_2"), r.sent.length], [undefined, 2]);
  assert(r.rows("account_metrics")[0].next_sync_at);
});

Deno.test("the time limit ends the run: no new requests or accounts, unread posts are not marked", async () => {
  const w: World = {
    accounts: await Promise.all(Array.from({ length: 8 }, (_, i) => account(`a${i}`, "facebook"))),
    posts: Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`a${i}`, [`200_${i}1`, `200_${i}2`]])),
    clock: 0,
    network: () => {
      w.clock! += 40_000;
      return Response.json({ followers_count: 1, reactions: total(1), comments: total(1) });
    },
  };
  const r = await run(w);
  assert(r.sent.length <= 5, `sent ${r.sent.length}`);
  assertEquals(r.body.accounts, 3);
  assert(r.rows("post_metrics").every((x) => x.sync_error === null));
});
