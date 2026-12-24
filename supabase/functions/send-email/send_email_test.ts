import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { reportEmail, reviewEmail } from "./email.ts";

// Runs the real handler against a small in-memory stand-in for the database API
// and the email service. The real SQL is covered by supabase/tests/email_sending_test.sql.
Deno.env.set("SUPABASE_URL", "https://db.test");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service");
Deno.env.set("SUPABASE_ANON_KEY", "anon");
Deno.env.set("CRON_SECRET", "cron");
Deno.env.set("APP_URL", "https://app.test");

type Handler = (req: Request) => Promise<Response>;
// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

const originalServe = Deno.serve;
let handler!: Handler;
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: Handler) => void (handler = h);
await import("./index.ts");
// deno-lint-ignore no-explicit-any
(Deno as any).serve = originalServe;

const INVITE = "11111111-1111-4111-8111-111111111111";
const CAMPAIGN = "22222222-2222-4222-8222-222222222222";
const TOKEN = "a".repeat(64);
const UNSUB = "b".repeat(64);

function world() {
  return {
    roles: { owner: "admin", manager: "manager", creator: "content_creator" } as Record<string, string>, // in workspace w1
    workspaces: [{ id: "w1", name: "Acme" }] as Row[],
    workspace_invitations: [{ id: INVITE, workspace_id: "w1", role: "client", invite_email: "new@x.test", token: TOKEN }] as Row[],
    review_campaigns: [{
      id: CAMPAIGN,
      workspace_id: "w1",
      status: "draft",
      send_snapshot: { subject: "Hi", body: "Dear {{customer_name}} {{cta_button}}", cta_text: "Review", review_url: "https://r.test/x" },
    }] as Row[],
    customers: [{ email: "c1@x.test", name: "One" }, { email: "c2@x.test", name: "Two" }] as Row[],
    unsubscribed: [] as string[],
    report: null as Row | null,
    account: [] as Row[], // what due_account_emails returns
    tax_invoices: [] as Row[],
    log: new Map<string, Row>(),
    dailyLimit: 100,
    mails: [] as Row[],
    service: (() => Response.json({ id: "re_1" })) as () => Response | Promise<Response>,
    runsFinished: 0,
  };
}
type World = ReturnType<typeof world>;

function claim(w: World, key: string, recipient: string, extra: Row = {}): Row {
  if (w.log.has(key)) return { state: "duplicate" };
  if (!key.startsWith("invitation") && w.unsubscribed.includes(recipient)) return { state: "unsubscribed" };
  if (w.log.size >= w.dailyLimit) return { state: "limit" };
  w.log.set(key, { id: key, status: "sending" });
  return { state: "claimed", id: key, recipient, unsubscribe_token: UNSUB, ...extra };
}

function rpc(w: World, name: string, a: Row): unknown {
  switch (name) {
    case "check_rate_limit":
      return { allowed: true };
    case "email_actor_role":
      return a.p_workspace_id === "w1" ? w.roles[a.p_user_id] ?? null : null;
    case "claim_invitation_email": {
      const inv = w.workspace_invitations.find((i) => i.id === a.p_invitation_id)!;
      return inv.token === a.p_token ? claim(w, `invitation:${inv.id}`, inv.invite_email) : { state: "invalid" };
    }
    case "start_review_campaign": {
      const c = w.review_campaigns[0];
      if (c.status !== "draft") return { $error: { code: "P0001", message: "This campaign was already sent" } };
      c.status = "active";
      return null;
    }
    case "claim_campaign_email": {
      const next = w.customers.find((c) => !w.unsubscribed.includes(c.email) && !w.log.has(`campaign:${c.email}`));
      if (next) return claim(w, `campaign:${next.email}`, next.email, { customer_name: next.name });
      w.review_campaigns[0].status = "completed";
      return { state: "done" };
    }
    case "due_review_campaigns":
      return w.review_campaigns.filter((c) => c.status === "active").map((c) => c.id);
    case "claim_due_report": {
      const r = w.report && !w.report.claimed ? w.report : null;
      if (r) r.claimed = true;
      return r;
    }
    case "claim_report_email":
      return claim(w, `report:${a.p_run_at}:${a.p_recipient}`, a.p_recipient);
    case "finish_report_run":
      w.runsFinished++;
      return null;
    case "finish_email_send":
      if (a.p_status === "released") w.log.delete(a.p_id);
      else w.log.get(a.p_id)!.status = a.p_status;
      return null;
    case "queue_approval_reminders":
      return 0;
    case "claim_notification_batches":
      return [];
    case "due_account_emails":
      return w.account.filter((i) => !w.log.has(`${i.kind}:${i.key}`));
    case "claim_account_email":
      return claim(w, `${a.p_kind}:${a.p_key}`, `${a.p_user_id}@x.test`, { unsubscribe_token: null });
  }
  throw new Error(`unknown rpc ${name}`);
}

