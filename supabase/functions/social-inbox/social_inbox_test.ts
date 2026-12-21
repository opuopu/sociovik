import { assert, assertEquals } from "jsr:@std/assert@1";
import { encryptToken } from "../_shared/crypto.ts";

// Runs the real handler against stand-ins for the database functions and Meta.
for (const [k, v] of Object.entries({
  SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_ROLE_KEY: "service", SUPABASE_ANON_KEY: "anon", CRON_SECRET: "cron",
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

const MSG = "00000000-0000-4000-8000-0000000000a1";
const ACC = "00000000-0000-4000-8000-0000000000d1";
const TOKEN = "tok-very-secret";
const CLAIM = {
  status: "claimed", message_id: MSG, attempt: 2, account_id: ACC, platform: "facebook", kind: "message", content: "Hello", target_id: null, thread_id: "5", post_id: null, human_agent: false,
};

interface World {
  /** Answers of the database functions. A list is used up one by one; a thrown text becomes a database error. */
  db: Record<string, unknown>;
  meta?: (url: URL, body: Row | null) => Response | Promise<Response>;
  user?: string | null;
  status?: string;
}

async function call(w: World, body: Row | string, headers: Record<string, string> = { Authorization: "Bearer user" }) {
  const originals = { fetch: globalThis.fetch, log: console.log, error: console.error };
  const rpc: [string, Row][] = [];
  const meta: string[] = [];
  const logs: string[] = [];
  console.log = console.error = (...a: unknown[]) => void logs.push(a.map(String).join(" "));
  const account = {
    id: ACC, platform: "facebook", external_id: "200", page_id: "200", account_username: "My Page", connection_status: w.status ?? "connected",
    access_token_encrypted: await encryptToken("user-token"), extra_data: {}, extra_data_encrypted: await encryptToken(JSON.stringify({ page_access_token: TOKEN })), token_expires_at: null,
  };
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (url.host === "graph.facebook.com") {
      meta.push(`${req.method} ${url.pathname.replace(/^\/v[\d.]+/, "")}`);
      assertEquals(req.headers.get("authorization"), `Bearer ${TOKEN}`);
      return await (w.meta ?? (() => Response.json({ message_id: "m9" })))(url, req.method === "POST" ? await req.json() : null);
    }
    if (url.pathname.startsWith("/auth/")) return w.user === null ? Response.json({ message: "bad jwt" }, { status: 401 }) : Response.json({ id: w.user ?? "ann" });
    const name = url.pathname.replace("/rest/v1/", "").replace("rpc/", "");
    if (name === "social_accounts") {
      assertEquals(req.method, "GET", "the account itself is never changed");
      return Response.json(account);
    }
    rpc.push([name, await req.json()]);
    const answer = w.db[name];
    const value = Array.isArray(answer) ? answer.shift() ?? null : answer ?? null;
    return value instanceof Error ? Response.json({ message: value.message }, { status: 400 }) : Response.json(value);
  }) as typeof fetch;
  try {
    const res = await handler(new Request("https://fn.test/social-inbox", { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) }));
    const text = await res.text();
    assert(!JSON.stringify([logs, rpc, text]).includes(TOKEN), "the token was logged, stored or returned");
    return { status: res.status, body: JSON.parse(text), rpc, meta, of: (fn: string) => rpc.filter(([n]) => n === fn).map(([, a]) => a) };
  } finally {
    globalThis.fetch = originals.fetch;
    Object.assign(console, { log: originals.log, error: originals.error });
  }
}

const SEND = { action: "send", message_id: MSG };
const CRON = { "x-cron-secret": "cron" };

Deno.test("send: the reply is claimed for this user, sent once and stored as sent", async () => {
  const r = await call({ db: { claim_inbox_reply: CLAIM, finish_inbox_reply: "sent" } }, SEND);
  assertEquals([r.status, r.body], [200, { status: "sent", error: null }]);
  assertEquals(r.of("claim_inbox_reply"), [{ p_message_id: MSG, p_user_id: "ann" }]);
  assertEquals(r.meta, ["POST /200/messages"]);
  assertEquals(r.of("finish_inbox_reply"), [{ p_message_id: MSG, p_attempt: 2, p_status: "sent", p_external_id: "m9", p_error: null }]);
});

Deno.test("send: without a claim nothing goes to Meta", async () => {
  for (const [claim, status, body] of [
    [{ status: "sent", error: null }, 200, { status: "sent", error: null }],
    [{ status: "queued" }, 200, { status: "queued", error: null }],
    [{ status: "failed", error: "The time is over" }, 200, { status: "failed", error: "The time is over" }],
    [new Error("Not allowed"), 403, { error: "Not allowed" }],
    [new Error("deadlock"), 500, { error: "Something went wrong. Try again." }],
  ] as const) {
    const r = await call({ db: { claim_inbox_reply: claim } }, SEND);
    assertEquals([r.status, r.body, r.meta.length, r.of("finish_inbox_reply").length], [status, body, 0, 0]);
  }
});

Deno.test("send: a network error is unknown, a refusal failed, an expired connection sends nothing", async () => {
  const outcome = async (w: Partial<World>) => {
    const r = await call({ db: { claim_inbox_reply: CLAIM }, ...w }, SEND);
    return [r.body.status, r.of("finish_inbox_reply")[0].p_status, r.meta.length];
  };
  assertEquals(await outcome({ meta: () => Promise.reject(new TypeError("reset")) }), ["unknown", "unknown", 1]);
  assertEquals(await outcome({ meta: () => Response.json({ error: { code: 10, error_subcode: 2018278 } }, { status: 400 }) }), ["failed", "failed", 1]);
  assertEquals(await outcome({ status: "expired" }), ["failed", "failed", 0]);
});

