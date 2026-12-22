import { assert, assertEquals, assertFalse } from "jsr:@std/assert@1";
import { type DbAnswer, handleMcp, type McpDeps } from "./protocol.ts";
import { hashKey } from "./tokens.ts";
import { checkArgs, findTool, TOOLS, toolsFor } from "./tools.ts";

const KEY = "svk_" + "1".repeat(64);
const ACCOUNT = "00000000-0000-4000-8000-0000000000d1";

type Call = { keyHash: string; tool: string; args: Record<string, unknown> };
function fakeDb(answers: Record<string, DbAnswer> = {}, scopes = ["read"]) {
  const calls: Call[] = [];
  const deps: McpDeps = {
    call: (keyHash, tool, args) => {
      calls.push({ keyHash, tool, args });
      if (tool === "session") return Promise.resolve(answers.session ?? { result: { workspaces: [{ id: "w", key_access: scopes }] } });
      return Promise.resolve(answers[tool] ?? { result: { ok: true } });
    },
  };
  return { deps, calls };
}

function post(body: unknown, headers: Record<string, string> = {}, url = "https://x.test/mcp"): Request {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${KEY}`, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
const rpc = (method: string, params?: unknown, id: unknown = 1) => ({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) });

// ── Transport and JSON-RPC ───────────────────────────────────

Deno.test("initialize answers with the asked version, tools and server info", async () => {
  const { deps, calls } = fakeDb();
  const res = await handleMcp(post(rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } })), deps);
  assertEquals(res.status, 200);
  assertEquals(res.headers.get("content-type"), "application/json");
  const body = await res.json();
  assertEquals(body.jsonrpc, "2.0");
  assertEquals(body.id, 1);
  assertEquals(body.result.protocolVersion, "2025-06-18");
  assertEquals(body.result.capabilities, { tools: { listChanged: false } });
  assertEquals(body.result.serverInfo.name, "sociovik");
  assertEquals(calls.map((c) => c.tool), ["session"]);
});

Deno.test("an unknown version gets the newest one", async () => {
  const body = await (await handleMcp(post(rpc("initialize", { protocolVersion: "1999-01-01" })), fakeDb().deps)).json();
  assertEquals(body.result.protocolVersion, "2025-11-25");
});

Deno.test("notifications and client replies get 202 and no body", async () => {
  const { deps, calls } = fakeDb();
  const note = await handleMcp(post({ jsonrpc: "2.0", method: "notifications/initialized" }), deps);
  assertEquals(note.status, 202);
  assertEquals(await note.text(), "");
  assertEquals((await handleMcp(post({ jsonrpc: "2.0", id: 5, result: {} }), deps)).status, 202);
  assertEquals(calls.length, 0);
});

Deno.test("ping, unknown methods, bad JSON, batches and bad requests", async () => {
  const { deps } = fakeDb();
  assertEquals((await (await handleMcp(post(rpc("ping", undefined, "a")), deps)).json()).result, {});
  assertEquals((await (await handleMcp(post(rpc("resources/list")), deps)).json()).error.code, -32601);
  const parse = await handleMcp(post("{nope"), deps);
  assertEquals(parse.status, 400);
  assertEquals((await parse.json()).error.code, -32700);
  assertEquals((await (await handleMcp(post([rpc("ping")]), deps)).json()).error.code, -32600);
  assertEquals((await (await handleMcp(post({ jsonrpc: "1.0", id: 1, method: "ping" }), deps)).json()).error.code, -32600);
  assertEquals((await (await handleMcp(post({ jsonrpc: "2.0", id: { x: 1 }, method: "ping" }), deps)).json()).error.code, -32600);
});

Deno.test("GET and DELETE get 405, OPTIONS gets CORS", async () => {
  const { deps } = fakeDb();
  const get = await handleMcp(new Request("https://x.test/mcp", { headers: { Authorization: `Bearer ${KEY}` } }), deps);
  assertEquals(get.status, 405);
  assertEquals(get.headers.get("allow"), "POST, OPTIONS");
  assertEquals((await handleMcp(new Request("https://x.test/mcp", { method: "DELETE" }), deps)).status, 405);
  const pre = await handleMcp(new Request("https://x.test/mcp", { method: "OPTIONS" }), deps);
  assertEquals(pre.status, 204);
  assert(pre.headers.get("access-control-allow-headers")?.includes("mcp-protocol-version"));
});

Deno.test("an unsupported protocol header, a wrong type and a large body are refused", async () => {
  const { deps } = fakeDb();
  assertEquals((await handleMcp(post(rpc("ping"), { "MCP-Protocol-Version": "2024-01-01" }), deps)).status, 400);
  assertEquals((await handleMcp(post(rpc("ping"), { "MCP-Protocol-Version": "2025-06-18" }), deps)).status, 200);
  assertEquals((await handleMcp(post(rpc("ping"), { "Content-Type": "text/plain" }), deps)).status, 415);
  const big = rpc("tools/call", { name: "create_draft", arguments: { content: "x".repeat(70_000) } });
  assertEquals((await handleMcp(post(big), deps)).status, 413);
});

// ── Keys ─────────────────────────────────────────────────────

Deno.test("no key or a malformed key: 401 without asking the database", async () => {
  const { deps, calls } = fakeDb();
  const none = await handleMcp(post(rpc("tools/list"), { Authorization: "" }), deps);
  assertEquals(none.status, 401);
  assert(none.headers.get("www-authenticate")?.startsWith("Bearer"));
  assertEquals((await handleMcp(post(rpc("tools/list"), { Authorization: "Bearer svk_short" }), deps)).status, 401);
  assertEquals(calls.length, 0);
});

Deno.test("the database gets the hash of the key, never the key", async () => {
  const { deps, calls } = fakeDb();
  await handleMcp(post(rpc("tools/call", { name: "list_accounts", arguments: {} })), deps);
  assertEquals(calls[0].keyHash, await hashKey(KEY));
  assertFalse(JSON.stringify(calls).includes(KEY));
});

Deno.test("a secret link works like the header", async () => {
  const { deps, calls } = fakeDb();
  const res = await handleMcp(post(rpc("ping"), { Authorization: "" }, `https://x.test/functions/v1/mcp/${KEY}`), deps);
  assertEquals(res.status, 200);
  assertEquals(calls[0].keyHash, await hashKey(KEY));
});