async function call(
  w: World,
  body: Row,
  o: { user?: string; key?: string; headers?: Record<string, string> } = {},
): Promise<{ status: number; body: Row }> {
  const original = globalThis.fetch;
  Deno.env.set("RESEND_API_KEY", o.key ?? "re_test");
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.host === "api.resend.com") {
      w.mails.push({ ...await request.json(), key: request.headers.get("idempotency-key") });
      return await w.service();
    }
    assertEquals(url.host, "db.test");
    if (url.pathname.startsWith("/auth/")) {
      const id = request.headers.get("authorization")?.replace("Bearer ", "");
      return id === "bad" ? Response.json({ message: "bad jwt" }, { status: 401 }) : Response.json({ id });
    }
    const path = url.pathname.replace("/rest/v1/", "");
    if (path.startsWith("rpc/")) {
      const result = rpc(w, path.slice(4), await request.json()) as Row | null;
      return result?.$error ? Response.json(result.$error, { status: 400 }) : Response.json(result);
    }
    const id = url.searchParams.get("id")?.slice(3);
    const rows = (w as unknown as Record<string, Row[]>)[path].filter((r) => r.id === id);
    return Response.json(request.headers.get("accept")?.includes("object") ? rows[0] : rows);
  }) as typeof fetch;
  try {
    const headers: Record<string, string> = { ...(o.user ? { Authorization: `Bearer ${o.user}` } : {}), ...o.headers };
    const res = await handler(new Request("https://fn.test/", { method: "POST", headers, body: JSON.stringify(body) }));
    return { status: res.status, body: await res.json() };
  } finally {
    globalThis.fetch = original;
  }
}

const invite = { action: "invitation", invitationId: INVITE, token: TOKEN };
const campaign = { action: "campaign", campaignId: CAMPAIGN };
const cron = { headers: { "x-cron-secret": "cron" } };
const report = (recipients: string[]) => ({
  id: "r1",
  workspace_id: "w1",
  name: "Weekly",
  recipients,
  run_at: "2026-12-16T10:00:00+00:00",
  period_start: "2026-12-09T10:00:00+00:00",
  period_end: "2026-12-16T10:00:00+00:00",
  figures: { total: 3, by_status: { published: 2, failed: 1 }, by_platform: [{ platform: "facebook", total: 3, published: 2, failed: 1 }] },
});

Deno.test("missing key: status is only true or false, and nothing is claimed or sent", async () => {
  const w = world();
  w.report = report(["a@x.test"]);
  assertEquals((await call(w, { action: "status" }, { user: "owner", key: "" })).body, { connected: false });
  assertEquals((await call(w, { action: "status" }, { user: "owner" })).body, { connected: true });
  for (const body of [invite, campaign]) {
    assertEquals(await call(w, body, { user: "owner", key: "" }), { status: 503, body: { error: "Email is not connected yet" } });
  }
  assertEquals((await call(w, { action: "run-due" }, { ...cron, key: "" })).body.message, "Email is not connected yet");
  assertEquals([w.mails.length, w.log.size, w.review_campaigns[0].status, w.report!.claimed], [0, 0, "draft", undefined]);
});

Deno.test("sign-in is required, and run-due needs the cron secret", async () => {
  const w = world();
  w.report = report(["a@x.test"]);
  for (const body of [{ action: "status" }, invite, campaign]) {
    assertEquals((await call(w, body)).status, 401);
    assertEquals((await call(w, body, { user: "bad" })).status, 401);
  }
  assertEquals((await call(w, { action: "run-due" }, { user: "owner" })).status, 401);
  assertEquals((await call(w, { action: "run-due" }, { headers: { "x-cron-secret": "wrong" } })).status, 401);
  assertEquals((await call(w, campaign, cron)).status, 401);
  assertEquals(w.mails.length, 0);
});

Deno.test("wrong role: a manager cannot email invitations, a creator cannot send campaigns", async () => {
  const w = world();
  assertEquals((await call(w, invite, { user: "manager" })).status, 403);
  assertEquals((await call(w, invite, { user: "creator" })).status, 403);
  assertEquals((await call(w, campaign, { user: "creator" })).status, 403);
  assertEquals([w.mails.length, w.log.size], [0, 0]);
});

