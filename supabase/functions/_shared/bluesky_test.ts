import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import {
  BlueskyError, BSKY_DEFAULT_PDS, buildFacets, buildPostRecord, checkPdsUrl, createBlueskySession, detectFacets, graphemeLength,
  jwtExpiry, normalizeHandle, parseLinkCard, postPermalink, publishToBluesky, refreshBlueskySession, uploadBlob,
} from "./bluesky.ts";
import { encryptToken, decryptToken } from "./crypto.ts";
import { type MediaItem, type PublishContext, PublishError, publishToPlatform } from "./publisher.ts";
import { getValidAccessToken, ReconnectRequiredError, type SocialAccountRow } from "./tokens.ts";

const PDS = "https://pds.example.com";
const publicDns = () => Promise.resolve(["93.184.216.34"]);

function jwt(expSeconds: number): string {
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  return `${b64({ alg: "ES256K" })}.${b64({ exp: expSeconds, sub: "did:plc:abc" })}.sig`;
}

interface Call { url: string; init?: RequestInit }
type Route = (url: string, init?: RequestInit) => Response | Promise<Response>;
function mockFetch(route: Route): { fetcher: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetcher = ((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    return Promise.resolve(route(url, init));
  }) as typeof fetch;
  return { fetcher, calls };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

// ── Session ─────────────────────────────────────────────────────────

Deno.test("normalizeHandle: strips @, adds .bsky.social, rejects junk", () => {
  assertEquals(normalizeHandle(" @Alice.bsky.social "), "alice.bsky.social");
  assertEquals(normalizeHandle("alice"), "alice.bsky.social");
  assertEquals(normalizeHandle("news.example.com"), "news.example.com");
  for (const bad of ["", "a_b", "x..y", "-a.com", "a.123"]) {
    let threw = false;
    try { normalizeHandle(bad); } catch (e) { threw = e instanceof BlueskyError; }
    assert(threw, bad);
  }
});

Deno.test("checkPdsUrl: default, https only, no private hosts", async () => {
  assertEquals(await checkPdsUrl(""), BSKY_DEFAULT_PDS);
  assertEquals(await checkPdsUrl("pds.example.com", { resolve: publicDns }), "https://pds.example.com");
  await assertRejects(() => checkPdsUrl("http://pds.example.com", { resolve: publicDns }), BlueskyError);
  await assertRejects(() => checkPdsUrl("https://127.0.0.1"), BlueskyError);
  await assertRejects(() => checkPdsUrl("https://localhost"), BlueskyError);
  await assertRejects(() => checkPdsUrl("https://pds.example.com", { resolve: () => Promise.resolve(["10.0.0.5"]) }), BlueskyError);
  await assertRejects(() => checkPdsUrl("https://pds.example.com/xrpc", { resolve: publicDns }), BlueskyError);
});

Deno.test("createBlueskySession: sends handle + app password, returns tokens and expiry", async () => {
  const exp = Math.floor(Date.now() / 1000) + 7200;
  const { fetcher, calls } = mockFetch(() => json({ did: "did:plc:abc", handle: "alice.bsky.social", accessJwt: jwt(exp), refreshJwt: "r1" }));
  const s = await createBlueskySession(PDS, "alice.bsky.social", " abcd-efgh-ijkl-mnop ", { fetcher });
  assertEquals(calls[0].url, `${PDS}/xrpc/com.atproto.server.createSession`);
  assertEquals(JSON.parse(String(calls[0].init?.body)), { identifier: "alice.bsky.social", password: "abcd-efgh-ijkl-mnop" });
  assertEquals(s.did, "did:plc:abc");
  assertEquals(s.refreshJwt, "r1");
  assertEquals(s.expiresAt, new Date(exp * 1000).toISOString());
});

Deno.test("createBlueskySession: wrong password and 2FA give plain messages, no token in text", async () => {
  const bad = mockFetch(() => json({ error: "AuthenticationRequired", message: "Invalid identifier or password" }, 401));
  const e1 = await assertRejects(() => createBlueskySession(PDS, "a.bsky.social", "secret-pass", { fetcher: bad.fetcher }), BlueskyError);
  assert(e1.message.includes("app password is wrong"));
  assert(!e1.message.includes("secret-pass"));
  const tfa = mockFetch(() => json({ error: "AuthFactorTokenRequired" }, 401));
  const e2 = await assertRejects(() => createBlueskySession(PDS, "a.bsky.social", "main", { fetcher: tfa.fetcher }), BlueskyError);
  assert(e2.message.includes("app password"));
});

Deno.test("refreshBlueskySession: uses refresh token as bearer; null when refused", async () => {
  const ok = mockFetch(() => json({ did: "did:plc:abc", handle: "a.bsky.social", accessJwt: jwt(2_000_000_000), refreshJwt: "r2" }));
  const s = await refreshBlueskySession(PDS, "r1", { fetcher: ok.fetcher });
  assertEquals(ok.calls[0].url, `${PDS}/xrpc/com.atproto.server.refreshSession`);
  assertEquals((ok.calls[0].init?.headers as Record<string, string>).Authorization, "Bearer r1");
  assertEquals(s?.refreshJwt, "r2");
  const refused = mockFetch(() => json({ error: "ExpiredToken" }, 400));
  assertEquals(await refreshBlueskySession(PDS, "r1", { fetcher: refused.fetcher }), null);
});

function fakeAdmin() {
  const updates: Record<string, unknown>[] = [];
  const admin = {
    from: () => ({
      update: (v: Record<string, unknown>) => {
        updates.push(v);
        return { eq: () => Promise.resolve({ error: null }) };
      },
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null }) }) }),
    }),
  };
  // deno-lint-ignore no-explicit-any
  return { admin: admin as any, updates };
}

