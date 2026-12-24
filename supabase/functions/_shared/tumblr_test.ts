import { assert, assertEquals, assertFalse, assertRejects, assertStringIncludes } from "jsr:@std/assert@1";
import { decryptToken, encryptToken } from "./crypto.ts";
import { type MediaItem, type PublishContext, PublishError, publishToPlatform } from "./publisher.ts";
import { supportsAltText } from "./post_options.ts";
import { getValidAccessToken, refreshStrategy, type SocialAccountRow } from "./tokens.ts";
import {
  buildNpfBlocks, buildNpfPost, listTumblrBlogs, pickTumblrBlog, postIdFrom, publishToTumblr, refreshTumblrToken,
  TUMBLR_MAX_CHARS, tumblrConfigured, TumblrError, tumblrError, tumblrPermalink, tumblrTags,
} from "./tumblr.ts";

Deno.env.set("TOKEN_ENCRYPTION_KEY", "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff");
Deno.env.set("TUMBLR_CLIENT_ID", "tumblr-id");
Deno.env.set("TUMBLR_CLIENT_SECRET", "tumblr-secret");

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
interface Call { url: string; method: string; headers: Headers; body: unknown }
type Reply = { status?: number; body?: unknown; raw?: string; type?: string; bytes?: Uint8Array<ArrayBuffer>; fail?: boolean };

const publicDns = () => Promise.resolve(["93.184.216.34"]);

/** A fetch that answers from a queue and records every request. */
function fakeFetch(replies: Reply[]) {
  const calls: Call[] = [];
  const queue = [...replies];
  const fetcher = ((input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method ?? "GET", headers: new Headers(init?.headers), body: init?.body });
    const r = queue.shift() ?? { status: 500 };
    if (r.fail) return Promise.reject(new TypeError("network"));
    const body = r.bytes ?? r.raw ?? JSON.stringify(r.body ?? {});
    return Promise.resolve(new Response(body, { status: r.status ?? 200, headers: { "Content-Type": r.type ?? "application/json" } }));
  }) as typeof fetch;
  return { fetcher, calls };
}

function ctx(over: Partial<PublishContext> = {}): PublishContext {
  return {
    token: "tok_plain", extra: { blog: "myblog", blog_uuid: "t:abc" }, account: { external_id: "t:abc" },
    post: {}, content: "Hello Tumblr", mediaUrls: [], linkUrl: "", ...over,
  };
}
const image = (url: string): MediaItem => ({ url, kind: "image", type: "image/jpeg" });
const video = (url: string): MediaItem => ({ url, kind: "video", type: "video/mp4" });
const created = { status: 201, raw: '{"meta":{"status":201,"msg":"Created"},"response":{"id":734567891234567890}}' };

// ── NPF ──────────────────────────────────────────────────────

Deno.test("NPF: one text block per paragraph, media first, link last", () => {
  const blocks = buildNpfBlocks({
    text: "First line\n\nSecond line\r\n  ",
    media: [
      { kind: "image", identifier: "media-0", type: "image/png", alt: "A cat" },
      { kind: "video", identifier: "media-1", type: "video/mp4", alt: "ignored" },
    ],
    linkUrl: "https://example.com/a?b=1",
  });
  assertEquals(blocks, [
    { type: "image", media: [{ type: "image/png", identifier: "media-0" }], alt_text: "A cat" },
    { type: "video", media: { type: "video/mp4", identifier: "media-1" } },
    { type: "text", text: "First line" },
    { type: "text", text: "Second line" },
    { type: "link", url: "https://example.com/a?b=1" },
  ]);
});

Deno.test("NPF: a link that is not a web address is left out, and an image without alt has no alt_text", () => {
  assertEquals(buildNpfBlocks({ text: "", linkUrl: "javascript:alert(1)" }), []);
  assertEquals(buildNpfBlocks({ text: "", linkUrl: "not a url" }), []);
  assertEquals(buildNpfBlocks({ text: "", media: [{ kind: "image", identifier: "m", type: "image/gif" }] }), [
    { type: "image", media: [{ type: "image/gif", identifier: "m" }] },
  ]);
});

