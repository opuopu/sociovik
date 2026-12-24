// "Request a demo": checks the form, stores it, then sends it to the admins by email.
// The visitor sees an error only when it could be neither stored nor emailed.
import { answer, type CountCall, readJson, visitorKey } from "../_shared/public_request.ts";
import { type EmailContent, escapeHtml, layout, link, oneLine, type SendOutcome } from "../send-email/email.ts";

const EMAIL_RE = /^[^\s@<>"',;:\\()[\]]+@[^\s@<>"',;:\\()[\]]+\.[a-z0-9-]{2,}$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = 86_400_000;
export const MAX_DAYS_AHEAD = 90;

export interface DemoRequest {
  name: string;
  email: string;
  phone: string;
  company: string;
  note: string;
  startsAt: Date;
  timezone: string;
}

export function isTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function checkDemo(body: Record<string, unknown>, now: Date): DemoRequest | { error: string } {
  const text = (key: string, max: number) => oneLine(typeof body[key] === "string" ? body[key] : "", max);
  const name = text("name", 100);
  const email = text("email", 254);
  const phone = text("phone", 30);
  const timezone = text("timezone", 60);
  const startsAt = new Date(typeof body.startsAt === "string" ? body.startsAt : NaN);
  if (name.length < 2) return { error: "Enter your name." };
  if (!EMAIL_RE.test(email)) return { error: "Enter a valid email address." };
  const digits = phone.replace(/\D/g, "").length;
  if (!/^[+\d\s().-]+$/.test(phone) || digits < 7 || digits > 15) return { error: "Enter a valid phone number with the country code." };
  if (Number.isNaN(startsAt.getTime()) || !timezone || !isTimezone(timezone)) return { error: "Choose a date and a time." };
  if (startsAt.getTime() < now.getTime() + 30 * 60_000) return { error: "This time has passed. Choose a later time." };
  if (startsAt.getTime() > now.getTime() + MAX_DAYS_AHEAD * DAY) return { error: "Choose a date within the next 90 days." };
  const note = (typeof body.note === "string" ? body.note : "")
    // deno-lint-ignore no-control-regex
    .replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, " ").trim().slice(0, 1000);
  return { name, email, phone, company: text("company", 120), note, startsAt, timezone };
}

export function formatTime(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone, weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true,
  }).format(date) + ` (${timeZone.replace(/_/g, " ")})`;
}

export function demoEmail(d: DemoRequest, teamZone: string): EmailContent {
  const theirs = formatTime(d.startsAt, d.timezone);
  const ours = formatTime(d.startsAt, teamZone);
  const rows: [string, string, string?][] = [
    ["Wanted time", ours === theirs ? theirs : ours],
    ...(ours === theirs ? [] : [["Visitor's own time", theirs] as [string, string]]),
    ["Name", d.name],
    ["Email", d.email, `mailto:${d.email}`],
    ["Phone", d.phone, `tel:${d.phone.replace(/[^\d+]/g, "")}`],
    ["Company", d.company || "Not given"],
  ];
  const cell = "padding:10px 0;border-bottom:1px solid #e5e7eb;vertical-align:top";
  const html = layout(
    `<h1 style="margin:0 0 4px;font-size:20px">New demo request</h1>` +
      `<p style="margin:0 0 16px;color:#6b7280">${escapeHtml(d.name)} would like a demo of SocioVik.</p>` +
      `<table role="presentation" style="width:100%;border-collapse:collapse;font-size:15px">` +
      rows.map(([label, value, href]) =>
        `<tr><td style="${cell};width:140px;color:#6b7280">${label}</td><td style="${cell};font-weight:600">${href ? link(href, value) : escapeHtml(value)}</td></tr>`
      ).join("") + `</table>` +
      (d.note ? `<p style="margin:20px 0 4px;color:#6b7280">Note or question</p><p style="margin:0;white-space:pre-line">${escapeHtml(d.note)}</p>` : ""),
    "Sent from the Request a demo page. Reply to this email to answer the visitor. The time is not confirmed yet.",
  );
  const text = "New demo request\n\n" + rows.map(([label, value]) => `${label}: ${value}`).join("\n") +
    (d.note ? `\n\nNote or question:\n${d.note}` : "") + "\n\nReply to this email to answer the visitor. The time is not confirmed yet.";
  return { subject: `Demo request: ${d.name}${d.company ? `, ${d.company}` : ""}`.slice(0, 150), html, text };
}

export interface DemoDeps {
  now: () => Date;
  secret: string;
  teamZone: string;
  count: CountCall;
  recipients: () => Promise<string[]>;
  send: (to: string, sendId: string, content: EmailContent, replyTo: string) => Promise<SendOutcome>;
  save: (id: string, demo: DemoRequest) => Promise<void>;
  mark: (id: string, status: "sent" | "failed", error: string | null) => Promise<void>;
}

const NOT_SENT = "We could not send your request. Please try again, or write to support@sociovik.com.";

export async function handleDemo(req: Request, deps: DemoDeps): Promise<Response> {
  if (req.method === "OPTIONS") return answer(null, 204);
  if (req.method !== "POST") return answer({ error: "Method not allowed" }, 405);
  const body = await readJson(req, 10_000);
  if (!body) return answer({ error: "Invalid request" }, 400);
  // Hidden from people. A bot that fills it in gets a normal answer and no email is sent.
  if (typeof body.website === "string" && body.website.trim()) return answer({ sent: true });
  const demo = checkDemo(body, deps.now());
  if ("error" in demo) return answer(demo, 400);
  const requestId = typeof body.requestId === "string" && UUID_RE.test(body.requestId) ? body.requestId.toLowerCase() : null;
  if (!requestId) return answer({ error: "Invalid request" }, 400);

  const visitor = await visitorKey(req, deps.secret);
  if (!await deps.count(visitor, "demo-request", { max: 5, seconds: 3600 })) {
    return answer({ error: "Too many requests. Please try again in an hour, or write to support@sociovik.com." }, 429);
  }
  if (!await deps.count("all", "demo-request", { max: 60, seconds: 3600 })) return answer({ error: NOT_SENT }, 503);

  // Stored first, so a failed email does not lose the request. A failed save still tries the email.
  const saved = await deps.save(requestId, demo).then(() => true, () => {
    console.error("demo-request: not saved");
    return false;
  });
  const mark = (status: "sent" | "failed", error: string | null) =>
    deps.mark(requestId, status, error).catch(() => console.error("demo-request: email status not saved"));

  let failure = "not sent";
  try {
    const to = await deps.recipients();
    if (!to.length) throw new Error("no admin email");
    const content = demoEmail(demo, deps.teamZone);
    // The same request id gives the same mail id, so a second click does not send it twice.
    const results = await Promise.all(to.map((address, i) => deps.send(address, `demo-${requestId}-${i}`, content, demo.email)));
    results.forEach((r) => { if (r.outcome !== "sent") console.error("demo-request:", r.outcome, r.error); });
    if (results.some((r) => r.outcome === "sent")) {
      await mark("sent", null);
      return answer({ sent: true });
    }
    failure = results.map((r) => r.outcome === "sent" ? "" : r.error).filter(Boolean).join("; ") || failure;
  } catch (err) {
    failure = err instanceof Error ? err.message : "failed";
    console.error("demo-request:", failure);
  }
  await mark("failed", failure.slice(0, 500));
  // A stored request reaches the team through the admin page.
  return saved ? answer({ sent: true }) : answer({ error: NOT_SENT }, 502);
}
