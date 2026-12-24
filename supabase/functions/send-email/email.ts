// Builds the emails and sends one through Resend. All text that a person typed is
// escaped here. Nothing in this file reads the request of the caller.

export interface EmailAttachment {
  filename: string;
  /** The file, base64 encoded. */
  content: string;
}

export interface EmailContent {
  subject: string;
  html: string;
  text: string;
  attachments?: EmailAttachment[];
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** One line without control characters, for subjects and names. */
export function oneLine(value: unknown, max: number): string {
  // deno-lint-ignore no-control-regex
  return String(value ?? "").replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** Brand red of the logo, darkened a little so white text on it passes AA contrast. */
export const BRAND_COLOR = "#C40000";
export const LOGO_URL = "https://www.sociovik.com/logo.png";
export const SITE_URL = "https://www.sociovik.com";

/** The support address shown in every footer. A value that is not a plain address is ignored. */
export function supportEmail(): string {
  const value = (Deno.env.get("SUPPORT_EMAIL") ?? "").trim();
  return /^[^\s@<>"',;:\\()[\]]+@[^\s@<>"',;:\\()[\]]+\.[a-z0-9-]{2,}$/i.test(value) ? value : "support@sociovik.com";
}

export function link(url: string, label: string, button = false): string {
  const style = button
    ? `display:inline-block;background:${BRAND_COLOR};color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px`
    : `color:${BRAND_COLOR};word-break:break-all`;
  return `<a href="${escapeHtml(url)}" style="${style}">${escapeHtml(label)}</a>`;
}

/** The last lines of every email, as plain text. */
export function textFooter(): string {
  return `SocioVik\n${SITE_URL}\nHelp: ${supportEmail()}`;
}

/**
 * The one frame of every SocioVik email: logo on top, the content card, then the shared footer.
 * footerHtml is the line about this email (who sent it, an unsubscribe link); it is HTML, already escaped.
 */
export function layout(innerHtml: string, footerHtml: string): string {
  const support = supportEmail();
  const muted = "color:#6b7280;text-decoration:underline";
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f9fafb;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#111827">` +
    `<div style="max-width:560px;margin:0 auto 16px;text-align:center"><a href="${SITE_URL}" style="text-decoration:none">` +
    `<img src="${LOGO_URL}" width="160" alt="SocioVik" style="display:inline-block;border:0;width:160px;max-width:100%;height:auto"></a></div>` +
    `<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;padding:28px">${innerHtml}</div>` +
    `<p style="max-width:560px;margin:16px auto 0;font-size:12px;color:#6b7280;text-align:center">${footerHtml ? footerHtml + "<br>" : ""}` +
    `<a href="${SITE_URL}" style="${muted}">www.sociovik.com</a> &nbsp;|&nbsp; Help: ` +
    `<a href="mailto:${escapeHtml(support)}" style="${muted}">${escapeHtml(support)}</a></p></body></html>`;
}

export function unsubscribeFooter(workspaceName: string, unsubscribeUrl: string): { html: string; text: string } {
  return {
    html: `Sent by ${escapeHtml(workspaceName)} with SocioVik. ${link(unsubscribeUrl, "Unsubscribe")}`,
    text: `Sent by ${workspaceName} with SocioVik.\nUnsubscribe: ${unsubscribeUrl}`,
  };
}

const ROLE_LABELS: Record<string, string> = {
  admin: "Admin",
  manager: "Manager",
  content_creator: "Content Creator",
  client: "Client",
};

export function invitationEmail(i: { workspaceName: string; role: string; inviteUrl: string }): EmailContent {
  const name = oneLine(i.workspaceName, 80) || "a workspace";
  const role = ROLE_LABELS[i.role] ?? "Member";
  const note = "This link works once and only for this email address. If you did not expect it, ignore this email.";
  return {
    subject: `You are invited to join ${name} on SocioVik`,
    html: layout(
      `<p>You are invited to join <strong>${escapeHtml(name)}</strong> on SocioVik as ${escapeHtml(role)}.</p>` +
        `<p>${link(i.inviteUrl, "Open invitation", true)}</p><p style="font-size:13px;color:#6b7280">${note}</p>`,
      "Sent by SocioVik",
    ),
    text: `You are invited to join ${name} on SocioVik as ${role}.\n\n${i.inviteUrl}\n\n${note}`,
  };
}

export function networkReportEmail(i: { accountName: string; periodLabel: string; reportUrl: string }): EmailContent {
  const name = oneLine(i.accountName, 80) || "your account";
  const period = oneLine(i.periodLabel, 60);
  const note = "The link opens the live report. Sign in to see it. You can save it as a PDF from the page.";
  return {
    subject: `Analytics report for ${name}`,
    html: layout(
      `<p>Here is the analytics report for <strong>${escapeHtml(name)}</strong> (${escapeHtml(period)}).</p>` +
        `<p>${link(i.reportUrl, "Open report", true)}</p><p style="font-size:13px;color:#6b7280">${note}</p>`,
      "Sent by SocioVik",
    ),
    text: `Analytics report for ${name} (${period}).\n\n${i.reportUrl}\n\n${note}`,
  };
}

const DEFAULT_REVIEW_BODY = "Hi {{customer_name}},\n\nThank you for choosing {{business_name}}. " +
  "We would love to hear your feedback.\n\n{{cta_button}}\n\nThank you,\n{{business_name}} Team";

export interface CampaignSnapshot {
  subject?: string | null;
  body?: string | null;
  cta_text?: string | null;
  review_url: string;
}

export function reviewEmail(i: {
  snapshot: CampaignSnapshot;
  workspaceName: string;
  customerName: string;
  unsubscribeUrl: string;
}): EmailContent {
  if (!/^https:\/\/[^\s"'<>\\]+$/.test(i.snapshot.review_url ?? "")) throw new Error("review link is not valid");
  const url = i.snapshot.review_url;
  const business = oneLine(i.workspaceName, 80);
  const cta = oneLine(i.snapshot.cta_text, 60) || "Leave a Review";
  const values: Record<string, string> = {
    customer_name: oneLine(i.customerName, 80) || "there",
    business_name: business,
    review_link: url,
    cta_button: `${cta}: ${url}`,
  };
  let body = (i.snapshot.body ?? "").trim().slice(0, 10_000) || DEFAULT_REVIEW_BODY;
  if (!/\{\{\s*(cta_button|review_link)\s*\}\}/.test(body)) body += "\n\n{{cta_button}}";

  // One pass over the template, so a placeholder inside a customer name is never filled in.
  const fill = (template: string, literal: (s: string) => string, value: (key: string) => string | undefined) => {
    let out = "";
    let last = 0;
    for (const m of template.matchAll(/\{\{\s*(\w+)\s*\}\}/g)) {
      out += literal(template.slice(last, m.index)) + (value(m[1]) ?? literal(m[0]));
      last = m.index + m[0].length;
    }
    return out + literal(template.slice(last));
  };
  const html = fill(body, (s) => escapeHtml(s).replace(/\r?\n/g, "<br>"), (key) => {
    if (key === "cta_button") return link(url, cta, true);
    if (key === "review_link") return link(url, url);
    return Object.hasOwn(values, key) ? escapeHtml(values[key]) : undefined;
  });
  const plain = (s: string) => s;
  const lookup = (key: string) => Object.hasOwn(values, key) ? values[key] : undefined;
  const footer = unsubscribeFooter(business, i.unsubscribeUrl);
  return {
    subject: oneLine(fill((i.snapshot.subject ?? "").trim() || "How was your experience with {{business_name}}?", plain, lookup), 150),
    html: layout(html, footer.html),
    text: `${fill(body, plain, lookup)}\n\n${footer.text}`,
  };
}

export interface ReportFigures {
  total: number;
  by_status: Record<string, number>;
  by_platform: { platform: string; total: number; published: number; failed: number }[];
}

const STATUS_LABELS: [string, string][] = [
  ["published", "Published"],
  ["scheduled", "Scheduled"],
  ["publishing", "Publishing"],
  ["draft", "Drafts"],
  ["failed", "Failed"],
  ["cancelled", "Cancelled"],
];

function day(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function reportEmail(i: {
  reportName: string;
  workspaceName: string;
  periodStart: string;
  periodEnd: string;
  figures: ReportFigures;
  unsubscribeUrl: string;
}): EmailContent {
  const name = oneLine(i.reportName, 100) || "Publishing report";
  const workspace = oneLine(i.workspaceName, 80);
  const period = `${day(i.periodStart)} to ${day(i.periodEnd)} (UTC)`;
  const statuses = STATUS_LABELS.filter(([key]) => (i.figures.by_status[key] ?? 0) > 0)
    .map(([key, label]) => [label, String(i.figures.by_status[key])]);
  const platforms = i.figures.by_platform.map((p) => [p.platform, `${p.total} posts, ${p.published} published, ${p.failed} failed`]);
  const table = (rows: string[][]) =>
    `<table style="width:100%;border-collapse:collapse">${
      rows.map(([a, b]) =>
        `<tr><td style="padding:6px 0;border-bottom:1px solid #f3f4f6">${escapeHtml(a)}</td>` +
        `<td style="padding:6px 0;border-bottom:1px solid #f3f4f6;text-align:right">${escapeHtml(b)}</td></tr>`
      ).join("")
    }</table>`;
  const none = "There were no posts in this period.";
  const list = (rows: string[][]) => rows.map(([a, b]) => `${a}: ${b}`).join("\n");
  const footer = unsubscribeFooter(workspace, i.unsubscribeUrl);
  return {
    subject: oneLine(`${name}: ${workspace}`, 150),
    html: layout(
      `<h1 style="font-size:20px;margin:0 0 4px">${escapeHtml(name)}</h1>` +
        `<p style="margin:0 0 16px;color:#6b7280">${escapeHtml(workspace)}, ${escapeHtml(period)}</p>` +
        (i.figures.total === 0 ? `<p>${none}</p>` : `<p><strong>${escapeHtml(i.figures.total)}</strong> posts in this period.</p>` +
          `<h2 style="font-size:15px">By status</h2>${table(statuses)}<h2 style="font-size:15px">By platform</h2>${table(platforms)}`),
      footer.html,
    ),
    text: `${name}\n${workspace}, ${period}\n\n` +
      (i.figures.total === 0 ? none : `${i.figures.total} posts in this period.\n\nBy status\n${list(statuses)}\n\nBy platform\n${list(platforms)}`) +
      `\n\n${footer.text}`,
  };
}

export type SendOutcome =
  | { outcome: "sent"; id: string }
  /** The service refused this one email. It will not be tried again. */
  | { outcome: "failed"; error: string }
  /** The email may have been sent. It must not be tried again. */
  | { outcome: "unknown"; error: string }
  /** The service refuses every email now (key, sender or rate). Nothing was sent. */
  | { outcome: "refused"; error: string };

const ATTEMPTS = 3;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Retries use the same idempotency key, so Resend sends the email once at most. */
export async function sendWithResend(
  apiKey: string,
  from: string,
  to: string,
  sendId: string,
  content: EmailContent,
  unsubscribeUrl?: string,
  replyTo?: string,
): Promise<SendOutcome> {
  const body = JSON.stringify({
    from,
    to: [to],
    subject: content.subject,
    html: content.html,
    text: content.text,
    ...(content.attachments?.length ? { attachments: content.attachments } : {}),
    ...(replyTo ? { reply_to: replyTo } : {}),
    ...(unsubscribeUrl ? { headers: { "List-Unsubscribe": `<${unsubscribeUrl}>` } } : {}),
  });
  let maybeSent = false;
  let error = "";
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    if (attempt > 1) await pause(600 * attempt);
    let res: Response;
    try {
      res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": sendId },
        body,
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      maybeSent = true;
      error = "no answer from the email service";
      continue;
    }
    const data = await res.json().catch(() => null) as { id?: unknown; name?: unknown } | null;
    if (res.ok) return { outcome: "sent", id: typeof data?.id === "string" ? data.id : "" };

    const name = typeof data?.name === "string" ? data.name.slice(0, 60) : "";
    error = `${res.status} ${name}`.trim();
    if (res.status >= 500 || res.status === 409) {
      maybeSent = true;
      continue;
    }
    if (res.status === 429 && !name.includes("quota")) continue;
    if (maybeSent) break;
    if ([401, 403, 429].includes(res.status) || name === "invalid_from_address") return { outcome: "refused", error };
    return { outcome: "failed", error };
  }
  return maybeSent ? { outcome: "unknown", error } : { outcome: "refused", error };
}

export interface DigestItem { title: string; message: string | null; url: string | null }

/** Email about one or more notifications. Titles and messages are escaped. Links stay on the app address. */
export function notificationEmail(i: {
  workspaceName: string; mode: "instant" | "hourly" | "daily"; count: number; items: DigestItem[]; appUrl: string; unsubscribeUrl: string;
}): EmailContent {
  const ws = oneLine(i.workspaceName, 80) || "your workspace";
  const items = i.items.slice(0, 20).map((x) => ({
    title: oneLine(x.title, 200),
    message: oneLine(x.message, 300),
    url: x.url && x.url.startsWith("/") && !x.url.startsWith("//") ? i.appUrl + x.url : i.appUrl + "/dashboard/notifications",
  }));
  const more = Math.max(0, i.count - items.length);
  const subject = i.count === 1 && items[0]
    ? items[0].title
    : `${i.count} updates in ${ws}${i.mode === "daily" ? " today" : ""}`;
  const rows = items.map((x) =>
    `<p style="margin:0 0 14px"><strong>${escapeHtml(x.title)}</strong><br>${escapeHtml(x.message)}<br>${link(x.url, "Open")}</p>`
  ).join("") + (more ? `<p style="color:#6b7280">and ${more} more in the app.</p>` : "");
  const footer = unsubscribeFooter(ws, i.unsubscribeUrl);
  const text = items.map((x) => `${x.title}\n${x.message}\n${x.url}`).join("\n\n") + (more ? `\n\nand ${more} more in the app.` : "");
  return {
    subject,
    html: layout(`<p>${i.mode === "daily" ? "Your daily summary" : "News"} for <strong>${escapeHtml(ws)}</strong>:</p>${rows}`, footer.html),
    text: `${text}\n\n${footer.text}`,
  };
}