Deno.test("NPF post: published state, and the hashtags of the caption become tags", () => {
  assertEquals(buildNpfPost({ text: "Sale #Summer now #summer #2026 #été_25 a#b &#39;" }), {
    content: [{ type: "text", text: "Sale #Summer now #summer #2026 #été_25 a#b &#39;" }],
    state: "published",
    tags: "Summer,été_25",
  });
  assertFalse("tags" in buildNpfPost({ text: "No tags here" }));
  assertEquals(tumblrTags(Array.from({ length: 40 }, (_, i) => `#t${i}x`).join(" ")).length, 30);
});

Deno.test("post id and permalink: long ids keep every digit", () => {
  assertEquals(postIdFrom('{"meta":{"status":201},"response":{"id":734567891234567890}}'), "734567891234567890");
  assertEquals(postIdFrom('{"response":{"id":"734567891234567891","state":"published"}}'), "734567891234567891");
  assertEquals(postIdFrom('{"response":{"id":7345678912345678000,"id_string":"7345678912345678123"}}'), "7345678912345678123");
  assertEquals(postIdFrom('{"meta":{"status":201},"response":{}}'), "");
  assertEquals(tumblrPermalink("myblog", "123"), "https://www.tumblr.com/myblog/123");
  assertEquals(tumblrPermalink("", "123"), "");
});

// ── Error mapping ────────────────────────────────────────────

Deno.test("error mapping: 401 asks for a reconnect, 429 and 5xx are retried, the rest is final", () => {
  const e401 = tumblrError(401, { meta: { status: 401, msg: "Unauthorized" }, errors: [{ title: "Unauthorized", code: 1016, detail: "Unable to authorize" }] }, "Tumblr publish failed");
  assertEquals([e401.auth, e401.retryable], [true, false]);
  assertStringIncludes(e401.message, "Unable to authorize");
  assertStringIncludes(e401.message, "HTTP 401");
  for (const s of [408, 429, 500, 503]) assertEquals([tumblrError(s, {}, "x").retryable, tumblrError(s, {}, "x").auth], [true, false], String(s));
  for (const s of [400, 403, 404, 413]) assertEquals([tumblrError(s, {}, "x").retryable, tumblrError(s, {}, "x").auth], [false, false], String(s));
  assertStringIncludes(tumblrError(403, { meta: { msg: "Forbidden" } }, "x").message, "Forbidden");
  assertStringIncludes(tumblrError(404, {}, "x").message, "connect the account again");
  assertStringIncludes(tumblrError(400, { errors: [{ title: "Bad Request" }] }, "x").message, "Bad Request");
  // Never longer than the stored column needs, whatever Tumblr sends.
  assert(tumblrError(400, { errors: [{ detail: "d".repeat(5000) }] }, "x").message.length < 400);
});

// ── Token refresh ────────────────────────────────────────────

Deno.test("refresh: sends the refresh grant with the app keys and returns the rotated tokens", async () => {
  const { fetcher, calls } = fakeFetch([{ body: { access_token: "new-access", refresh_token: "new-refresh", expires_in: 2520, token_type: "bearer" } }]);
  const r = await refreshTumblrToken("old-refresh", { fetcher });
  assertEquals(r, { accessToken: "new-access", refreshToken: "new-refresh", expiresIn: 2520 });
  assertEquals([calls[0].url, calls[0].method], ["https://api.tumblr.com/v2/oauth2/token", "POST"]);
  assertEquals(Object.fromEntries(new URLSearchParams(String(calls[0].body))), {
    grant_type: "refresh_token", refresh_token: "old-refresh", client_id: "tumblr-id", client_secret: "tumblr-secret",
  });
});

Deno.test("refresh: a refusal, an unreadable answer, no refresh token or no app keys give null", async () => {
  assertEquals(await refreshTumblrToken("r", { fetcher: fakeFetch([{ status: 400, body: { error: "invalid_grant" } }]).fetcher }), null);
  assertEquals(await refreshTumblrToken("r", { fetcher: fakeFetch([{ raw: "<html>" }]).fetcher }), null);
  const none = fakeFetch([]);
  assertEquals(await refreshTumblrToken("", { fetcher: none.fetcher }), null);
  Deno.env.delete("TUMBLR_CLIENT_SECRET");
  try {
    assertFalse(tumblrConfigured());
    assertEquals(await refreshTumblrToken("r", { fetcher: none.fetcher }), null);
  } finally {
    Deno.env.set("TUMBLR_CLIENT_SECRET", "tumblr-secret");
  }
  assert(tumblrConfigured());
  assertEquals(none.calls.length, 0);
});

