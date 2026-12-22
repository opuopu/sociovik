import { assertEquals } from "jsr:@std/assert@1";
import { isPostAccountPaused, releaseIfPaused } from "./account_pause.ts";

// deno-lint-ignore no-explicit-any
type Any = any;

function fakeAdmin(tables: Record<string, Record<string, unknown>[]>, rpc: (n: string, a: unknown) => Any = () => ({ data: true, error: null })) {
  const calls: string[] = [];
  const admin = {
    from: (t: string) => {
      let id: unknown;
      const q: Any = { select: () => q, eq: (_k: string, v: unknown) => ((id = v), q),
        maybeSingle: () => Promise.resolve({ data: (tables[t] ?? []).find((r) => r.id === id) ?? null, error: null }) };
      return q;
    },
    rpc: (n: string, a: unknown) => { calls.push(n); return Promise.resolve(rpc(n, a)); },
  } as Any;
  return { admin, calls };
}

const tables = (paused: boolean | undefined, accountId: string | null = "a1") => ({
  publishing_posts: [{ id: "p1", social_account_id: accountId }],
  social_accounts: [{ id: "a1", posting_paused: paused }],
});

Deno.test("a post of a paused account is skipped", async () => {
  assertEquals(await isPostAccountPaused(fakeAdmin(tables(true)).admin, "p1"), true);
});

Deno.test("an active account, no account or an unknown post is not paused", async () => {
  assertEquals(await isPostAccountPaused(fakeAdmin(tables(false)).admin, "p1"), false);
  assertEquals(await isPostAccountPaused(fakeAdmin(tables(true, null)).admin, "p1"), false);
  assertEquals(await isPostAccountPaused(fakeAdmin(tables(true)).admin, "nope"), false);
});

Deno.test("a claimed job of a paused account is released, an active one is not", async () => {
  const paused = fakeAdmin(tables(true));
  assertEquals(await releaseIfPaused(paused.admin, "j1", "p1"), true);
  assertEquals(paused.calls, ["release_paused_job"]);
  const active = fakeAdmin(tables(false));
  assertEquals(await releaseIfPaused(active.admin, "j1", "p1"), false);
  assertEquals(active.calls, []);
});

Deno.test("a failed release does not report success", async () => {
  const f = fakeAdmin(tables(true), () => ({ data: null, error: { message: "x" } }));
  assertEquals(await releaseIfPaused(f.admin, "j1", "p1"), false);
});
