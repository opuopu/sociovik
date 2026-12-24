// Sends email. Deployed with verify_jwt = false because the cron job has no JWT;
// every other action checks the user's sign-in here.
//
// Body: { action, ... }
//   status                               -> { connected: boolean }          any signed-in user
//   invitation { invitationId, token }   -> emails a saved team invitation  admin or owner
//   campaign   { campaignId }            -> sends a review campaign         admin or manager
//   network-report { accountId, range, start?, end? } -> emails the caller a link to a network report   analytics right
//   run-due                              -> due reports, campaigns, notifications and account emails   x-cron-secret only
//   run-account                          -> due account emails only (sent by razorpay-webhook after a payment)   x-cron-secret only
//
// The caller never gives an address, a sender, a link or HTML. Recipients come from
// the database, and each email is claimed there first (email_sends), so none is sent twice.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { constantTimeEqual } from "../_shared/publisher.ts";
import {
  type CampaignSnapshot,
  type EmailContent,
  invitationEmail,
  notificationEmail,
  networkReportEmail,
  type ReportFigures,
  reportEmail,
  reviewEmail,
  type SendOutcome,
  sendWithResend,
} from "./email.ts";
import { paymentFailedEmail, paymentReceiptEmail, trialEndingEmail, welcomeEmail } from "./account_email.ts";
import { sellerFromEnv, TAX_INVOICE_COLUMNS, type TaxInvoice } from "../_shared/invoice.ts";
import { type PerformanceFigures, performanceReportEmail, performanceReportUrl } from "../_shared/report_email.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
const APP_URL = (Deno.env.get("APP_URL") ?? "https://sociovik.com").replace(/\/+$/, "");
// The domain must be verified in Resend.
const EMAIL_FROM = Deno.env.get("EMAIL_FROM") ?? "SocioVik <no-reply@sociovik.com>";
const apiKey = () => (Deno.env.get("RESEND_API_KEY") ?? "").trim();

const NOT_CONNECTED = "Email is not connected yet";
const LIMIT_REACHED = "The daily email limit of this workspace is reached";
const SERVICE_REFUSED = "The email service did not accept the email. Please try again later.";

// An edge function is stopped after 150 s. One email can take about 35 s in the worst case.
const USER_BUDGET_MS = 45_000;
const CRON_BUDGET_MS = 100_000;
const SEND_GAP_MS = 550; // Resend allows about 2 requests per second

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

interface Claim {
  state: "claimed" | "duplicate" | "unsubscribed" | "invalid" | "limit" | "forbidden" | "done" | "stopped";
  id?: string;
  recipient?: string;
  unsubscribe_token?: string | null;
  customer_name?: string | null;
}

async function rpc<T>(admin: SupabaseClient, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await admin.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data as T;
}

async function workspaceName(admin: SupabaseClient, id: string): Promise<string> {
  const { data, error } = await admin.from("workspaces").select("name").eq("id", id).maybeSingle();
  if (error || !data) throw new Error(`workspace: ${error?.message ?? "not found"}`);
  return data.name;
}

const unsubscribeUrl = (claim: Claim) => `${APP_URL}/unsubscribe/${claim.unsubscribe_token}`;

/** Sends a claimed email and records the result. */
async function deliver(
  admin: SupabaseClient, claim: Claim, build: () => EmailContent | Promise<EmailContent>, unsubscribe?: string,
): Promise<SendOutcome> {
  let result: SendOutcome;
  try {
    result = await sendWithResend(apiKey(), EMAIL_FROM, claim.recipient!, claim.id!, await build(), unsubscribe);
  } catch (e) {
    console.error("[send-email] could not build email", claim.id, e instanceof Error ? e.message : String(e));
    result = { outcome: "failed", error: "the email could not be built" };
  }
  const finish = () =>
    admin.rpc("finish_email_send", {
      p_id: claim.id,
      p_status: result.outcome === "refused" ? "released" : result.outcome,
      p_provider_id: result.outcome === "sent" ? result.id : null,
      p_error: result.outcome === "sent" ? null : result.error,
    });
  let { error } = await finish();
  if (error) ({ error } = await finish());
  if (error) console.error("[send-email] could not record the result of", claim.id, error.message);
  if (result.outcome !== "sent") console.error("[send-email]", claim.id, result.outcome, result.error);
  return result;
}

const gap = () => new Promise((resolve) => setTimeout(resolve, SEND_GAP_MS));

interface CampaignRun {
  sent: number;
  failed: number;
  /** Why the run ended. Anything but done and stopped continues in the hourly job. */
  ended: "done" | "stopped" | "limit" | "refused" | "time";
}