Deno.test("stored tokens: an expiring Tumblr token is refreshed and both new tokens are saved encrypted", async () => {
  assertEquals(refreshStrategy("tumblr"), "refresh_token");
  const updates: Row[] = [];
  const admin = { from: () => ({ update: (v: Row) => { updates.push(v); return { eq: () => Promise.resolve({ error: null }) }; } }) };
  const account: SocialAccountRow = {
    id: "acc-1", platform: "tumblr", connection_status: "connected",
    access_token_encrypted: await encryptToken("old-access"),
    refresh_token_encrypted: await encryptToken("old-refresh"),
    token_expires_at: new Date(Date.now() + 60_000).toISOString(),
    extra_data: { blog: "myblog" },
  };
  const original = globalThis.fetch;
  const { fetcher, calls } = fakeFetch([{ body: { access_token: "PLAIN-ACCESS-2", refresh_token: "PLAIN-REFRESH-2", expires_in: 2520 } }]);
  globalThis.fetch = fetcher;
  try {
    // deno-lint-ignore no-explicit-any
    const got = await getValidAccessToken(admin as any, account);
    assertEquals(got.token, "PLAIN-ACCESS-2");
    assertEquals(got.extra?.blog, "myblog");
  } finally {
    globalThis.fetch = original;
  }
  assertEquals(calls.length, 1);
  assertEquals(updates.length, 1);
  const saved = updates[0];
  assert(String(saved.access_token_encrypted).startsWith("v1:"));
  assert(String(saved.refresh_token_encrypted).startsWith("v1:"));
  assertFalse(JSON.stringify(saved).includes("PLAIN-"));
  assertEquals(await decryptToken(saved.access_token_encrypted), "PLAIN-ACCESS-2");
  assertEquals(await decryptToken(saved.refresh_token_encrypted), "PLAIN-REFRESH-2");
  assert(Date.parse(saved.token_expires_at) > Date.now() + 2000_000);
  assertFalse("access_token" in saved || "refresh_token" in saved);
});

Deno.test("stored tokens: a refused refresh marks the account expired and keeps the old tokens", async () => {
  const updates: Row[] = [];
  const admin = {
    from: () => ({
      update: (v: Row) => { updates.push(v); return { eq: () => Promise.resolve({ error: null }) }; },
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }),
    }),
  };
  const account: SocialAccountRow = {
    id: "acc-1", platform: "tumblr", connection_status: "connected",
    access_token_encrypted: await encryptToken("old-access"), refresh_token_encrypted: await encryptToken("old-refresh"),
    token_expires_at: new Date(Date.now() - 1000).toISOString(),
  };
  const original = globalThis.fetch;
  globalThis.fetch = fakeFetch([{ status: 400, body: { error: "invalid_grant" } }]).fetcher;
  try {
    // deno-lint-ignore no-explicit-any
    await assertRejects(() => getValidAccessToken(admin as any, account), Error, "Reconnect required");
  } finally {
    globalThis.fetch = original;
  }
  assertEquals(updates.map((u) => u.connection_status), ["expired"]);
  assertFalse("access_token_encrypted" in updates[0]);
});

// ── Blogs ────────────────────────────────────────────────────

Deno.test("blogs: read from user/info; a reconnect keeps its blog, a new connection takes the primary one", async () => {
  const { fetcher, calls } = fakeFetch([{ body: { response: { user: { name: "me", blogs: [
    { name: "side", uuid: "t:side", title: "", url: "https://side.tumblr.com/", followers: 3 },
    { name: "main", uuid: "t:main", title: " Main blog ", url: "https://main.tumblr.com/", primary: true, followers: 12, avatar: [{ width: 512, url: "https://img/a.png" }] },
    { uuid: "t:broken" },
  ] } } } }]);
  const blogs = await listTumblrBlogs("tok", { fetcher });
  assertEquals([calls[0].url, calls[0].headers.get("authorization")], ["https://api.tumblr.com/v2/user/info", "Bearer tok"]);
  assertEquals(blogs.map((b) => b.name), ["side", "main"]);
  assertEquals(blogs[1], { uuid: "t:main", name: "main", title: "Main blog", url: "https://main.tumblr.com/", avatar: "https://img/a.png", followers: 12, primary: true });
  assertEquals(blogs[0].title, "side");
  assertEquals(pickTumblrBlog(blogs)?.name, "main");
  assertEquals(pickTumblrBlog(blogs, "t:side")?.name, "side");
  assertEquals(pickTumblrBlog(blogs, "t:gone")?.name, "main");
  assertEquals(pickTumblrBlog([blogs[0]])?.name, "side");
  assertEquals(pickTumblrBlog([]), null);
  const refused = await assertRejects(() => listTumblrBlogs("tok", { fetcher: fakeFetch([{ status: 401, body: { meta: { msg: "Unauthorized" } } }]).fetcher }), TumblrError);
  assert(refused.auth);
});

