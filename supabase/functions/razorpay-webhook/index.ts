import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey, X-Razorpay-Signature",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RAZORPAY_KEY_SECRET = Deno.env.get("RAZORPAY_KEY_SECRET") ?? "";
const WEBHOOK_SECRET = Deno.env.get("RAZORPAY_WEBHOOK_SECRET") ?? "";

const PLAN_MAP: Record<string, { amount: number; tokenBank: number; monthlyTokens: number }> = {
  essential: { amount: 99900, tokenBank: 25500, monthlyTokens: 8500 },
  premium: { amount: 249900, tokenBank: 75000, monthlyTokens: 25000 },
  ultimate: { amount: 499900, tokenBank: 180000, monthlyTokens: 60000 },
};

// ── HMAC SHA256 verification (Razorpay webhook) ───────────────
async function verifyWebhookSignature(body: string, signature: string, secret: string): Promise<boolean> {
  if (!secret) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  const expected = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  }
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  try {
    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers: corsHeaders });
    }

    const db = createClient(SUPABASE_URL, SERVICE_KEY);
    const rawBody = await req.text();
    const signature = req.headers.get("X-Razorpay-Signature") ?? "";

    // ── Verify webhook signature ────────────────────────────────
    if (!WEBHOOK_SECRET) {
      console.error("[Razorpay Webhook] RAZORPAY_WEBHOOK_SECRET not configured");
      return new Response(JSON.stringify({ error: "Webhook secret not configured" }), { status: 500, headers: corsHeaders });
    }

    const isValid = await verifyWebhookSignature(rawBody, signature, WEBHOOK_SECRET);
    if (!isValid) {
      console.error("[Razorpay Webhook] Invalid signature");
      return new Response(JSON.stringify({ error: "Invalid signature" }), { status: 401, headers: corsHeaders });
    }

    const event = JSON.parse(rawBody);
    const eventId = event.event_id ?? `evt_${Date.now()}`;

    // ── Deduplication: check if event already processed ──────────
    const { data: existingEvent } = await db.from("payment_events")
      .select("id")
      .eq("event_id", eventId)
      .maybeSingle();

    if (existingEvent) {
      return new Response(JSON.stringify({ success: true, message: "Event already processed" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Store event for deduplication
    await db.from("payment_events").insert({
      event_id: eventId,
      event_type: event.event ?? "unknown",
      entity_id: event.payload?.payment?.entity?.id ?? event.payload?.subscription?.entity?.id ?? null,
      entity_type: event.payload?.payment?.entity ? "payment" : event.payload?.subscription?.entity ? "subscription" : "unknown",
      payload: event,
    });

    const eventType = event.event;
    const paymentEntity = event.payload?.payment?.entity;
    const subscriptionEntity = event.payload?.subscription?.entity;
    const invoiceEntity = event.payload?.invoice?.entity;

    console.log(`[Razorpay Webhook] Processing event: ${eventType}`);

    // ════════════════════════════════════════════════════════════
    // Handle payment events
    // ════════════════════════════════════════════════════════════

    if (eventType === "payment.captured" || eventType === "payment.authorized") {
      const payment = paymentEntity;
      if (!payment) return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });

      const userId = payment.notes?.user_id;
      const plan = payment.notes?.plan;
      if (!userId || !plan) {
        console.error("[Razorpay Webhook] Missing user_id or plan in payment notes");
        return new Response(JSON.stringify({ success: true, message: "Missing notes" }), { headers: corsHeaders });
      }

      // Update subscription with payment ID
      const { data: sub } = await db.from("subscriptions")
        .select("id")
        .eq("user_id", userId)
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (sub) {
        await db.from("subscriptions").update({
          status: "active",
          razorpay_payment_id: payment.id,
          current_period_start: new Date().toISOString(),
          current_period_end: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        }).eq("id", sub.id);

        // Allocate tokens
        await db.rpc("allocate_tokens_on_payment", {
          p_user_id: userId,
          p_plan: plan,
          p_subscription_id: sub.id,
        });
      }

      console.log(`[Razorpay Webhook] Payment captured for user ${userId}, plan ${plan}`);
    }

    // ════════════════════════════════════════════════════════════
    // Handle subscription events
    // ════════════════════════════════════════════════════════════

    if (eventType === "subscription.activated") {
      const sub = subscriptionEntity;
      if (!sub) return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });

      const userId = sub.notes?.user_id;
      const plan = sub.notes?.plan;
      if (!userId || !plan) return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });

      await db.from("subscriptions").update({
        status: "active",
        razorpay_subscription_id: sub.id,
        current_period_start: new Date(sub.current_start * 1000).toISOString(),
        current_period_end: new Date(sub.current_end * 1000).toISOString(),
      }).eq("razorpay_subscription_id", sub.id);

      await db.rpc("allocate_tokens_on_payment", {
        p_user_id: userId,
        p_plan: plan,
      });

      console.log(`[Razorpay Webhook] Subscription activated for user ${userId}`);
    }

    if (eventType === "subscription.charged") {
      // Renewal payment succeeded
      const sub = subscriptionEntity;
      if (!sub) return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });

      const userId = sub.notes?.user_id;
      const plan = sub.notes?.plan;
      if (!userId || !plan) return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });

      // Update subscription period
      await db.from("subscriptions").update({
        status: "active",
        current_period_start: new Date(sub.current_start * 1000).toISOString(),
        current_period_end: new Date(sub.current_end * 1000).toISOString(),
      }).eq("razorpay_subscription_id", sub.id);

      // Monthly token reset on renewal
      await db.rpc("monthly_token_reset", { p_user_id: userId });

      // Generate invoice
      const planConfig = PLAN_MAP[plan];
      if (planConfig) {
        const { data: dbSub } = await db.from("subscriptions")
          .select("id")
          .eq("razorpay_subscription_id", sub.id)
          .maybeSingle();

        const invoiceNumber = `INV-${Date.now()}-${userId.substring(0, 8)}`;
        await db.from("invoices").insert({
          user_id: userId,
          subscription_id: dbSub?.id ?? null,
          razorpay_invoice_id: invoiceEntity?.id ?? null,
          invoice_number: invoiceNumber,
          plan,
          amount: planConfig.amount,
          currency: "INR",
          status: "paid",
          paid_at: new Date().toISOString(),
          line_items: [{
            description: `${plan} Plan — Monthly Subscription Renewal`,
            amount: planConfig.amount,
            currency: "INR",
            quantity: 1,
          }],
        });
      }

      console.log(`[Razorpay Webhook] Subscription charged (renewal) for user ${userId}`);
    }

    if (eventType === "subscription.cancelled") {
      const sub = subscriptionEntity;
      if (!sub) return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });

      const userId = sub.notes?.user_id;

      await db.from("subscriptions").update({
        status: "cancelled",
        cancelled_at: new Date().toISOString(),
      }).eq("razorpay_subscription_id", sub.id);

      if (userId) {
        // Downgrade to free plan
        await db.from("users_profile").update({
          plan: "free",
          token_bank: 150,
          updated_at: new Date().toISOString(),
        }).eq("id", userId);

        await db.from("token_ledger").insert({
          user_id: userId,
          tokens_delta: -150,
          balance_after: 150,
          source: "admin_adjustment",
          plan: "free",
          description: "Subscription cancelled via webhook",
        });
      }

      console.log(`[Razorpay Webhook] Subscription cancelled for user ${userId}`);
    }

    if (eventType === "subscription.paused") {
      const sub = subscriptionEntity;
      if (!sub) return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });

      await db.from("subscriptions").update({
        status: "paused",
      }).eq("razorpay_subscription_id", sub.id);

      console.log(`[Razorpay Webhook] Subscription paused: ${sub.id}`);
    }

    if (eventType === "subscription.resumed") {
      const sub = subscriptionEntity;
      if (!sub) return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });

      await db.from("subscriptions").update({
        status: "active",
      }).eq("razorpay_subscription_id", sub.id);

      console.log(`[Razorpay Webhook] Subscription resumed: ${sub.id}`);
    }

    if (eventType === "subscription.expired") {
      const sub = subscriptionEntity;
      if (!sub) return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });

      const userId = sub.notes?.user_id;

      await db.from("subscriptions").update({
        status: "expired",
      }).eq("razorpay_subscription_id", sub.id);

      if (userId) {
        await db.from("users_profile").update({
          plan: "free",
          token_bank: 150,
        }).eq("id", userId);
      }

      console.log(`[Razorpay Webhook] Subscription expired for user ${userId}`);
    }

    // ════════════════════════════════════════════════════════════
    // Handle payment failure
    // ════════════════════════════════════════════════════════════

    if (eventType === "payment.failed") {
      const payment = paymentEntity;
      if (!payment) return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });

      const userId = payment.notes?.user_id;
      const plan = payment.notes?.plan;

      // Update subscription status
      const { data: sub } = await db.from("subscriptions")
        .select("id, retry_count")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (sub) {
        await db.from("subscriptions").update({
          status: "pending",
          retry_count: (sub.retry_count ?? 0) + 1,
          last_retry_at: new Date().toISOString(),
        }).eq("id", sub.id);
      }

      // Create failed invoice
      if (plan && PLAN_MAP[plan]) {
        const planConfig = PLAN_MAP[plan];
        await db.from("invoices").insert({
          user_id: userId,
          subscription_id: sub?.id ?? null,
          invoice_number: `INV-FAILED-${Date.now()}-${userId?.substring(0, 8)}`,
          plan,
          amount: planConfig.amount,
          currency: "INR",
          status: "failed",
          metadata: { error_code: payment.error_code, error_description: payment.error_description },
        });
      }

      console.log(`[Razorpay Webhook] Payment failed for user ${userId}: ${payment.error_description}`);
    }

    // ════════════════════════════════════════════════════════════
    // Handle invoice events
    // ════════════════════════════════════════════════════════════

    if (eventType === "invoice.paid") {
      const invoice = invoiceEntity;
      if (!invoice) return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });

      await db.from("invoices").update({
        status: "paid",
        paid_at: new Date().toISOString(),
        razorpay_invoice_id: invoice.id,
        razorpay_invoice_number: invoice.invoice_number,
        download_url: invoice.short_url ?? null,
      }).eq("razorpay_invoice_id", invoice.id);

      console.log(`[Razorpay Webhook] Invoice paid: ${invoice.id}`);
    }

    if (eventType === "invoice.created" || eventType === "invoice.updated") {
      const invoice = invoiceEntity;
      if (!invoice) return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });

      const userId = invoice.notes?.user_id;
      const plan = invoice.notes?.plan;

      // Upsert invoice
      const { data: existingInv } = await db.from("invoices")
        .select("id")
        .eq("razorpay_invoice_id", invoice.id)
        .maybeSingle();

      if (existingInv) {
        await db.from("invoices").update({
          status: invoice.status === "paid" ? "paid" : "issued",
          paid_at: invoice.status === "paid" ? new Date().toISOString() : null,
          razorpay_invoice_number: invoice.invoice_number,
          download_url: invoice.short_url ?? null,
        }).eq("id", existingInv.id);
      } else if (userId && plan) {
        const planConfig = PLAN_MAP[plan];
        await db.from("invoices").insert({
          user_id: userId,
          razorpay_invoice_id: invoice.id,
          razorpay_invoice_number: invoice.invoice_number,
          invoice_number: `INV-${Date.now()}-${userId.substring(0, 8)}`,
          plan,
          amount: invoice.amount ?? planConfig?.amount ?? 0,
          currency: invoice.currency ?? "INR",
          status: invoice.status === "paid" ? "paid" : "issued",
          paid_at: invoice.status === "paid" ? new Date().toISOString() : null,
          download_url: invoice.short_url ?? null,
        });
      }

      console.log(`[Razorpay Webhook] Invoice ${eventType}: ${invoice.id}`);
    }

    return new Response(JSON.stringify({ success: true, eventId, eventType }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error("[Razorpay Webhook] Error:", err.message);
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