async function runCampaign(admin: SupabaseClient, campaignId: string, deadline: number): Promise<CampaignRun> {
  const { data: campaign, error } = await admin.from("review_campaigns")
    .select("workspace_id, send_snapshot").eq("id", campaignId).maybeSingle();
  if (error || !campaign?.send_snapshot) throw new Error(`campaign: ${error?.message ?? "not ready"}`);
  const name = await workspaceName(admin, campaign.workspace_id);
  const run: CampaignRun = { sent: 0, failed: 0, ended: "time" };
  while (Date.now() < deadline) {
    const claim = await rpc<Claim>(admin, "claim_campaign_email", { p_campaign_id: campaignId });
    if (claim.state === "done" || claim.state === "stopped" || claim.state === "limit") {
      run.ended = claim.state;
      break;
    }
    if (claim.state !== "claimed") continue; // someone unsubscribed or was claimed just now
    const unsubscribe = unsubscribeUrl(claim);
    const result = await deliver(admin, claim, () =>
      reviewEmail({
        snapshot: campaign.send_snapshot as CampaignSnapshot,
        workspaceName: name,
        customerName: claim.customer_name ?? "",
        unsubscribeUrl: unsubscribe,
      }), unsubscribe);
    if (result.outcome === "refused") {
      run.ended = "refused";
      break;
    }
    if (result.outcome === "sent") run.sent++;
    else run.failed++;
    await gap();
  }
  return run;
}

async function sendInvitation(admin: SupabaseClient, userId: string, body: Record<string, unknown>): Promise<Response> {
  const id = typeof body.invitationId === "string" ? body.invitationId : "";
  const token = typeof body.token === "string" ? body.token : "";
  if (!UUID_RE.test(id) || !/^[0-9a-f]{64}$/.test(token)) return json({ error: "invitationId and token are required" }, 400);

  const { data: invitation, error } = await admin.from("workspace_invitations")
    .select("id, workspace_id, role").eq("id", id).maybeSingle();
  if (error) throw new Error(`invitation: ${error.message}`);
  const role = invitation && await rpc<string | null>(admin, "email_actor_role", { p_workspace_id: invitation.workspace_id, p_user_id: userId });
  if (!invitation || !role) return json({ error: "Invitation not found" }, 404);
  if (role !== "admin") return json({ error: "Only an admin can email invitations" }, 403);
  if (!apiKey()) return json({ error: NOT_CONNECTED }, 503);

  const name = await workspaceName(admin, invitation.workspace_id);
  const claim = await rpc<Claim>(admin, "claim_invitation_email", { p_invitation_id: id, p_token: token, p_user_id: userId });
  if (claim.state === "duplicate") return json({ error: "This invitation was already emailed" }, 409);
  if (claim.state === "limit") return json({ error: LIMIT_REACHED }, 429);
  if (claim.state !== "claimed") return json({ error: "This invitation is not valid any more" }, 400);

  const result = await deliver(admin, claim, () =>
    invitationEmail({ workspaceName: name, role: invitation.role, inviteUrl: `${APP_URL}/invite/${token}` }));
  if (result.outcome === "sent") return json({ success: true });
  if (result.outcome === "unknown") return json({ error: "We could not confirm that the email was sent" }, 502);
  return json({ error: SERVICE_REFUSED }, 502);
}

