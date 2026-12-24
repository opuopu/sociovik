import { assert, assertEquals, assertFalse, assertRejects } from "jsr:@std/assert@1";
import {
  type ApplyResult,
  cancelAtProvider,
  checkPaymentLimit,
  createPaymentStore,
  decideEvent,
  endSubscription,
  getEventId,
  getPlanPrice,
  PLAN_BASE_PRICES,
  lowerPlanRefusal,
  planSetupSteps,
  providerPlanBody,
  razorpayMode,
  secretsMatch,
  setupPlansRefusal,
  splitInclusiveGst,
  billingInterval,
  invoiceGst,
  periodSeconds,
  type PaymentAction,
  type PaymentContext,
  type PaymentStore,
  processEvent,
  readHeldPlans,
  signBody,
  type SubscriptionRow,
  verifySignature,
} from "./payments.ts";

const T0 = 1_797_000_000; // seconds
const iso = (s: number) => new Date(s * 1000).toISOString();

function row(over: Partial<SubscriptionRow> = {}): SubscriptionRow {
  return {
    id: "s1",
    user_id: "u1",
    plan: "essential",
    status: "pending",
    amount: 159900,
    currency: "INR",
    razorpay_order_id: "order_1",
    razorpay_subscription_id: null,
    razorpay_payment_id: null,
    paid_at: null,
    billing_cycle: "monthly",
    ...over,
  };
}

const recurring = (over: Partial<SubscriptionRow> = {}) =>
  row({ razorpay_order_id: null, razorpay_subscription_id: "sub_1", ...over });

function captured(payment: Record<string, unknown> = {}, type = "payment.captured") {
  return {
    event: type,
    created_at: T0,
    payload: {
      payment: {
        entity: {
          id: "pay_1",
          order_id: "order_1",
          status: "captured",
          amount: 159900,
          currency: "INR",
          notes: [],
          created_at: T0,
          ...payment,
        },
      },
    },
  };
}

function subEvent(type: string, sub: Record<string, unknown> = {}, payment?: Record<string, unknown>) {
  return {
    event: type,
    created_at: T0,
    payload: {
      subscription: {
        entity: {
          id: "sub_1",
          plan_id: "plan_e",
          current_start: T0,
          current_end: T0 + 2_678_400,
          notes: { user_id: "u1", plan: "essential" },
          ...sub,
        },
      },
      ...(payment ? { payment: captured({ order_id: "order_x", invoice_id: "inv_1", ...payment }).payload.payment } : {}),
    },
  };
}

const ctx = (over: Partial<PaymentContext> = {}): PaymentContext => ({
  sub: row(),
  others: [],
  paymentGranted: false,
  registryPlan: null,
  ...over,
});
const reason = (a: PaymentAction) => `${a.kind}:${"reason" in a ? a.reason : ""}`;

/** Follows the same contract as apply_payment_event: all or nothing, with a state check. */
class FakeStore implements PaymentStore {
  events = new Map<string, { outcome: string; granted: string | null }>();
  credits: string[] = [];
  profilePlan = "free";
  failNext = false;
  beforeApply: (() => void) | null = null;
  constructor(public subs: SubscriptionRow[]) {}

