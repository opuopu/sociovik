import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { cancelAtProvider, createPaymentStore, getEventId, processEvent, taxInvoiceRequest, verifySignature } from "../_shared/payments.ts";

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

/**
 * Gives the paid payment its tax invoice (once) and asks send-email to send the receipt.
 * It never fails the webhook: the plan is already saved, and the hourly email job sends any receipt that is still due.
 */
async function issueInvoice(db: any, request: Record<string, string | null>): Promise<void> {
  try {
    const { data: invoiceId, error } = await db.rpc("issue_tax_invoice", request);
    if (error) throw new Error(error.message);
    if (invoiceId) notifyAccountEmails();
  } catch (err: any) {
    console.error(`[Razorpay Webhook] Invoice for payment ${request.p_payment_id} not issued: ${err.message}`);
  }
}

/** Asks send-email to send the account emails that are due now. Not awaited, so the payment provider gets its answer at once. */
function notifyAccountEmails(): void {
  const cronSecret = Deno.env.get("CRON_SECRET") ?? "";
  if (!cronSecret) return;
  const send = fetch(`${SUPABASE_URL}/functions/v1/send-email`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-cron-secret": cronSecret },
    body: JSON.stringify({ action: "run-account" }),
  }).then((res) => res.body?.cancel()).catch(() => undefined);
  (globalThis as any).EdgeRuntime?.waitUntil?.(send);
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
    const done = await processEvent(createPaymentStore(db), eventId, event);
    const { result, action, userId } = done;

    if (result === "applied" && action.kind === "reject") {
      console.error(`[Razorpay Webhook] Needs review: event ${eventId} (${event.event}) rejected: ${action.reason}`);
    }

    // Runs for repeats too: a payment that has its invoice keeps it, and one that missed it gets it now.
    const invoiceRequest = taxInvoiceRequest(event, done);
    if (invoiceRequest) await issueInvoice(db, invoiceRequest);
    else if (result === "applied" && action.kind === "payment_failed") notifyAccountEmails();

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
