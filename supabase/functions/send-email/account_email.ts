// Emails about a person's own account: welcome, trial ending, payment receipt, payment failed.
// They go to the user's own sign-in address. Every value that a person typed is escaped.
import { type EmailContent, escapeHtml, layout, link, oneLine, supportEmail, textFooter } from "./email.ts";
import {
  buildInvoicePdf,
  cycleLabel,
  formatRs,
  invoiceDay,
  invoiceFileName,
  invoiceLines,
  planLabel,
  type Seller,
  type TaxInvoice,
  toBase64,
} from "../_shared/invoice.ts";

const FOOTER = "You get this email because you have a SocioVik account.";
const small = (text: string) => `<p style="font-size:13px;color:#6b7280">${text}</p>`;
const heading = (text: string) => `<h1 style="font-size:20px;margin:0 0 12px">${escapeHtml(text)}</h1>`;
const hello = (name: unknown) => `Hi ${oneLine(name, 80) || "there"},`;

/** Whole days from now until the moment, never less than 1 while it is in the future. */
export function daysLeft(until: string, now: Date): number {
  return Math.max(1, Math.ceil((new Date(until).getTime() - now.getTime()) / 86_400_000));
}

const dayText = (n: number) => (n === 1 ? "1 day" : `${n} days`);

export function welcomeEmail(i: { name: string | null; trialEndsAt: string | null; trialPlan: string | null; appUrl: string; now: Date }): EmailContent {
  const trial = i.trialEndsAt && new Date(i.trialEndsAt) > i.now
    ? `Your free trial of the ${planLabel(i.trialPlan || "essential")} plan runs until ${invoiceDay(i.trialEndsAt)}. No card is needed.`
    : "";
  const steps = [
    "Connect your social accounts.",
    "Write a post and schedule it, or publish it now.",
    "See how your posts do under Analytics.",
  ];
  const help = `Questions? Write to ${supportEmail()}.`;
  return {
    subject: "Welcome to SocioVik",
    html: layout(
      heading("Welcome to SocioVik") + `<p>${escapeHtml(hello(i.name))}</p>` +
        `<p>Your account is ready.${trial ? ` ${escapeHtml(trial)}` : ""}</p>` +
        `<p style="margin-bottom:6px">Three steps to start:</p><ol style="margin:0 0 16px;padding-left:20px">${steps.map((s) => `<li>${s}</li>`).join("")}</ol>` +
        `<p>${link(`${i.appUrl}/dashboard`, "Open SocioVik", true)}</p>${small(escapeHtml(help))}`,
      FOOTER,
    ),
    text: `Welcome to SocioVik\n\n${hello(i.name)}\n\nYour account is ready.${trial ? ` ${trial}` : ""}\n\nThree steps to start:\n` +
      steps.map((s, n) => `${n + 1}. ${s}`).join("\n") + `\n\n${i.appUrl}/dashboard\n\n${help}\n\n${textFooter()}`,
  };
}

export function trialEndingEmail(i: { name: string | null; trialEndsAt: string; trialPlan: string | null; appUrl: string; now: Date }): EmailContent {
  const left = dayText(daysLeft(i.trialEndsAt, i.now));
  const line = `Your free trial of the ${planLabel(i.trialPlan || "essential")} plan ends on ${invoiceDay(i.trialEndsAt)}.`;
  const after = "After that, publishing and AI stop until you choose a plan. Your posts, accounts and data are kept.";
  return {
    subject: `Your SocioVik trial ends in ${left}`,
    html: layout(
      heading(`Your trial ends in ${left}`) + `<p>${escapeHtml(hello(i.name))}</p><p>${escapeHtml(line)}</p><p>${after}</p>` +
        `<p>${link(`${i.appUrl}/billing`, "Choose a plan", true)}</p>` + small("Prices include GST. Nothing is added at checkout."),
      FOOTER,
    ),
    text: `${hello(i.name)}\n\n${line}\n${after}\n\nChoose a plan: ${i.appUrl}/billing\nPrices include GST.\n\n${textFooter()}`,
  };
}

export function paymentFailedEmail(i: { name: string | null; plan: string; billingCycle: string | null; amount: number | null; appUrl: string }): EmailContent {
  const what = `${planLabel(i.plan)} plan (${cycleLabel(i.billingCycle).toLowerCase()})`;
  const amount = Number.isSafeInteger(i.amount) && i.amount! > 0 ? ` of ${formatRs(i.amount!)}` : "";
  const line = `Your payment${amount} for the SocioVik ${what} did not go through. Your plan has not changed.`;
  const note = "If money left your account, your bank returns it, usually within 5 to 7 working days.";
  return {
    subject: "Your SocioVik payment did not go through",
    html: layout(
      heading("Payment not completed") + `<p>${escapeHtml(hello(i.name))}</p><p>${escapeHtml(line)}</p>` +
        `<p>${link(`${i.appUrl}/billing`, "Try again", true)}</p>` + small(`${note} Need help? Write to ${escapeHtml(supportEmail())}.`),
      FOOTER,
    ),
    text: `${hello(i.name)}\n\n${line}\n\nTry again: ${i.appUrl}/billing\n\n${note}\nNeed help? Write to ${supportEmail()}.\n\n${textFooter()}`,
  };
}

/** The receipt, with the tax invoice attached as a PDF. The figures in the email are the ones on the invoice. */
export async function paymentReceiptEmail(i: { invoice: TaxInvoice; seller: Seller; appUrl: string }): Promise<EmailContent> {
  const inv = i.invoice;
  const { description, period, rows } = invoiceLines(inv, i.seller);
  const facts: [string, string][] = [
    ["Invoice no.", inv.invoice_number],
    ["Paid on", invoiceDay(inv.paid_at)],
    ["Plan", description],
    ["Period", period],
    ...rows,
  ];
  const cell = "padding:8px 0;border-bottom:1px solid #f3f4f6;vertical-align:top";
  const table = `<table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px">${
    facts.map(([a, b], n) =>
      `<tr><td style="${cell};color:#6b7280">${escapeHtml(a)}</td>` +
      `<td style="${cell};text-align:right${n === facts.length - 1 ? ";font-weight:700" : ""}">${escapeHtml(b)}</td></tr>`
    ).join("")
  }</table>`;
  const note = "Your tax invoice is attached as a PDF. You can also download it from the Billing page.";
  const pdf = await buildInvoicePdf(inv, i.seller);
  return {
    subject: `Payment received: SocioVik invoice ${oneLine(inv.invoice_number, 40)}`,
    html: layout(
      heading("Thank you for your payment") + `<p>${escapeHtml(hello(inv.buyer_name))}</p><p>We received your payment. Here is your receipt.</p>` +
        table + `<p style="margin-top:20px">${link(`${i.appUrl}/billing`, "Open billing", true)}</p>${small(note)}`,
      FOOTER,
    ),
    text: `${hello(inv.buyer_name)}\n\nWe received your payment. Here is your receipt.\n\n` +
      facts.map(([a, b]) => `${a}: ${b}`).join("\n") + `\n\n${note}\n${i.appUrl}/billing\n\n${textFooter()}`,
    attachments: [{ filename: invoiceFileName(inv.invoice_number), content: toBase64(pdf) }],
  };
}