  findSubscription(column: "razorpay_order_id" | "razorpay_subscription_id", value: string) {
    return Promise.resolve(structuredClone(this.subs.find((s) => s[column] === value) ?? null));
  }
  private held(userId: string, exceptId: string) {
    return this.subs.filter((s) => s.user_id === userId && s.id !== exceptId && ["active", "paused"].includes(s.status));
  }
  listOthers(userId: string, exceptId: string) {
    return Promise.resolve(structuredClone(this.held(userId, exceptId)));
  }
  isPaymentGranted(id: string) {
    return Promise.resolve([...this.events.values()].some((e) => e.granted === id));
  }
  getRegistryPlan() {
    return Promise.resolve(null);
  }
  // deno-lint-ignore require-await
  async apply(
    record: { eventId: string },
    action: PaymentAction,
    seen: SubscriptionRow | null,
    others: SubscriptionRow[],
  ): Promise<ApplyResult> {
    this.beforeApply?.();
    this.beforeApply = null;
    if (this.failNext) {
      this.failNext = false;
      throw new Error("database down");
    }
    const known = this.events.get(record.eventId);
    if (known && known.outcome !== "rejected") return "duplicate";
    const granted = action.kind === "activate" || action.kind === "renew" ? action.paymentId : null;
    const outcome = action.kind === "ignore" ? "ignored" : action.kind === "reject" ? "rejected" : "applied";
    if (outcome === "applied") {
      const sub = this.subs.find((s) => s.id === seen!.id)!;
      const nowHeld = this.held(sub.user_id, sub.id);
      if (
        sub.status !== seen!.status || sub.razorpay_payment_id !== seen!.razorpay_payment_id ||
        nowHeld.map((s) => s.id).sort().join() !== others.map((s) => s.id).sort().join()
      ) return "stale";
      if (action.kind === "activate") {
        nowHeld.forEach((s) => s.status = "cancelled");
        Object.assign(sub, { status: "active", razorpay_payment_id: action.paymentId, paid_at: action.paidAt });
        this.profilePlan = sub.plan;
        this.credits.push(action.paymentId);
      } else if (action.kind === "renew") {
        Object.assign(sub, { status: "active", razorpay_payment_id: action.paymentId, paid_at: action.paidAt });
        this.credits.push(action.paymentId);
      } else if (action.kind === "end") {
        sub.status = action.status;
        if (action.downgrade && this.profilePlan === sub.plan) this.profilePlan = "free";
      } else if (action.kind === "set_status") sub.status = action.status;
    }
    this.events.set(record.eventId, { outcome, granted });
    return "applied";
  }
}

// ── Signature and event ID ────────────────────────────────────
Deno.test("signature: accepts the exact raw body only", async () => {
  const body = '{"event":"payment.captured",  "n":1}';
  const sig = await signBody(body, "secret");
  assert(await verifySignature(body, sig, "secret"));
  assertFalse(await verifySignature(JSON.stringify(JSON.parse(body)), sig, "secret"));
  assertFalse(await verifySignature(body, sig, "other"));
  assertFalse(await verifySignature(body, sig.replace(/.$/, (c) => c === "0" ? "1" : "0"), "secret"));
  assertFalse(await verifySignature(body, "", "secret"));
  assertFalse(await verifySignature(body, await signBody(body, "x"), ""));
});

Deno.test("signature: matches the published HMAC-SHA256 test value", async () => {
  assertEquals(
    await signBody("what do ya want for nothing?", "Jefe"),
    "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
  );
});

Deno.test("event ID: uses the header, otherwise stays the same for the same body", async () => {
  assertEquals(await getEventId("evt_1", "a"), "evt_1");
  assertEquals(await getEventId(null, "a"), await getEventId(" ", "a"));
  assert((await getEventId(null, "a")) !== (await getEventId(null, "b")));
});

Deno.test("plan lookup ignores inherited property names", () => {
  assertEquals(getPlanPrice("constructor"), null);
  assertEquals(getPlanPrice("free"), null);
  assertEquals(getPlanPrice("premium")?.amount, 399900);
});

// ── One-off orders ────────────────────────────────────────────
Deno.test("captured: a matching order is activated", () => {
  const a = decideEvent(captured(), ctx());
  assert(a.kind === "activate");
  assertEquals(a.paymentId, "pay_1");
  assertEquals(a.periodStart, iso(T0));
  assertEquals(a.periodEnd, iso(T0 + 30 * 86400));
});

