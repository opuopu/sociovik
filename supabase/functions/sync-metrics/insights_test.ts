import { assert, assertEquals } from "jsr:@std/assert@1";
import { readFacebookInsights, readInstagramInsights, readYouTubeInsights } from "./insights.ts";
import type { Reader } from "./metrics.ts";

// Mocked network answers; nothing leaves the machine.
const NOW = Date.UTC(2026, 11, 22, 12) / 1000;
const reader = (): Reader => ({ token: "t", ownerId: "200", deadline: Date.now() + 60_000, refused: new Set() });
const metaError = (code: number, status = 400) => Response.json({ error: { code, message: "private" } }, { status });
const stamp = (d: string) => `${d}T08:00:00+0000`; // Facebook stamps the end of a day

async function withNetwork<T>(handler: (u: URL) => Response, run: (urls: URL[]) => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  const urls: URL[] = [];
  globalThis.fetch = ((input: string | URL | Request) => {
    const u = new URL(input instanceof Request ? input.url : String(input));
    urls.push(u);
    return Promise.resolve(handler(u));
  }) as typeof fetch;
  try {
    return await run(urls);
  } finally {
    globalThis.fetch = original;
  }
}

Deno.test("facebook: daily figures, page likes, audience, post reach and fans are read", async () => {
  const ins = await withNetwork((u) => {
    const metric = u.searchParams.get("metric");
    if (u.pathname.endsWith("/200")) return Response.json({ fan_count: 321 });
    if (u.pathname.endsWith("/200/insights")) {
      if (metric === "page_fans_country") return Response.json({ data: [{ values: [{ value: { IN: 5, US: 9, BD: 0 } }] }] });
      if (metric === "page_fans_city") return Response.json({ data: [{ values: [{ value: { "Dhaka, Bangladesh": 4 } }] }] });
      if (metric === "page_video_views") return metaError(10); // refused
      return Response.json({ data: [{ values: [{ value: 12, end_time: stamp("2026-12-02") }, { value: 3, end_time: stamp("2026-12-03") }] }] });
    }
    if (u.pathname.endsWith("/insights")) return Response.json({ data: [{ values: [{ value: 77 }] }] });
    if (u.pathname.endsWith("/comments")) return Response.json({ data: [{ from: { id: "u1", name: "Asha" } }, { from: { id: "u1", name: "Asha" } }, { from: { id: "u2", name: "Ravi" } }, {}] });
    if (u.pathname.endsWith("/reactions")) return Response.json({ data: [{ id: "u2", name: "Ravi" }] });
    return Response.json({});
  }, () => readFacebookInsights(reader(), ["200_1", "300", "bad"], NOW));

  assertEquals(ins.daily.get("2026-12-01")?.reach, 12); // the day before the stamp
  assertEquals(ins.daily.get("2026-12-02")?.page_views, 3);
  assertEquals(ins.pageLikes, 321);
  assertEquals(ins.audience.filter((a) => a.kind === "country"), [{ kind: "country", name: "US", value: 9 }, { kind: "country", name: "IN", value: 5 }]);
  assertEquals(ins.audience.filter((a) => a.kind === "city").length, 1);
  assertEquals(ins.posts.get("200_1")?.reach, 77);
  assertEquals(ins.fans.filter((f) => f.role === "commenter").map((f) => [f.name, f.count]), [["Asha", 2], ["Ravi", 1]]);
  assertEquals(ins.fans.filter((f) => f.role === "liker").map((f) => f.name), ["Ravi"]);
  assertEquals(ins.gaps.get("video_plays"), "permission"); // only this figure is lost
  assertEquals(ins.gaps.get("sharers"), "not_offered");
  assert(!ins.gaps.has("reach"));
});

Deno.test("facebook: a retired metric name falls back to the older one", async () => {
  const asked: string[] = [];
  const ins = await withNetwork((u) => {
    const m = u.searchParams.get("metric") ?? "";
    asked.push(m);
    if (m === "page_total_media_view_unique") return metaError(100);
    if (m === "page_impressions_unique") return Response.json({ data: [{ values: [{ value: 8, end_time: stamp("2026-12-05") }] }] });
    return metaError(100);
  }, () => readFacebookInsights(reader(), [], NOW));
  assertEquals(ins.daily.get("2026-12-04")?.reach, 8);
  assert(asked.includes("page_impressions_unique"));
  assertEquals(ins.gaps.get("page_views"), "unavailable");
});

