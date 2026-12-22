// Payment rules shared by razorpay-payments and razorpay-webhook.
// Decisions are pure. Saving is done by the apply_payment_event database
// function, which runs in one transaction and re-checks the state used here.

export interface PlanPrice {
  amount: number; // paise
  name: string;
}

export const CURRENCY = "INR";
export const PLAN_PRICES: Record<string, PlanPrice> = {
  essential: { amount: 99900, name: "Essential" },
  premium: { amount: 249900, name: "Premium" },
  ultimate: { amount: 499900, name: "Ultimate" },
};

// ── GST ───────────────────────────────────────────────────────
/** Plan prices include GST at this rate. Nothing is added at checkout. */
export const GST_PERCENT = 18;

/** Splits a GST-inclusive amount in paise into the base amount and the GST in it. */
export function splitInclusiveGst(amount: number): { base: number; gst: number } {
  if (!Number.isInteger(amount) || amount < 0) throw new Error("Amount must be a whole number of paise");
  const base = Math.round((amount * 100) / (100 + GST_PERCENT));
  return { base, gst: amount - base };
}

/** Looks up a plan by key; safe for user input such as "constructor". */
export function getPlanPrice(plan: unknown): PlanPrice | null {
  return typeof plan === "string" && Object.hasOwn(PLAN_PRICES, plan) ? PLAN_PRICES[plan] : null;
}

const PLAN_ORDER = ["free", "essential", "premium", "ultimate"];

/** Explains why a lower plan cannot be bought, or returns null when the checkout may go on. */
export function lowerPlanRefusal(heldPlans: unknown[], requested: string): string | null {
  const rank = Math.max(0, ...heldPlans.map((plan) => PLAN_ORDER.indexOf(String(plan))));
  if (PLAN_ORDER.indexOf(requested) >= rank) return null;
  const held = PLAN_PRICES[PLAN_ORDER[rank]].name;
  return `You are on the ${held} plan, and moving to a lower plan is not available online. ` +
    "You have not been charged. Please contact support.";
}

/** Reads the plans the user holds now. Throws when they cannot be read, so nothing is sold on a guess. */
export async function readHeldPlans(db: any, userId: string): Promise<unknown[]> {
  const [profile, subs] = await Promise.all([
    db.from("users_profile").select("plan").eq("id", userId).maybeSingle(),
    db.from("subscriptions").select("plan").eq("user_id", userId).in("status", ["active", "paused"]),
  ]);
  const error = profile.error ?? subs.error;
  if (error) throw new Error(error.message);
  return [profile.data?.plan, ...(subs.data ?? []).map((row: { plan: string }) => row.plan)];
}

/** Counts one payment request for a signed-in user. "failed" means the check itself did not work. */
export async function checkPaymentLimit(db: any, userId: string): Promise<"allowed" | "limited" | "failed"> {
  const { data, error } = await db.rpc("check_rate_limit", {
    p_identifier: `user:${userId}`,
    p_function_name: "razorpay-payments",
    p_max_requests: 10,
    p_window_seconds: 60,
  });
  if (error || typeof data?.allowed !== "boolean") {
    console.error(`[Razorpay Payments] Rate limit check failed: ${error?.message ?? "no result"}`);
    return "failed";
  }
  return data.allowed ? "allowed" : "limited";
}

const PERIOD_MS = 30 * 24 * 60 * 60 * 1000;

export interface SubscriptionRow {
  id: string;
  user_id: string;
  plan: string;
  status: string;
  amount: number | null;
  currency: string | null;
  razorpay_order_id: string | null;
  razorpay_subscription_id: string | null;
  razorpay_payment_id: string | null;
  paid_at: string | null;
}

export interface InvoiceInput {
  razorpayInvoiceId: string | null;
  razorpayInvoiceNumber?: string | null;
  invoiceNumber: string;
  amount: number;
  currency: string;
  status: "paid" | "issued" | "failed";
  paidAt: string | null;
  downloadUrl?: string | null;
  description?: string;
  metadata?: Record<string, unknown>;
}

interface Grant {
  paymentId: string;
  paidAt: string;
  periodStart: string;
  periodEnd: string;
  invoice?: InvoiceInput;
}

export type PaymentAction =
  | { kind: "ignore"; reason: string }
  | { kind: "reject"; reason: string }
  | ({ kind: "activate" | "renew" } & Grant)
  | { kind: "end"; status: "cancelled" | "expired"; downgrade: boolean }
  | { kind: "set_status"; status: "active" | "paused" }
  | { kind: "payment_failed"; invoice: InvoiceInput }
  | { kind: "invoice"; invoice: InvoiceInput };

