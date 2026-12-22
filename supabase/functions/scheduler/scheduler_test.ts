import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { encryptToken } from "../_shared/crypto.ts";

// Runs the real handlers against a small in-memory stand-in for the database API.
Deno.env.set("SUPABASE_URL", "https://db.test");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service");
Deno.env.set("SUPABASE_ANON_KEY", "anon");
Deno.env.set("CRON_SECRET", "cron");
Deno.env.set("TOKEN_ENCRYPTION_KEY", "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff");

type Handler = (req: Request) => Promise<Response>;
// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

async function loadHandler(path: string): Promise<Handler> {
  const original = Deno.serve;
  let handler: Handler | undefined;
  // deno-lint-ignore no-explicit-any
  (Deno as any).serve = (h: Handler) => void (handler = h);
  try {
    await import(path);
  } finally {
    // deno-lint-ignore no-explicit-any
    (Deno as any).serve = original;
  }
  return handler!;
}
const scheduler = await loadHandler("./index.ts");
const publishNow = await loadHandler("../social-publish/index.ts");

const POST_ID = "11111111-1111-4111-8111-111111111111";

interface World {
  queue: Row[];
  posts: Row[];
  notifications: Row[];
  /** Requests that reached the social network. */
  sent: string[];
  finishes: Row[];
  failOn: (method: string, path: string) => boolean;
  network: () => Response | Promise<Response>;
  clock: number;
  /** Answer of post_publish_refusal. */
  refusal: string | null;
}

async function world(count = 1, over: Partial<World> = {}): Promise<{ w: World; account: Row }> {
  const account = {
    id: "acc",
    user_id: "owner",
    platform: "twitter",
    is_active: true,
    connection_status: "connected",
    access_token_encrypted: await encryptToken("tok"),
    token_expires_at: null,
    external_id: "e",
    extra_data: {},
  };
  const id = (i: number) => i === 0 ? POST_ID : `post-${i}`;
  const w: World = {
    queue: Array.from({ length: count }, (_, i) => ({ id: `q${i}`, post_id: id(i), status: "pending", attempts: 0, final_call_at: null })),
    posts: Array.from({ length: count }, (_, i) => ({
      id: id(i),
      user_id: "owner",
      workspace_id: "ws",
      social_account_id: "acc",
      platform: "twitter",
      content: "Hi",
      media_urls: [],
      status: "scheduled",
      metadata: {},
    })),
    notifications: [],
    sent: [],
    finishes: [],
    failOn: () => false,
    network: () => Response.json({ data: { id: "tw1" } }, { status: 201 }),
    clock: 0,
    refusal: null,
    ...over,
  };
  return { w, account };
}

