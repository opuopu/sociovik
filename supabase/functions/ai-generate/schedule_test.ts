import { assertEquals } from "jsr:@std/assert@1";
import { suggestTimes } from "../../../lib/schedule-suggestions.ts";

const now = new Date("2026-12-15T10:07:00Z"); // a Tuesday

Deno.test("says there are not enough posts", () => {
  assertEquals(suggestTimes([], "UTC", now).status, "not_enough");
  assertEquals(suggestTimes(["2026-12-01T09:00:00Z", "bad date", "2027-01-01T09:00:00Z"], "UTC", now), { status: "not_enough", total: 1, slots: [] });
});

Deno.test("does not invent a pattern", () => {
  const spread = ["2026-12-07T01:00:00Z", "2026-12-08T05:00:00Z", "2026-12-09T09:00:00Z", "2026-12-10T13:00:00Z", "2026-12-11T17:00:00Z"];
  assertEquals(suggestTimes(spread, "UTC", now), { status: "no_pattern", total: 5, slots: [] });
});

Deno.test("returns the user's usual times, most used first, in their time zone", () => {
  const posts = [
    "2026-11-24T12:40:00Z", "2026-12-01T12:35:00Z", "2026-12-08T12:50:00Z", // Tuesdays, 18:00 hour in India
    "2026-12-04T03:31:00Z", "2026-12-11T03:45:00Z", // Fridays, 09:00 hour in India
    "2026-12-06T20:00:00Z",
  ];
  const result = suggestTimes(posts, "Asia/Kolkata", now);
  assertEquals(result.status, "ok");
  assertEquals(result.slots.map((s) => [s.next.toISOString(), s.count]), [
    ["2026-12-15T12:30:00.000Z", 3],
    ["2026-12-18T03:30:00.000Z", 2],
  ]);
});