Deno.test("captured: anything that differs from our record is rejected", () => {
  const check = (payment: Record<string, unknown>, sub: Partial<SubscriptionRow>, expected: string) =>
    assertEquals(reason(decideEvent(captured(payment), ctx({ sub: row(sub) }))), `reject:${expected}`);
  check({ amount: 100 }, {}, "amount_mismatch");
  check({ amount: "159900" }, {}, "amount_mismatch");
  check({ amount: 159901 }, {}, "amount_mismatch");
  check({ currency: "USD" }, {}, "currency_mismatch");
  check({ status: "authorized" }, {}, "payment_not_captured");
  check({ notes: { plan: "ultimate" } }, {}, "plan_mismatch");
  check({ notes: { user_id: "u2" } }, {}, "user_mismatch");
  // A stored row with a cheap amount for an expensive plan.
  check({}, { plan: "ultimate" }, "plan_price_mismatch");
  check({}, { plan: "free" }, "unknown_plan");
  check({}, { status: "cancelled" }, "order_not_pending");
  check({ created_at: undefined }, {}, "missing_payment_time");
});

Deno.test("captured: unknown order is rejected, a recurring payment is left to its own event", () => {
  assertEquals(reason(decideEvent(captured(), ctx({ sub: null }))), "reject:unknown_order");
  assertEquals(
    reason(decideEvent(captured({ invoice_id: "inv_1" }), ctx({ sub: null }))),
    "ignore:handled_by_subscription_event",
  );
});

Deno.test("authorized is not treated as paid", () => {
  assertEquals(reason(decideEvent(captured({ status: "authorized" }, "payment.authorized"), ctx())), "ignore:not_handled");
});

// ── Replay, retry, races ──────────────────────────────────────
Deno.test("replay: the same event, or another event for the same payment, credits once", async () => {
  const store = new FakeStore([row()]);
  assertEquals((await processEvent(store, "e1", captured())).result, "applied");
  assertEquals((await processEvent(store, "e1", captured())).result, "duplicate");
  await processEvent(store, "e2", captured());
  await processEvent(store, "e3", captured({}, "order.paid"));
  assertEquals(store.credits, ["pay_1"]);
  assertEquals(store.profilePlan, "essential");
});

Deno.test("retry: a failed save leaves nothing behind and the next delivery works", async () => {
  const store = new FakeStore([row()]);
  store.failNext = true;
  await assertRejects(() => processEvent(store, "e1", captured()), Error, "database down");
  assertEquals(store.events.size, 0);
  assertEquals((await processEvent(store, "e1", captured())).result, "applied");
  assertEquals(store.credits, ["pay_1"]);
});

Deno.test("race: two deliveries at the same time credit once", async () => {
  const store = new FakeStore([row()]);
  await Promise.all([
    processEvent(store, "e1", captured()),
    processEvent(store, "e1", captured()),
    processEvent(store, "e2", captured({}, "order.paid")),
  ]);
  assertEquals(store.credits, ["pay_1"]);
});

Deno.test("race: a change between reading and saving causes a new decision", async () => {
  const store = new FakeStore([row()]);
  store.beforeApply = () => store.subs[0].status = "cancelled";
  const r = await processEvent(store, "e1", captured());
  assertEquals(reason(r.action), "reject:order_not_pending");
  assertEquals(store.credits, []);
});

Deno.test("a rejected event can be sent again after the record is repaired", async () => {
  const store = new FakeStore([]);
  assertEquals(reason((await processEvent(store, "e1", captured())).action), "reject:unknown_order");
  store.subs.push(row());
  assertEquals((await processEvent(store, "e1", captured())).result, "applied");
  assertEquals(store.credits, ["pay_1"]);
});

// ── Upgrades and out-of-order events ──────────────────────────
Deno.test("upgrade: cancelling the old plan keeps the new one", async () => {
  const store = new FakeStore([
    recurring({ id: "old", status: "active", razorpay_payment_id: "pay_0", paid_at: iso(T0 - 1000) }),
    row({ id: "new", plan: "ultimate", amount: 859900, razorpay_order_id: "order_2" }),
  ]);
  store.profilePlan = "essential";
  await processEvent(store, "e1", captured({ id: "pay_2", order_id: "order_2", amount: 859900 }));
  await processEvent(store, "e2", subEvent("subscription.cancelled"));
  assertEquals(store.subs.map((s) => s.status), ["cancelled", "active"]);
  assertEquals(store.profilePlan, "ultimate");
});