async function run({ w, account }: { w: World; account: Row }, handler: Handler, req: Request): Promise<Row> {
  const originalFetch = globalThis.fetch;
  const originalNow = Date.now;
  const tables: Record<string, Row[]> = {
    publishing_queue: w.queue,
    publishing_posts: w.posts,
    social_accounts: [account],
    notifications: w.notifications,
    scheduler_jobs: [],
    // ADR-029: the publish-now path reads the workspace 2FA switch; off here, as for every live workspace today.
    workspaces: [...new Set(w.posts.map((p) => p.workspace_id))].map((id) => ({ id, require_mfa: false })),
  };

  const rpc = (name: string, args: Row): unknown => {
    if (name === "claim_publishing_jobs") {
      assertEquals(args.p_limit, 1);
      const q = w.queue.find((r) => r.status === "pending" || r.stale);
      if (!q) return [];
      Object.assign(q, { status: "processing", stale: false, attempts: q.attempts + 1 });
      w.posts.find((p) => p.id === q.post_id)!.status = "publishing";
      return [{ job_id: q.id, job_post_id: q.post_id, job_attempts: q.attempts, job_max_attempts: 3 }];
    }
    if (name === "finish_publishing_job") {
      w.finishes.push(args);
      const q = w.queue.find((r) => r.id === args.p_queue_id && r.status === "processing");
      if (!q) return null;
      const status = args.p_ok ? "published" : args.p_retry_at ? "scheduled" : "failed";
      q.status = args.p_ok ? "done" : args.p_retry_at ? "waiting" : "failed";
      Object.assign(w.posts.find((p) => p.id === q.post_id)!, { status, error_message: args.p_error });
      return status;
    }
    if (name === "begin_publish_now") return true;
    if (name === "post_publish_refusal") return w.refusal;
    if (name === "check_rate_limit") return { allowed: true };
    throw new Error(`unknown rpc ${name}`);
  };

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.host !== "db.test") {
      w.sent.push(request.url);
      return await w.network();
    }
    if (url.pathname.startsWith("/auth/")) return Response.json({ id: "owner" });
    const path = url.pathname.replace("/rest/v1/", "");
    if (w.failOn(request.method, path)) return Response.json({ message: "db down" }, { status: 400 });
    const text = await request.text();
    const body = text ? JSON.parse(text) : {};
    if (path.startsWith("rpc/")) return Response.json(rpc(path.slice(4), body));

    const rows = tables[path];
    if (request.method === "POST") {
      rows.push({ id: "new", ...body });
      return Response.json(request.headers.get("accept")?.includes("object") ? { id: "new" } : [{ id: "new" }], { status: 201 });
    }
    const filters = [...url.searchParams].filter(([, v]) => v.startsWith("eq."));
    const found = rows.filter((r) => filters.every(([k, v]) => String(r[k]) === v.slice(3)));
    if (request.method === "PATCH") found.forEach((r) => Object.assign(r, body));
    return Response.json(request.headers.get("accept")?.includes("object") ? found[0] ?? null : found);
  }) as typeof fetch;
  Date.now = () => originalNow() + w.clock;
  try {
    return await (await handler(req)).json();
  } finally {
    globalThis.fetch = originalFetch;
    Date.now = originalNow;
  }
}

const tick = (x: { w: World; account: Row }) =>
  run(x, scheduler, new Request("https://fn.test/", { method: "POST", headers: { "x-cron-secret": "cron" } }));
const now = (x: { w: World; account: Row }) =>
  run(x, publishNow, new Request("https://fn.test/", {
    method: "POST",
    headers: { Authorization: "Bearer jwt" },
    body: JSON.stringify({ postId: POST_ID }),
  }));

Deno.test("scheduler: posts are published once each and successes are not notified", async () => {
  const x = await world(3);
  const r = await tick(x);
  assertEquals([r.postsProcessed, r.postsPublished], [3, 3]);
  assertEquals(x.w.sent.length, 3);
  assert(x.w.queue.every((q) => q.status === "done" && q.final_call_at));
  assertEquals(x.w.notifications, []);
});

Deno.test("scheduler: a run takes a small batch and stops claiming when time is short", async () => {
  const many = await world(15);
  assertEquals((await tick(many)).postsProcessed, 10);

  const slow = await world(6);
  slow.w.network = () => {
    slow.w.clock += 25_000;
    return Response.json({ data: { id: "t" } }, { status: 201 });
  };
  const r = await tick(slow);
  assert(r.postsProcessed <= 2, `processed ${r.postsProcessed}`);
  assert(slow.w.queue.filter((q) => q.status === "pending").length >= 4);
  assert(!slow.w.queue.some((q) => q.status === "processing"));
});

Deno.test("scheduler: a run stopped after the final request is never sent again", async () => {
  const x = await world();
  x.w.failOn = (_m, path) => path === "rpc/finish_publishing_job"; // the result is lost, as after a kill
  await tick(x);
  assertEquals([x.w.sent.length, x.w.queue[0].status], [1, "processing"]);

  x.w.failOn = () => false;
  x.w.queue[0].stale = true;
  await tick(x);
  assertEquals(x.w.sent.length, 1);
  assertEquals(x.w.posts[0].status, "failed");
  assertStringIncludes(x.w.posts[0].error_message, "may already be live");
  assertEquals(x.w.notifications.length, 1);
  assertEquals(x.w.notifications[0].title, "Check your X post");
});