Deno.test("foreign workspace: looks the same as a missing row", async () => {
  const w = world();
  assertEquals(await call(w, invite, { user: "stranger" }), { status: 404, body: { error: "Invitation not found" } });
  assertEquals(await call(w, campaign, { user: "stranger" }), { status: 404, body: { error: "Campaign not found" } });
  assertEquals(w.mails.length, 0);
});

Deno.test("invitation: address and link come from the server, extra input is ignored, sent once", async () => {
  const w = world();
  const body = { ...invite, to: "evil@x.test", from: "evil@x.test", email: "evil@x.test", html: "<b>evil</b>", link: "https://evil.test" };
  assertEquals((await call(w, body, { user: "owner" })).body, { success: true });
  assertEquals(w.mails[0].to, ["new@x.test"]);
  assertEquals(w.mails[0].from, "SocioVik <no-reply@sociovik.com>");
  assertStringIncludes(w.mails[0].html, `href="https://app.test/invite/${TOKEN}"`);
  assert(!JSON.stringify(w.mails).includes("evil"));

  assertEquals((await call(w, invite, { user: "owner" })).status, 409);
  assertEquals(w.mails.length, 1);

  const other = world();
  assertEquals((await call(other, { ...invite, token: "c".repeat(64) }, { user: "owner" })).status, 400);
  assertEquals(other.mails.length, 0);
});

Deno.test("campaign: own customers only, unsubscribed are skipped, a repeat sends nothing", async () => {
  const w = world();
  w.unsubscribed = ["c1@x.test"];
  const r = await call(w, { ...campaign, recipients: ["evil@x.test"] }, { user: "manager" });
  assertEquals(r.body, { success: true, sent: 1, failed: 0, ended: "done" });
  assertEquals(w.mails.map((m) => m.to), [["c2@x.test"]]);
  assertStringIncludes(w.mails[0].html, `https://app.test/unsubscribe/${UNSUB}`);
  assertEquals(w.mails[0].headers, { "List-Unsubscribe": `<https://app.test/unsubscribe/${UNSUB}>` });

  assertEquals((await call(w, campaign, { user: "manager" })).body, { error: "This campaign was already sent" });
  assertEquals(w.mails.length, 1);
});

Deno.test("campaign: the daily limit stops it, and the hourly job sends only the rest", async () => {
  const w = world();
  w.dailyLimit = 1;
  assertEquals((await call(w, campaign, { user: "owner" })).body, { success: true, sent: 1, failed: 0, ended: "limit" });
  w.dailyLimit = 100;
  assertEquals((await call(w, { action: "run-due" }, cron)).body.sent, 1);
  assertEquals(w.mails.map((m) => m.to[0]), ["c1@x.test", "c2@x.test"]);
});

Deno.test("reports: saved recipients get real figures once, unsubscribed are skipped", async () => {
  const w = world();
  w.unsubscribed = ["gone@x.test"];
  w.report = report(["a@x.test", "gone@x.test"]);
  assertEquals((await call(w, { action: "run-due", recipients: ["evil@x.test"] }, cron)).body.sent, 1);
  assertEquals(w.mails.map((m) => m.to), [["a@x.test"]]);
  assertStringIncludes(w.mails[0].text, "3 posts in this period");
  assertStringIncludes(w.mails[0].text, "Published: 2");
  assertEquals(w.runsFinished, 1);

  w.report!.claimed = false; // the run is taken again, as after a kill
  await call(w, { action: "run-due" }, cron);
  assertEquals(w.mails.length, 1);
});

Deno.test("performance report: chosen figures and a link, sent once, also after a crash", async () => {
  const w = world();
  w.report = {
    ...report(["a@x.test"]),
    figures: undefined,
    performance: {
      kind: "post",
      columns: ["likes"],
      timezone: "Asia/Dhaka",
      start_day: "2026-11-01",
      end_day: "2026-11-30",
      accounts: 1,
      posts: 1,
      failed: 0,
      totals: { likes: [1200, 1] },
      rows: [{ date: "2026-11-02", platform: "facebook", account: "Page", text: "Hello", likes: 1200 }],
    },
  };
  assertEquals((await call(w, { action: "run-due" }, cron)).body.sent, 1);
  assertStringIncludes(w.mails[0].text, "Likes: 1,200");
  assertStringIncludes(w.mails[0].text, "https://app.test/dashboard/reports?schedule=r1&from=2026-11-01&to=2026-11-30");
  assertEquals(w.runsFinished, 1);
  w.report!.claimed = false;
  await call(w, { action: "run-due" }, cron);
  assertEquals(w.mails.length, 1);
});