Deno.test("upgrade: an old plan that ends while a newer one is active does not downgrade", () => {
  const old = recurring({ id: "old", status: "active" });
  assertEquals(endSubscription(old, [row({ id: "new", status: "active" })], "cancelled"), {
    kind: "end",
    status: "cancelled",
    downgrade: false,
  });
  assertEquals(endSubscription(old, [], "cancelled"), { kind: "end", status: "cancelled", downgrade: true });
  assertEquals(endSubscription(recurring(), [], "cancelled"), { kind: "end", status: "cancelled", downgrade: false });
  assertEquals(endSubscription(recurring({ status: "cancelled" }), [], "cancelled").kind, "ignore");
});

Deno.test("out of order: an older payment does not replace a newer plan", async () => {
  const store = new FakeStore([
    row({ id: "a" }),
    row({ id: "b", plan: "ultimate", amount: 859900, razorpay_order_id: "order_2" }),
  ]);
  await processEvent(store, "e2", captured({ id: "pay_2", order_id: "order_2", amount: 859900, created_at: T0 + 60 }));
  const late = await processEvent(store, "e1", captured());
  assertEquals(reason(late.action), "reject:older_than_current_plan");
  assertEquals(store.profilePlan, "ultimate");
});

Deno.test("out of order: a failure that arrives after the payment changes nothing", async () => {
  const failed = captured({ id: "pay_0", status: "failed" }, "payment.failed");
  assertEquals(decideEvent(failed, ctx()).kind, "payment_failed");
  const store = new FakeStore([row()]);
  await processEvent(store, "e1", captured());
  await processEvent(store, "e0", failed);
  assertEquals(store.subs[0].status, "active");
});

Deno.test("out of order: a charge after the cancellation does not bring the plan back", async () => {
  const store = new FakeStore([recurring()]);
  await processEvent(store, "e2", subEvent("subscription.cancelled"));
  const late = await processEvent(store, "e1", subEvent("subscription.charged", {}, {}));
  assertEquals(reason(late.action), "reject:subscription_not_active");
  assertEquals(store.credits, []);
});

// ── Recurring subscriptions ───────────────────────────────────
Deno.test("recurring: first charge activates, next charge renews, activated alone gives nothing", async () => {
  const store = new FakeStore([recurring()]);
  await processEvent(store, "e1", subEvent("subscription.activated"));
  assertEquals(store.credits, []);
  assertEquals((await processEvent(store, "e2", subEvent("subscription.charged", {}, {}))).action.kind, "activate");
  const next = subEvent("subscription.charged", {}, { id: "pay_2", created_at: T0 + 2_678_400 });
  assertEquals((await processEvent(store, "e3", next)).action.kind, "renew");
  // The first charge reported again under a new event ID, after the renewal.
  await processEvent(store, "e4", subEvent("subscription.charged", {}, {}));
  assertEquals(store.credits, ["pay_1", "pay_2"]);
});

Deno.test("recurring: wrong amount, currency or plan is rejected", () => {
  const check = (s: Record<string, unknown>, p: Record<string, unknown>, over: Partial<PaymentContext>, expected: string) =>
    assertEquals(
      reason(decideEvent(subEvent("subscription.charged", s, p), ctx({ sub: recurring(), ...over }))),
      `reject:${expected}`,
    );
  check({}, { amount: 1 }, {}, "amount_mismatch");
  check({}, { currency: "USD" }, {}, "currency_mismatch");
  check({ notes: { plan: "ultimate" } }, {}, {}, "plan_mismatch");
  check({}, {}, { registryPlan: "ultimate" }, "plan_mismatch");
  check({}, {}, { sub: null }, "unknown_subscription");
  assertEquals(reason(decideEvent(subEvent("subscription.charged"), ctx({ sub: recurring() }))), "reject:missing_payment");
});

