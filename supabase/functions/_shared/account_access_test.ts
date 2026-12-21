import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import {
  AccessError, authorizeConnect, type ConnectRequest, disconnectAccount, findConnectTarget, optionalId, publishRefusal, saveConnection,
} from "./account_access.ts";
import { encryptToken } from "./crypto.ts";
import { publishPost } from "./publisher.ts";

Deno.env.set("TOKEN_ENCRYPTION_KEY", "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff");

// deno-lint-ignore no-explicit-any
type Any = any;
type Row = Record<string, Any>;

const W1 = "aaaaaaaa-0000-4000-8000-000000000001";
const W2 = "aaaaaaaa-0000-4000-8000-000000000002";
const ACC = "bbbbbbbb-0000-4000-8000-000000000001";
const UNKNOWN = "bbbbbbbb-0000-4000-8000-00000000000f";
const row = (over: Row = {}): Row => ({
  id: ACC, user_id: "ann", workspace_id: W1, brand_id: "brand", platform: "twitter", external_id: "e1", created_at: 1, extra_data: {}, ...over,
});
const request = (over: Partial<ConnectRequest> = {}): ConnectRequest => ({ userId: "bob", platform: "twitter", workspaceId: null, accountId: null, ...over });
const data = { platform: "twitter", external_id: "e1", access_token_encrypted: "new", user_id: "evil", workspace_id: "evil", brand_id: "evil" };

type Rpc = (args: Row, name: string) => { data?: unknown; error?: unknown };

/** An in-memory social_accounts table that applies filters and order. */
function makeDb(rows: Row[], rpc: Rpc = () => ({ data: true }), onInsert?: (created: Row) => Row | void) {
  const calls: { name: string; args: Row }[] = [];
  let seq = 100;
  const query = (action: "select" | "update" | "insert" | "delete", values: Row = {}) => {
    const filters: ((r: Row) => boolean)[] = [];
    const orders: string[] = [];
    const run = (): { data: Row[]; error: Row | null } => {
      if (action === "insert") {
        const created = { id: `new-${++seq}`, created_at: seq, ...values };
        const error = onInsert?.(created) ?? null;
        if (error) return { data: [], error };
        rows.push(created);
        return { data: [created], error: null };
      }
      const hit = rows.filter((r) => filters.every((f) => f(r)));
      if (action === "update") hit.forEach((r) => Object.assign(r, values));
      if (action === "delete") hit.forEach((r) => rows.splice(rows.indexOf(r), 1));
      hit.sort((a, b) => orders.map((k) => (a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0)).find((n) => n) ?? 0);
      return { data: hit, error: null };
    };
    const one = () => { const r = run(); return Promise.resolve({ data: r.data[0] ?? null, error: r.error }); };
    const q: Row = {
      select: () => q,
      eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
      is: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
      in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
      order: (k: string) => (orders.push(k), q),
      maybeSingle: one,
      single: one,
      then: (ok: Any, no: Any) => Promise.resolve(run()).then(ok, no),
    };
    return q;
  };
  const db = {
    rpc: (name: string, args: Row) => {
      calls.push({ name, args });
      const r = rpc(args, name);
      return Promise.resolve({ data: r.data ?? null, error: r.error ?? null });
    },
    from: () => ({
      select: () => query("select"),
      update: (v: Row) => query("update", v),
      insert: (v: Row) => query("insert", v),
      delete: () => query("delete"),
    }),
  };
  return { db: db as Any, rows, calls };
}

async function refusedWith(code: string, run: () => Promise<unknown>) {
  assertEquals((await assertRejects(run, AccessError)).code, code);
}

async function connect(db: Any, r: ConnectRequest, brand: string | null = null) {
  return await saveConnection(db, r, await findConnectTarget(db, r, "e1"), data, brand);
}

// ── Rights ───────────────────────────────────────────────────

Deno.test("access: ids are optional, and malformed ones are answered like forbidden ones", () => {
  assertEquals(optionalId(undefined), null);
  assertEquals(optionalId(null), null);
  assertEquals(optionalId(W1), W1);
  for (const bad of ["", "x", 5, {}, `${W1} `]) {
    try {
      optionalId(bad);
      assert(false, "must throw");
    } catch (e) {
      assertEquals((e as AccessError).code, "not_allowed");
    }
  }
});

