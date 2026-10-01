import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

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

const PLAN_MAP: Record<string, { amount: number; name: string; tokenBank: number; monthlyTokens: number }> = {
  essential: { amount: 99900, name: "Essential", tokenBank: 25500, monthlyTokens: 8500 },
  premium: { amount: 249900, name: "Premium", tokenBank: 75000, monthlyTokens: 25000 },
  ultimate: { amount: 499900, name: "Ultimate", tokenBank: 180000, monthlyTokens: 60000 },
};

// ── Rate limiting helper ──────────────────────────────────────
async function checkRateLimit(supabase: any, identifier: string, fnName: string, max: number = 20, window: number = 60): Promise<boolean> {
  const { data } = await supabase.rpc("check_rate_limit", {
    p_identifier: identifier,
    p_function_name: fnName,
    p_max_requests: max,
    p_window_seconds: window,
  });
  return data?.allowed ?? true;
}

// ── Get client IP ─────────────────────────────────────────────
function getClientIP(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
         req.headers.get("x-real-ip") ??
         "unknown";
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
    // POST /create-checkout — Create Razorpay order for checkout
    // ════════════════════════════════════════════════════════════
    if (req.method === "POST" && path === "create-checkout") {
      const user = await getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const clientIP = getClientIP(req);
      const allowed = await checkRateLimit(db, `ip:${clientIP}`, "razorpay-payments", 10, 60);
      if (!allowed) return new Response(JSON.stringify({ error: "Rate limit exceeded" }), { status: 429, headers: corsHeaders });

      const { plan } = await req.json();
      const planConfig = PLAN_MAP[plan];
      if (!planConfig) return new Response(JSON.stringify({ error: "Invalid plan" }), { status: 400, headers: corsHeaders });

      // Create Razorpay order
      const orderRes = await fetch(`${RAZORPAY_API}/orders`, {
        method: "POST",
        headers: { Authorization: AUTH_HEADER, "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: planConfig.amount,
          currency: "INR",
          notes: { user_id: user.id, plan, type: "subscription" },
        }),
      });
      const order = await orderRes.json();

      if (!orderRes.ok) {
        return new Response(JSON.stringify({ error: "Failed to create order", details: order }), {
          status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
        keyId: RAZORPAY_KEY_ID,
        plan,
        planName: planConfig.name,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ════════════════════════════════════════════════════════════
    // POST /create-subscription — Create Razorpay subscription
    // ════════════════════════════════════════════════════════════
    if (req.method === "POST" && path === "create-subscription") {
      const user = await getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const clientIP = getClientIP(req);
      const allowed = await checkRateLimit(db, `ip:${clientIP}`, "razorpay-payments", 10, 60);
      if (!allowed) return new Response(JSON.stringify({ error: "Rate limit exceeded" }), { status: 429, headers: corsHeaders });

      const { plan } = await req.json();
      const planConfig = PLAN_MAP[plan];
      if (!planConfig) return new Response(JSON.stringify({ error: "Invalid plan" }), { status: 400, headers: corsHeaders });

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
        .select("razorpay_plan_id")
        .eq("plan_key", plan)
        .eq("is_active", true)
        .maybeSingle();

      let subscriptionId = "";
      let shortUrl = "";

      if (razorpayPlan?.razorpay_plan_id) {
        // Create subscription via Razorpay API
        const subRes = await fetch(`${RAZORPAY_API}/subscriptions`, {
          method: "POST",
          headers: { Authorization: AUTH_HEADER, "Content-Type": "application/json" },
          body: JSON.stringify({
            plan_id: razorpayPlan.razorpay_plan_id,
            customer_notify: 1,
            quantity: 1,
            total_count: 12,
            notes: { user_id: user.id, plan },
          }),
        });
        const subData = await subRes.json();
        if (subRes.ok) {
          subscriptionId = subData.id;
          shortUrl = subData.short_url ?? "";
        }
      }

      // Create subscription record in DB
      const now = new Date();
      const periodEnd = new Date(now);
      periodEnd.setMonth(periodEnd.getMonth() + 1);

      const { data: dbSub, error: subErr } = await db.from("subscriptions").insert({
        user_id: user.id,
        razorpay_subscription_id: subscriptionId || null,
        plan,
        status: subscriptionId ? "active" : "pending",
        amount: planConfig.amount,
        currency: "INR",
        billing_cycle: "monthly",
        current_period_start: now.toISOString(),
        current_period_end: periodEnd.toISOString(),
      }).select().single();

      if (subErr) {
        return new Response(JSON.stringify({ error: subErr.message }), { status: 500, headers: corsHeaders });
      }

      return new Response(JSON.stringify({
        success: true,
        subscriptionId,
        shortUrl,
        dbSubscriptionId: dbSub?.id,
        amount: planConfig.amount,
        currency: "INR",
        keyId: RAZORPAY_KEY_ID,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ════════════════════════════════════════════════════════════
    // POST /upgrade — Upgrade subscription
    // ════════════════════════════════════════════════════════════
    if (req.method === "POST" && path === "upgrade") {
      const user = await getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const { plan, paymentId, razorpaySubscriptionId } = await req.json();
      const planConfig = PLAN_MAP[plan];
      if (!planConfig) return new Response(JSON.stringify({ error: "Invalid plan" }), { status: 400, headers: corsHeaders });

      // Get current subscription
      const { data: currentSub } = await db.from("subscriptions")
        .select("*")
        .eq("user_id", user.id)
        .eq("status", "active")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!currentSub) {
        return new Response(JSON.stringify({ error: "No active subscription to upgrade" }), { status: 404, headers: corsHeaders });
      }

      // Cancel old subscription on Razorpay if it exists
      if (currentSub.razorpay_subscription_id) {
        await fetch(`${RAZORPAY_API}/subscriptions/${currentSub.razorpay_subscription_id}/cancel`, {
          method: "POST",
          headers: { Authorization: AUTH_HEADER, "Content-Type": "application/json" },
          body: JSON.stringify({ cancel_at_cycle_end: false }),
        }).catch(() => {});
      }

      // Mark old subscription as cancelled
      await db.from("subscriptions").update({
        status: "cancelled",
        cancelled_at: new Date().toISOString(),
        previous_plan: currentSub.plan,
      }).eq("id", currentSub.id);

      // Create new subscription
      const now = new Date();
      const periodEnd = new Date(now);
      periodEnd.setMonth(periodEnd.getMonth() + 1);

      const { data: newSub } = await db.from("subscriptions").insert({
        user_id: user.id,
        razorpay_subscription_id: razorpaySubscriptionId || null,
        razorpay_payment_id: paymentId || null,
        plan,
        status: "active",
        amount: planConfig.amount,
        currency: "INR",
        billing_cycle: "monthly",
        current_period_start: now.toISOString(),
        current_period_end: periodEnd.toISOString(),
        previous_plan: currentSub.plan,
      }).select().single();

      // Allocate tokens (upgrade adds difference)
      const { data: allocResult } = await db.rpc("allocate_tokens_on_payment", {
        p_user_id: user.id,
        p_plan: plan,
        p_subscription_id: newSub?.id,
      });

      return new Response(JSON.stringify({
        success: true,
        subscriptionId: newSub?.id,
        plan,
        tokenBank: allocResult?.token_bank,
        tokensAdded: allocResult?.tokens_added,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ════════════════════════════════════════════════════════════
    // POST /downgrade — Downgrade subscription
    // ════════════════════════════════════════════════════════════
    if (req.method === "POST" && path === "downgrade") {
      const user = await getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const { plan, paymentId } = await req.json();
      const planConfig = PLAN_MAP[plan];
      if (!planConfig) return new Response(JSON.stringify({ error: "Invalid plan" }), { status: 400, headers: corsHeaders });

      const { data: currentSub } = await db.from("subscriptions")
        .select("*")
        .eq("user_id", user.id)
        .eq("status", "active")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!currentSub) {
        return new Response(JSON.stringify({ error: "No active subscription" }), { status: 404, headers: corsHeaders });
      }

      // Cancel old subscription
      if (currentSub.razorpay_subscription_id) {
        await fetch(`${RAZORPAY_API}/subscriptions/${currentSub.razorpay_subscription_id}/cancel`, {
          method: "POST",
          headers: { Authorization: AUTH_HEADER, "Content-Type": "application/json" },
          body: JSON.stringify({ cancel_at_cycle_end: true }),
        }).catch(() => {});
      }

      await db.from("subscriptions").update({
        status: "cancelled",
        cancelled_at: new Date().toISOString(),
        previous_plan: currentSub.plan,
      }).eq("id", currentSub.id);

      // Calculate rollover before allocating new plan tokens
      await db.rpc("token_rollover", { p_user_id: user.id, p_new_plan: plan });

      // Create new subscription at lower plan
      const now = new Date();
      const periodEnd = new Date(now);
      periodEnd.setMonth(periodEnd.getMonth() + 1);

      const { data: newSub } = await db.from("subscriptions").insert({
        user_id: user.id,
        razorpay_payment_id: paymentId || null,
        plan,
        status: "active",
        amount: planConfig.amount,
        currency: "INR",
        billing_cycle: "monthly",
        current_period_start: now.toISOString(),
        current_period_end: periodEnd.toISOString(),
        previous_plan: currentSub.plan,
      }).select().single();

      // Allocate tokens (downgrade resets to plan base)
      const { data: allocResult } = await db.rpc("allocate_tokens_on_payment", {
        p_user_id: user.id,
        p_plan: plan,
        p_subscription_id: newSub?.id,
      });

      return new Response(JSON.stringify({
        success: true,
        subscriptionId: newSub?.id,
        plan,
        tokenBank: allocResult?.token_bank,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ════════════════════════════════════════════════════════════
    // POST /cancel — Cancel subscription
    // ════════════════════════════════════════════════════════════
    if (req.method === "POST" && path === "cancel") {
      const user = await getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const { data: currentSub } = await db.from("subscriptions")
        .select("*")
        .eq("user_id", user.id)
        .eq("status", "active")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!currentSub) {
        return new Response(JSON.stringify({ error: "No active subscription" }), { status: 404, headers: corsHeaders });
      }

      // Cancel on Razorpay
      if (currentSub.razorpay_subscription_id) {
        await fetch(`${RAZORPAY_API}/subscriptions/${currentSub.razorpay_subscription_id}/cancel`, {
          method: "POST",
          headers: { Authorization: AUTH_HEADER, "Content-Type": "application/json" },
          body: JSON.stringify({ cancel_at_cycle_end: false }),
        }).catch(() => {});
      }

      // Update DB
      await db.from("subscriptions").update({
        status: "cancelled",
        cancelled_at: new Date().toISOString(),
      }).eq("id", currentSub.id);

      // Downgrade user to free plan
      await db.from("users_profile").update({
        plan: "free",
        token_bank: 150,
        updated_at: new Date().toISOString(),
      }).eq("id", user.id);

      // Record in token ledger
      await db.from("token_ledger").insert({
        user_id: user.id,
        tokens_delta: -150,
        balance_after: 150,
        source: "admin_adjustment",
        plan: "free",
        description: "Subscription cancelled — moved to free plan",
      });

      return new Response(JSON.stringify({ success: true, message: "Subscription cancelled" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ════════════════════════════════════════════════════════════
    // POST /retry-payment — Retry failed payment
    // ════════════════════════════════════════════════════════════
    if (req.method === "POST" && path === "retry-payment") {
      const user = await getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const { subscriptionId } = await req.json();

      const { data: sub } = await db.from("subscriptions")
        .select("*")
        .eq("id", subscriptionId)
        .eq("user_id", user.id)
        .maybeSingle();

      if (!sub) return new Response(JSON.stringify({ error: "Subscription not found" }), { status: 404, headers: corsHeaders });

      // Create new order for retry
      const orderRes = await fetch(`${RAZORPAY_API}/orders`, {
        method: "POST",
        headers: { Authorization: AUTH_HEADER, "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: sub.amount,
          currency: sub.currency || "INR",
          notes: { user_id: user.id, plan: sub.plan, type: "retry_payment" },
        }),
      });
      const order = await orderRes.json();

      if (!orderRes.ok) {
        return new Response(JSON.stringify({ error: "Failed to create retry order", details: order }), {
          status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Update retry count
      await db.from("subscriptions").update({
        retry_count: (sub.retry_count ?? 0) + 1,
        last_retry_at: new Date().toISOString(),
        razorpay_order_id: order.id,
      }).eq("id", sub.id);

      return new Response(JSON.stringify({
        success: true,
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
        keyId: RAZORPAY_KEY_ID,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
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
    // POST /generate-invoice — Generate invoice for a billing cycle
    // ════════════════════════════════════════════════════════════
    if (req.method === "POST" && path === "generate-invoice") {
      const user = await getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const { subscriptionId, plan } = await req.json();
      const planConfig = PLAN_MAP[plan];
      if (!planConfig) return new Response(JSON.stringify({ error: "Invalid plan" }), { status: 400, headers: corsHeaders });

      // Get user email for customer details
      const { data: profile } = await db.from("users_profile")
        .select("email, full_name")
        .eq("id", user.id)
        .maybeSingle();

      const invoiceNumber = `INV-${Date.now()}-${user.id.substring(0, 8)}`;
      const now = new Date();
      const dueDate = new Date(now);
      dueDate.setDate(dueDate.getDate() + 7);

      const { data: invoice, error: invErr } = await db.from("invoices").insert({
        user_id: user.id,
        subscription_id: subscriptionId || null,
        invoice_number: invoiceNumber,
        plan,
        amount: planConfig.amount,
        currency: "INR",
        status: "issued",
        issued_at: now.toISOString(),
        due_date: dueDate.toISOString().split("T")[0],
        line_items: [{
          description: `${planConfig.name} Plan — Monthly Subscription`,
          amount: planConfig.amount,
          currency: "INR",
          quantity: 1,
        }],
        customer_details: {
          email: profile?.email ?? "",
          name: profile?.full_name ?? "",
        },
      }).select().single();

      if (invErr) {
        return new Response(JSON.stringify({ error: invErr.message }), { status: 500, headers: corsHeaders });
      }

      return new Response(JSON.stringify({
        success: true,
        invoice: invoice,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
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
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      return new Response(JSON.stringify({ subscription: sub }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Not found" }), { status: 404, headers: corsHeaders });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