Deno.test("recurring: pause and resume only change a matching state", () => {
  const go = (type: string, status: string) => decideEvent(subEvent(type), ctx({ sub: recurring({ status }) })).kind;
  assertEquals(go("subscription.paused", "active"), "set_status");
  assertEquals(go("subscription.paused", "cancelled"), "ignore");
  assertEquals(go("subscription.resumed", "paused"), "set_status");
  assertEquals(go("subscription.resumed", "cancelled"), "ignore");
});

// ── Database store ────────────────────────────────────────────
Deno.test("store: database errors are thrown, conflicts ask for a new decision", async () => {
  const store = (error: unknown, data: unknown = null) =>
    createPaymentStore({ rpc: () => Promise.resolve({ data, error }) });
  const apply = (s: PaymentStore) =>
    s.apply({ eventId: "e", eventType: "t", entityId: null, entityType: "t", payload: {} }, { kind: "ignore", reason: "x" }, null, []);
  await assertRejects(() => apply(store({ message: "boom" })), Error, "boom");
  await assertRejects(() => apply(store(null, null)));
  assertEquals(await apply(store({ message: "stale_state" })), "stale");
  assertEquals(await apply(store({ message: "duplicate key", code: "23505" })), "stale");
  assertEquals(await apply(store(null, "duplicate")), "duplicate");
});

// ── Cancelling at the provider ────────────────────────────────
Deno.test("cancel: succeeds only when the provider confirms it", async () => {
  const run = async (replies: (Response | Error)[]) => {
    const calls: string[] = [];
    const fakeFetch = ((url: string) => {
      calls.push(url);
      const r = replies.shift()!;
      return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
    }) as unknown as typeof fetch;
    return { ok: await cancelAtProvider("sub_1", "auth", "https://provider.test", fakeFetch), calls };
  };
  const res = (status: number, state?: string) => new Response(JSON.stringify({ status: state }), { status });

  assertEquals(await run([res(200, "cancelled")]), { ok: true, calls: ["https://provider.test/subscriptions/sub_1/cancel"] });
  assertFalse((await run([res(500), res(200, "active")])).ok);
  assertFalse((await run([res(401), res(401)])).ok);
  assertFalse((await run([new Error("offline"), new Error("offline")])).ok);
  assertFalse((await run([res(200, "active"), res(200, "active")])).ok);
  // Already cancelled earlier, or the reply to the first call was lost.
  assert((await run([res(400), res(200, "cancelled")])).ok);
  assert((await run([new Error("timeout"), res(200, "cancelled")])).ok);
});

Deno.test("a lower plan is refused, the same or a higher plan is not", () => {
  assertEquals(lowerPlanRefusal(["free"], "essential"), null);
  assertEquals(lowerPlanRefusal(["essential", "essential"], "premium"), null);
  assertEquals(lowerPlanRefusal(["premium"], "premium"), null);
  assertEquals(lowerPlanRefusal([undefined, null, "unknown"], "essential"), null);
  assert(lowerPlanRefusal(["premium"], "essential")?.includes("Professional plan"));
  // The highest plan held counts, for example a paused subscription.
  assert(lowerPlanRefusal(["free", "essential", "ultimate"], "premium")?.includes("Agency plan"));
});

// deno-lint-ignore no-explicit-any
function plansDb(profile: any, subs: any) {
  const query = (result: unknown) => {
    // deno-lint-ignore no-explicit-any
    const q: any = { select: () => q, eq: () => q, in: () => Promise.resolve(result), maybeSingle: () => Promise.resolve(result) };
    return q;
  };
  return { from: (table: string) => query(table === "users_profile" ? profile : subs) };
}

Deno.test("held plans come from the profile and the subscriptions; a read error stops the sale", async () => {
  const ok = { data: { plan: "free" }, error: null };
  assertEquals(await readHeldPlans(plansDb(ok, { data: [{ plan: "premium" }], error: null }), "u1"), ["free", "premium"]);
  assertEquals(await readHeldPlans(plansDb({ data: null, error: null }, { data: [], error: null }), "u1"), [undefined]);
  await assertRejects(() => readHeldPlans(plansDb(ok, { data: null, error: { message: "down" } }), "u1"));
  await assertRejects(() => readHeldPlans(plansDb({ data: null, error: { message: "down" } }, { data: [], error: null }), "u1"));
});

