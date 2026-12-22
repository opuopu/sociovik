import { assert, assertEquals } from "jsr:@std/assert@1";
import type { InboxItem, InboxPlatform, Json, MetaPlatform } from "./inbox_events.ts";
import {
  classifyMetaError, metaScopes, readMention, readRecent, type ReplyClaim, replyWindowHours, sendReply, setUpInbox, type SyncJob,
} from "./inbox_meta.ts";
import { META_SCOPES } from "./tokens.ts";

const TOKEN = "tok-very-secret";
interface Call { method: string; path: string; params: URLSearchParams; body: Json | null; auth: string | null }

/** Runs `work` with a stand-in for Meta and returns the requests that were made. */
async function withMeta(answer: (c: Call) => Response | Promise<Response>, work: () => Promise<unknown>): Promise<Call[]> {
  const original = globalThis.fetch;
  const calls: Call[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    assertEquals(url.host, "graph.facebook.com");
    assert(!url.href.includes(TOKEN), "the token must not be in the URL");
    const call = {
      method: init?.method ?? "GET", path: url.pathname.replace(/^\/v[\d.]+\//, ""), params: url.searchParams,
      body: init?.body ? JSON.parse(String(init.body)) : null, auth: new Headers(init?.headers).get("authorization"),
    };
    calls.push(call);
    return await answer(call);
  }) as typeof fetch;
  try {
    await work();
  } finally {
    globalThis.fetch = original;
  }
  return calls;
}

const refuse = (code: number, sub?: number, status = 400) => Response.json({ error: { code, error_subcode: sub, message: "private detail" } }, { status });
const claim = (over: Partial<ReplyClaim> = {}): ReplyClaim => ({
  message_id: "00000000-0000-4000-8000-0000000000a1", attempt: 1, account_id: "acc", platform: "facebook", kind: "message", content: "Hello",
  target_id: null, thread_id: "5", post_id: null, human_agent: false, ...over,
});
const ACCOUNT = { external_id: "178", pageId: "200" };

Deno.test("reply: each network and kind goes to its own address, once, with the token in the header", async () => {
  const send = async (over: Partial<ReplyClaim>) => {
    const [call, ...more] = await withMeta(() => Response.json({ id: "new" }), () => sendReply(claim(over), ACCOUNT, TOKEN));
    assertEquals([more.length, call.method, call.auth], [0, "POST", `Bearer ${TOKEN}`]);
    return [call.path, call.body];
  };
  assertEquals(await send({}), ["200/messages", {
    recipient: { id: "5" }, messaging_type: "RESPONSE", message: { text: "Hello", metadata: "00000000-0000-4000-8000-0000000000a1" },
  }]);
  assertEquals(await send({ platform: "instagram", human_agent: true, target_id: "m1" }), ["200/messages", {
    recipient: { id: "5" }, messaging_type: "MESSAGE_TAG", tag: "HUMAN_AGENT", message: { text: "Hello" }, reply_to: { mid: "m1" },
  }]);
  assertEquals(await send({ kind: "comment", thread_id: "9_1", target_id: "9_2" }), ["9_2/comments", { message: "Hello" }]);
  assertEquals(await send({ kind: "mention", thread_id: "7_7" }), ["7_7/comments", { message: "Hello" }]);
  assertEquals(await send({ platform: "instagram", kind: "comment", thread_id: "c1", target_id: "c2" }), ["c2/replies", { message: "Hello" }]);
  assertEquals(await send({ platform: "instagram", kind: "mention", thread_id: "c1", target_id: "c1", post_id: "p1" }), ["178/mentions", { media_id: "p1", comment_id: "c1", message: "Hello" }]);
  assertEquals(await send({ platform: "instagram", kind: "mention", thread_id: "p1", target_id: "p1", post_id: "p1" }), ["178/mentions", { media_id: "p1", message: "Hello" }]);
});

