import { assertEquals } from "jsr:@std/assert@1";
import {
  altTextFor,
  firstCommentPlan,
  nextOccurrence,
  parseRecurrence,
  type RecurrenceRule,
  supportsAltText,
  supportsFirstComment,
  supportsVideoThumbnail,
  videoThumbnailFor,
} from "./post_options.ts";

const iso = (d: Date | undefined) => d?.toISOString();
const next = (rule: RecurrenceRule, anchor: string, index: number, now: string, timezone: string | null = "UTC") =>
  nextOccurrence({ rule, anchor: new Date(anchor), index, now: new Date(now), timezone });

Deno.test("first comment goes only to Facebook, Instagram, YouTube and LinkedIn", () => {
  for (const p of ["facebook", "instagram", "youtube", "linkedin"]) assertEquals(supportsFirstComment(p), true, p);
  for (const p of ["twitter", "x", "threads", "pinterest", "tiktok", "telegram"]) assertEquals(supportsFirstComment(p), false, p);
});

Deno.test("alt text and thumbnail support", () => {
  for (const p of ["facebook", "instagram", "twitter", "x", "linkedin", "pinterest", "bluesky"]) assertEquals(supportsAltText(p), true, p);
  const longAlt = { media_urls: ["https://m.example/a.png"], media_alt_texts: ["a".repeat(2500)] };
  assertEquals(altTextFor("bluesky", longAlt, "https://m.example/a.png").length, 2000);
  assertEquals(altTextFor("facebook", longAlt, "https://m.example/a.png").length, 1000);
  for (const p of ["threads", "tiktok", "telegram", "youtube"]) assertEquals(supportsAltText(p), false, p);
  assertEquals(["instagram", "youtube", "facebook", "tiktok"].map(supportsVideoThumbnail), [true, true, false, false]);
});

Deno.test("first comment plan", () => {
  assertEquals(firstCommentPlan("facebook", "  hi  "), { text: "hi" });
  assertEquals(firstCommentPlan("facebook", "   "), null);
  assertEquals(firstCommentPlan("facebook", null), null);
  assertEquals(firstCommentPlan("twitter", "hi"), { skip: "This network does not take a first comment" });
  assertEquals(firstCommentPlan("linkedin", "x".repeat(1251)), { skip: "The comment is longer than 1250 characters" });
  assertEquals(firstCommentPlan("instagram", "x".repeat(2200)), { text: "x".repeat(2200) });
});

Deno.test("alt text is matched by the place of the file in media_urls", () => {
  const post = { media_urls: ["https://a/1.jpg", "https://a/2.jpg"], media_alt_texts: ["", " A dog "] };
  assertEquals(altTextFor("instagram", post, "https://a/2.jpg"), "A dog");
  assertEquals(altTextFor("instagram", post, "https://a/1.jpg"), "");
  assertEquals(altTextFor("instagram", post, "https://a/3.jpg"), "");
  assertEquals(altTextFor("threads", post, "https://a/2.jpg"), "");
  assertEquals(altTextFor("pinterest", { media_urls: ["u"], media_alt_texts: ["x".repeat(800)] }, "u").length, 500);
  assertEquals(altTextFor("facebook", { media_urls: ["u"] }, "u"), "");
});

Deno.test("video thumbnail only where supported and only https", () => {
  assertEquals(videoThumbnailFor("youtube", { video_thumbnail_url: "https://c/t.jpg" }), "https://c/t.jpg");
  assertEquals(videoThumbnailFor("youtube", { video_thumbnail_url: "http://c/t.jpg" }), "");
  assertEquals(videoThumbnailFor("facebook", { video_thumbnail_url: "https://c/t.jpg" }), "");
});

Deno.test("parseRecurrence accepts the stored shape and refuses bad rules", () => {
  assertEquals(parseRecurrence({ freq: "weekly", interval: 2, count: 4 }), { freq: "weekly", interval: 2, count: 4 });
  assertEquals(parseRecurrence(null), null);
  assertEquals(parseRecurrence({ freq: "hourly", interval: 1 }), null);
  assertEquals(parseRecurrence({ freq: "daily", interval: 0 }), null);
  assertEquals(parseRecurrence({ freq: "daily", interval: 1, count: 1 }), null);
  assertEquals(parseRecurrence({ freq: "daily", interval: 1, until: "soon" }), null);
});