const REPORT_RANGES: Record<string, string> = { last_7: "Last 7 days", last_30: "Last 30 days", last_90: "Last 90 days", custom: "Custom range" };
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Emails the signed-in user a link to a network report. The address is the user's own; the caller gives no text. */
async function sendNetworkReport(
  admin: SupabaseClient, user: { id: string; email?: string }, body: Record<string, unknown>,
): Promise<Response> {
  const account = typeof body.accountId === "string" ? body.accountId : "";
  const range = typeof body.range === "string" && Object.hasOwn(REPORT_RANGES, body.range) ? body.range : "";
  if (!UUID_RE.test(account) || !range) return json({ error: "accountId and range are required" }, 400);
  const start = typeof body.start === "string" && DAY_RE.test(body.start) ? body.start : "";
  const end = typeof body.end === "string" && DAY_RE.test(body.end) ? body.end : "";
  if (range === "custom" && (!start || !end)) return json({ error: "A custom range needs a start and an end date" }, 400);
  if (!user.email) return json({ error: "Your account has no email address" }, 400);

  const rows = await rpc<{ platform: string; name: string }[]>(admin, "network_report_target", { p_user_id: user.id, p_account_id: account });
  const target = rows?.[0];
  if (!target || !["facebook", "instagram", "youtube"].includes(target.platform)) return json({ error: "Account not found" }, 404);
  if (!apiKey()) return json({ error: NOT_CONNECTED }, 503);

  const limit = await rpc<{ allowed?: boolean } | null>(admin, "check_rate_limit", {
    p_identifier: `user:${user.id}`,
    p_function_name: "send-email-network-report",
    p_max_requests: 5,
    p_window_seconds: 3600,
  });
  if (limit?.allowed !== true) return json({ error: "Too many reports emailed. Please try again in an hour." }, 429);

  const query = new URLSearchParams({ account, range });
  if (range === "custom") {
    query.set("start", start);
    query.set("end", end);
  }
  const content = networkReportEmail({
    accountName: target.name,
    periodLabel: range === "custom" ? `${start} to ${end}` : REPORT_RANGES[range],
    reportUrl: `${APP_URL}/dashboard/analytics/${target.platform}?${query}`,
  });
  const result = await sendWithResend(apiKey(), EMAIL_FROM, user.email, crypto.randomUUID(), content);
  if (result.outcome === "sent") return json({ success: true });
  console.error("[send-email] network-report", result.outcome, result.error);
  if (result.outcome === "unknown") return json({ error: "We could not confirm that the email was sent" }, 502);
  return json({ error: SERVICE_REFUSED }, 502);
}

async function sendCampaign(admin: SupabaseClient, userId: string, body: Record<string, unknown>): Promise<Response> {
  const id = typeof body.campaignId === "string" ? body.campaignId : "";
  if (!UUID_RE.test(id)) return json({ error: "campaignId is required" }, 400);

  const { data: campaign, error } = await admin.from("review_campaigns").select("id, workspace_id").eq("id", id).maybeSingle();
  if (error) throw new Error(`campaign: ${error.message}`);
  const role = campaign && await rpc<string | null>(admin, "email_actor_role", { p_workspace_id: campaign.workspace_id, p_user_id: userId });
  if (!campaign || !role) return json({ error: "Campaign not found" }, 404);
  if (role !== "admin" && role !== "manager") return json({ error: "Only an admin or manager can send campaigns" }, 403);
  if (!apiKey()) return json({ error: NOT_CONNECTED }, 503);

  const { error: startErr } = await admin.rpc("start_review_campaign", { p_campaign_id: id, p_user_id: userId });
  if (startErr) {
    // P0001 is a message written for the user; anything else is an internal problem.
    if (startErr.code === "P0001") return json({ error: startErr.message }, 409);
    throw new Error(`start_review_campaign: ${startErr.message}`);
  }
  const run = await runCampaign(admin, id, Date.now() + USER_BUDGET_MS);
  return json({ success: true, ...run });
}

/** Sends the queued notification emails (ADR-027): people who chose email for an event group. */
async function runNotifications(admin: SupabaseClient, deadline: number): Promise<{ sent: number; failed: number; refused: boolean }> {
  const out = { sent: 0, failed: 0, refused: false };
  try {
    await rpc(admin, "queue_approval_reminders", {});
  } catch (e) {
    console.error("[send-email] reminders", e instanceof Error ? e.message : String(e));
  }
  const batches = await rpc<
    { user_id: string; workspace_id: string; mode: "instant" | "hourly" | "daily"; key: string; count: number; ids: string[]; items: { title: string; message: string | null; url: string | null }[] }[]
  >(admin, "claim_notification_batches", { p_limit: 50 }) ?? [];
  for (const b of batches) {
    if (out.refused || Date.now() >= deadline) {
      await rpc(admin, "finish_notification_batch", { p_ids: b.ids, p_status: "retry" });
      continue;
    }
    try {
      const claim = await rpc<Claim>(admin, "claim_notification_email", { p_workspace_id: b.workspace_id, p_user_id: b.user_id, p_key: b.key });
      if (claim.state !== "claimed") {
        // duplicate: already mailed. limit: try again later. anything else: this person cannot be mailed.
        await rpc(admin, "finish_notification_batch", { p_ids: b.ids, p_status: claim.state === "limit" ? "retry" : claim.state === "duplicate" ? "sent" : "failed" });
        continue;
      }
      const name = await workspaceName(admin, b.workspace_id);
      const unsubscribe = unsubscribeUrl(claim);
      const result = await deliver(admin, claim, () =>
        notificationEmail({ workspaceName: name, mode: b.mode, count: b.count, items: b.items, appUrl: APP_URL, unsubscribeUrl: unsubscribe }), unsubscribe);
      if (result.outcome === "refused") {
        out.refused = true;
        await rpc(admin, "finish_notification_batch", { p_ids: b.ids, p_status: "retry" });
        continue;
      }
      await rpc(admin, "finish_notification_batch", { p_ids: b.ids, p_status: result.outcome === "sent" ? "sent" : "failed" });
      if (result.outcome === "sent") out.sent++;
      else out.failed++;
      await gap();
    } catch (e) {
      console.error("[send-email] notification batch", b.key, e instanceof Error ? e.message : String(e));
      await rpc(admin, "finish_notification_batch", { p_ids: b.ids, p_status: "retry" }).catch(() => undefined);
    }
  }
  return out;
}