Deno.test("getValidAccessToken: bluesky refresh rotates both tokens; refusal marks expired", async () => {
  Deno.env.set("TOKEN_ENCRYPTION_KEY", "0".repeat(64));
  const original = globalThis.fetch;
  const account: SocialAccountRow = {
    id: "b1", platform: "bluesky", connection_status: "connected",
    access_token_encrypted: await encryptToken("old-access"), refresh_token_encrypted: await encryptToken("old-refresh"),
    token_expires_at: new Date(Date.now() - 1000).toISOString(), extra_data: { did: "did:plc:abc", pds: PDS },
  };
  try {
    const newAccess = jwt(Math.floor(Date.now() / 1000) + 7200);
    const ok = mockFetch(() => json({ did: "did:plc:abc", handle: "a.bsky.social", accessJwt: newAccess, refreshJwt: "new-refresh" }));
    globalThis.fetch = ok.fetcher;
    const { admin, updates } = fakeAdmin();
    const r = await getValidAccessToken(admin, account);
    assertEquals(r.token, newAccess);
    assertEquals(ok.calls[0].url, `${PDS}/xrpc/com.atproto.server.refreshSession`);
    assertEquals(await decryptToken(String(updates[0].refresh_token_encrypted)), "new-refresh");
    assert(Date.parse(String(updates[0].token_expires_at)) > Date.now() + 3600_000);

    globalThis.fetch = mockFetch(() => json({ error: "ExpiredToken" }, 400)).fetcher;
    const second = fakeAdmin();
    await assertRejects(() => getValidAccessToken(second.admin, account), ReconnectRequiredError);
    assertEquals(second.updates[0]?.connection_status, "expired");
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("jwtExpiry: bad input gives null", () => {
  assertEquals(jwtExpiry("nope"), null);
  assertEquals(jwtExpiry(jwt(1_800_000_000)), new Date(1_800_000_000_000).toISOString());
});

// ── Facets ──────────────────────────────────────────────────────────

Deno.test("detectFacets: UTF-8 byte offsets after emoji and Bengali text", () => {
  const text = "নমস্কার 👋 see https://example.com/a(b). by @alice.bsky.social #SocioVik! #123 x@y.com";
  const f = detectFacets(text);
  const enc = new TextEncoder();
  const slice = (s: number, e: number) => new TextDecoder().decode(enc.encode(text).slice(s, e));
  assertEquals(f.map((x) => x.type), ["link", "mention", "tag"]);
  assertEquals(slice(f[0].byteStart, f[0].byteEnd), "https://example.com/a(b)");
  assertEquals(f[0].value, "https://example.com/a(b)");
  assertEquals(slice(f[1].byteStart, f[1].byteEnd), "@alice.bsky.social");
  assertEquals(f[1].value, "alice.bsky.social");
  assertEquals(slice(f[2].byteStart, f[2].byteEnd), "#SocioVik");
  assertEquals(f[2].value, "SocioVik");
  // The link starts after 7 Bengali chars (3 bytes each, some are combining) + space + 4-byte emoji + " see ".
  assertEquals(f[0].byteStart, enc.encode("নমস্কার 👋 see ").byteLength);
});

Deno.test("buildFacets: mentions resolve to DIDs, unknown handles are dropped", async () => {
  const facets = await buildFacets("hi @alice.bsky.social and @ghost.bsky.social", (h) => Promise.resolve(h === "alice.bsky.social" ? "did:plc:alice" : null));
  assertEquals(facets.length, 1);
  assertEquals(facets[0], { index: { byteStart: 3, byteEnd: 21 }, features: [{ $type: "app.bsky.richtext.facet#mention", did: "did:plc:alice" }] });
});

Deno.test("graphemeLength counts emoji clusters once", () => {
  assertEquals(graphemeLength("👨‍👩‍👧 a"), 3);
});

// ── Records, blobs, link card ───────────────────────────────────────

Deno.test("uploadBlob: posts raw bytes with mime type and bearer", async () => {
  const blob = { $type: "blob", ref: { $link: "bafy1" }, mimeType: "image/png", size: 3 };
  const { fetcher, calls } = mockFetch(() => json({ blob }));
  const r = await uploadBlob(PDS, "acc", new Uint8Array([1, 2, 3]), "image/png", fetcher);
  assertEquals(r, blob);
  assertEquals(calls[0].url, `${PDS}/xrpc/com.atproto.repo.uploadBlob`);
  const h = calls[0].init?.headers as Record<string, string>;
  assertEquals(h["Content-Type"], "image/png");
  assertEquals(h.Authorization, "Bearer acc");
});

Deno.test("buildPostRecord and postPermalink", () => {
  const r = buildPostRecord({ text: "hi", facets: [], embed: null, createdAt: "2026-12-22T00:00:00.000Z" });
  assertEquals(r, { $type: "app.bsky.feed.post", text: "hi", createdAt: "2026-12-22T00:00:00.000Z" });
  assertEquals(postPermalink("at://did:plc:abc/app.bsky.feed.post/3k2", "a.bsky.social"), "https://bsky.app/profile/a.bsky.social/post/3k2");
});

Deno.test("parseLinkCard: og tags, entities, relative image", () => {
  const html = `<html><head><title>Fallback</title><meta property="og:title" content="Big &amp; News">
    <meta name="description" content="Short text"><meta property="og:image" content="/img/card.jpg"></head></html>`;
  assertEquals(parseLinkCard(html, "https://news.example.com/post/1"), {
    title: "Big & News", description: "Short text", image: "https://news.example.com/img/card.jpg",
  });
});

function ctx(over: Partial<PublishContext> = {}): PublishContext {
  return {
    token: "acc", extra: { did: "did:plc:abc", handle: "a.bsky.social", pds: PDS }, account: { external_id: "did:plc:abc" },
    post: { media_urls: ["https://cdn.example.com/1.png", "https://cdn.example.com/2.jpg"], media_alt_texts: ["A cat", ""] },
    content: "New post #launch", mediaUrls: [], linkUrl: "", ...over,
  };
}

Deno.test("publishToBluesky: two images with alt text, tag facet, one createRecord", async () => {
  let blobN = 0;
  const { fetcher, calls } = mockFetch((url) => {
    if (url.startsWith("https://cdn.example.com/")) return new Response(new Uint8Array([9, 9]), { headers: { "content-type": url.endsWith(".png") ? "image/png" : "image/jpeg" } });
    if (url.endsWith("uploadBlob")) return json({ blob: { $type: "blob", ref: { $link: `b${++blobN}` }, mimeType: "image/png", size: 2 } });
    if (url.endsWith("createRecord")) return json({ uri: "at://did:plc:abc/app.bsky.feed.post/xyz", cid: "c" });
    return json({}, 404);
  });
  const media: MediaItem[] = [
    { url: "https://cdn.example.com/1.png", kind: "image", type: "image/png" },
    { url: "https://cdn.example.com/2.jpg", kind: "image", type: "image/jpeg" },
  ];
  let finalCalls = 0;
  const r = await publishToBluesky(ctx({ beforeFinalCall: () => { finalCalls++; return Promise.resolve(); } }), media, { fetcher, resolve: publicDns });
  assertEquals(r, { id: "at://did:plc:abc/app.bsky.feed.post/xyz", permalink: "https://bsky.app/profile/a.bsky.social/post/xyz" });
  assertEquals(finalCalls, 1);
  const creates = calls.filter((c) => c.url.endsWith("createRecord"));
  assertEquals(creates.length, 1);
  const body = JSON.parse(String(creates[0].init?.body));
  assertEquals(body.repo, "did:plc:abc");
  assertEquals(body.collection, "app.bsky.feed.post");
  assertEquals(body.record.embed.$type, "app.bsky.embed.images");
  assertEquals(body.record.embed.images.map((i: { alt: string }) => i.alt), ["A cat", ""]);
  assertEquals(body.record.embed.images[1].image.ref.$link, "b2");
  assertEquals(body.record.facets, [{ index: { byteStart: 9, byteEnd: 16 }, features: [{ $type: "app.bsky.richtext.facet#tag", tag: "launch" }] }]);
});

Deno.test("publishToBluesky: link card with thumb from a safe fetch", async () => {
  const { fetcher, calls } = mockFetch((url) => {
    if (url === "https://news.example.com/a") return new Response(`<meta property="og:title" content="Title"><meta property="og:image" content="https://news.example.com/t.jpg">`, { headers: { "content-type": "text/html" } });
    if (url === "https://news.example.com/t.jpg") return new Response(new Uint8Array([1]), { headers: { "content-type": "image/jpeg" } });
    if (url.endsWith("uploadBlob")) return json({ blob: { $type: "blob", ref: { $link: "thumb" }, mimeType: "image/jpeg", size: 1 } });
    if (url.endsWith("createRecord")) return json({ uri: "at://did:plc:abc/app.bsky.feed.post/l1" });
    return json({}, 404);
  });
  await publishToBluesky(ctx({ content: "Read https://news.example.com/a" }), [], { fetcher, resolve: publicDns });
  const rec = JSON.parse(String(calls.find((c) => c.url.endsWith("createRecord"))!.init?.body)).record;
  assertEquals(rec.embed, { $type: "app.bsky.embed.external", external: { uri: "https://news.example.com/a", title: "Title", description: "", thumb: { $type: "blob", ref: { $link: "thumb" }, mimeType: "image/jpeg", size: 1 } } });
  assertEquals(rec.facets[0].features[0].uri, "https://news.example.com/a");
});

Deno.test("publishToBluesky: private link address gets no card and is never fetched", async () => {
  const { fetcher, calls } = mockFetch((url) => url.endsWith("createRecord") ? json({ uri: "at://did:plc:abc/app.bsky.feed.post/p" }) : json({}, 404));
  await publishToBluesky(ctx({ content: "x", linkUrl: "http://169.254.169.254/latest" }), [], { fetcher, resolve: publicDns });
  assert(!calls.some((c) => c.url.includes("169.254")));
  assertEquals(JSON.parse(String(calls.at(-1)!.init?.body)).record.embed, undefined);
});

Deno.test("publishToBluesky: too long, too many images, expired token, unknown outcome", async () => {
  const none = mockFetch(() => json({}, 500)).fetcher;
  await assertRejects(() => publishToBluesky(ctx({ content: "a".repeat(301) }), [], { fetcher: none }), BlueskyError, "300");
  const five = Array.from({ length: 5 }, (_, i) => ({ url: `https://cdn.example.com/${i}.png`, kind: "image" as const, type: "image/png" }));
  await assertRejects(() => publishToBluesky(ctx(), five, { fetcher: none }), BlueskyError, "4 images");

  const expired = mockFetch((url) => url.endsWith("createRecord") ? json({ error: "ExpiredToken" }, 400) : json({}, 404));
  const e = await assertRejects(() => publishToBluesky(ctx({ content: "hi" }), [], { fetcher: expired.fetcher }), BlueskyError);
  assert(e.auth && !e.retryable);

  const down = mockFetch((url) => url.endsWith("createRecord") ? json({}, 502) : json({}, 404));
  const e2 = await assertRejects(() => publishToBluesky(ctx({ content: "hi" }), [], { fetcher: down.fetcher }), BlueskyError);
  assert(e2.outcomeUnknown && !e2.retryable);
});

Deno.test("publisher sends bluesky posts to publishToBluesky and turns its errors into PublishError", async () => {
  // Both refusals happen before any network call.
  const long = await assertRejects(() => publishToPlatform("bluesky", ctx({ content: "a".repeat(301) })), PublishError, "300");
  assert(!long.retryable && !long.auth && !long.outcomeUnknown);
  const noDid = await assertRejects(
    () => publishToPlatform("bluesky", ctx({ extra: { handle: "a.bsky.social", pds: PDS }, account: { external_id: "" } })), PublishError, "reconnected");
  assert(noDid.auth && !noDid.retryable);
});