Deno.test("the payment limit is counted per user and fails closed", async () => {
  // deno-lint-ignore no-explicit-any
  const calls: any[] = [];
  const db = (result: unknown) => ({ rpc: (name: string, args: unknown) => (calls.push([name, args]), Promise.resolve(result)) });
  assertEquals(await checkPaymentLimit(db({ data: { allowed: true }, error: null }), "u1"), "allowed");
  assertEquals(await checkPaymentLimit(db({ data: { allowed: false }, error: null }), "u1"), "limited");
  assertEquals(await checkPaymentLimit(db({ data: null, error: { message: "down" } }), "u1"), "failed");
  assertEquals(await checkPaymentLimit(db({ data: null, error: null }), "u1"), "failed");
  assertEquals(calls[0][0], "check_rate_limit");
  assertEquals(calls[0][1].p_identifier, "user:u1");
});

// ── GST ───────────────────────────────────────────────────────
Deno.test("GST: an inclusive price splits into taxable value and GST in whole paise, half up", () => {
  assertEquals(splitInclusiveGst(11800), { base: 10000, gst: 1800 });
  assertEquals(splitInclusiveGst(159900), { base: 135508, gst: 24392 });
  assertEquals(splitInclusiveGst(0), { base: 0, gst: 0 });
  // 59 paise is exactly 50 + 9; 60 / 1.18 = 50.85 rounds to 51; 100 / 1.18 = 84.75 rounds to 85.
  assertEquals(splitInclusiveGst(59), { base: 50, gst: 9 });
  assertEquals(splitInclusiveGst(60), { base: 51, gst: 9 });
  assertEquals(splitInclusiveGst(100), { base: 85, gst: 15 });
  // A charge made under the old GST-on-top rule still splits back exactly, for old invoices.
  assertEquals(splitInclusiveGst(188682), { base: 159900, gst: 28782 });
  for (const bad of [99.5, -1, Number.NaN, 2 ** 60]) {
    let threw = false;
    try {
      splitInclusiveGst(bad);
    } catch {
      threw = true;
    }
    assert(threw, String(bad));
  }
});

Deno.test("GST: every plan price holds its GST inside it, and the invoice carries the same split", () => {
  for (const plan of ["essential", "premium", "ultimate"]) {
    for (const interval of ["monthly", "yearly"]) {
      const price = getPlanPrice(plan, interval)!;
      assertEquals(splitInclusiveGst(price.amount), { base: price.base, gst: price.gst });
      assertEquals(invoiceGst(price.amount), { base_amount: price.base, gst_amount: price.gst, gst_percent: 18 });
    }
  }
  assertEquals(invoiceGst(1.5), {});
});

// ── Prices ────────────────────────────────────────────────────
Deno.test("prices: the charge is exactly the client's shown price; GST is inside it, never on top (ADR-036)", () => {
  // plan, interval, name, shown price = charge, taxable value, GST included
  const table: [string, string, string, number, number, number][] = [
    ["essential", "monthly", "Essential", 159900, 135508, 24392],
    ["premium", "monthly", "Professional", 399900, 338898, 61002],
    ["ultimate", "monthly", "Agency", 859900, 728729, 131171],
    ["essential", "yearly", "Essential", 1534800, 1300678, 234122],
    ["premium", "yearly", "Professional", 3838800, 3253220, 585580],
    ["ultimate", "yearly", "Agency", 8254800, 6995593, 1259207],
  ];
  for (const [plan, interval, name, amount, base, gst] of table) {
    const p = getPlanPrice(plan, interval)!;
    assertEquals([p.name, p.amount, p.base, p.gst, p.interval], [name, amount, base, gst, interval]);
    assertEquals(p.base + p.gst, p.amount);
    assertEquals(p.amount, PLAN_BASE_PRICES[plan][interval as "monthly" | "yearly"]);
  }
});