Deno.test("reply: no clear answer is unknown, a refusal is failed, and the text of Meta stays out", async () => {
  const result = async (answer: () => Response | Promise<Response>) => {
    let r: Awaited<ReturnType<typeof sendReply>> | undefined;
    const calls = await withMeta(answer, async () => r = await sendReply(claim(), ACCOUNT, TOKEN));
    assertEquals(calls.length, 1, "never sent twice");
    assert(!JSON.stringify(r).includes("private detail"));
    return r!;
  };
  assertEquals(await result(() => Response.json({ recipient_id: "5", message_id: "m9" })), { status: "sent", externalId: "m9" });
  for (const answer of [
    () => Promise.reject(new TypeError("connection reset")), () => Promise.reject(new DOMException("late", "TimeoutError")),
    () => new Response("<html>", { status: 502 }), () => new Response("cut off"), () => Response.json({}), () => refuse(2), () => refuse(1, undefined, 500), () => refuse(100, undefined, 503),
  ]) assertEquals((await result(answer)).status, "unknown");
  const failed = async (code: number, sub?: number) => {
    const r = await result(() => refuse(code, sub));
    assertEquals(r.status, "failed");
    return "error" in r ? r.error : "";
  };
  assertEquals(await failed(10, 2018278), "The time to reply here is over. Reply on Facebook instead.");
  assertEquals(await failed(190), "The connection has expired. Connect this account again.");
  assertEquals(await failed(551, 1545041), "This person cannot receive messages right now.");
  assertEquals(await failed(613), "Facebook takes no more requests now. Try again later.");
  assertEquals(await failed(100), "Facebook did not accept this reply.");
});

Deno.test("error codes", () => {
  const kind = (code: number, sub?: number, status = 400) => classifyMetaError(status, { error: { code, error_subcode: sub } });
  assertEquals([4, 17, 32, 368, 613, 80002, 80006].map((c) => kind(c)), Array(7).fill("limit"));
  assertEquals([kind(200), kind(10), kind(10, 2534022), kind(10, 2018300), kind(200, 1545041), kind(4, undefined, 500)], ["permission", "permission", "window", "control", "unavailable", "limit"]);
  assertEquals([classifyMetaError(500, null), classifyMetaError(429, null)], ["unclear", "limit"]);
});

// ── Setup ────────────────────────────────────────────────────

async function withEnv(values: Record<string, string>, work: () => Promise<void> | void): Promise<void> {
  for (const [k, v] of Object.entries(values)) Deno.env.set(k, v);
  try {
    await work();
  } finally {
    for (const k of Object.keys(values)) Deno.env.delete(k);
  }
}
const ON = { META_INBOX_ENABLED: "true", FACEBOOK_APP_ID: "42" };

Deno.test("permissions: the inbox ones are asked only when the switch is exactly true", async () => {
  Deno.env.delete("META_INBOX_ENABLED");
  assertEquals([metaScopes("facebook"), metaScopes("instagram"), replyWindowHours()], [META_SCOPES.facebook, META_SCOPES.instagram, 24]);
  await withEnv({ META_INBOX_ENABLED: "1" }, () => assertEquals(metaScopes("facebook"), META_SCOPES.facebook));
  await withEnv({ ...ON, META_HUMAN_AGENT_ENABLED: "true" }, () => {
    assertEquals(metaScopes("facebook"), `${META_SCOPES.facebook},pages_messaging,pages_manage_metadata,pages_manage_engagement`);
    assertEquals(metaScopes("instagram"), `${META_SCOPES.instagram},instagram_manage_messages,instagram_manage_comments,pages_manage_metadata`);
    assertEquals(replyWindowHours(), 168);
  });
});

async function setUp(platform: MetaPlatform, granted: string[], apps: Json[] = [], answer?: (c: Call) => Response | null, saveFails = false) {
  const saved: Json[] = [];
  // deno-lint-ignore no-explicit-any
  const db = { rpc: (fn: string, args: Json) => (saved.push({ fn, ...args }), saveFails ? Promise.reject(new Error("down")) : Promise.resolve({ error: null })) } as any;
  const calls = await withMeta((c) => answer?.(c) ?? Response.json(
    c.path === "me/permissions" ? { data: granted.map((permission) => ({ permission, status: "granted" })) } : c.method === "GET" ? { data: apps } : { success: true },
  ), () => setUpInbox(db, { accountId: "acc", platform, pageId: "200", userToken: "user", pageToken: "page" }));
  return { calls, saved: saved[0] };
}