Deno.test("service errors: a refusal frees the claim, an unknown result is never sent again", async () => {
  const refused = world();
  refused.service = () => Response.json({ name: "invalid_api_key" }, { status: 403 });
  assertEquals((await call(refused, campaign, { user: "owner" })).body.ended, "refused");
  assertEquals([refused.mails.length, refused.log.size], [1, 0]);

  const unknown = world();
  unknown.service = () => Promise.reject(new TypeError("reset"));
  assertEquals((await call(unknown, invite, { user: "owner" })).status, 502);
  assertEquals(new Set(unknown.mails.map((m) => m.key)).size, 1); // inline retries share one idempotency key
  const tries = unknown.mails.length;
  assertEquals([...unknown.log.values()][0].status, "unknown");
  assertEquals((await call(unknown, invite, { user: "owner" })).status, 409);
  assertEquals(unknown.mails.length, tries);
});

Deno.test("HTML injection: typed text is escaped, and unsafe links are refused", async () => {
  const bad = `<img src=x onerror=alert(1)>"'`;
  const w = world();
  w.workspaces[0].name = `${bad}\r\nBcc: evil@x.test`;
  await call(w, invite, { user: "owner" });
  assert(!w.mails[0].html.includes("<img src=x"));
  assert(!/[\r\n]/.test(w.mails[0].subject));

  const mail = reviewEmail({
    snapshot: { subject: "Hi\r\nBcc: x", body: `${bad} {{customer_name}} {{constructor}}`, cta_text: bad, review_url: "https://r.test/?a=1&b=2" },
    workspaceName: bad,
    customerName: `${bad}{{review_link}}`,
    unsubscribeUrl: "https://app.test/unsubscribe/t",
  });
  assert(!mail.html.includes("<img src=x"));
  assert(!/[\r\n]/.test(mail.subject));
  assertStringIncludes(mail.html, "{{review_link}}"); // a placeholder in a name stays text
  assertStringIncludes(mail.html, "{{constructor}}");
  assertStringIncludes(mail.html, 'href="https://r.test/?a=1&amp;b=2"');
  for (const review_url of ["javascript:alert(1)", "http://r.test", 'https://r.test/"><script>']) {
    let threw = false;
    try {
      reviewEmail({ snapshot: { review_url }, workspaceName: "A", customerName: "B", unsubscribeUrl: "https://app.test/u" });
    } catch {
      threw = true;
    }
    assert(threw, review_url);
  }

  const rep = reportEmail({
    reportName: bad,
    workspaceName: bad,
    periodStart: "2026-12-09T00:00:00Z",
    periodEnd: "2026-12-16T00:00:00Z",
    figures: { total: 1, by_status: {}, by_platform: [{ platform: bad, total: 1, published: 0, failed: 0 }] },
    unsubscribeUrl: "https://app.test/unsubscribe/t",
  });
  assert(!rep.html.includes("<img src=x"));
});

const INVOICE_ID = "33333333-3333-4333-8333-333333333333";
const taxInvoice = {
  id: INVOICE_ID, user_id: "payer", invoice_number: "SV/2026-27/0001", issued_at: "2026-12-24T08:00:00Z", payment_id: "pay_1",
  plan: "essential", billing_cycle: "monthly", amount: 159900, currency: "INR", paid_at: "2026-12-24T07:59:00Z",
  period_start: "2026-12-24T07:59:00Z", period_end: "2027-01-23T07:59:00Z",
  buyer_name: `<img src=x onerror=alert(1)>`, buyer_email: "payer@x.test", buyer_state: null, buyer_gstin: null,
};