Deno.test("a key the database refuses gets 401; too many calls get 429", async () => {
  const refused = fakeDb({ session: { error: "No working key", code: "auth" }, list_accounts: { error: "No working key", code: "auth" } });
  assertEquals((await handleMcp(post(rpc("initialize", {})), refused.deps)).status, 401);
  assertEquals((await handleMcp(post(rpc("tools/call", { name: "list_accounts" })), refused.deps)).status, 401);
  const busy = fakeDb({ list_accounts: { error: "Too many calls. Wait a minute.", code: "rate" } });
  const res = await handleMcp(post(rpc("tools/call", { name: "list_accounts" })), busy.deps);
  assertEquals(res.status, 429);
  assertEquals(res.headers.get("retry-after"), "60");
});

Deno.test("a failing database is an internal error, with nothing leaked", async () => {
  const deps: McpDeps = { call: () => Promise.reject(new Error("connection string postgres://secret")) };
  const body = await (await handleMcp(post(rpc("tools/call", { name: "list_accounts" })), deps)).json();
  assertEquals(body.error.code, -32603);
  assertFalse(JSON.stringify(body).includes("secret"));
});

// ── Scopes ───────────────────────────────────────────────────

Deno.test("tools/list shows only what the key may do", async () => {
  const names = async (scopes: string[]) =>
    (await (await handleMcp(post(rpc("tools/list")), fakeDb({}, scopes).deps)).json()).result.tools.map((t: { name: string }) => t.name);
  assertEquals(await names(["read"]), ["list_workspaces", "list_accounts", "list_posts", "get_analytics_summary", "list_queue_slots"]);
  assert((await names(["read", "write_drafts"])).includes("create_draft"));
  assertFalse((await names(["read", "write_drafts"])).includes("schedule_post"));
  assert((await names(["read", "schedule"])).includes("schedule_post"));
  assertEquals(await names([]), []);
});

Deno.test("every tool has a clear schema and no internal fields", async () => {
  const tools = (await (await handleMcp(post(rpc("tools/list")), fakeDb({}, ["read", "write_drafts", "schedule"]).deps)).json()).result.tools;
  assertEquals(tools.length, 7);
  for (const t of tools) {
    assertEquals(t.inputSchema.type, "object");
    assertEquals(t.inputSchema.additionalProperties, false);
    assert(t.description.length > 20);
    assertEquals(t.scope, undefined);
  }
  assertFalse(TOOLS.some((t) => /now|publish/.test(t.name)));
  assertEquals(toolsFor(["schedule"]).map((t) => t.name), ["schedule_post"]);
});