Deno.test("prices: yearly is 12 times the rounded monthly equivalent at 20% off", () => {
  for (const [plan, perMonth] of [["essential", 127900], ["premium", 319900], ["ultimate", 687900]] as const) {
    const monthly = getPlanPrice(plan, "monthly")!.amount;
    assertEquals(getPlanPrice(plan, "yearly")!.amount, perMonth * 12);
    // The rounded equivalent is within one rupee of exactly 80%.
    assert(Math.abs(perMonth - monthly * 0.8) <= 100);
  }
});

Deno.test("prices: unknown plans and intervals are refused, missing interval is monthly", () => {
  assertEquals(getPlanPrice("free"), null);
  assertEquals(getPlanPrice("enterprise", "monthly"), null);
  assertEquals(getPlanPrice("essential", "weekly"), null);
  assertEquals(getPlanPrice("essential", "constructor"), null);
  assertEquals(getPlanPrice("essential")?.interval, "monthly");
  assertEquals(getPlanPrice("essential", null)?.interval, "monthly");
  assertEquals(billingInterval("yearly"), "yearly");
  assertEquals(billingInterval(""), null);
  assertEquals(billingInterval(1), null);
});

// ── Yearly payments ───────────────────────────────────────────
Deno.test("yearly: an order lasts 365 days and must be paid at the yearly price", () => {
  const yearly = row({ amount: 1534800, billing_cycle: "yearly" });
  const a = decideEvent(captured({ amount: 1534800 }), ctx({ sub: yearly }));
  assert(a.kind === "activate");
  assertEquals(a.periodEnd, iso(T0 + 365 * 86400));
  assertEquals(periodSeconds("monthly"), 30 * 86400);
  // A yearly row that holds the monthly amount is refused.
  assertEquals(
    reason(decideEvent(captured(), ctx({ sub: row({ billing_cycle: "yearly" }) }))),
    "reject:plan_price_mismatch",
  );
  // Older rows without an interval are monthly; an unknown interval is refused.
  assertEquals(decideEvent(captured(), ctx({ sub: row({ billing_cycle: null }) })).kind, "activate");
  assertEquals(reason(decideEvent(captured(), ctx({ sub: row({ billing_cycle: "weekly" }) }))), "reject:unknown_plan");
});

Deno.test("yearly: the charge invoice names the interval and carries the GST split", () => {
  const sub = recurring({ amount: 1534800, billing_cycle: "yearly" });
  const a = decideEvent(subEvent("subscription.charged", { current_end: undefined }, { amount: 1534800 }), ctx({ sub }));
  assert(a.kind === "activate" && a.invoice);
  assertEquals(a.invoice.description, "Essential Plan - Yearly subscription");
  assertEquals(a.invoice.metadata, { base_amount: 1300678, gst_amount: 234122, gst_percent: 18 });
  assertEquals(a.periodEnd, iso(T0 + 365 * 86400));
});

Deno.test("renewal: an older subscription keeps its agreed price", () => {
  const old = recurring({ status: "active", amount: 99900, razorpay_payment_id: "pay_0", paid_at: iso(T0 - 1000) });
  const a = decideEvent(subEvent("subscription.charged", {}, { id: "pay_2", amount: 99900 }), ctx({ sub: old }));
  assertEquals(a.kind, "renew");
});

// ── Plan setup ────────────────────────────────────────────────
Deno.test("setup plans: only the exact service role key is accepted", async () => {
  const key = "service-role-key";
  assertEquals((await setupPlansRefusal(null, key, "rzp_test_1", {}))?.status, 401);
  assertEquals((await setupPlansRefusal("Bearer wrong", key, "rzp_test_1", {}))?.status, 401);
  assertEquals((await setupPlansRefusal(`Bearer ${key}x`, key, "rzp_test_1", {}))?.status, 401);
  assertEquals((await setupPlansRefusal(key, key, "rzp_test_1", {}))?.status, 401);
  assertEquals((await setupPlansRefusal("Bearer ", "", "rzp_test_1", {}))?.status, 401);
  assertEquals(await setupPlansRefusal(`Bearer ${key}`, key, "rzp_test_1", {}), null);
  assertEquals(await setupPlansRefusal(`bearer ${key}`, key, "rzp_test_1", null), null);
  assertEquals((await setupPlansRefusal(`Bearer ${key}`, key, "", {}))?.status, 503);
  assert(await secretsMatch("a", "a"));
  assertFalse(await secretsMatch("a", "b"));
  assertFalse(await secretsMatch("", ""));
});

