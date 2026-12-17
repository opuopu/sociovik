import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { cancelAtProvider, createPaymentStore, getEventId, processEvent, verifySignature } from "../_shared/payments.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey, X-Razorpay-Signature",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WEBHOOK_SECRET = Deno.env.get("RAZORPAY_WEBHOOK_SECRET") ?? "";
const RAZORPAY_KEY_ID = Deno.env.get("RAZORPAY_KEY_ID") ?? "";
const RAZORPAY_KEY_SECRET = Deno.env.get("RAZORPAY_KEY_SECRET") ?? "";

const RAZORPAY_API = "https://api.razorpay.com/v1";
const AUTH_HEADER = `Basic ${btoa(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`)}`;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

/** Stops the recurring charge of plans that a newer paid plan has replaced. */
async function cancelReplacedPlans(db: any, userId: string): Promise<boolean> {
  const { data, error } = await db.from("subscriptions")
    .select("id, razorpay_subscription_id")
    .eq("user_id", userId)
    .eq("gateway_cancel_pending", true);
  if (error) throw new Error(error.message);

  let allDone = true;
  for (const row of data ?? []) {
    if (!(await cancelAtProvider(row.razorpay_subscription_id, AUTH_HEADER, RAZORPAY_API))) {
      console.error(`[Razorpay Webhook] Replaced subscription ${row.id} is still active at the provider`);
      allDone = false;
      continue;
    }
    const { error: saveError } = await db.from("subscriptions").update({ gateway_cancel_pending: false }).eq("id", row.id);
    if (saveError) throw new Error(saveError.message);
  }
  return allDone;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    if (!WEBHOOK_SECRET) {
      console.error("[Razorpay Webhook] RAZORPAY_WEBHOOK_SECRET not configured");
      return json({ error: "Webhook secret not configured" }, 500);
    }

    const rawBody = await req.text();
    if (!(await verifySignature(rawBody, req.headers.get("X-Razorpay-Signature") ?? "", WEBHOOK_SECRET))) {
      console.error("[Razorpay Webhook] Invalid signature");
      return json({ error: "Invalid signature" }, 401);
    }

    let event: any;
    try {
      event = JSON.parse(rawBody);
    } catch {
      return json({ error: "Invalid JSON" }, 400);
    }

    const db = createClient(SUPABASE_URL, SERVICE_KEY);
    const eventId = await getEventId(req.headers.get("X-Razorpay-Event-Id"), rawBody);
    const { result, action, userId } = await processEvent(createPaymentStore(db), eventId, event);

    if (result === "applied" && action.kind === "reject") {
      console.error(`[Razorpay Webhook] Needs review: event ${eventId} (${event.event}) rejected: ${action.reason}`);
    }

    // Runs for repeats too, so a cancellation that failed is tried again. A 5xx asks for that repeat.
    if (userId && !(await cancelReplacedPlans(db, userId))) {
      return json({ error: "The replaced plan could not be cancelled yet" }, 502);
    }
    return json({ success: true, eventId, result });
  } catch (err: any) {
    // The event was not saved, or only the follow-up failed. Either way it is safe to send again.
    console.error("[Razorpay Webhook] Error:", err.message);
    return json({ error: "The event could not be processed" }, 500);
  }
});
