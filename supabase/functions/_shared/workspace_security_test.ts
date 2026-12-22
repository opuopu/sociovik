import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import {
  accountLimitRefusal, checkAccountLimit, LOCKED_LIMIT, mfaBlocked, parseAccountLimit, requireAccountRoom, requireWorkspaceMfa,
  tokenAal, WorkspaceSecurityError,
} from "./workspace_security.ts";

const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const jwt = (claims: unknown) => `Bearer ${b64({ alg: "HS256" })}.${b64(claims)}.sig`;

// deno-lint-ignore no-explicit-any
function fakeDb(opts: { requireMfa?: boolean; readError?: boolean; limit?: unknown; rpcError?: boolean }): any {
  const calls: unknown[] = [];
  return {
    calls,
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => Promise.resolve(opts.readError ? { data: null, error: { message: "x" } } : { data: { require_mfa: opts.requireMfa ?? false }, error: null }),
        }),
      }),
    }),
    rpc: (fn: string, args: unknown) => {
      calls.push([fn, args]);
      return Promise.resolve(opts.rpcError ? { data: null, error: { message: "x" } } : { data: opts.limit, error: null });
    },
  };
}

Deno.test("tokenAal reads the code step from the token", () => {
  assertEquals(tokenAal(jwt({ sub: "u", aal: "aal2" })), "aal2");
  assertEquals(tokenAal(jwt({ sub: "u", aal: "aal1" })), "aal1");
  assertEquals(tokenAal(jwt({ sub: "u" })), "aal1");
  for (const bad of [null, undefined, "", "Bearer", "Bearer a.%%%.c", "Bearer a.b.c"]) assertEquals(tokenAal(bad), "aal1", String(bad));
});

Deno.test("two-factor gate: only a workspace that asks for it, only without the code step", async () => {
  assertEquals(await mfaBlocked(fakeDb({ requireMfa: true }), "w", "aal1"), true);
  assertEquals(await mfaBlocked(fakeDb({ requireMfa: true }), "w", "aal2"), false);
  assertEquals(await mfaBlocked(fakeDb({ requireMfa: false }), "w", "aal1"), false);
  assertEquals(await mfaBlocked(fakeDb({ requireMfa: true }), null, "aal1"), false, "private data is not gated");
  assertEquals(await mfaBlocked(fakeDb({ readError: true }), "w", "aal1"), true, "a failed read blocks");
  const e = await assertRejects(() => requireWorkspaceMfa(fakeDb({ requireMfa: true }), "w", jwt({ aal: "aal1" })), WorkspaceSecurityError);
  assertEquals([e.code, e.status], ["mfa_required", 403]);
  await requireWorkspaceMfa(fakeDb({ requireMfa: true }), "w", jwt({ aal: "aal2" }));
});

Deno.test("account limit: answers from the database", () => {
  assertEquals(parseAccountLimit({ allowed: 10, used: 3, locked: false }), { allowed: 10, used: 3, locked: false });
  assertEquals(parseAccountLimit({ allowed: null, used: 300, locked: false }), { allowed: null, used: 300, locked: false });
  for (const bad of [null, "x", { allowed: -1, used: 0 }, { allowed: "10", used: 0 }, { allowed: 10, used: 0, locked: true }]) {
    assertEquals(parseAccountLimit(bad).locked, true, JSON.stringify(bad));
  }
});

Deno.test("account limit: one more fits until the limit, unlimited always fits", () => {
  assertEquals(accountLimitRefusal({ allowed: 10, used: 9, locked: false }), null);
  assertEquals(accountLimitRefusal({ allowed: 10, used: 10, locked: false })?.startsWith("Your plan allows 10 accounts."), true);
  assertEquals(accountLimitRefusal({ allowed: 10, used: 14, locked: false })?.startsWith("Your plan allows 10 accounts."), true, "over the limit after a downgrade");
  assertEquals(accountLimitRefusal({ allowed: null, used: 5000, locked: false }), null);
  assertEquals(accountLimitRefusal({ allowed: 0, used: 0, locked: true }), LOCKED_LIMIT);
});

Deno.test("account limit: checked on the server for new accounts only", async () => {
  const full = fakeDb({ limit: { allowed: 30, used: 30, locked: false } });
  assertEquals(await checkAccountLimit(full, "u", "w"), "Your plan allows 30 accounts. Remove an account or upgrade the plan to connect more.");
  assertEquals(full.calls, [["social_account_limit", { p_user_id: "u", p_workspace_id: "w" }]]);
  const e = await assertRejects(() => requireAccountRoom(full, "u", "w", null), WorkspaceSecurityError);
  assertEquals(e.code, "account_limit");
  const reconnect = fakeDb({ limit: { allowed: 30, used: 99, locked: false } });
  await requireAccountRoom(reconnect, "u", "w", { id: "a" });
  assertEquals(reconnect.calls.length, 0, "a reconnect never asks");
  assertEquals(await checkAccountLimit(fakeDb({ rpcError: true }), "u", null), "Could not check your plan. Try again.");
  await requireAccountRoom(fakeDb({ limit: { allowed: 30, used: 2, locked: false } }), "u", null, null);
});