Deno.test("setup plans: live keys need confirmLive true", async () => {
  const ok = "Bearer k";
  assertEquals((await setupPlansRefusal(ok, "k", "rzp_live_1", {}))?.status, 409);
  assertEquals((await setupPlansRefusal(ok, "k", "rzp_live_1", { confirmLive: "true" }))?.status, 409);
  assertEquals((await setupPlansRefusal(ok, "k", "rzp_live_1", null))?.status, 409);
  assertEquals(await setupPlansRefusal(ok, "k", "rzp_live_1", { confirmLive: true }), null);
  // A wrong key is refused before anything about live mode is said.
  assertEquals((await setupPlansRefusal("Bearer x", "k", "rzp_live_1", { confirmLive: true }))?.status, 401);
  assertEquals(razorpayMode("rzp_live_1"), "live");
  assertEquals(razorpayMode("rzp_test_1"), "test");
});

Deno.test("setup plans: six plans; a matching active plan is kept, anything else is created", () => {
  const r = (plan_key: string, interval: string | null, over: Record<string, unknown> = {}) => ({
    plan_key,
    interval,
    amount: getPlanPrice(plan_key, interval ?? "monthly")!.amount,
    razorpay_plan_id: `plan_${plan_key}_${interval}`,
    is_active: true,
    ...over,
  });
  const steps = planSetupSteps([]);
  assertEquals(steps.length, 6);
  assertEquals(steps.map((s) => `${s.plan}/${s.interval}/${s.action}`), [
    "essential/monthly/create",
    "essential/yearly/create",
    "premium/monthly/create",
    "premium/yearly/create",
    "ultimate/monthly/create",
    "ultimate/yearly/create",
  ]);
  const all = ["essential", "premium", "ultimate"].flatMap((p) => [r(p, "monthly"), r(p, "yearly")]);
  assert(planSetupSteps(all).every((s) => s.action === "exists"));
  const actions = (rows: ReturnType<typeof r>[]) => planSetupSteps(rows).filter((s) => s.action === "create").map((s) => `${s.plan}/${s.interval}`);
  // An older price, the retired GST-on-top price, an inactive row, a missing provider plan, a row for the other interval.
  assertEquals(actions([...all.slice(1), r("essential", "monthly", { amount: 99900 })]), ["essential/monthly"]);
  assertEquals(actions([...all.slice(1), r("essential", "monthly", { amount: 188682 })]), ["essential/monthly"]);
  assertEquals(actions([...all.slice(1), r("essential", "monthly", { is_active: false })]), ["essential/monthly"]);
  assertEquals(actions([...all.slice(1), r("essential", "monthly", { razorpay_plan_id: null })]), ["essential/monthly"]);
  assertEquals(actions([...all.slice(1), r("essential", "yearly", { razorpay_plan_id: "x" })]), ["essential/monthly"]);
  // Older rows without an interval count as monthly.
  assertEquals(actions([...all.slice(1), r("essential", null)]), []);
});

Deno.test("setup plans: provider body charges the shown price for the interval, with no GST on top", () => {
  assertEquals(providerPlanBody("premium", "monthly"), {
    period: "monthly",
    interval: 1,
    item: { name: "SocioVik Professional (Monthly)", amount: 399900, currency: "INR", description: "Monthly plan, price includes 18% GST" },
  });
  assertEquals(providerPlanBody("ultimate", "yearly").period, "yearly");
  assertEquals(providerPlanBody("ultimate", "yearly").item.amount, 8254800);
  let threw = false;
  try {
    providerPlanBody("enterprise", "monthly");
  } catch {
    threw = true;
  }
  assert(threw);
});