/** What our own database says at the moment of the decision. */
export interface PaymentContext {
  /** Our record for the order or subscription named in the event. */
  sub: SubscriptionRow | null;
  /** The same user's other active or paused subscriptions. */
  others: SubscriptionRow[];
  /** True when this payment already gave credits. */
  paymentGranted: boolean;
  /** Plan key our registry holds for the provider's plan ID, if any. */
  registryPlan: string | null;
}

const ignore = (reason: string): PaymentAction => ({ kind: "ignore", reason });
const reject = (reason: string): PaymentAction => ({ kind: "reject", reason });
const isoFromSeconds = (s: number) => new Date(s * 1000).toISOString();

export function isHeld(status: string): boolean {
  return status === "active" || status === "paused";
}

/** Older rows hold a payment ID in this column; only sub_ IDs are recurring. */
export function isRecurringId(id: string | null | undefined): id is string {
  return typeof id === "string" && id.startsWith("sub_");
}

// ── Signature and event ID ────────────────────────────────────
async function toHex(buf: Promise<ArrayBuffer>): Promise<string> {
  return Array.from(new Uint8Array(await buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function signBody(rawBody: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toHex(crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
}

/** rawBody must be the exact text received, before any JSON parsing. */
export async function verifySignature(rawBody: string, signature: string, secret: string): Promise<boolean> {
  if (!secret || !signature) return false;
  const expected = await signBody(rawBody, secret);
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

/** The provider's event ID, or a hash of the body so a repeat keeps the same ID. */
export async function getEventId(headerValue: string | null, rawBody: string): Promise<string> {
  const id = headerValue?.trim();
  if (id) return id;
  return `body_${await toHex(crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawBody)))}`;
}

// ── Event decisions ───────────────────────────────────────────
const CAPTURE_EVENTS = ["payment.captured", "order.paid"];
const INVOICE_EVENTS = ["invoice.paid", "invoice.created", "invoice.updated"];

export interface EventLookup {
  orderId: string | null;
  subscriptionId: string | null;
  paymentId: string | null;
  providerPlanId: string | null;
}

export function getLookup(event: any): EventLookup {
  const type = String(event?.event ?? "");
  const payment = event?.payload?.payment?.entity;
  const subscription = event?.payload?.subscription?.entity;
  const invoice = event?.payload?.invoice?.entity;
  const none: EventLookup = { orderId: null, subscriptionId: null, paymentId: null, providerPlanId: null };
  if (type.startsWith("subscription.")) {
    return {
      ...none,
      subscriptionId: subscription?.id ?? null,
      paymentId: payment?.id ?? null,
      providerPlanId: subscription?.plan_id ?? null,
    };
  }
  if (type.startsWith("invoice.")) {
    return { ...none, orderId: invoice?.order_id ?? null, subscriptionId: invoice?.subscription_id ?? null };
  }
  return { ...none, orderId: payment?.order_id ?? null, paymentId: payment?.id ?? null };
}

/** Compares a payment with our record. Returns the problem, or null when it matches. */
function findMismatch(payment: any, notes: any, sub: SubscriptionRow, checkPlanPrice: boolean): string | null {
  if (payment.status !== "captured") return "payment_not_captured";
  if (payment.currency !== sub.currency) return "currency_mismatch";
  if (!Number.isInteger(sub.amount) || payment.amount !== sub.amount) return "amount_mismatch";
  const price = getPlanPrice(sub.plan);
  if (!price) return "unknown_plan";
  if (checkPlanPrice && (payment.amount !== price.amount || payment.currency !== CURRENCY)) return "plan_price_mismatch";
  if (notes?.plan && notes.plan !== sub.plan) return "plan_mismatch";
  if (notes?.user_id && notes.user_id !== sub.user_id) return "user_mismatch";
  if (!Number.isFinite(payment.created_at)) return "missing_payment_time";
  return null;
}

function hasNewerPlan(others: SubscriptionRow[], paidAtSeconds: number): boolean {
  return others.some((o) => o.paid_at !== null && Date.parse(o.paid_at) > paidAtSeconds * 1000);
}

export function endSubscription(
  sub: SubscriptionRow,
  others: SubscriptionRow[],
  status: "cancelled" | "expired",
): PaymentAction {
  if (sub.status === "cancelled" || sub.status === "expired") return ignore("already_ended");
  // The plan is removed only when the subscription that ended is the one in use.
  return { kind: "end", status, downgrade: isHeld(sub.status) && others.length === 0 };
}

function decideOrderPaid(event: any, ctx: PaymentContext): PaymentAction {
  const payment = event.payload?.payment?.entity;
  if (!payment?.id) return reject("missing_payment");
  if (!ctx.sub) return payment.invoice_id ? ignore("handled_by_subscription_event") : reject("unknown_order");
  const sub = ctx.sub;
  if (ctx.paymentGranted || sub.razorpay_payment_id === payment.id) return ignore("payment_already_applied");
  if (sub.status !== "pending") return reject("order_not_pending");
  const mismatch = findMismatch(payment, payment.notes, sub, true);
  if (mismatch) return reject(mismatch);
  if (hasNewerPlan(ctx.others, payment.created_at)) return reject("older_than_current_plan");
  const paidAt = isoFromSeconds(payment.created_at);
  return {
    kind: "activate",
    paymentId: payment.id,
    paidAt,
    periodStart: paidAt,
    periodEnd: isoFromSeconds(payment.created_at + PERIOD_MS / 1000),
  };
}

function decideCharged(event: any, ctx: PaymentContext): PaymentAction {
  const payment = event.payload?.payment?.entity;
  const provider = event.payload?.subscription?.entity;
  if (!payment?.id || !provider?.id) return reject("missing_payment");
  if (!ctx.sub) return reject("unknown_subscription");
  const sub = ctx.sub;
  if (ctx.paymentGranted || sub.razorpay_payment_id === payment.id) return ignore("payment_already_applied");
  if (sub.status !== "pending" && !isHeld(sub.status)) return reject("subscription_not_active");
  const first = sub.status === "pending" || !sub.razorpay_payment_id;
  if (ctx.registryPlan && ctx.registryPlan !== sub.plan) return reject("plan_mismatch");
  // A renewal keeps the price agreed at the start, so only a first charge is compared with today's price.
  const mismatch = findMismatch(payment, provider.notes, sub, first);
  if (mismatch) return reject(mismatch);
  if (first && hasNewerPlan(ctx.others, payment.created_at)) return reject("older_than_current_plan");

  const paidAt = isoFromSeconds(payment.created_at);
  const start = provider.current_start ?? payment.created_at;
  return {
    kind: first ? "activate" : "renew",
    paymentId: payment.id,
    paidAt,
    periodStart: isoFromSeconds(start),
    periodEnd: isoFromSeconds(provider.current_end ?? start + PERIOD_MS / 1000),
    invoice: {
      razorpayInvoiceId: payment.invoice_id ?? null,
      invoiceNumber: `INV-${payment.id}`,
      amount: payment.amount,
      currency: payment.currency,
      status: "paid",
      paidAt,
      description: `${PLAN_PRICES[sub.plan].name} Plan - Monthly subscription`,
    },
  };
}

function decideInvoice(event: any, ctx: PaymentContext): PaymentAction {
  const invoice = event.payload?.invoice?.entity;
  if (!invoice?.id || !ctx.sub) return ignore("unknown_invoice");
  if (!Number.isInteger(invoice.amount) || !invoice.currency) return reject("invalid_invoice");
  const paid = invoice.status === "paid";
  const paidAt = invoice.paid_at ?? event.created_at;
  return {
    kind: "invoice",
    invoice: {
      razorpayInvoiceId: invoice.id,
      razorpayInvoiceNumber: invoice.invoice_number ?? null,
      invoiceNumber: `INV-${invoice.id}`,
      amount: invoice.amount,
      currency: invoice.currency,
      status: paid ? "paid" : "issued",
      paidAt: paid && Number.isFinite(paidAt) ? isoFromSeconds(paidAt) : null,
      downloadUrl: invoice.short_url ?? null,
    },
  };
}

export function decideEvent(event: any, ctx: PaymentContext): PaymentAction {
  const type = String(event?.event ?? "");
  const { sub, others } = ctx;

  if (CAPTURE_EVENTS.includes(type)) return decideOrderPaid(event, ctx);
  if (INVOICE_EVENTS.includes(type)) return decideInvoice(event, ctx);

  switch (type) {
    case "subscription.charged":
      return decideCharged(event, ctx);
    case "subscription.activated":
      // The matching subscription.charged event carries the payment and gives the credits.
      return ignore("waiting_for_charge");
    case "payment.failed": {
      const payment = event.payload?.payment?.entity;
      // A late failure must not touch a subscription that has since been paid.
      if (!payment?.id || !sub || sub.status !== "pending") return ignore("no_pending_order");
      return {
        kind: "payment_failed",
        invoice: {
          razorpayInvoiceId: null,
          invoiceNumber: `INV-FAILED-${payment.id}`,
          amount: sub.amount ?? 0,
          currency: sub.currency ?? CURRENCY,
          status: "failed",
          paidAt: null,
          metadata: { error_code: payment.error_code ?? null, error_description: payment.error_description ?? null },
        },
      };
    }
    case "subscription.cancelled":
      return sub ? endSubscription(sub, others, "cancelled") : ignore("unknown_subscription");
    case "subscription.expired":
      return sub ? endSubscription(sub, others, "expired") : ignore("unknown_subscription");
    case "subscription.paused":
      return sub?.status === "active" ? { kind: "set_status", status: "paused" } : ignore("not_active");
    case "subscription.resumed":
      return sub?.status === "paused" ? { kind: "set_status", status: "active" } : ignore("not_paused");
    default:
      return ignore("not_handled");
  }
}

// ── Processing ────────────────────────────────────────────────
export interface EventRecord {
  eventId: string;
  eventType: string;
  entityId: string | null;
  entityType: string;
  payload: unknown;
}

/** "duplicate": the event was already handled. "stale": our data changed since it was read. */
export type ApplyResult = "applied" | "duplicate" | "stale";

export interface PaymentStore {
  findSubscription(column: "razorpay_order_id" | "razorpay_subscription_id", value: string): Promise<SubscriptionRow | null>;
  listOthers(userId: string, exceptId: string): Promise<SubscriptionRow[]>;
  isPaymentGranted(paymentId: string): Promise<boolean>;
  getRegistryPlan(providerPlanId: string): Promise<string | null>;
  /** Saves the event and its effect together, or neither. */
  apply(
    record: EventRecord,
    action: PaymentAction,
    sub: SubscriptionRow | null,
    others: SubscriptionRow[],
  ): Promise<ApplyResult>;
}

export interface ProcessResult {
  result: "applied" | "duplicate";
  action: PaymentAction;
  userId: string | null;
}

/** Throws when nothing was saved, so the caller can answer 5xx and the event is sent again. */
export async function processEvent(store: PaymentStore, eventId: string, event: any): Promise<ProcessResult> {
  const lookup = getLookup(event);
  const type = String(event?.event ?? "unknown");
  const entityType = type.split(".")[0];
  const record: EventRecord = {
    eventId,
    eventType: type,
    entityId: event?.payload?.[entityType]?.entity?.id ?? lookup.paymentId,
    entityType,
    payload: event,
  };

  for (let attempt = 0; attempt < 3; attempt++) {
    let sub: SubscriptionRow | null = null;
    if (lookup.subscriptionId) sub = await store.findSubscription("razorpay_subscription_id", lookup.subscriptionId);
    if (!sub && lookup.orderId) sub = await store.findSubscription("razorpay_order_id", lookup.orderId);
    const others = sub ? await store.listOthers(sub.user_id, sub.id) : [];
    const action = decideEvent(event, {
      sub,
      others,
      paymentGranted: lookup.paymentId ? await store.isPaymentGranted(lookup.paymentId) : false,
      registryPlan: lookup.providerPlanId ? await store.getRegistryPlan(lookup.providerPlanId) : null,
    });
    const result = await store.apply(record, action, sub, others);
    if (result !== "stale") return { result, action, userId: sub?.user_id ?? null };
  }
  throw new Error("Payment data kept changing while the event was processed");
}

const SUBSCRIPTION_COLUMNS =
  "id, user_id, plan, status, amount, currency, razorpay_order_id, razorpay_subscription_id, razorpay_payment_id, paid_at";

/** Store backed by the Supabase service client. Every database error is thrown. */
export function createPaymentStore(db: any): PaymentStore {
  const read = async (query: any): Promise<any> => {
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return data;
  };
  return {
    findSubscription: (column, value) =>
      read(db.from("subscriptions").select(SUBSCRIPTION_COLUMNS).eq(column, value).maybeSingle()),
    listOthers: (userId, exceptId) =>
      read(
        db.from("subscriptions").select(SUBSCRIPTION_COLUMNS).eq("user_id", userId)
          .in("status", ["active", "paused"]).neq("id", exceptId),
      ),
    isPaymentGranted: async (paymentId) =>
      (await read(db.from("payment_events").select("id").eq("granted_payment_id", paymentId).maybeSingle())) !== null,
    getRegistryPlan: async (planId) =>
      (await read(db.from("razorpay_plans").select("plan_key").eq("razorpay_plan_id", planId).limit(1).maybeSingle()))
        ?.plan_key ?? null,
    apply: async (record, action, sub, others) => {
      const { data, error } = await db.rpc("apply_payment_event", {
        p_event_id: record.eventId,
        p_event_type: record.eventType,
        p_entity_id: record.entityId,
        p_entity_type: record.entityType,
        p_payload: record.payload,
        p_action: action,
        p_subscription_id: sub?.id ?? null,
        p_expected_status: sub?.status ?? null,
        p_expected_payment_id: sub?.razorpay_payment_id ?? null,
        p_expected_others: others.map((o) => o.id),
      });
      if (error) {
        // 23505: another event for the same payment was saved at the same moment.
        if (error.code === "23505" || String(error.message).includes("stale_state")) return "stale";
        throw new Error(error.message);
      }
      if (data !== "applied" && data !== "duplicate") throw new Error("Unexpected result while saving the payment event");
      return data;
    },
  };
}

// ── Cancelling at the provider ────────────────────────────────
const ENDED_AT_PROVIDER = ["cancelled", "completed", "expired"];

/** True only when the provider confirms that the subscription will not charge again. */
export async function cancelAtProvider(
  subscriptionId: string,
  authHeader: string,
  apiBase: string,
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  const url = `${apiBase}/subscriptions/${encodeURIComponent(subscriptionId)}`;
  const headers = { Authorization: authHeader, "Content-Type": "application/json" };
  const confirmsEnd = async (res: Response) => {
    const body = await res.json().catch(() => null);
    return res.ok && ENDED_AT_PROVIDER.includes(body?.status);
  };
  try {
    const res = await fetchFn(`${url}/cancel`, {
      method: "POST",
      headers,
      body: JSON.stringify({ cancel_at_cycle_end: false }),
    });
    if (await confirmsEnd(res)) return true;
  } catch {
    // The request may still have arrived; the status check below settles it.
  }
  try {
    // Cancelling twice is an error at the provider, so check the real state.
    return await confirmsEnd(await fetchFn(url, { headers }));
  } catch {
    return false;
  }
}

// ── Plan setup at the provider ────────────────────────────────
export type RazorpayMode = "test" | "live";

export function razorpayMode(keyId: string): RazorpayMode {
  return keyId.startsWith("rzp_live_") ? "live" : "test";
}

/** Compares two secrets in time that does not depend on where they differ. */
export async function secretsMatch(given: string, expected: string): Promise<boolean> {
  if (!given || !expected) return false;
  const digest = async (s: string) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/**
 * Decides whether a plan setup request may run. Only the service role key is accepted;
 * live keys also need confirmLive: true in the body.
 */
export async function setupPlansRefusal(
  authHeader: string | null,
  serviceKey: string,
  keyId: string,
  body: unknown,
): Promise<{ status: 401 | 409 | 503; error: string } | null> {
  const token = /^Bearer\s+(.+)$/i.exec(authHeader?.trim() ?? "")?.[1]?.trim() ?? "";
  if (!(await secretsMatch(token, serviceKey))) return { status: 401, error: "Unauthorized" };
  if (!keyId) return { status: 503, error: "Payment provider keys are not set" };
  const confirmed = typeof body === "object" && body !== null && (body as { confirmLive?: unknown }).confirmLive === true;
  if (razorpayMode(keyId) === "live" && !confirmed) {
    return { status: 409, error: "Live keys are set. Send confirmLive: true to create live plans." };
  }
  return null;
}

export interface RegistryRow {
  plan_key: string;
  amount: number | null;
  razorpay_plan_id: string | null;
  is_active: boolean | null;
}

/** For each paid plan: keep it when an active row already has today's price and a provider plan, otherwise create it. */
export function planSetupSteps(rows: RegistryRow[]): { plan: string; action: "exists" | "create" }[] {
  return Object.entries(PLAN_PRICES).map(([plan, price]) => ({
    plan,
    action: rows.some((r) => r.plan_key === plan && r.is_active === true && r.amount === price.amount && !!r.razorpay_plan_id)
      ? "exists"
      : "create",
  }));
}

/** Body for the provider's create plan call. */
export function providerPlanBody(plan: string) {
  const price = PLAN_PRICES[plan];
  return {
    period: "monthly",
    interval: 1,
    item: {
      name: `SocioVik ${price.name}`,
      amount: price.amount,
      currency: CURRENCY,
      description: `Monthly plan, price includes ${GST_PERCENT}% GST`,
    },
  };
}
