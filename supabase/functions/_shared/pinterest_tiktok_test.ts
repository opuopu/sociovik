import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { encryptToken } from "./crypto.ts";
import {
  boardOnConnect, fetchPinterestProfile, fetchTikTokProfile, listPinterestBoards, pinterestBoards, PINTEREST_SCOPE,
} from "./pinterest_tiktok.ts";

Deno.env.set("TOKEN_ENCRYPTION_KEY", "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff");

const TOKEN = "tok_plain_123";
const BOARDS = [{ id: "b1", name: "Recipes" }, { id: "b2", name: "Travel" }];
type Row = Record<string, unknown>;

/** Only the person who connected the account may use it here, so a missing check makes the tests fail. */
async function makeAdmin(over: Row = {}, rpcError = false) {
  const row: Row = {
    id: "acc-1", user_id: "user-1", platform: "pinterest", connection_status: "connected",
    access_token_encrypted: await encryptToken(TOKEN), token_expires_at: null, extra_data: { kept: "yes" }, ...over,
  };
  const updates: Row[] = [];
  const filtered = (run: (hit: boolean) => unknown) => {
    const f: Row = {};
    const q = {
      eq(k: string, v: unknown) { f[k] = v; return q; },
      hit: () => Object.entries(f).every(([k, v]) => row[k] === v),
      maybeSingle: () => Promise.resolve(run(q.hit())),
      then: (ok: (v: unknown) => unknown) => Promise.resolve(run(q.hit())).then(ok),
    };
    return q;
  };
  const admin = {
    rpc: (name: string, a: Row) => {
      assertEquals([name, a.p_action], ["can_use_account", "connect"]);
      return Promise.resolve(rpcError ? { data: null, error: {} } : { data: a.p_user_id === row.user_id && a.p_account_id === row.id, error: null });
    },
    from: () => ({
      select: () => filtered((hit) => ({ data: hit ? row : null, error: null })),
      update: (v: Row) => filtered((hit) => { if (hit) updates.push(v); return { error: null }; }),
    }),
  };
  // deno-lint-ignore no-explicit-any
  return { admin: admin as any, updates };
}

async function withFetch(replies: { status?: number; body: unknown }[], fn: (calls: { url: string; auth: string | null }[]) => Promise<void>) {
  const original = globalThis.fetch;
  const calls: { url: string; auth: string | null }[] = [];
  const queue = [...replies];
  globalThis.fetch = (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), auth: new Headers(init?.headers).get("authorization") });
    const r = queue.shift() ?? { status: 500, body: {} };
    return Promise.resolve(new Response(JSON.stringify(r.body), { status: r.status ?? 200 }));
  };
  try { await fn(calls); } finally { globalThis.fetch = original; }
}

Deno.test("pinterest: asks for the scope that the profile read needs", () => {
  assert(PINTEREST_SCOPE.split(",").includes("user_accounts:read"));
});

Deno.test("pinterest: profile, and no account id when the request is refused", async () => {
  await withFetch([{ body: { username: "sociovik", business_name: "SocioVik" } }, { status: 403, body: { message: "no" } }], async (calls) => {
    assertEquals(await fetchPinterestProfile(TOKEN), { external_id: "sociovik", username: "sociovik", display_name: "SocioVik", avatar_url: "" });
    assertEquals(calls[0].auth, `Bearer ${TOKEN}`);
    assertEquals((await fetchPinterestProfile(TOKEN)).external_id, "");
  });
});

Deno.test("tiktok: reads only fields covered by user.info.basic", async () => {
  await withFetch([{ body: { data: { user: { open_id: "o1", display_name: "Vik" } } } }], async (calls) => {
    assertEquals((await fetchTikTokProfile(TOKEN)).external_id, "o1");
    assertEquals(new URL(calls[0].url).searchParams.get("fields"), "open_id,display_name,avatar_url");
  });
});

Deno.test("pinterest: follows board pages and reports a refusal", async () => {
  await withFetch([{ body: { items: [BOARDS[0]], bookmark: "next" } }, { body: { items: [BOARDS[1]], bookmark: null } }], async (calls) => {
    assertEquals(await listPinterestBoards(TOKEN), BOARDS);
    assertEquals(new URL(calls[1].url).searchParams.get("bookmark"), "next");
  });
  await withFetch([{ status: 401, body: {} }], async () => { await assertRejects(() => listPinterestBoards(TOKEN)); });
});

Deno.test("pinterest: board on connect is the earlier choice or the only board", () => {
  assertEquals(boardOnConnect(BOARDS, "b2"), { default_board_id: "b2", default_board_name: "Travel" });
  assertEquals(boardOnConnect([BOARDS[0]], "gone"), { default_board_id: "b1", default_board_name: "Recipes" });
  assertEquals(boardOnConnect(BOARDS), {});
  assertEquals(boardOnConnect([]), {});
});

Deno.test("pinterest boards: lists, then saves a valid board and keeps other details", async () => {
  const { admin, updates } = await makeAdmin();
  await withFetch([{ body: { items: BOARDS } }, { body: { items: BOARDS } }], async () => {
    assertEquals(await pinterestBoards(admin, "user-1", "acc-1"), { status: 200, body: { boards: BOARDS } });
    assertEquals(updates.length, 0);
    assertEquals((await pinterestBoards(admin, "user-1", "acc-1", "b2")).status, 200);
  });
  assertEquals(updates[0].extra_data, { kept: "yes", default_board_id: "b2", default_board_name: "Travel" });
});

Deno.test("pinterest boards: another user's account is not found and never reaches Pinterest", async () => {
  const { admin, updates } = await makeAdmin();
  await withFetch([], async (calls) => {
    assertEquals((await pinterestBoards(admin, "user-2", "acc-1")).status, 404);
    assertEquals((await pinterestBoards(admin, "user-2", "acc-1", "b1")).status, 404);
    assertEquals(calls.length, 0);
  });
  assertEquals(updates.length, 0);
});

Deno.test("pinterest boards: a failed rights check stops before Pinterest", async () => {
  const { admin } = await makeAdmin({}, true);
  await withFetch([], async (calls) => {
    assertEquals((await pinterestBoards(admin, "user-1", "acc-1")).body.code, "access_check_failed");
    assertEquals(calls.length, 0);
  });
});

Deno.test("pinterest boards: refuses other networks, unknown boards and bad input", async () => {
  const fb = await makeAdmin({ platform: "facebook" });
  assertEquals((await pinterestBoards(fb.admin, "user-1", "acc-1")).status, 404);
  const { admin, updates } = await makeAdmin();
  await withFetch([{ body: { items: BOARDS } }], async () => {
    assertEquals((await pinterestBoards(admin, "user-1", "acc-1", "someone-elses")).status, 400);
  });
  assertEquals((await pinterestBoards(admin, "user-1", 5)).status, 400);
  assertEquals((await pinterestBoards(admin, "user-1", "acc-1", "")).status, 400);
  assertEquals(updates.length, 0);
});

Deno.test("pinterest boards: a disconnected account asks for a reconnect", async () => {
  const { admin } = await makeAdmin({ connection_status: "error" });
  assertEquals((await pinterestBoards(admin, "user-1", "acc-1")).status, 409);
});
