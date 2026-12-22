import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { SocialAccountRow } from "../_shared/tokens.ts";
import { emptyInsights } from "./insights.ts";

Deno.env.set("SUPABASE_URL", "https://db.test");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service");
Deno.env.set("CRON_SECRET", "cron");

// The handler is not started: only saveInsights is used, with a stand-in for the admin client.
const originalServe = Deno.serve;
// deno-lint-ignore no-explicit-any
(Deno as any).serve = () => {};
const { saveInsights } = await import("./index.ts");
// deno-lint-ignore no-explicit-any
(Deno as any).serve = originalServe;

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
interface Call { table: string; op: "upsert" | "delete"; rows?: Row[]; onConflict?: string; filters: [string, string, unknown][] }

/** Records every write. `failOn` makes one table answer with an error. */
function adminStub(failOn?: string) {
  const calls: Call[] = [];
  const answer = (table: string) => ({ error: table === failOn ? { message: "db down" } : null });
  const admin = {
    from: (table: string) => ({
      upsert: (rows: Row[], opts: { onConflict: string }) => {
        calls.push({ table, op: "upsert", rows, onConflict: opts.onConflict, filters: [] });
        return Promise.resolve(answer(table));
      },
      delete: () => {
        const call: Call = { table, op: "delete", filters: [] };
        calls.push(call);
        const chain = {
          eq: (c: string, v: unknown) => (call.filters.push(["eq", c, v]), chain),
          lt: (c: string, v: unknown) => (call.filters.push(["lt", c, v]), chain),
          then: (ok: (v: { error: unknown }) => unknown) => Promise.resolve(answer(table)).then(ok),
        };
        return chain;
      },
    }),
  };
  const of = (table: string, op: Call["op"]) => calls.filter((c) => c.table === table && c.op === op);
  return { admin: admin as unknown as SupabaseClient, calls, of };
}

const NOW = "2026-12-22T10:00:00.000Z";
const ACCOUNT = { id: "acc-1", user_id: "user-1", platform: "facebook" } as unknown as SocialAccountRow;
const POSTS = [{ post_id: "p-1", external_id: "200_1" }, { post_id: "p-2", external_id: "200_2" }];

Deno.test("saveInsights: every figure goes to its table, keyed by this account", async () => {
  const ins = emptyInsights();
  ins.daily.set("2026-12-21", { reach: 10, impressions: 30 });
  ins.daily.set("2026-12-22", { reach: 4 });
  ins.pageLikes = 321;
  ins.audience = [{ kind: "country", name: "IN", value: 9 }, { kind: "city", name: "Dhaka", value: 4 }];
  ins.fans = [{ role: "commenter", key: "u1", name: "Asha", count: 2 }, { role: "liker", key: "u2", name: "Ravi", count: 1 }];
  ins.posts.set("200_1", { reach: 77 });
  ins.posts.set("200_2", { video_plays: 5 });
  ins.posts.set("999_9", { reach: 1 }); // not one of our posts: must not be stored
  ins.gaps.set("sharers", "not_offered");
  ins.gaps.set("video_plays", "permission");
  const db = adminStub();

  await saveInsights(db.admin, ACCOUNT, ins, POSTS, NOW);

  const [daily] = db.of("account_insights_daily", "upsert");
  assertEquals(daily.onConflict, "account_id,day");
  assertEquals(daily.rows, [
    { account_id: "acc-1", day: "2026-12-21", reach: 10, impressions: 30 },
    { account_id: "acc-1", day: "2026-12-22", reach: 4, page_likes: 321 }, // lifetime likes are stored on today only
  ]);

  const [audience] = db.of("account_audience", "upsert");
  assertEquals(audience.onConflict, "account_id,kind,name");
  assertEquals(audience.rows, [
    { account_id: "acc-1", kind: "country", name: "IN", value: 9, unit: "followers", synced_at: NOW },
    { account_id: "acc-1", kind: "city", name: "Dhaka", value: 4, unit: "followers", synced_at: NOW },
  ]);

  const [fans] = db.of("account_fans", "upsert");
  assertEquals(fans.onConflict, "account_id,role,fan_key");
  assertEquals(fans.rows, [
    { account_id: "acc-1", role: "commenter", fan_key: "u1", fan_name: "Asha", interactions: 2, synced_at: NOW },
    { account_id: "acc-1", role: "liker", fan_key: "u2", fan_name: "Ravi", interactions: 1, synced_at: NOW },
  ]);

  const [posts] = db.of("post_insights", "upsert");
  assertEquals(posts.onConflict, "post_id");
  assertEquals(posts.rows, [
    { post_id: "p-1", user_id: "user-1", platform: "facebook", reach: 77, video_plays: null, synced_at: NOW },
    { post_id: "p-2", user_id: "user-1", platform: "facebook", reach: null, video_plays: 5, synced_at: NOW },
  ]);

  const [gaps] = db.of("account_insight_gaps", "upsert");
  assertEquals(gaps.onConflict, "account_id,metric");
  assertEquals(gaps.rows, [
    { account_id: "acc-1", metric: "sharers", reason: "not_offered", updated_at: NOW },
    { account_id: "acc-1", metric: "video_plays", reason: "permission", updated_at: NOW },
  ]);
});