Deno.test("access: connecting in a workspace needs a clear yes", async () => {
  const yes = makeDb([]);
  assertEquals(await authorizeConnect(yes.db, request({ workspaceId: W1 })), null);
  assertEquals(yes.calls, [{ name: "can_connect_accounts", args: { p_workspace_id: W1, p_user_id: "bob" } }]);
  for (const answer of [false, null, "true", 1]) {
    await refusedWith("not_allowed", () => authorizeConnect(makeDb([], () => ({ data: answer })).db, request({ workspaceId: W1 })));
  }
  await refusedWith("access_check_failed", () => authorizeConnect(makeDb([], () => ({ data: true, error: { message: "x" } })).db, request({ workspaceId: W1 })));
  await refusedWith("access_check_failed", () => authorizeConnect(makeDb([], () => { throw new Error("down"); }).db, request({ workspaceId: W1 })));
  const none = makeDb([]);
  assertEquals(await authorizeConnect(none.db, request()), null);
  assertEquals(none.calls.length, 0);
});

Deno.test("access: reconnecting needs the right to this account, its network and its workspace", async () => {
  const ok = makeDb([row()]);
  assertEquals((await authorizeConnect(ok.db, request({ accountId: ACC })))?.id, ACC);
  assertEquals(ok.calls, [{ name: "can_use_account", args: { p_user_id: "bob", p_account_id: ACC, p_action: "connect" } }]);
  await refusedWith("not_allowed", () => authorizeConnect(makeDb([row()], () => ({ data: false })).db, request({ accountId: ACC })));
  await refusedWith("not_allowed", () => authorizeConnect(makeDb([row()]).db, request({ accountId: UNKNOWN })));
  await refusedWith("not_allowed", () => authorizeConnect(makeDb([row()]).db, request({ accountId: ACC, workspaceId: W2 })));
  await refusedWith("platform_mismatch", () => authorizeConnect(makeDb([row()]).db, request({ accountId: ACC, platform: "facebook" })));
  await refusedWith("access_check_failed", () => authorizeConnect(makeDb([row()], () => ({ error: {} })).db, request({ accountId: ACC })));
});

// ── Saving ───────────────────────────────────────────────────

Deno.test("reconnect: updates the row and keeps owner, workspace and brand", async () => {
  const t = makeDb([row()]);
  assertEquals(await connect(t.db, request({ accountId: ACC }), "other"), { id: ACC, shared: true });
  const [r] = t.rows;
  assertEquals([t.rows.length, r.user_id, r.workspace_id, r.brand_id, r.access_token_encrypted, r.last_connected_by], [1, "ann", W1, "brand", "new", "bob"]);
  assert(r.last_connected_at);
});

Deno.test("reconnect: another network account is refused and nothing is saved", async () => {
  const t = makeDb([row({ external_id: "e2" })]);
  await refusedWith("different_account", () => connect(t.db, request({ accountId: ACC })));
  assertEquals(t.rows, [row({ external_id: "e2" })]);
  await refusedWith("different_account", () => findConnectTarget(makeDb([row({ external_id: "" })]).db, request({ accountId: ACC }), ""));
});

Deno.test("reconnect: rights lost at the network step stop the save", async () => {
  const t = makeDb([row()], () => ({ data: false }));
  await refusedWith("not_allowed", () => connect(t.db, request({ accountId: ACC })));
  await refusedWith("not_allowed", () => connect(t.db, request({ workspaceId: W1 })));
  assertEquals(t.rows, [row()]);
});

Deno.test("workspace: a new account is shared, an account the team has is updated", async () => {
  const fresh = makeDb([row({ workspace_id: W2 })]);
  assertEquals((await connect(fresh.db, request({ workspaceId: W1 }), "b")).shared, true);
  assertEquals(fresh.rows.length, 2);
  const made = fresh.rows[1];
  assertEquals([made.user_id, made.workspace_id, made.brand_id, made.last_connected_by], ["bob", W1, "b", "bob"]);

  const team = makeDb([row()]);
  assertEquals(await connect(team.db, request({ workspaceId: W1 }), "b"), { id: ACC, shared: true });
  assertEquals([team.rows.length, team.rows[0].user_id, team.rows[0].brand_id], [1, "ann", "brand"]);
});

