import { assertEquals } from "jsr:@std/assert@1";
import { findUrls, isShortUrl, shortenText, shouldShorten, shortUrl, withShortLinks } from "./short_links.ts";

const BASE = "https://sv.example/s";
const LONG = "https://example.com/blog/a-very-long-article-title?utm_source=fb&utm_medium=social&utm_campaign=winter";

Deno.test("finds addresses and drops sentence punctuation", () => {
  assertEquals(findUrls("See https://a.com/x, then (https://b.com/y). Done!"), ["https://a.com/x", "https://b.com/y"]);
  assertEquals(findUrls("no links here, only example.com"), []);
  assertEquals(findUrls("ftp://a.com and javascript:alert(1)"), []);
  assertEquals(findUrls("https://en.wikipedia.org/wiki/Dune_(film)."), ["https://en.wikipedia.org/wiki/Dune_(film)"]);
});

Deno.test("short address and own-link check", () => {
  assertEquals(shortUrl(BASE + "/", "abc1234"), "https://sv.example/s/abc1234");
  assertEquals(isShortUrl("https://SV.example/s/abc1234", BASE), true);
  assertEquals(isShortUrl("https://other.com/s/abc1234", BASE), false);
});

Deno.test("replaces every address once and keeps the UTM parameters in the target", async () => {
  const asked: string[] = [];
  const out = await shortenText(`Read ${LONG} now. Again: ${LONG}`, BASE, (u) => {
    asked.push(u);
    return Promise.resolve("Xy12345");
  });
  assertEquals(out, "Read https://sv.example/s/Xy12345 now. Again: https://sv.example/s/Xy12345");
  assertEquals(asked, [LONG]);
});

Deno.test("leaves a link alone when shortening gives nothing, is already short, or would not be shorter", async () => {
  assertEquals(await shortenText(`a ${LONG}`, BASE, () => Promise.resolve(null)), `a ${LONG}`);
  assertEquals(await shortenText("a https://sv.example/s/abc1234", BASE, () => Promise.resolve("zzzzzzz")), "a https://sv.example/s/abc1234");
  assertEquals(await shortenText("a https://a.co/x", BASE, () => Promise.resolve("abc1234")), "a https://a.co/x");
});

Deno.test("an address that starts like another one is not cut", async () => {
  const a = "https://example.com/aaaaaaaaaaaaaaaaaaaa";
  const b = a + "/more/and/more";
  const out = await shortenText(`${a} ${b}`, BASE, (u) => Promise.resolve(u === a ? "AAAAAAA" : "BBBBBBB"));
  assertEquals(out, "https://sv.example/s/AAAAAAA https://sv.example/s/BBBBBBB");
});

Deno.test("setting rules: off, network excluded, x is twitter, no base", () => {
  const on = { auto_shorten: true, excluded_platforms: ["telegram", "twitter"] };
  assertEquals(shouldShorten(null, "facebook", BASE), false);
  assertEquals(shouldShorten({ auto_shorten: false, excluded_platforms: [] }, "facebook", BASE), false);
  assertEquals(shouldShorten(on, "facebook", BASE), true);
  assertEquals(shouldShorten(on, "telegram", BASE), false);
  assertEquals(shouldShorten(on, "x", BASE), false);
  assertEquals(shouldShorten(on, "facebook", ""), false);
});

// deno-lint-ignore no-explicit-any
function fakeAdmin(settings: any, rpcResult: any = { data: "Qw98765", error: null }) {
  const calls: unknown[] = [];
  return {
    calls,
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: settings, error: null }) }) }) }),
    rpc: (_n: string, args: unknown) => {
      calls.push(args);
      return Promise.resolve(rpcResult);
    },
  };
}

Deno.test("withShortLinks shortens content and first comment when the setting is on", async () => {
  const admin = fakeAdmin({ auto_shorten: true, excluded_platforms: [] });
  const post = { id: "p1", workspace_id: "w1", user_id: "u1", content: `Hi ${LONG}`, first_comment: `More: ${LONG}` };
  const out = await withShortLinks(admin, post, "facebook", BASE);
  assertEquals(out.content, "Hi https://sv.example/s/Qw98765");
  assertEquals(out.first_comment, "More: https://sv.example/s/Qw98765");
  assertEquals(admin.calls[0], { p_workspace_id: "w1", p_url: LONG, p_post_id: "p1", p_user: "u1" });
});

Deno.test("withShortLinks does nothing when off, excluded, or the post has no link", async () => {
  const post = { id: "p1", workspace_id: "w1", content: `Hi ${LONG}` };
  assertEquals(await withShortLinks(fakeAdmin({ auto_shorten: false, excluded_platforms: [] }), post, "facebook", BASE), post);
  assertEquals(await withShortLinks(fakeAdmin({ auto_shorten: true, excluded_platforms: ["facebook"] }), post, "facebook", BASE), post);
  const plain = { id: "p1", workspace_id: "w1", content: "no link" };
  const admin = fakeAdmin({ auto_shorten: true, excluded_platforms: [] });
  assertEquals(await withShortLinks(admin, plain, "facebook", BASE), plain);
  assertEquals(admin.calls.length, 0);
});

Deno.test("withShortLinks keeps the original link when the database fails or throws", async () => {
  const post = { id: "p1", workspace_id: "w1", content: `Hi ${LONG}` };
  const failed = await withShortLinks(fakeAdmin({ auto_shorten: true, excluded_platforms: [] }, { data: null, error: { message: "x" } }), post, "facebook", BASE);
  assertEquals(failed.content, post.content);
  const boom = { from: () => { throw new Error("down"); } };
  assertEquals((await withShortLinks(boom, post, "facebook", BASE)).content, post.content);
});

Deno.test("withShortLinks: a post set to off keeps its links even when the workspace setting is on", async () => {
  const admin = fakeAdmin({ auto_shorten: true, excluded_platforms: [] });
  const post = { id: "p1", workspace_id: "w1", content: `Hi ${LONG}`, metadata: { shortenLinks: false } };
  assertEquals(await withShortLinks(admin, post, "facebook", BASE), post);
  assertEquals(admin.calls.length, 0);
});

Deno.test("withShortLinks: a post set to on shortens when the workspace setting is off, but not on an excluded network", async () => {
  const post = { id: "p1", workspace_id: "w1", content: `Hi ${LONG}`, metadata: { shortenLinks: true } };
  const out = await withShortLinks(fakeAdmin({ auto_shorten: false, excluded_platforms: ["linkedin"] }), post, "facebook", BASE);
  assertEquals(out.content, "Hi https://sv.example/s/Qw98765");
  assertEquals(await withShortLinks(fakeAdmin({ auto_shorten: false, excluded_platforms: ["linkedin"] }), post, "linkedin", BASE), post);
});