Deno.test("saveInsights: old rows are removed only for this account and only what was read again", async () => {
  const ins = emptyInsights();
  ins.audienceUnit = "views";
  ins.audience = [{ kind: "country", name: "IN", value: 9 }];
  ins.fans = [{ role: "commenter", key: "u1", name: "Asha", count: 2 }];
  const db = adminStub();

  await saveInsights(db.admin, ACCOUNT, ins, POSTS, NOW);

  assertEquals(db.of("account_audience", "upsert")[0].rows?.[0].unit, "views");
  // Cities and likers were not read this time: their stored rows stay.
  assertEquals(db.of("account_audience", "delete").map((c) => c.filters), [
    [["eq", "account_id", "acc-1"], ["eq", "kind", "country"], ["lt", "synced_at", NOW]],
  ]);
  assertEquals(db.of("account_fans", "delete").map((c) => c.filters), [
    [["eq", "account_id", "acc-1"], ["eq", "role", "commenter"], ["lt", "synced_at", NOW]],
  ]);
  // Gaps that no longer apply are cleared, for this account only.
  assertEquals(db.of("account_insight_gaps", "delete").map((c) => c.filters), [[["eq", "account_id", "acc-1"], ["lt", "updated_at", NOW]]]);
  for (const c of db.calls.filter((x) => x.op === "delete")) {
    assert(c.filters.some(([op, col, v]) => op === "eq" && col === "account_id" && v === "acc-1"), `${c.table}: a delete without the account`);
  }
});

Deno.test("saveInsights: nothing read writes nothing, and only stale gaps are cleared", async () => {
  const db = adminStub();
  await saveInsights(db.admin, ACCOUNT, emptyInsights(), POSTS, NOW);
  assertEquals(db.calls.filter((c) => c.op === "upsert"), []);
  assertEquals(db.calls.map((c) => `${c.table}:${c.op}`), ["account_insight_gaps:delete"]);
});

Deno.test("saveInsights: page likes alone still make a row for today", async () => {
  const ins = emptyInsights();
  ins.pageLikes = 12;
  const db = adminStub();
  await saveInsights(db.admin, ACCOUNT, ins, [], NOW);
  assertEquals(db.of("account_insights_daily", "upsert")[0].rows, [{ account_id: "acc-1", day: "2026-12-22", page_likes: 12 }]);
});

Deno.test("saveInsights: a database error is thrown, so the sync time is not moved on", async () => {
  const ins = emptyInsights();
  ins.daily.set("2026-12-21", { reach: 1 });
  ins.audience = [{ kind: "country", name: "IN", value: 9 }];
  const db = adminStub("account_audience");
  await assertRejects(() => saveInsights(db.admin, ACCOUNT, ins, POSTS, NOW));
  assertEquals(db.of("account_audience", "delete"), []); // old audience is kept when the new one was not saved
});