Deno.test("account emails: each is sent once to the user's own address, and the receipt carries the PDF invoice", async () => {
  const w = world();
  w.tax_invoices = [taxInvoice];
  w.account = [
    { kind: "payment_receipt", user_id: "payer", key: "pay_1", invoice_id: INVOICE_ID },
    { kind: "payment_failed", user_id: "u2", key: "pay_2", name: "Two", plan: "premium", billing_cycle: "yearly", amount: 3838800 },
    { kind: "welcome", user_id: "u3", key: "u3", name: "Three", trial_ends_at: "2099-01-01T00:00:00Z", trial_plan: "ultimate" },
    { kind: "trial_ending", user_id: "u4", key: "u4:1", name: null, trial_ends_at: new Date(Date.now() + 2.5 * 86_400_000).toISOString(), trial_plan: "essential" },
  ];
  // The webhook's call needs the cron secret like the hourly job.
  assertEquals((await call(w, { action: "run-account" }, { user: "owner" })).status, 401);
  assertEquals((await call(w, { action: "run-account" }, { headers: { "x-cron-secret": "wrong" } })).status, 401);
  assertEquals(w.mails.length, 0);

  const first = await call(w, { action: "run-due" }, cron);
  assertEquals([first.body.success, first.body.sent, first.body.failed], [true, 4, 0]);
  assertEquals(w.mails.map((m) => m.to[0]), ["payer@x.test", "u2@x.test", "u3@x.test", "u4@x.test"]);

  const [receipt, failed, welcome, trial] = w.mails;
  assertStringIncludes(receipt.subject, "SV/2026-27/0001");
  assertEquals(receipt.attachments.length, 1);
  assertEquals(receipt.attachments[0].filename, "SocioVik-invoice-SV-2026-27-0001.pdf");
  assert(atob(receipt.attachments[0].content).startsWith("%PDF-"));
  // GST is inside the amount paid: 1,599.00 = 1,355.08 + 243.92. Nothing is added on top.
  for (const part of ["Rs. 1,355.08", "IGST 18%", "Rs. 243.92", "Rs. 1,599.00"]) assertStringIncludes(receipt.html, part);
  assert(!receipt.html.includes("<img src=x"));
  assertStringIncludes(failed.html, "Rs. 38,388.00");
  assertStringIncludes(failed.html, "Professional plan (yearly)");
  assertEquals(failed.attachments, undefined);
  assertStringIncludes(welcome.html, "Agency plan");
  assertEquals(trial.subject, "Your SocioVik trial ends in 3 days");
  for (const m of w.mails) {
    assertStringIncludes(m.html, '<img src="https://www.sociovik.com/logo.png" width="160" alt="SocioVik"');
    assertStringIncludes(m.html, "support@sociovik.com");
    assertEquals(m.headers, undefined); // account emails have no unsubscribe link
  }

  // A second run, and the webhook's own run, send nothing again.
  assertEquals((await call(w, { action: "run-due" }, cron)).body.sent, 0);
  assertEquals((await call(w, { action: "run-account" }, cron)).body.sent, 0);
  assertEquals(w.mails.length, 4);
});

Deno.test("account emails: a receipt whose invoice cannot be read is not claimed, and a refused service leaves it due", async () => {
  const missing = world();
  missing.account = [{ kind: "payment_receipt", user_id: "payer", key: "pay_1", invoice_id: INVOICE_ID }];
  assertEquals((await call(missing, { action: "run-account" }, cron)).body.sent, 0);
  assertEquals([missing.mails.length, missing.log.size], [0, 0]);

  const refused = world();
  refused.tax_invoices = [taxInvoice];
  refused.account = [{ kind: "payment_receipt", user_id: "payer", key: "pay_1", invoice_id: INVOICE_ID }];
  refused.service = () => Response.json({ name: "invalid_api_key" }, { status: 403 });
  assertEquals((await call(refused, { action: "run-account" }, cron)).body.success, false);
  assertEquals(refused.log.size, 0);
  refused.service = () => Response.json({ id: "re_2" });
  assertEquals((await call(refused, { action: "run-account" }, cron)).body.sent, 1);
});

Deno.test("branding: every email has the logo, the brand colour and the shared footer", () => {
  Deno.env.set("SUPPORT_EMAIL", "help@brand.test");
  try {
    const mail = reviewEmail({
      snapshot: { review_url: "https://r.test/x" }, workspaceName: "Acme", customerName: "Ann", unsubscribeUrl: "https://app.test/unsubscribe/t",
    });
    assertStringIncludes(mail.html, '<img src="https://www.sociovik.com/logo.png" width="160" alt="SocioVik"');
    assertStringIncludes(mail.html, "www.sociovik.com</a>");
    assertStringIncludes(mail.html, 'href="mailto:help@brand.test"');
    assertStringIncludes(mail.html, "Unsubscribe");
    assertStringIncludes(mail.html, "background:#C40000");
    assert(!mail.html.includes("#2563eb"));
    Deno.env.set("SUPPORT_EMAIL", `"><script>@x.test`);
    const safe = reviewEmail({ snapshot: { review_url: "https://r.test/x" }, workspaceName: "A", customerName: "B", unsubscribeUrl: "https://app.test/u" });
    assertStringIncludes(safe.html, "mailto:support@sociovik.com");
    assert(!safe.html.includes("<script>"));
  } finally {
    Deno.env.delete("SUPPORT_EMAIL");
  }
});
