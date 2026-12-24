import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  billingInterval,
  cancelAtProvider,
  checkPaymentLimit,
  createPaymentStore,
  CURRENCY,
  endSubscription,
  getPlanPrice,
  isRecurringId,
  lowerPlanRefusal,
  planSetupSteps,
  providerPlanBody,
  razorpayMode,
  readHeldPlans,
  setupPlansRefusal,
  type SubscriptionRow,
} from "../_shared/payments.ts";
import { parsePlanAccess } from "../_shared/plan_access.ts";
import { buildInvoicePdf, invoiceFileName, loadOwnInvoice, sellerFromEnv } from "../_shared/invoice.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const RAZORPAY_KEY_ID = Deno.env.get("RAZORPAY_KEY_ID") ?? "";
const RAZORPAY_KEY_SECRET = Deno.env.get("RAZORPAY_KEY_SECRET") ?? "";

const RAZORPAY_API = "https://api.razorpay.com/v1";
const AUTH_HEADER = `Basic ${btoa(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`)}`;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

/** Creates an order and checks that the provider returned the amount we asked for. */
async function createOrder(amount: number, notes: Record<string, string>): Promise<{ id: string } | null> {
  const res = await fetch(`${RAZORPAY_API}/orders`, {
    method: "POST",
    headers: { Authorization: AUTH_HEADER, "Content-Type": "application/json" },
    body: JSON.stringify({ amount, currency: CURRENCY, notes }),
  });
  const order = await res.json().catch(() => null);
  if (!res.ok || !order?.id || order.amount !== amount || order.currency !== CURRENCY) {
    console.error(`[Razorpay Payments] Order failed: HTTP ${res.status} ${order?.error?.description ?? ""}`);
    return null;
  }
  return order;
}

/** Returns the refusal for a user who sent too many payment requests, or null. */
async function limitRefusal(db: any, userId: string): Promise<Response | null> {
  const limit = await checkPaymentLimit(db, userId);
  if (limit === "limited") return json({ error: "Too many payment requests. Please wait a minute and try again." }, 429);
  if (limit === "failed") return json({ error: "Payments are temporarily unavailable. You have not been charged. Please try again." }, 503);
  return null;
}

/** Returns the refusal when the plan is lower than the one the user holds, or null. */
async function downgradeRefusal(db: any, userId: string, plan: string): Promise<Response | null> {
  try {
    const refusal = lowerPlanRefusal(await readHeldPlans(db, userId), plan);
    return refusal ? json({ error: refusal, code: "LOWER_PLAN" }, 409) : null;
  } catch (err) {
    console.error(`[Razorpay Payments] Plan check failed: ${err instanceof Error ? err.message : err}`);
    return json({ error: "Your current plan could not be checked. You have not been charged. Please try again." }, 500);
  }
}

/** Creates the missing provider plans (each plan, monthly and yearly) and saves them. Safe to run again. */
async function setupPlans(db: any) {
  const mode = razorpayMode(RAZORPAY_KEY_ID);
  const { data: rows, error } = await db.from("razorpay_plans").select("plan_key, interval, amount, razorpay_plan_id, is_active");
  if (error) throw new Error(error.message);

  const results: { plan: string; interval: string; status: "created" | "exists" | "failed"; mode: string }[] = [];
  for (const step of planSetupSteps(rows ?? [])) {
    const done = (status: "created" | "exists" | "failed") =>
      results.push({ plan: step.plan, interval: step.interval, status, mode });
    if (step.action === "exists") {
      done("exists");
      continue;
    }
    const price = getPlanPrice(step.plan, step.interval)!;
    const res = await fetch(`${RAZORPAY_API}/plans`, {
      method: "POST",
      headers: { Authorization: AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify(providerPlanBody(step.plan, step.interval)),
    });
    const created = await res.json().catch(() => null);
    if (!res.ok || !created?.id || created.item?.amount !== price.amount) {
      console.error(`[Razorpay Payments] Plan ${step.plan}/${step.interval} not created: HTTP ${res.status} ${created?.error?.description ?? ""}`);
      done("failed");
      continue;
    }
    // Saves the new plan and retires the older one for the same plan and interval in one step.
    // Old rows are kept so renewals of older subscriptions are still recognised.
    const { error: saveError } = await db.rpc("register_razorpay_plan", {
      p_plan_key: step.plan,
      p_interval: step.interval,
      p_razorpay_plan_id: created.id,
      p_razorpay_item_id: created.item?.id ?? null,
      p_amount: price.amount,
      p_currency: CURRENCY,
    });
    if (saveError) {
      console.error(`[Razorpay Payments] Plan ${step.plan}/${step.interval} created as ${created.id} but not saved: ${saveError.message}`);
      done("failed");
      continue;
    }
    done("created");
  }
  return results;
}

/**
 * Price fields sent to the browser, so it shows the same numbers that are charged.
 * amount is the shown price; baseAmount and gstAmount are the taxable value and GST inside it.
 */
function priceFields(price: NonNullable<ReturnType<typeof getPlanPrice>>) {
  return { amount: price.amount, baseAmount: price.base, gstAmount: price.gst, interval: price.interval, currency: CURRENCY };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  try {
    const db = createClient(SUPABASE_URL, SERVICE_KEY);
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/razorpay-payments\/?/, "");

    // ── Auth helper ────────────────────────────────────────────
    async function getUser() {
      const authHeader = req.headers.get("Authorization");
      if (!authHeader) return null;
      const { data: { user } } = await createClient(SUPABASE_URL, ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
      }).auth.getUser();
      return user;
    }

    // ════════════════════════════════════════════════════════════
    // POST /setup-plans — Create the provider plans (service role only)
    // ════════════════════════════════════════════════════════════
    if (req.method === "POST" && path === "setup-plans") {
      const body = await req.json().catch(() => ({}));
      const refusal = await setupPlansRefusal(req.headers.get("Authorization"), SERVICE_KEY ?? "", RAZORPAY_KEY_ID, body);
      if (refusal) return json({ error: refusal.error }, refusal.status);
      return json({ results: await setupPlans(db) });
    }

    // ════════════════════════════════════════════════════════════
    // POST /create-checkout — Create Razorpay order for checkout
    // ════════════════════════════════════════════════════════════
    if (req.method === "POST" && path === "create-checkout") {
      const user = await getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const limited = await limitRefusal(db, user.id);
      if (limited) return limited;

      const { plan, interval: rawInterval } = await req.json().catch(() => ({}));
      const interval = billingInterval(rawInterval);
      const planConfig = getPlanPrice(plan, interval);
      if (!interval || !planConfig) return json({ error: "Invalid plan" }, 400);

      const lowerPlan = await downgradeRefusal(db, user.id, plan);
      if (lowerPlan) return lowerPlan;

      const order = await createOrder(planConfig.amount, { user_id: user.id, plan, interval, type: "subscription" });
      if (!order) return json({ error: "The payment order could not be created. You have not been charged." }, 502);

      // The webhook activates this row when the order is paid. If it cannot be
      // saved, the order must not reach the browser: a payment would have no match.
      const { error: saveError } = await db.from("subscriptions").insert({
        user_id: user.id,
        razorpay_order_id: order.id,
        plan,
        status: "pending",
        amount: planConfig.amount,
        currency: CURRENCY,
        billing_cycle: interval,
      });
      if (saveError) {
        console.error(`[Razorpay Payments] Order ${order.id} not saved: ${saveError.message}`);
        return json({ error: "The payment order could not be saved. You have not been charged." }, 500);
      }

      return json({
        orderId: order.id,
        ...priceFields(planConfig),
        keyId: RAZORPAY_KEY_ID,
        plan,
        planName: planConfig.name,
      });
    }

    // ════════════════════════════════════════════════════════════
    // POST /create-subscription — Create Razorpay subscription
    // ════════════════════════════════════════════════════════════
    if (req.method === "POST" && path === "create-subscription") {
      const user = await getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const limited = await limitRefusal(db, user.id);
      if (limited) return limited;

      const { plan, interval: rawInterval } = await req.json().catch(() => ({}));
      const interval = billingInterval(rawInterval);
      const planConfig = getPlanPrice(plan, interval);
      if (!interval || !planConfig) return json({ error: "Invalid plan" }, 400);

      const lowerPlan = await downgradeRefusal(db, user.id, plan);
      if (lowerPlan) return lowerPlan;

      // Check for existing active subscription
      const { data: existingSub } = await db.from("subscriptions")
        .select("id, plan, status")
        .eq("user_id", user.id)
        .eq("status", "active")
        .maybeSingle();

      if (existingSub) {
        return new Response(JSON.stringify({ error: "Active subscription exists. Use upgrade or cancel first." }), {
          status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Try to find a Razorpay plan ID from registry
      const { data: razorpayPlan } = await db.from("razorpay_plans")
        .select("razorpay_plan_id, amount, currency")
        .eq("plan_key", plan)
        .eq("interval", interval)
        .eq("is_active", true)
        .maybeSingle();

      // A plan saved at an older price is never sold at today's price.
      if (
        !razorpayPlan?.razorpay_plan_id || razorpayPlan.amount !== planConfig.amount || razorpayPlan.currency !== CURRENCY
      ) {
        return json({ error: "This plan is not available for subscription" }, 409);
      }

      const subRes = await fetch(`${RAZORPAY_API}/subscriptions`, {
        method: "POST",
        headers: { Authorization: AUTH_HEADER, "Content-Type": "application/json" },
        body: JSON.stringify({
          plan_id: razorpayPlan.razorpay_plan_id,
          customer_notify: 1,
          quantity: 1,
          // Number of charges before the subscription ends: five years either way.
          total_count: interval === "yearly" ? 5 : 60,
          notes: { user_id: user.id, plan, interval },
        }),
      });
      const subData = await subRes.json().catch(() => null);
      if (!subRes.ok || !subData?.id) {
        console.error(`[Razorpay Payments] Subscription failed: HTTP ${subRes.status}`);
        return json({ error: "The subscription could not be created. You have not been charged." }, 502);
      }
      const subscriptionId: string = subData.id;
      const shortUrl: string = subData.short_url ?? "";

      // Pending until the webhook confirms the first charge.
      const { data: dbSub, error: subErr } = await db.from("subscriptions").insert({
        user_id: user.id,
        razorpay_subscription_id: subscriptionId,
        plan,
        status: "pending",
        amount: planConfig.amount,
        currency: CURRENCY,
        billing_cycle: interval,
      }).select().single();

      if (subErr) {
        return new Response(JSON.stringify({ error: subErr.message }), { status: 500, headers: corsHeaders });
      }

      return new Response(JSON.stringify({
        success: true,
        subscriptionId,
        shortUrl,
        dbSubscriptionId: dbSub?.id,
        ...priceFields(planConfig),
        keyId: RAZORPAY_KEY_ID,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ════════════════════════════════════════════════════════════
    // POST /cancel — Cancel subscription
    // ════════════════════════════════════════════════════════════
    if (req.method === "POST" && path === "cancel") {
      const user = await getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const { data: rows, error: readError } = await db.from("subscriptions")
        .select("*")
        .eq("user_id", user.id)
        .in("status", ["active", "paused"])
        .order("created_at", { ascending: true });
      if (readError) throw new Error(readError.message);

      const held = (rows ?? []) as SubscriptionRow[];
      if (held.length === 0) return json({ error: "No active subscription" }, 404);

      const store = createPaymentStore(db);
      for (const sub of held) {
        // Our records change only after the provider confirms the cancellation.
        if (
          isRecurringId(sub.razorpay_subscription_id) &&
          !(await cancelAtProvider(sub.razorpay_subscription_id, AUTH_HEADER, RAZORPAY_API))
        ) {
          console.error(`[Razorpay Payments] Cancel not confirmed for subscription ${sub.id}`);
          return json({
            error: "The payment provider did not confirm the cancellation, so your subscription is still active. Please try again.",
          }, 502);
        }
        const others = await store.listOthers(user.id, sub.id);
        const result = await store.apply(
          {
            eventId: `user_cancel_${sub.id}`,
            eventType: "user.cancel",
            entityId: sub.razorpay_subscription_id,
            entityType: "subscription",
            payload: {},
          },
          endSubscription(sub, others, "cancelled"),
          sub,
          others,
        );
        if (result === "stale") {
          // Usually the provider's own cancellation event was saved first.
          const { data: latest, error: latestError } = await db.from("subscriptions").select("status").eq("id", sub.id).single();
          if (latestError || latest.status !== "cancelled") {
            return json({ error: "Your subscription changed during the cancellation. Refresh the page and try again." }, 409);
          }
        }
      }

      return json({ success: true, message: "Subscription cancelled" });
    }

    // ════════════════════════════════════════════════════════════
    // POST /retry-payment — Retry failed payment
    // ════════════════════════════════════════════════════════════
    if (req.method === "POST" && path === "retry-payment") {
      const user = await getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const limited = await limitRefusal(db, user.id);
      if (limited) return limited;

      const { subscriptionId } = await req.json();

      const { data: sub } = await db.from("subscriptions")
        .select("*")
        .eq("id", subscriptionId)
        .eq("user_id", user.id)
        .maybeSingle();

      if (!sub) return new Response(JSON.stringify({ error: "Subscription not found" }), { status: 404, headers: corsHeaders });

      const price = getPlanPrice(sub.plan, sub.billing_cycle);
      if (
        sub.status !== "pending" || sub.razorpay_subscription_id || !price ||
        sub.amount !== price.amount || sub.currency !== CURRENCY
      ) {
        return json({ error: "This payment cannot be retried. Please choose a plan again." }, 409);
      }

      const lowerPlan = await downgradeRefusal(db, user.id, sub.plan);
      if (lowerPlan) return lowerPlan;

      // An unpaid order stays payable. Reusing it means a late payment still
      // matches our record and the customer cannot pay two orders.
      let orderId: string | null = sub.razorpay_order_id;
      if (!orderId) {
        const order = await createOrder(price.amount, {
          user_id: user.id, plan: sub.plan, interval: price.interval, type: "retry_payment",
        });
        if (!order) return json({ error: "The payment order could not be created. You have not been charged." }, 502);
        const { data: saved, error: saveError } = await db.from("subscriptions")
          .update({ razorpay_order_id: order.id })
          .eq("id", sub.id)
          .eq("status", "pending")
          .is("razorpay_order_id", null)
          .select("id");
        if (saveError || !saved?.length) {
          return json({ error: "The payment order could not be saved. You have not been charged." }, 500);
        }
        orderId = order.id;
      }

      return json({ success: true, orderId, ...priceFields(price), keyId: RAZORPAY_KEY_ID });
    }

    // ════════════════════════════════════════════════════════════
    // GET /invoices/:userId — Get invoices for a user
    // ════════════════════════════════════════════════════════════
    if (req.method === "GET" && path.startsWith("invoices/")) {
      const user = await getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const requestedUserId = path.replace("invoices/", "");
      if (requestedUserId !== user.id) {
        return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers: corsHeaders });
      }

      const { data: invoices, error } = await db.from("invoices")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(50);

      if (error) {
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: corsHeaders });
      }

      return new Response(JSON.stringify({ invoices }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ════════════════════════════════════════════════════════════
    // GET /invoice-pdf/:id — The tax invoice of one payment as a PDF (owner only)
    // ════════════════════════════════════════════════════════════
    if (req.method === "GET" && path.startsWith("invoice-pdf/")) {
      const user = await getUser();
      if (!user) return json({ error: "Unauthorized" }, 401);
      // The invoice of another person answers the same as one that does not exist.
      const invoice = await loadOwnInvoice(db, user.id, path.slice("invoice-pdf/".length));
      if (!invoice) return json({ error: "Invoice not found" }, 404);
      let pdf: Uint8Array;
      try {
        pdf = await buildInvoicePdf(invoice, sellerFromEnv((name) => Deno.env.get(name)));
      } catch (err) {
        console.error(`[Razorpay Payments] Invoice ${invoice.id} PDF failed: ${err instanceof Error ? err.message : err}`);
        return json({ error: "The invoice could not be made. Please try again." }, 500);
      }
      return new Response(new Blob([pdf as BlobPart], { type: "application/pdf" }), {
        headers: {
          ...corsHeaders,
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${invoiceFileName(invoice.invoice_number)}"`,
          "Cache-Control": "private, no-store",
        },
      });
    }

    // ════════════════════════════════════════════════════════════
    // GET /subscription — Get current subscription details
    // ════════════════════════════════════════════════════════════
    if (req.method === "GET" && path === "subscription") {
      const user = await getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const { data: sub } = await db.from("subscriptions")
        .select("*")
        .eq("user_id", user.id)
        .neq("status", "pending") // an unpaid checkout is not a subscription
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      // Trial or lock state, so the page can show days left or ask for a plan.
      const { data: accessData, error: accessError } = await db.rpc("plan_access_state", { p_user_id: user.id });
      if (accessError) return json({ error: "Your plan could not be read. Please try again." }, 500);

      return json({ subscription: sub, access: parsePlanAccess(accessData) });
    }

    return new Response(JSON.stringify({ error: "Not found" }), { status: 404, headers: corsHeaders });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
