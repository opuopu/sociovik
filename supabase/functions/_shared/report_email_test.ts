import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { type PerformanceFigures, performanceReportEmail, performanceReportUrl } from "./report_email.ts";

const post: PerformanceFigures = {
  kind: "post",
  columns: ["date", "account", "likes", "views", "engagement"],
  timezone: "Asia/Dhaka",
  start_day: "2026-11-01",
  end_day: "2026-11-30",
  accounts: 2,
  posts: 12,
  failed: 3,
  totals: { likes: [1500, 10], comments: [77, 12], shares: [null, 0], views: [null, 0], engagement: [1600, 12] },
  rows: [
    { date: "2026-11-03", platform: "facebook", account: "Page", text: "First", likes: 900, comments: 33, shares: null, views: null, engagement: 933 },
    { date: "2026-11-04", platform: "other", account: "Page", text: "", likes: null, comments: null, shares: null, views: null, engagement: null },
  ],
};
const mail = (figures: PerformanceFigures, text = "Monthly") =>
  performanceReportEmail({
    reportName: text,
    workspaceName: text,
    figures,
    reportUrl: performanceReportUrl("https://app.test", "r1", figures),
    unsubscribeUrl: "https://app.test/unsubscribe/t",
  });

Deno.test("post report: period, chosen totals, table and link", () => {
  const m = mail(post);
  for (const part of ["1 Nov 2026 to 30 Nov 2026 (Asia/Dhaka)", "Posts published: 12", "Posts failed: 3", "Likes: 1,500 (10 of 12 posts)", "Engagement: 1,600", "Top 2 posts"]) {
    assertStringIncludes(m.text, part);
  }
  assertStringIncludes(m.text, "First (Page, Facebook, 3 Nov 2026): Engagement 933, Views –, Likes 900");
  assertStringIncludes(m.text, "(no text)");
  assert(!m.text.includes("Comments") && !m.text.includes("Shares"));
  assertStringIncludes(m.text, "Views: –"); // unknown is never shown as zero
  assertStringIncludes(m.html, 'href="https://app.test/dashboard/reports?schedule=r1&amp;from=2026-11-01&amp;to=2026-11-30"');
  assertStringIncludes(m.html, "https://app.test/unsubscribe/t");
});

Deno.test("profile report: accounts and followers", () => {
  const m = mail({
    ...post,
    kind: "profile",
    columns: ["followersEnd", "change", "posts"],
    totals: { ...post.totals, followersStart: [100, 1], followersEnd: [90, 1], change: [-10, 1] },
    rows: [{ platform: "instagram", account: "Shop", followersStart: 100, followersEnd: 90, change: -10, posts: 3, engagement: 5 }, { platform: "x", account: "B" }],
  });
  assertStringIncludes(m.text, "Follower change: -10 (1 of 2 accounts)");
  assertStringIncludes(m.text, "Shop, Instagram: Follower change -10, Followers at end 90, Posts 3");
});

Deno.test("no posts in the period", () => {
  const m = mail({ ...post, posts: 0, failed: 0, totals: { likes: [null, 0] }, rows: [] });
  assertStringIncludes(m.text, "There were no posts in this period.");
  assert(!m.text.includes("Posts failed"));
  assertStringIncludes(m.html, "There were no posts in this period.");
});

Deno.test("text of customers and accounts is escaped, and the subject stays one line", () => {
  const bad = `<img src=x onerror=alert(1)>"'\r\nBcc: evil@x.test`;
  const m = mail({
    ...post,
    timezone: bad,
    columns: ["likes", bad],
    rows: [{ date: "2026-11-03", platform: bad, account: bad, text: bad, likes: bad as unknown as number }],
  }, bad);
  assert(!m.html.includes("<img src=x"));
  assert(!/[\r\n]/.test(m.subject));
  assertEquals(m.html.match(/<a /g)?.length, 5); // two of the report, three of the shared frame: logo, site, support
});