Deno.test("requests: login, action and secret are checked", async () => {
  const none = { db: {} };
  assertEquals((await call(none, SEND, {})).status, 401);
  assertEquals((await call({ ...none, user: null }, SEND)).status, 401);
  assertEquals((await call(none, { action: "send", message_id: "x" })).status, 403);
  assertEquals((await call(none, { action: "delete" })).status, 400);
  assertEquals((await call(none, "broken")).status, 400);
  assertEquals((await call({ db: { check_rate_limit: { allowed: false } } }, SEND)).status, 429);
  for (const headers of [{}, { "x-cron-secret": "no" }, { Authorization: "Bearer user" }] as Record<string, string>[]) {
    const r = await call(none, { action: "work" }, headers);
    assertEquals([r.status, r.rpc.length], [401, 0]);
  }
});

Deno.test("sync: only for people who may use the inbox of the account", async () => {
  const no = await call({ db: { can_use_inbox: false } }, { action: "sync", account_id: ACC });
  assertEquals([no.status, no.of("claim_inbox_sync").length], [403, 0]);
  const wait = await call({ db: { can_use_inbox: true, claim_inbox_sync: [[]] } }, { action: "sync", account_id: ACC });
  assertEquals([wait.status, wait.body.status, wait.meta.length], [200, "wait", 0]);
  const claim = { account_id: ACC, last_synced_at: null, missing_permissions: [] };
  const done = await call({ db: { can_use_inbox: true, claim_inbox_sync: [[claim]] }, meta: () => Response.json({ data: [] }) }, { action: "sync", account_id: ACC });
  assertEquals([done.body, done.meta], [{ status: "done", error: null }, ["GET /200/conversations", "GET /200/posts"]]);
  const limited = await call({ db: { can_use_inbox: true, claim_inbox_sync: [[claim]] }, meta: () => Response.json({ error: { code: 4 } }, { status: 400 }) }, { action: "sync", account_id: ACC });
  assertEquals(limited.of("finish_inbox_sync"), [{ p_account_id: ACC, p_error: "Facebook takes no more requests now. Try again later.", p_wait_minutes: 60 }]);
});

Deno.test("work: waiting replies, events and accounts are handled; one bad event does not stop the rest", async () => {
  const event = (id: number, value: Row, field = "messaging") => ({ id, account_id: ACC, platform: "facebook", external_id: "200", username: "My Page", payload: { field, time: 1_790_000_000, value } });
  const message = (mid: string) => ({ sender: { id: "5" }, recipient: { id: "200" }, timestamp: 1_790_000_000_000, message: { mid, text: "Hi" } });
  const saved = { result: "saved", conversation_id: "c", contact_external_id: "5", needs_contact: true };
  const r = await call({
    db: {
      claim_inbox_reply: [{ status: "failed", error: "x" }, CLAIM], finish_inbox_reply: "sent",
      claim_inbox_events: [[event(1, message("m1")), event(2, message("m2")), event(3, { item: "comment", verb: "mute", comment_id: "9" }, "feed"), event(4, message("m4"))]],
      save_inbox_item: [saved, new Error("deadlock detected"), { ...saved, needs_contact: false }],
      claim_inbox_sync: [[{ account_id: ACC, last_synced_at: null, missing_permissions: [] }]],
    },
    meta: (url) => url.pathname.endsWith("/messages") ? Response.json({ message_id: "m9" }) : url.pathname.endsWith("/5") ? Response.json({ name: "Ann", profile_pic: "https://cdn.test/a" }) : Response.json({ data: [] }),
  }, { action: "work" }, CRON);
  assertEquals([r.status, r.body], [200, { success: true, replies: 1, events: 3, failed: 1, synced: 1 }]);
  assertEquals(r.of("finish_inbox_event"), [
    { p_event_id: 1, p_error: null }, { p_event_id: 2, p_error: "save_inbox_item: deadlock detected" }, { p_event_id: 3, p_error: null }, { p_event_id: 4, p_error: null },
  ]);
  assertEquals(r.of("set_inbox_details"), [{ p_conversation_id: "c", p_details: { name: "Ann", avatar: "https://cdn.test/a" } }]);
  assertEquals(r.of("set_inbox_reply_window"), [{ p_hours: 24 }]);
});

Deno.test("work: a message is kept when the name cannot be read", async () => {
  const r = await call({
    db: {
      claim_inbox_events: [[{ id: 1, account_id: ACC, platform: "facebook", external_id: "200", username: "", payload: { field: "messaging", time: 1, value: { sender: { id: "5" }, recipient: { id: "200" }, timestamp: 1_790_000_000_000, message: { mid: "m1", text: "Hi" } } } }]],
      save_inbox_item: { result: "saved", conversation_id: "c", contact_external_id: "5", needs_contact: true },
    },
    meta: () => Response.json({ error: { code: 200 } }, { status: 400 }),
  }, { action: "work" }, CRON);
  assertEquals([r.body.events, r.of("finish_inbox_event"), r.of("set_inbox_details").length], [1, [{ p_event_id: 1, p_error: null }], 0]);
});