// ── Publish ──────────────────────────────────────────────────

Deno.test("publish: a text post goes as JSON to the blog and the long id comes back whole", async () => {
  const { fetcher, calls } = fakeFetch([created]);
  let finalCalls = 0;
  const r = await publishToTumblr(ctx({ content: "Hello #Tumblr", linkUrl: "https://example.com/x", beforeFinalCall: () => { finalCalls++; return Promise.resolve(); } }), [], { fetcher });
  assertEquals(r, { id: "734567891234567890", permalink: "https://www.tumblr.com/myblog/734567891234567890" });
  assertEquals(finalCalls, 1);
  assertEquals(calls.length, 1);
  assertEquals([calls[0].url, calls[0].method], ["https://api.tumblr.com/v2/blog/t%3Aabc/posts", "POST"]);
  assertEquals(calls[0].headers.get("authorization"), "Bearer tok_plain");
  assertEquals(calls[0].headers.get("content-type"), "application/json");
  assertEquals(JSON.parse(String(calls[0].body)), {
    content: [{ type: "text", text: "Hello #Tumblr" }, { type: "link", url: "https://example.com/x" }],
    state: "published",
    tags: "Tumblr",
  });
});

Deno.test("publish: photos and a video are sent as multipart with the NPF json and one part per file", async () => {
  const png = new Uint8Array([137, 80, 78, 71]);
  const mp4 = new Uint8Array([0, 0, 0, 24, 102]);
  const { fetcher, calls } = fakeFetch([{ bytes: png, type: "image/png" }, { bytes: mp4, type: "video/mp4" }, created]);
  const order: string[] = [];
  const c = ctx({
    content: "Look",
    post: { media_urls: ["https://cdn.example.com/a.jpg", "https://cdn.example.com/b.mp4"], media_alt_texts: [" A cat ", ""] },
    beforeFinalCall: () => { order.push(`final after ${calls.length} requests`); return Promise.resolve(); },
  });
  const r = await publishToTumblr(c, [image("https://cdn.example.com/a.jpg"), video("https://cdn.example.com/b.mp4")], { fetcher, resolve: publicDns });
  assertEquals(r.id, "734567891234567890");
  assertEquals(order, ["final after 2 requests"]);
  assertEquals(calls.map((x) => x.method), ["GET", "GET", "POST"]);
  // The downloads carry no Tumblr token.
  assertEquals([calls[0].headers.get("authorization"), calls[1].headers.get("authorization")], [null, null]);
  const form = calls[2].body as FormData;
  assert(form instanceof FormData);
  assertEquals(calls[2].headers.get("content-type"), null); // fetch sets the boundary itself
  assertEquals(JSON.parse(String(form.get("json"))), {
    content: [
      { type: "image", media: [{ type: "image/png", identifier: "media-0" }], alt_text: "A cat" },
      { type: "video", media: { type: "video/mp4", identifier: "media-1" } },
      { type: "text", text: "Look" },
    ],
    state: "published",
  });
  const first = form.get("media-0") as File;
  const second = form.get("media-1") as File;
  assertEquals([first.type, first.size, second.type, second.size], ["image/png", 4, "video/mp4", 5]);
  assertEquals(new Uint8Array(await first.arrayBuffer()), png);
});