interface AccountItem {
  kind: "welcome" | "trial_ending" | "payment_receipt" | "payment_failed";
  user_id: string;
  key: string;
  name?: string | null;
  trial_ends_at?: string | null;
  trial_plan?: string | null;
  invoice_id?: string;
  plan?: string;
  billing_cycle?: string | null;
  amount?: number | null;
}

/** Welcome, trial ending, payment receipt and payment failed. Each goes to the user's own address, once. */
async function runAccountEmails(admin: SupabaseClient, deadline: number): Promise<{ sent: number; failed: number; refused: boolean }> {
  const out = { sent: 0, failed: 0, refused: false };
  const items = await rpc<AccountItem[]>(admin, "due_account_emails", { p_limit: 50 }) ?? [];
  for (const item of items) {
    if (Date.now() >= deadline) break;
    try {
      // Read before the claim, so a claim is never left behind for an invoice that cannot be read.
      let invoice: TaxInvoice | null = null;
      if (item.kind === "payment_receipt") {
        const { data, error } = await admin.from("tax_invoices").select(TAX_INVOICE_COLUMNS)
          .eq("id", item.invoice_id ?? "").eq("user_id", item.user_id).maybeSingle();
        if (error) throw new Error(`invoice: ${error.message}`);
        if (!data) continue;
        invoice = data as TaxInvoice;
      }
      const claim = await rpc<Claim>(admin, "claim_account_email", { p_user_id: item.user_id, p_kind: item.kind, p_key: item.key });
      if (claim.state !== "claimed") continue; // sent already, no usable address, or the person's daily stop
      const now = new Date();
      const result = await deliver(admin, claim, () => {
        switch (item.kind) {
          case "welcome":
            return welcomeEmail({ name: item.name ?? null, trialEndsAt: item.trial_ends_at ?? null, trialPlan: item.trial_plan ?? null, appUrl: APP_URL, now });
          case "trial_ending":
            return trialEndingEmail({ name: item.name ?? null, trialEndsAt: item.trial_ends_at!, trialPlan: item.trial_plan ?? null, appUrl: APP_URL, now });
          case "payment_failed":
            return paymentFailedEmail({ name: item.name ?? null, plan: item.plan ?? "", billingCycle: item.billing_cycle ?? null, amount: item.amount ?? null, appUrl: APP_URL });
          case "payment_receipt":
            return paymentReceiptEmail({ invoice: invoice!, seller: sellerFromEnv((name) => Deno.env.get(name)), appUrl: APP_URL });
          default:
            throw new Error("unknown account email");
        }
      });
      if (result.outcome === "refused") {
        out.refused = true;
        break;
      }
      if (result.outcome === "sent") out.sent++;
      else out.failed++;
      await gap();
    } catch (e) {
      out.failed++;
      console.error("[send-email] account email", item.kind, e instanceof Error ? e.message : String(e));
    }
  }
  return out;
}

async function runAccount(admin: SupabaseClient): Promise<Response> {
  if (!apiKey()) return json({ success: false, connected: false, message: NOT_CONNECTED });
  const run = await runAccountEmails(admin, Date.now() + USER_BUDGET_MS);
  console.log("[send-email] run-account", JSON.stringify(run));
  return json({ success: !run.refused, connected: true, ...run });
}