Deno.test("workspace: the user's private account stays private, someone else's is left alone", async () => {
  const own = makeDb([row({ user_id: "bob", workspace_id: null })]);
  assertEquals(await connect(own.db, request({ workspaceId: W1 })), { id: ACC, shared: false });
  assertEquals([own.rows.length, own.rows[0].workspace_id, own.rows[0].brand_id], [1, null, "brand"]);

  const other = makeDb([row({ workspace_id: null })]);
  await connect(other.db, request({ workspaceId: W1 }));
  assertEquals(other.rows[0], row({ workspace_id: null }));
  assertEquals(other.rows.length, 2);
});

Deno.test("without a workspace: own private row first, then an own shared row while still allowed", async () => {
  const own = makeDb([row({ id: "s", user_id: "bob" }), row({ id: "p", user_id: "bob", workspace_id: null, created_at: 5 })]);
  assertEquals(await connect(own.db, request(), "b"), { id: "p", shared: false });
  assertEquals([own.rows.length, own.rows[1].brand_id, own.rows[0].access_token_encrypted], [2, "b", undefined]);

  const shared = makeDb([row({ user_id: "bob" })]);
  assertEquals(await connect(shared.db, request()), { id: ACC, shared: true });
  assertEquals(shared.rows[0].brand_id, "brand");

  const left = makeDb([row({ user_id: "bob" })], () => ({ data: false }));
  assertEquals((await connect(left.db, request())).shared, false);
  assertEquals([left.rows.length, left.rows[0].access_token_encrypted, left.rows[1].workspace_id], [2, undefined, null]);
});

Deno.test("two connections at the same time leave one row", async () => {
  const older = makeDb([], undefined, () => { older.rows.push(row({ access_token_encrypted: "theirs" })); });
  assertEquals((await connect(older.db, request({ workspaceId: W1 }))).id, ACC);
  assertEquals([older.rows.length, older.rows[0].user_id, older.rows[0].access_token_encrypted], [1, "ann", "new"]);

  const newer = makeDb([], undefined, () => { newer.rows.push(row({ created_at: 999 })); });
  assertEquals((await connect(newer.db, request({ workspaceId: W1 }))).id, newer.rows[0].id);
  assertEquals([newer.rows.length, newer.rows[0].user_id], [1, "bob"]);

  const both = makeDb([]);
  await Promise.all([connect(both.db, request({ workspaceId: W1 })), connect(both.db, request({ workspaceId: W1, userId: "ann" }))]);
  assertEquals(both.rows.length, 1);

  const unique = makeDb([], undefined, () => { unique.rows.push(row()); return { code: "23505" }; });
  assertEquals((await connect(unique.db, request({ workspaceId: W1 }))).id, ACC);
  assertEquals([unique.rows.length, unique.rows[0].access_token_encrypted], [1, "new"]);
});

Deno.test("workspace: a team account the user may not connect is never changed", async () => {
  const mayConnect = (answer: ReturnType<Rpc>): Rpc => (_args, name) => name === "can_use_account" ? answer : { data: true };
  const r = request({ workspaceId: W1 });
  for (const [answer, code] of [[{ data: false }, "already_in_team"], [{ error: {} }, "access_check_failed"]] as const) {
    const privateRow = row({ id: "p", user_id: "bob", workspace_id: null });
    const found = makeDb([row(), { ...privateRow }], mayConnect(answer));
    await refusedWith(code, () => connect(found.db, r));
    assertEquals(found.rows, [row(), privateRow]);

    const unique = makeDb([], mayConnect(answer), () => { unique.rows.push(row()); return { code: "23505" }; });
    await refusedWith(code, () => connect(unique.db, r));
    assertEquals(unique.rows, [row()]);

    const race = makeDb([], mayConnect(answer), () => { race.rows.push(row()); });
    await refusedWith(code, () => connect(race.db, r));
    assertEquals(race.rows, [row()]);
  }
});

Deno.test("disconnect: allowed users clear the tokens, unknown and forbidden accounts answer the same", async () => {
  const t = makeDb([row({ access_token_encrypted: "t", is_active: true })]);
  await disconnectAccount(t.db, "bob", ACC);
  assertEquals(t.calls, [{ name: "can_use_account", args: { p_user_id: "bob", p_account_id: ACC, p_action: "manage" } }]);
  assertEquals([t.rows[0].access_token_encrypted, t.rows[0].is_active], ["", false]);
  const no = makeDb([row({ access_token_encrypted: "t" })], () => ({ data: false }));
  for (const id of [ACC, UNKNOWN, "x", undefined]) await refusedWith("not_allowed", () => disconnectAccount(no.db, "bob", id));
  await refusedWith("access_check_failed", () => disconnectAccount(makeDb([row()], () => ({ error: {} })).db, "bob", ACC));
  assertEquals(no.rows[0].access_token_encrypted, "t");
});