Deno.test("facebook: a rate limit is thrown so the account backs off; a permission error is not", async () => {
  let threw = "";
  await withNetwork(() => metaError(17), async () => {
    try {
      await readFacebookInsights(reader(), [], NOW);
    } catch (e) {
      threw = (e as Error).message;
    }
  });
  assertEquals(threw, "account_limit");
  const ins = await withNetwork(() => metaError(10), () => readFacebookInsights(reader(), ["200_1"], NOW));
  assertEquals([ins.gaps.get("reach"), ins.gaps.get("commenters"), ins.daily.size], ["permission", "permission", 0]);
});

Deno.test("instagram: reach series, yesterday's totals, demographics, and small accounts get a reason", async () => {
  const ins = await withNetwork((u) => {
    const m = u.searchParams.get("metric");
    if (m === "reach" && u.searchParams.get("period") === "day") return Response.json({ data: [{ values: [{ value: 40, end_time: stamp("2026-12-10") }] }] });
    if (m === "reach") return Response.json({ data: [{ values: [{ value: 9 }] }] }); // one media
    if (m === "views") return Response.json({ data: [{ total_value: { value: 500 } }] });
    if (m === "profile_views") return Response.json({ data: [{ total_value: { value: 21 } }] });
    if (m === "follower_demographics") {
      return u.searchParams.get("breakdown") === "country"
        ? Response.json({ data: [{ total_value: { breakdowns: [{ results: [{ dimension_values: ["IN"], value: 30 }, { dimension_values: ["BD"], value: 60 }] }] } }] })
        : metaError(100);
    }
    if (u.pathname.endsWith("/comments")) return Response.json({ data: [{ username: "a" }, { username: "a" }, { username: "b" }] });
    return Response.json({});
  }, () => readInstagramInsights(reader(), ["111", "x"], NOW));
  assertEquals(ins.daily.get("2026-12-09")?.reach, 40);
  assertEquals(ins.daily.get("2026-12-21")?.impressions, 500);
  assertEquals(ins.daily.get("2026-12-21")?.page_views, 21);
  assertEquals(ins.audience.map((a) => a.name), ["BD", "IN"]);
  assertEquals(ins.gaps.get("audience_city"), "unavailable");
  assertEquals(ins.posts.get("111")?.reach, 9);
  assertEquals(ins.fans.map((f) => [f.name, f.count]), [["a", 2], ["b", 1]]);
  assertEquals([ins.gaps.get("likers"), ins.gaps.get("sharers")], ["not_offered", "not_offered"]);
});

Deno.test("instagram: demographics that come back empty are marked too small", async () => {
  const ins = await withNetwork(
    (u) => u.searchParams.get("metric") === "follower_demographics" ? Response.json({ data: [{ total_value: { breakdowns: [{ results: [] }] } }] }) : metaError(100),
    () => readInstagramInsights(reader(), [], NOW),
  );
  assertEquals([ins.gaps.get("audience_country"), ins.gaps.get("audience_city")], ["too_small", "too_small"]);
});

Deno.test("youtube: without the analytics scope nothing is requested and the reason is scope", async () => {
  const ins = await withNetwork(() => Response.json({}), async (urls) => {
    const r = await readYouTubeInsights(reader(), "https://www.googleapis.com/auth/youtube", new Date(NOW * 1000));
    assertEquals(urls.length, 0);
    return r;
  });
  assertEquals([ins.gaps.get("video_plays"), ins.gaps.get("audience_country"), ins.gaps.get("audience_city")], ["scope", "scope", "scope"]);
});

Deno.test("youtube: with the scope, views per day and by country are read; a refused city report is a gap", async () => {
  const ins = await withNetwork((u) => {
    assert(u.host === "youtubeanalytics.googleapis.com");
    const dims = u.searchParams.get("dimensions");
    if (dims === "day") return Response.json({ rows: [["2026-12-20", 10], ["2026-12-21", 4]] });
    if (dims === "country") return Response.json({ rows: [["IN", 8], ["US", 6]] });
    return Response.json({ error: { errors: [{ reason: "forbidden" }] } }, { status: 403 });
  }, () => readYouTubeInsights(reader(), "https://www.googleapis.com/auth/yt-analytics.readonly https://www.googleapis.com/auth/youtube", new Date(NOW * 1000)));
  assertEquals(ins.daily.get("2026-12-20")?.video_plays, 10);
  assertEquals(ins.audience, [{ kind: "country", name: "IN", value: 8 }, { kind: "country", name: "US", value: 6 }]);
  assertEquals(ins.audienceUnit, "views");
  assertEquals(ins.gaps.get("audience_city"), "permission");
  assertEquals(ins.gaps.get("likers"), "not_offered");
});
