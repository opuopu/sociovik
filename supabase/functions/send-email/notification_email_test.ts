import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { notificationEmail } from "./email.ts";

const base = { workspaceName: "Acme <b>", appUrl: "https://app.test", unsubscribeUrl: "https://app.test/unsubscribe/abc" };

Deno.test("one item: its title is the subject, text is escaped", () => {
  const m = notificationEmail({ ...base, mode: "instant", count: 1, items: [{ title: "Post <script> failed", message: "Reason & more", url: "/dashboard/publish/failed" }] });
  assertEquals(m.subject, "Post <script> failed");
  assert(!m.html.includes("<script>"));
  assertStringIncludes(m.html, "Reason &amp; more");
  assertStringIncludes(m.html, "https://app.test/dashboard/publish/failed");
  assertStringIncludes(m.text, "Unsubscribe: https://app.test/unsubscribe/abc");
});

Deno.test("daily summary: count in subject, outside links are not used", () => {
  const m = notificationEmail({ ...base, mode: "daily", count: 25, items: [{ title: "A", message: null, url: "//evil.example" }, { title: "B", message: null, url: "https://evil.example" }] });
  assertStringIncludes(m.subject, "25 updates");
  assertStringIncludes(m.subject, "today");
  assert(!m.html.includes("evil.example"));
  assertStringIncludes(m.html, "and 23 more in the app");
});