Deno.test("scheduler: a run stopped before the final request is tried again", async () => {
  const x = await world();
  Object.assign(x.w.queue[0], { status: "processing", stale: true, attempts: 1 });
  await tick(x);
  assertEquals([x.w.sent.length, x.w.posts[0].status], [1, "published"]);
});

Deno.test("scheduler: an unknown outcome is final, a clear refusal is retried with the mark cleared", async () => {
  for (const network of [() => Promise.reject(new TypeError("reset")), () => Response.json({}, { status: 502 })]) {
    const x = await world(1, { network });
    await tick(x);
    assertEquals(x.w.posts[0].status, "failed");
    assertStringIncludes(x.w.posts[0].error_message, "may already be live");
  }
  const x = await world(1, { network: () => Response.json({ detail: "slow down" }, { status: 429 }) });
  await tick(x);
  assertEquals([x.w.posts[0].status, x.w.queue[0].final_call_at], ["scheduled", null]);
  assertEquals(x.w.notifications, []);
});

Deno.test("scheduler: nothing is sent when the mark cannot be saved or read", async () => {
  const save = await world();
  save.w.failOn = (m, path) => m === "PATCH" && path === "publishing_queue";
  await tick(save);
  assertEquals([save.w.sent.length, save.w.posts[0].status], [0, "scheduled"]);

  const read = await world();
  read.w.failOn = (m, path) => m === "GET" && path === "publishing_queue"; // column missing
  assertEquals((await tick(read)).success, false);
  assertEquals([read.w.sent.length, read.w.queue[0].attempts], [0, 0]);
});

Deno.test("scheduler: a final failure notifies the owner once, with platform and reason", async () => {
  const x = await world(1, { network: () => Response.json({ detail: "Duplicate content" }, { status: 400 }) });
  await tick(x);
  assertEquals(x.w.notifications.length, 1);
  const n = x.w.notifications[0];
  assertEquals([n.user_id, n.workspace_id, n.type], ["owner", "ws", "publish_failed"]);
  assertStringIncludes(n.message, "X: ");
  assertStringIncludes(n.message, "Duplicate content");
  assertEquals(n.metadata, { post_id: POST_ID, platform: "twitter" });
});

Deno.test("scheduler: a failed notification does not change the result", async () => {
  const x = await world(1, { network: () => Response.json({ detail: "no" }, { status: 400 }) });
  x.w.failOn = (_m, path) => path === "notifications";
  const r = await tick(x);
  assertEquals([r.success, r.postsFailed, x.w.posts[0].status, x.w.finishes.length], [true, 1, "failed", 1]);
});

Deno.test("publish now: works as before, and an interrupted final request is not sent again", async () => {
  const ok = await world();
  ok.w.posts[0].status = "publishing";
  assertEquals((await now(ok)).status, "published");
  assertEquals([ok.w.sent.length, ok.w.posts[0].metadata], [1, {}]);

  const dead = await world();
  Object.assign(dead.w.posts[0], { status: "publishing", metadata: { keep: 1, publish_now_final_at: "2026-12-15T00:00:00Z" } });
  const r = await now(dead);
  assertStringIncludes(r.error, "may already be live");
  assertEquals([dead.w.sent.length, dead.w.posts[0].status, dead.w.posts[0].metadata], [0, "failed", { keep: 1 }]);
});

Deno.test("scheduler and publish now: a post that may not be published is never sent", async () => {
  const refusal = "This post needs approval first";
  const planned = await world(1, { refusal });
  await tick(planned);
  assertEquals([planned.w.sent.length, planned.w.posts[0].status, planned.w.posts[0].error_message], [0, "failed", refusal]);

  const direct = await world(1, { refusal });
  const r = await now(direct);
  assertEquals([r.success, r.error, r.retryable, direct.w.sent.length], [false, refusal, false, 0]);

  const claim = await world(1, { refusal, failOn: (_m, path) => path === "rpc/begin_publish_now" });
  assertEquals([await now(claim), claim.w.sent.length], [{ error: refusal }, 0]);
});