Deno.test("setup: does nothing without the switch", async () => {
  Deno.env.delete("META_INBOX_ENABLED");
  const { calls, saved } = await setUp("facebook", []);
  assertEquals([calls.length, saved], [0, undefined]);
});

Deno.test("setup: the page is subscribed and fields it has are kept", async () => {
  await withEnv(ON, async () => {
    const fb = await setUp("facebook", ["pages_messaging", "pages_manage_metadata", "pages_manage_engagement"], [{ id: "7", subscribed_fields: ["leadgen"] }, { id: "42", subscribed_fields: ["feed", "ratings"] }]);
    assertEquals(fb.calls.map((c) => [c.method, c.path, c.auth]), [
      ["GET", "me/permissions", "Bearer user"], ["GET", "200/subscribed_apps", "Bearer page"], ["POST", "200/subscribed_apps", "Bearer page"],
    ]);
    assertEquals(fb.calls[2].body, { subscribed_fields: "feed,ratings,mention,messages,message_echoes,message_edits,messaging_postbacks" });
    assertEquals(fb.saved, { fn: "save_inbox_setup", p_account_id: "acc", p_enabled: true, p_missing: [], p_window_hours: 24, p_error: null });
    const ig = await setUp("instagram", ["instagram_manage_messages", "instagram_manage_comments", "pages_manage_metadata"], [{ id: "42", subscribed_fields: ["messages"] }]);
    assertEquals([ig.calls[2].body, ig.saved.p_enabled], [{ subscribed_fields: "messages,feed" }, true]);
  });
});

Deno.test("setup: a refused permission or a failure is saved and never thrown", async () => {
  await withEnv(ON, async () => {
    const some = await setUp("facebook", ["pages_manage_metadata", "pages_manage_engagement"]);
    assertEquals([some.saved.p_enabled, some.saved.p_missing, some.calls[2].body], [true, ["pages_messaging"], { subscribed_fields: "feed,mention" }]);
    const none = await setUp("facebook", ["pages_messaging", "pages_manage_engagement"]);
    assertEquals([none.saved.p_enabled, none.saved.p_missing, none.calls.length], [false, ["pages_manage_metadata"], 1]);
    const broken = await setUp("instagram", ["instagram_manage_messages", "instagram_manage_comments", "pages_manage_metadata"], [], (c) => c.method === "POST" ? refuse(200) : null);
    assertEquals([broken.saved.p_enabled, broken.saved.p_error], [false, "The inbox could not be turned on. Connect this account again."]);
    const error = console.error;
    console.error = () => {};
    try {
      await setUp("facebook", [], [], undefined, true);
    } finally {
      console.error = error;
    }
  });
});

// ── Reading ──────────────────────────────────────────────────

Deno.test("mention: the text is read, a refusal keeps the mention, an outage is tried again", async () => {
  const item: InboxItem = { op: "save", kind: "mention", thread_id: "c1", external_id: "c1", post_id: "p1", direction: "inbound", created_at: "2026-12-01T00:00:00.000Z" };
  let r: InboxItem | undefined;
  const [call] = await withMeta(() => Response.json({ mentioned_comment: { id: "c1", text: "Hi shop", timestamp: "2026-12-02T00:00:00+0000" } }), async () => r = await readMention(item, "178", TOKEN));
  assertEquals([call.path, call.params.get("fields"), r?.text, r?.created_at], ["178", "mentioned_comment.comment_id(c1){id,text,timestamp}", "Hi shop", "2026-12-02T00:00:00.000Z"]);
  await withMeta(() => Response.json({ mentioned_media: { caption: "Look", username: "ann" } }), async () => r = await readMention({ ...item, external_id: "p1" }, "178", TOKEN));
  assertEquals([r?.text, r?.author_handle], ["Look", "ann"]);
  await withMeta(() => refuse(100), async () => r = await readMention(item, "178", TOKEN));
  assertEquals([r?.text, r?.created_at], ["Mentioned you", item.created_at]);
  let kind = "";
  await withMeta(() => refuse(2), () => readMention(item, "178", TOKEN).catch((e) => kind = e.kind));
  assertEquals(kind, "unclear");
});

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