Deno.test("publish: limits are checked before anything is sent", async () => {
  const { fetcher, calls } = fakeFetch([]);
  const o = { fetcher, resolve: publicDns };
  const long = await assertRejects(() => publishToTumblr(ctx({ content: "a".repeat(TUMBLR_MAX_CHARS + 1) }), [], o), TumblrError, "at most 4096");
  assertFalse(long.retryable);
  await publishToTumblr(ctx({ content: "a".repeat(TUMBLR_MAX_CHARS) }), [], { fetcher: fakeFetch([created]).fetcher });
  const eleven = Array.from({ length: 11 }, (_, i) => image(`https://cdn.example.com/${i}.jpg`));
  await assertRejects(() => publishToTumblr(ctx(), eleven, o), TumblrError, "at most 10 images");
  await assertRejects(() => publishToTumblr(ctx(), [video("https://cdn.example.com/a.mp4"), video("https://cdn.example.com/b.mp4")], o), TumblrError, "one video");
  await assertRejects(() => publishToTumblr(ctx({ content: "  " }), [], o), TumblrError, "empty");
  const noBlog = await assertRejects(() => publishToTumblr(ctx({ extra: {}, account: {} }), [], o), TumblrError, "reconnected");
  assert(noBlog.auth);
  assertEquals(calls.length, 0);
});

Deno.test("publish: media that cannot be used stops the post before the final request", async () => {
  let finalCalls = 0;
  const before = () => { finalCalls++; return Promise.resolve(); };
  // Private addresses are never read.
  const blocked = fakeFetch([]);
  await assertRejects(
    () => publishToTumblr(ctx({ beforeFinalCall: before }), [image("https://internal.example.com/a.jpg")], { fetcher: blocked.fetcher, resolve: () => Promise.resolve(["10.0.0.5"]) }),
    TumblrError, "cannot be read from this address",
  );
  assertEquals(blocked.calls.length, 0);
  // A failed download can be tried again.
  const down = await assertRejects(
    () => publishToTumblr(ctx({ beforeFinalCall: before }), [image("https://cdn.example.com/a.jpg")], { fetcher: fakeFetch([{ status: 503 }]).fetcher, resolve: publicDns }),
    TumblrError, "could not be downloaded",
  );
  assert(down.retryable);
  // A web page is not a picture.
  await assertRejects(
    () => publishToTumblr(ctx({ beforeFinalCall: before }), [{ url: "https://cdn.example.com/a", kind: "unknown", type: "" }], { fetcher: fakeFetch([{ raw: "<html>", type: "text/html" }]).fetcher, resolve: publicDns }),
    TumblrError, "not a picture or video",
  );
  assertEquals(finalCalls, 0);
});

Deno.test("publish: answers of the final request are mapped", async () => {
  const run = (reply: Reply) => assertRejects(() => publishToTumblr(ctx(), [], { fetcher: fakeFetch([reply]).fetcher }), TumblrError);
  const unauthorized = await run({ status: 401, body: { meta: { status: 401, msg: "Unauthorized" } } });
  assertEquals([unauthorized.auth, unauthorized.retryable, unauthorized.outcomeUnknown], [true, false, false]);
  const limited = await run({ status: 429, body: { meta: { status: 429, msg: "Limit Exceeded" } } });
  assertEquals([limited.auth, limited.retryable, limited.outcomeUnknown], [false, true, false]);
  const bad = await run({ status: 400, body: { errors: [{ title: "Bad Request", detail: "Content is invalid" }] } });
  assertEquals([bad.auth, bad.retryable, bad.outcomeUnknown], [false, false, false]);
  assertStringIncludes(bad.message, "Content is invalid");
  // The post may exist: never sent twice.
  for (const reply of [{ status: 502 }, { fail: true }, { status: 201, raw: '{"meta":{"status":201},"response":{}}' }]) {
    const unknown = await run(reply);
    assertEquals([unknown.retryable, unknown.outcomeUnknown], [false, true], JSON.stringify(reply));
    assertStringIncludes(unknown.message, "may already be live");
  }
});

Deno.test("publisher: Tumblr is a publish target, errors become PublishError, and alt text is supported", async () => {
  assert(supportsAltText("tumblr"));
  const original = globalThis.fetch;
  const ok = fakeFetch([created]);
  globalThis.fetch = ok.fetcher;
  try {
    const r = await publishToPlatform("tumblr", ctx());
    assertEquals(r.permalink, "https://www.tumblr.com/myblog/734567891234567890");
    globalThis.fetch = fakeFetch([{ status: 401, body: { meta: { msg: "Unauthorized" } } }]).fetcher;
    const e = await assertRejects(() => publishToPlatform("tumblr", ctx()), PublishError);
    assertEquals([e.auth, e.retryable], [true, false]);
  } finally {
    globalThis.fetch = original;
  }
});