async function runDue(admin: SupabaseClient): Promise<Response> {
  if (!apiKey()) return json({ success: false, connected: false, message: NOT_CONNECTED });
  const deadline = Date.now() + CRON_BUDGET_MS;
  const total = { reports: 0, campaigns: 0, sent: 0, failed: 0, errors: 0 };
  let refused = false;

  // Receipts and other account emails go first: they are few and people wait for them.
  try {
    const a = await runAccountEmails(admin, deadline);
    total.sent += a.sent;
    total.failed += a.failed;
    refused = a.refused;
  } catch (e) {
    total.errors++;
    console.error("[send-email] account emails", e instanceof Error ? e.message : String(e));
  }

  while (!refused && Date.now() < deadline) {
    const report = await rpc<
      {
        id: string;
        workspace_id: string;
        name: string;
        recipients: string[] | null;
        run_at: string;
        /** Set for a schedule made from a template. Others have the post counts below. */
        performance?: PerformanceFigures;
        period_start: string;
        period_end: string;
        figures: ReportFigures;
      } | null
    >(admin, "claim_due_report", {});
    if (!report) break;
    try {
      const name = await workspaceName(admin, report.workspace_id);
      let complete = true;
      for (const recipient of report.recipients ?? []) {
        if (Date.now() >= deadline) {
          complete = false;
          break;
        }
        const claim = await rpc<Claim>(admin, "claim_report_email", { p_report_id: report.id, p_run_at: report.run_at, p_recipient: recipient });
        if (claim.state === "limit") {
          complete = false;
          break;
        }
        if (claim.state !== "claimed") continue;
        const unsubscribe = unsubscribeUrl(claim);
        const common = { reportName: report.name, workspaceName: name, unsubscribeUrl: unsubscribe };
        const result = await deliver(admin, claim, () =>
          report.performance
            ? performanceReportEmail({
              ...common,
              figures: report.performance,
              reportUrl: performanceReportUrl(APP_URL, report.id, report.performance),
            })
            : reportEmail({ ...common, periodStart: report.period_start, periodEnd: report.period_end, figures: report.figures }), unsubscribe);
        if (result.outcome === "refused") {
          refused = true;
          complete = false;
          break;
        }
        if (result.outcome === "sent") total.sent++;
        else total.failed++;
        await gap();
      }
      // An unfinished run stays due, and the next hourly job sends to the people still missing.
      if (complete) {
        await rpc(admin, "finish_report_run", { p_report_id: report.id, p_run_at: report.run_at });
        total.reports++;
      }
    } catch (e) {
      total.errors++;
      console.error("[send-email] report", report.id, e instanceof Error ? e.message : String(e));
    }
  }

  if (!refused && Date.now() < deadline) {
    for (const id of await rpc<string[]>(admin, "due_review_campaigns", {}) ?? []) {
      if (refused || Date.now() >= deadline) break;
      try {
        const run = await runCampaign(admin, id, deadline);
        total.sent += run.sent;
        total.failed += run.failed;
        if (run.ended === "done") total.campaigns++;
        refused = run.ended === "refused";
      } catch (e) {
        total.errors++;
        console.error("[send-email] campaign", id, e instanceof Error ? e.message : String(e));
      }
    }
  }
  if (!refused && Date.now() < deadline) {
    try {
      const n = await runNotifications(admin, deadline);
      total.sent += n.sent;
      total.failed += n.failed;
      refused = n.refused;
    } catch (e) {
      total.errors++;
      console.error("[send-email] notifications", e instanceof Error ? e.message : String(e));
    }
  }
  console.log("[send-email] run-due", JSON.stringify(total));
  return json({ success: !refused && total.errors === 0, connected: true, ...total });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    let body: Record<string, unknown>;
    try {
      const parsed = await req.json();
      body = parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return json({ error: "Invalid JSON body" }, 400);
    }
    const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

    if (body.action === "run-due" || body.action === "run-account") {
      if (!CRON_SECRET) return json({ error: "Email jobs not configured" }, 500);
      if (!(await constantTimeEqual(req.headers.get("x-cron-secret") ?? "", CRON_SECRET))) return json({ error: "Unauthorized" }, 401);
      return body.action === "run-due" ? await runDue(admin) : await runAccount(admin);
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Unauthorized" }, 401);
    const { data: { user } } = await createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    }).auth.getUser();
    if (!user) return json({ error: "Unauthorized" }, 401);

    if (body.action === "status") return json({ connected: apiKey() !== "" });
    if (body.action === "network-report") return await sendNetworkReport(admin, user, body);
    if (body.action !== "invitation" && body.action !== "campaign") return json({ error: "Unknown action" }, 400);

    const limit = await rpc<{ allowed?: boolean } | null>(admin, "check_rate_limit", {
      p_identifier: `user:${user.id}`,
      p_function_name: "send-email",
      p_max_requests: 20,
      p_window_seconds: 60,
    });
    if (limit?.allowed !== true) return json({ error: "Too many requests. Please wait a minute." }, 429);

    return body.action === "invitation" ? await sendInvitation(admin, user.id, body) : await sendCampaign(admin, user.id, body);
  } catch (e) {
    console.error("[send-email]", e instanceof Error ? e.message : String(e));
    return json({ error: "The email could not be sent. Please try again later." }, 500);
  }
});