async function sync(platform: InboxPlatform, answer: (c: Call) => Response, over: Partial<SyncJob> = {}) {
  const saved: InboxItem[][] = [];
  const calls = await withMeta(answer, () => readRecent({
    account: { platform, external_id: platform === "facebook" ? "200" : "178", username: "myshop", pageId: "200" }, token: TOKEN, lastSyncedAt: null, missing: [],
    deadline: Date.now() + 60_000, save: (items) => Promise.resolve(void saved.push(items)), ...over,
  }));
  return { calls, saved };
}

Deno.test("sync: messages of both sides, oldest first, only since the last time, page by page", async () => {
  const message = (id: string, from: string, minutes: number) => ({ id, created_time: ago(minutes), from: { id: from, name: `N${from}` }, to: { data: [{ id: from === "200" ? "5" : "200" }] }, message: id });
  const r = await sync("facebook", (c) => {
    if (c.path === "200/posts") return Response.json({ data: [] });
    return Response.json(c.params.get("after")
      ? { data: [{ id: "t2", updated_time: ago(50), messages: { data: [message("m0", "6", 50)] } }, { id: "t3", updated_time: ago(500), messages: { data: [message("old", "7", 500)] } }], paging: { next: "x", cursors: { after: "B" } } }
      : { data: [{ id: "t1", updated_time: ago(5), messages: { data: [message("m2", "200", 5), message("m1", "5", 6), message("m-old", "5", 900)] } }], paging: { next: "x", cursors: { after: "A" } } });
  }, { lastSyncedAt: ago(60) });
  assertEquals(r.calls.map((c) => [c.path, c.params.get("after")]), [["200/conversations", null], ["200/conversations", "A"], ["200/posts", null]]);
  assertEquals(r.calls[0].params.get("platform"), "messenger");
  assertEquals(r.saved.map((g) => g.map((i) => [i.external_id, i.thread_id, i.direction, i.author_name])), [
    [["m1", "5", "inbound", "N5"], ["m2", "5", "outbound", undefined]], [["m0", "6", "inbound", "N6"]],
  ]);
});

Deno.test("sync: comments with answers, and goes on without attachments when Meta refuses them", async () => {
  const c = (id: string, username: string, minutes: number, more: Json = {}) => ({ id, text: id, timestamp: ago(minutes), username, ...more });
  const r = await sync("instagram", (call) => {
    if (call.path === "178/media") return Response.json({ data: [{ id: "p1", permalink: "https://ig.test/p1", comments: { data: [c("c1", "ann", 9, { hidden: true, replies: { data: [c("c2", "MyShop", 8)] } })] } }, { id: "p2" }] });
    return call.params.get("fields")!.includes("attachments") ? refuse(100) : Response.json({ data: [] });
  });
  assertEquals([r.calls.length, r.calls[0].params.get("platform")], [3, "instagram"]);
  assertEquals(r.saved[0].map((i) => [i.external_id, i.thread_id, i.direction, i.author_handle, i.is_hidden, i.post_permalink]), [
    ["c1", "c1", "inbound", "ann", true, "https://ig.test/p1"], ["c2", "c1", "outbound", undefined, false, "https://ig.test/p1"],
  ]);
});

Deno.test("sync: a part without permission is not asked for, and it stops at the deadline", async () => {
  const r = await sync("instagram", () => Response.json({ data: [] }), { missing: ["instagram_manage_messages"] });
  assertEquals(r.calls.map((c) => c.path), ["178/media"]);
  let kind = "";
  await sync("facebook", () => Response.json({ data: [] }), { deadline: Date.now() - 1 }).catch((e) => kind = e.kind);
  assertEquals(kind, "unclear");
});