Deno.test("disconnect: someone who may only reconnect cannot wipe the tokens", async () => {
  const t = makeDb([row({ access_token_encrypted: "t", is_active: true })], (args) => ({ data: args.p_action === "connect" }));
  assertEquals((await authorizeConnect(t.db, request({ accountId: ACC })))?.id, ACC);
  await refusedWith("not_allowed", () => disconnectAccount(t.db, "bob", ACC));
  assertEquals([t.rows[0].access_token_encrypted, t.rows[0].is_active], ["t", true]);
});

// ── Publishing ───────────────────────────────────────────────

Deno.test("publish refusal: only NULL allows, no clear answer is tried again", async () => {
  const ask = (r: ReturnType<Rpc>) => publishRefusal(makeDb([], () => r).db, "p");
  assertEquals(await ask({ data: null }), null);
  assertEquals(await ask({ data: "This post needs approval first" }), { error: "This post needs approval first", retryable: false });
  for (const r of [{ error: { message: "secret detail" } }, { data: "" }, { data: true }, { data: [] }]) {
    const refusal = await ask(r);
    assertEquals(refusal?.retryable, true);
    assert(!refusal!.error.includes("secret"));
  }
  assertEquals((await publishRefusal({ rpc: () => Promise.resolve({ error: null }) } as Any, "p"))?.retryable, true);
  assertEquals((await publishRefusal({ rpc: () => Promise.reject(new Error("down")) } as Any, "p"))?.retryable, true);
});

/** Runs publishPost for a teammate's account whose token must be refreshed, or not. Returns the requests made. */
async function publish(answers: ReturnType<Rpc>[], expired = false) {
  const account = row({
    is_active: true, connection_status: "connected", access_token_encrypted: await encryptToken("tok"),
    refresh_token_encrypted: await encryptToken("ref"), token_expires_at: expired ? "2020-01-01T00:00:00Z" : null,
  });
  const post = { id: "p", user_id: "bob", social_account_id: ACC, platform: "twitter", content: "Hi", media_urls: [] };
  const admin = {
    rpc: (name: string, args: Row) => {
      assertEquals([name, args], ["post_publish_refusal", { p_post_id: "p" }]);
      const a = answers.shift()!;
      return Promise.resolve({ data: a.data ?? null, error: a.error ?? null });
    },
    from: (t: string) => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: t === "publishing_posts" ? post : account, error: null }) }) }) }),
  };
  const original = globalThis.fetch;
  let requests = 0;
  let marks = 0;
  globalThis.fetch = () => (requests++, Promise.resolve(Response.json({ data: { id: "1" } }, { status: 201 })));
  try {
    const result = await publishPost(admin as Any, "p", { beforeFinalCall: () => (marks++, Promise.resolve()) });
    return { result, requests, marks, left: answers.length };
  } finally {
    globalThis.fetch = original;
  }
}

Deno.test("publishPost: a teammate's account works when the database allows it", async () => {
  const r = await publish([{ data: null }, { data: null }]);
  assertEquals([r.result.ok, r.requests, r.marks, r.left], [true, 1, 1, 0]);
});

Deno.test("publishPost: a refusal is final, keeps its text and makes no request, not even a token refresh", async () => {
  const r = await publish([{ data: "You cannot post to this account" }], true);
  assertEquals(r.result, { ok: false, error: "You cannot post to this account", retryable: false });
  assertEquals([r.requests, r.marks], [0, 0]);
});

Deno.test("publishPost: a failed check sends nothing and is tried again", async () => {
  const r = await publish([{ error: { message: "db down" } }], true);
  assertEquals([r.result.ok, r.result.retryable, r.requests], [false, true, 0]);
});

Deno.test("publishPost: approval withdrawn during the preparation stops the final request", async () => {
  const r = await publish([{ data: null }, { data: "This post needs approval first" }]);
  assertEquals(r.result, { ok: false, error: "This post needs approval first", retryable: false });
  assertEquals([r.requests, r.marks], [0, 0]);
  const down = await publish([{ data: null }, { error: {} }]);
  assertEquals([down.result.retryable, down.result.outcomeUnknown, down.requests], [true, undefined, 0]);
});
