import { assertEquals } from "jsr:@std/assert@1";
import { LOCKED, parsePlanAccess, readPlanAccess } from "./plan_access.ts";

Deno.test("plan access: paid, trial and member answers are read as given", () => {
  assertEquals(
    parsePlanAccess({ state: "trial", plan: "essential", trial_ends_at: "2027-01-05T00:00:00Z", trial_days_left: 14, can_publish: true, can_use_ai: true }),
    { state: "trial", plan: "essential", trialEndsAt: "2027-01-05T00:00:00Z", trialDaysLeft: 14, canPublish: true, canUseAi: true },
  );
  assertEquals(parsePlanAccess({ state: "paid", plan: "premium", trial_days_left: 3, can_publish: true, can_use_ai: true }), {
    state: "paid", plan: "premium", trialEndsAt: null, trialDaysLeft: 0, canPublish: true, canUseAi: true,
  });
  assertEquals(parsePlanAccess({ state: "member", plan: null, can_publish: true, can_use_ai: true }).state, "member");
});

Deno.test("plan access: locked, unknown or partial answers allow nothing", () => {
  for (const data of [null, undefined, "paid", 1, {}, { state: "gold", can_publish: true }, { state: "locked", can_publish: true, can_use_ai: true }]) {
    const a = parsePlanAccess(data);
    assertEquals([a.state, a.canPublish, a.canUseAi], ["locked", false, false], JSON.stringify(data));
  }
  // A known state still needs an explicit yes for each right.
  assertEquals(parsePlanAccess({ state: "trial", can_publish: "true" }).canPublish, false);
  assertEquals(parsePlanAccess({ state: "trial", trial_days_left: -2 }).trialDaysLeft, 0);
  assertEquals(parsePlanAccess({ state: "locked", trial_ends_at: "2026-12-01T00:00:00Z" }).trialEndsAt, "2026-12-01T00:00:00Z");
});

Deno.test("plan access: a failed read is locked", async () => {
  const db = (result: unknown) => ({ rpc: () => (result instanceof Error ? Promise.reject(result) : Promise.resolve(result)) });
  assertEquals(await readPlanAccess(db({ data: null, error: { message: "down" } }), "u1"), LOCKED);
  assertEquals(await readPlanAccess(db(new Error("offline")), "u1"), LOCKED);
  assertEquals((await readPlanAccess(db({ data: { state: "paid", plan: "ultimate", can_publish: true, can_use_ai: true }, error: null }), "u1")).canUseAi, true);
});