Deno.test("daily, weekly and monthly steps", () => {
  const a = "2027-01-10T09:00:00Z";
  assertEquals(iso(next({ freq: "daily", interval: 1 }, a, 0, a)?.at), "2027-01-11T09:00:00.000Z");
  assertEquals(iso(next({ freq: "daily", interval: 3 }, a, 0, a)?.at), "2027-01-13T09:00:00.000Z");
  assertEquals(iso(next({ freq: "weekly", interval: 2 }, a, 0, a)?.at), "2027-01-24T09:00:00.000Z");
  assertEquals(iso(next({ freq: "monthly", interval: 1 }, a, 0, a)?.at), "2027-02-10T09:00:00.000Z");
  assertEquals(next({ freq: "monthly", interval: 1 }, a, 4, "2027-05-10T09:00:00Z")?.index, 5);
});

Deno.test("monthly on the 31st uses the last day of short months and does not drift", () => {
  const a = "2027-01-31T10:00:00Z";
  const r: RecurrenceRule = { freq: "monthly", interval: 1 };
  assertEquals(iso(next(r, a, 0, a)?.at), "2027-02-28T10:00:00.000Z");
  assertEquals(iso(next(r, a, 1, "2027-02-28T10:00:00Z")?.at), "2027-03-31T10:00:00.000Z");
  assertEquals(iso(next({ freq: "monthly", interval: 12 }, "2028-02-29T10:00:00Z", 0, "2028-02-29T10:00:00Z")?.at), "2029-02-28T10:00:00.000Z");
});

Deno.test("the wall-clock time stays the same over a clock change", () => {
  // 09:00 in New York: 14:00 UTC in winter, 13:00 UTC in summer (clocks change on 14 March 2027).
  const r: RecurrenceRule = { freq: "weekly", interval: 1, timezone: "America/New_York" };
  assertEquals(iso(next(r, "2027-03-08T14:00:00Z", 0, "2027-03-08T14:00:00Z")?.at), "2027-03-15T13:00:00.000Z");
  // The zone of the workspace is used when the rule has none.
  assertEquals(iso(next({ freq: "daily", interval: 1 }, "2027-03-13T14:00:00Z", 0, "2027-03-13T14:00:00Z", "America/New_York")?.at),
    "2027-03-14T13:00:00.000Z");
  // An unknown zone falls back to UTC.
  assertEquals(iso(next({ freq: "daily", interval: 1 }, "2027-03-13T14:00:00Z", 0, "2027-03-13T14:00:00Z", "Not/AZone")?.at),
    "2027-03-14T14:00:00.000Z");
});

Deno.test("count and until end the series", () => {
  const a = "2027-01-10T09:00:00Z";
  assertEquals(next({ freq: "daily", interval: 1, count: 3 }, a, 1, a)?.index, 2);
  assertEquals(next({ freq: "daily", interval: 1, count: 3 }, a, 2, a), null);
  // A date-only until includes that whole day in the zone.
  assertEquals(iso(next({ freq: "daily", interval: 1, until: "2027-01-11" }, a, 0, a)?.at), "2027-01-11T09:00:00.000Z");
  assertEquals(next({ freq: "daily", interval: 1, until: "2027-01-11" }, a, 1, a), null);
  assertEquals(next({ freq: "daily", interval: 1, until: "2027-01-11T08:00:00Z" }, a, 0, a), null);
  // 23:30 in Dhaka on the 11th is 17:30 UTC: still the 11th there.
  assertEquals(iso(next({ freq: "daily", interval: 1, until: "2027-01-11", timezone: "Asia/Dhaka" }, "2027-01-10T17:30:00Z", 0, "2027-01-10T17:30:00Z")?.at),
    "2027-01-11T17:30:00.000Z");
});

Deno.test("a late post skips past occurrences, and they count", () => {
  const a = "2027-01-10T09:00:00Z";
  const r = next({ freq: "daily", interval: 1 }, a, 0, "2027-01-13T10:00:00Z");
  assertEquals(r?.index, 4);
  assertEquals(iso(r?.at), "2027-01-14T09:00:00.000Z");
  assertEquals(next({ freq: "daily", interval: 1, count: 4 }, a, 0, "2027-01-13T10:00:00Z"), null);
});
