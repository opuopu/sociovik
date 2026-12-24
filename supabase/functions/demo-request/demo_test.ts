import assert from "node:assert/strict";
import { checkDemo, type DemoDeps, demoEmail, type DemoRequest, formatTime, handleDemo } from "./demo.ts";

const NOW = new Date("2026-12-21T08:00:00Z");
const good = {
  requestId: "11111111-1111-4111-8111-111111111111", name: "Asha Rao", email: "asha@example.com", phone: "+91 98765 43210",
  company: "Rao Foods", note: "Can we\nimport posts?", startsAt: "2026-12-23T09:30:00Z", timezone: "Asia/Dhaka", website: "",
};
const post = (body: unknown, ip = "1.2.3.4") =>
  new Request("https://x.test/demo-request", { method: "POST", headers: { "cf-connecting-ip": ip }, body: JSON.stringify(body) });

function setup(over: Partial<DemoDeps> = {}) {
  const sent: { to: string; id: string; replyTo: string; html: string; subject: string }[] = [];
  const deps: DemoDeps = {
    now: () => NOW, secret: "s", teamZone: "Asia/Kolkata", count: () => Promise.resolve(true),
    recipients: () => Promise.resolve(["admin@example.com"]),
    send: (to, id, content, replyTo) => {
      sent.push({ to, id, replyTo, html: content.html, subject: content.subject });
      return Promise.resolve({ outcome: "sent", id: "1" });
    },
    save: () => Promise.resolve(),
    mark: () => Promise.resolve(),
    ...over,
  };
  return { deps, sent };
}

Deno.test("demo: a complete request goes to the admin, with the visitor as reply address", async () => {
  const { deps, sent } = setup();
  const res = await handleDemo(post(good), deps);
  assert.equal(res.status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "admin@example.com");
  assert.equal(sent[0].replyTo, "asha@example.com");
  assert.equal(sent[0].id, `demo-${good.requestId}-0`);
  assert.equal(sent[0].subject, "Demo request: Asha Rao, Rao Foods");
});

Deno.test("demo: wrong fields are refused and nothing is sent", async () => {
  const wrong: Record<string, unknown>[] = [
    { name: "" }, { email: "asha" }, { email: "a@b.com,c@d.com" }, { phone: "call me" }, { phone: "123" }, { startsAt: "" },
    { startsAt: "2026-12-21T08:10:00Z" }, { startsAt: "2027-06-01T08:00:00Z" }, { timezone: "Mars/Base" }, { requestId: "x" },
  ];
  for (const change of wrong) {
    const { deps, sent } = setup();
    assert.equal((await handleDemo(post({ ...good, ...change }), deps)).status, 400, JSON.stringify(change));
    assert.equal(sent.length, 0);
  }
  const { deps, sent } = setup();
  assert.equal((await handleDemo(new Request("https://x.test", { method: "POST", body: "[]" }), deps)).status, 400);
  assert.equal((await handleDemo(new Request("https://x.test"), deps)).status, 405);
  assert.equal(sent.length, 0);
});

Deno.test("demo: company and note are optional", () => {
  assert.ok(!("error" in checkDemo({ ...good, company: undefined, note: undefined }, NOW)));
});

Deno.test("demo: a bot gets a normal answer and no email is sent", async () => {
  const { deps, sent } = setup();
  assert.deepEqual(await (await handleDemo(post({ ...good, website: "http://spam" }), deps)).json(), { sent: true });
  assert.equal(sent.length, 0);
});

Deno.test("demo: limits per visitor and in total", async () => {
  for (const [blocked, status] of [["visitor", 429], ["all", 503]] as const) {
    const { deps, sent } = setup({ count: (key) => Promise.resolve(blocked === "all" ? key !== "all" : key === "all") });
    assert.equal((await handleDemo(post(good), deps)).status, status);
    assert.equal(sent.length, 0);
  }
});

Deno.test("demo: the visitor is told when it was neither stored nor emailed", async () => {
  for (const over of [
    { send: () => Promise.resolve({ outcome: "refused" as const, error: "401" }) },
    { recipients: () => Promise.resolve([]) },
    { recipients: () => Promise.reject(new Error("db")) },
  ]) {
    const res = await handleDemo(post(good), setup({ ...over, save: () => Promise.reject(new Error("db")) }).deps);
    assert.equal(res.status, 502);
    assert.match((await res.json()).error, /support@sociovik.com/);
  }
});

Deno.test("demo: typed text is escaped and cannot add lines to the subject", () => {
  const d = checkDemo({ ...good, name: "<b>A</b>\r\nBcc: x@y.z", note: "<script>1</script>" }, NOW) as DemoRequest;
  const mail = demoEmail(d, "Asia/Kolkata");
  assert.ok(!mail.html.includes("<script>") && !mail.html.includes("<b>A"));
  assert.ok(!/[\r\n]/.test(mail.subject));
});

Deno.test("demo: the time is shown for the team and for the visitor", () => {
  assert.match(formatTime(new Date(good.startsAt), "Asia/Kolkata"), /Wednesday,? 23 December 2026.*3:00\s?pm/i);
  const mail = demoEmail(checkDemo(good, NOW) as DemoRequest, "Asia/Kolkata");
  assert.match(mail.text, /Wanted time: .*3:00\s?pm.*Kolkata/i);
  assert.match(mail.text, /Visitor's own time: .*3:30\s?pm.*Dhaka/i);
});

function tracked(over: Partial<DemoDeps> = {}) {
  const steps: string[] = [];
  const marks: [string, string, string | null][] = [];
  const s = setup({
    save: (id) => { steps.push(`save ${id}`); return Promise.resolve(); },
    send: () => { steps.push("send"); return Promise.resolve({ outcome: "sent", id: "1" }); },
    mark: (id, status, error) => { steps.push("mark"); marks.push([id, status, error]); return Promise.resolve(); },
    ...over,
  });
  return { ...s, steps, marks };
}

Deno.test("demo: the request is stored before the email and then marked sent", async () => {
  const { deps, steps, marks } = tracked();
  assert.equal((await handleDemo(post(good), deps)).status, 200);
  assert.deepEqual(steps, [`save ${good.requestId}`, "send", "mark"]);
  assert.deepEqual(marks, [[good.requestId, "sent", null]]);
});

Deno.test("demo: a failed email stays stored and is marked failed", async () => {
  for (const [over, reason] of [
    [{ send: () => Promise.resolve({ outcome: "refused" as const, error: "401" }) }, "401"],
    [{ recipients: () => Promise.resolve([]) }, "no admin email"],
  ] as const) {
    const { deps, steps, marks } = tracked(over);
    assert.equal((await handleDemo(post(good), deps)).status, 200);
    assert.equal(steps[0], `save ${good.requestId}`);
    assert.deepEqual(marks, [[good.requestId, "failed", reason]]);
  }
});

Deno.test("demo: the email is still sent when storing fails", async () => {
  const { deps, steps } = tracked({ save: () => Promise.reject(new Error("db")), mark: () => Promise.reject(new Error("db")) });
  assert.equal((await handleDemo(post(good), deps)).status, 200);
  assert.deepEqual(steps, ["send"]);
});

Deno.test("demo: bots, wrong fields and limited visitors are not stored", async () => {
  for (const [body, over] of [
    [{ ...good, website: "x" }, {}], [{ ...good, email: "bad" }, {}], [good, { count: () => Promise.resolve(false) }],
  ] as const) {
    const { deps, steps } = tracked(over);
    await handleDemo(post(body), deps);
    assert.deepEqual(steps, []);
  }
});