Deno.test("a scope refusal from the database is a tool error the model can read", async () => {
  const { deps } = fakeDb({ schedule_post: { error: "This key may not do this. Create a key with more access in SocioVik.", code: "scope" } });
  const body = await (await handleMcp(post(rpc("tools/call", {
    name: "schedule_post", arguments: { account_id: ACCOUNT, content: "Hi", scheduled_at: "2030-01-01T09:00:00Z" },
  })), deps)).json();
  assertEquals(body.result.isError, true);
  assert(body.result.content[0].text.includes("may not"));
});

// ── Rights ───────────────────────────────────────────────────

Deno.test("rights come from the database: a refusal is passed on, nothing else is added", async () => {
  const { deps, calls } = fakeDb({ create_draft: { error: "You cannot post to this account", code: "denied" } });
  const body = await (await handleMcp(post(rpc("tools/call", { name: "create_draft", arguments: { account_id: ACCOUNT, content: "Hi" } })), deps)).json();
  assertEquals(body.result, { content: [{ type: "text", text: "You cannot post to this account" }], isError: true });
  // Only the arguments go to the database: no user id, workspace or role from the request.
  assertEquals(calls[0], { keyHash: await hashKey(KEY), tool: "create_draft", args: { account_id: ACCOUNT, content: "Hi" } });
});

Deno.test("arguments that try to act as somebody else are refused before the database", async () => {
  const { deps, calls } = fakeDb();
  for (const extra of [{ user_id: ACCOUNT }, { workspace_id: ACCOUNT }, { status: "published" }]) {
    const body = await (await handleMcp(post(rpc("tools/call", { name: "create_draft", arguments: { account_id: ACCOUNT, content: "Hi", ...extra } })), deps)).json();
    assertEquals(body.result.isError, true);
  }
  assertEquals(calls.length, 0);
});

Deno.test("a successful tool gives text and structured content", async () => {
  const { deps } = fakeDb({ list_accounts: { result: { total: 1, accounts: [{ id: ACCOUNT, platform: "facebook" }] } } });
  const body = await (await handleMcp(post(rpc("tools/call", { name: "list_accounts", arguments: { limit: 5 } })), deps)).json();
  assertEquals(body.result.isError, false);
  assertEquals(body.result.structuredContent.total, 1);
  assertEquals(JSON.parse(body.result.content[0].text).accounts[0].id, ACCOUNT);
});

Deno.test("unknown tools are a JSON-RPC error", async () => {
  const body = await (await handleMcp(post(rpc("tools/call", { name: "post_now", arguments: {} })), fakeDb().deps)).json();
  assertEquals(body.error.code, -32602);
});

// ── Argument checks ──────────────────────────────────────────

Deno.test("checkArgs", () => {
  const draft = findTool("create_draft")!;
  assertEquals(checkArgs(draft, { account_id: ACCOUNT, content: "Hi" }), null);
  assertEquals(checkArgs(draft, { content: "Hi" }), "account_id is needed");
  assertEquals(checkArgs(draft, { account_id: "1; drop table", content: "Hi" }), "account_id must be an id from SocioVik");
  assertEquals(checkArgs(draft, { account_id: ACCOUNT, content: "   " }), "content is needed");
  assertEquals(checkArgs(draft, { account_id: ACCOUNT, content: "Hi", link_url: "javascript:alert(1)" }), "link_url must be a full web address");
  assertEquals(checkArgs(draft, { account_id: ACCOUNT, content: "Hi", scheduled_at: "tomorrow" }), "scheduled_at must be a date and time, like 2027-01-31T09:00:00Z");
  assertEquals(checkArgs(draft, [1]), "Arguments must be an object");
  const posts = findTool("list_posts")!;
  assertEquals(checkArgs(posts, undefined), null);
  assertEquals(checkArgs(posts, { limit: 51 }), "limit must be at most 50");
  assertEquals(checkArgs(posts, { limit: 2.5 }), "limit must be a whole number");
  assertEquals(checkArgs(posts, { state: "deleted" }), "state must be one of: all, draft, waiting, scheduled, published, failed, rejected");
  assertEquals(checkArgs(posts, { platform: "Face Book" }), "platform is not valid");
  assertEquals(checkArgs(findTool("schedule_post")!, { account_id: ACCOUNT, content: "x", use_next_slot: "yes" }), "use_next_slot must be true or false");
});
