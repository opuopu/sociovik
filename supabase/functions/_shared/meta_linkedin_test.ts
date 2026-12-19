import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import {
  escapeLittleText,
  LINKEDIN_VERSION,
  type PublishContext,
  PublishError,
  publishToPlatform,
} from "./publisher.ts";
import { META_DIALOG_URL, META_GRAPH_URL, META_GRAPH_VERSION, META_SCOPES } from "./tokens.ts";

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

type Reply = { status?: number; body?: unknown; headers?: Record<string, string> };

/** Replace fetch with a queue of canned replies and record every request. */
function mockFetch(replies: Reply[]): { calls: Call[]; restore: () => void } {
  const original = globalThis.fetch;
  const calls: Call[] = [];
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    let body: unknown = init?.body;
    if (typeof body === "string") {
      try {
        body = JSON.parse(body);
      } catch { /* keep raw */ }
    }
    calls.push({ url: String(input), method: init?.method ?? "GET", headers, body });
    const r = replies.shift() ?? { status: 500, body: {} };
    const payload = (r.body instanceof Uint8Array ? r.body : r.body === undefined ? null : JSON.stringify(r.body)) as BodyInit | null;
    return Promise.resolve(new Response(payload, { status: r.status ?? 200, headers: r.headers }));
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = original) };
}

function ctx(over: Partial<PublishContext> & { account?: Record<string, unknown> } = {}): PublishContext {
  return {
    token: "user-token",
    extra: { page_access_token: "page-token" },
    account: { external_id: "abc123", page_id: "999" },
    post: {},
    content: "Hello world",
    mediaUrls: [],
    linkUrl: "",
    ...over,
  } as PublishContext;
}

async function expectPublishError(p: Promise<unknown>): Promise<PublishError> {
  const e = await assertRejects(() => p as Promise<unknown>, PublishError);
  return e as PublishError;
}

// ── Meta ─────────────────────────────────────────────────────

Deno.test("Meta version lives in one constant and is not a retired version", () => {
  assert(/^v\d+\.0$/.test(META_GRAPH_VERSION));
  assert(Number(META_GRAPH_VERSION.slice(1)) >= 25);
  assertEquals(META_GRAPH_URL, `https://graph.facebook.com/${META_GRAPH_VERSION}`);
  assertEquals(META_DIALOG_URL, `https://www.facebook.com/${META_GRAPH_VERSION}/dialog/oauth`);
});

Deno.test("Meta scopes: Page posting and IG content publishing, no unused scopes", () => {
  const fb = META_SCOPES.facebook.split(",");
  const ig = META_SCOPES.instagram.split(",");
  for (const s of ["pages_show_list", "pages_manage_posts", "pages_read_engagement", "pages_read_user_content"]) assert(fb.includes(s), s);
  for (const s of ["instagram_basic", "instagram_content_publish", "pages_show_list", "pages_read_engagement"]) {
    assert(ig.includes(s), s);
  }
  assert(!fb.includes("publish_video"));
  assert(!ig.includes("pages_manage_posts"));
});

Deno.test("Facebook text post uses the shared Graph URL and the Page token", async () => {
  const m = mockFetch([{ body: { id: "999_1" } }]);
  try {
    const r = await publishToPlatform("facebook", ctx({ linkUrl: "https://example.com" }));
    assertEquals(r.id, "999_1");
    assertEquals(m.calls[0].url, `${META_GRAPH_URL}/999/feed`);
    assertEquals(m.calls[0].method, "POST");
    assertEquals(m.calls[0].body, { message: "Hello world", access_token: "page-token", link: "https://example.com" });
  } finally {
    m.restore();
  }
});

Deno.test("Facebook photo post goes to /photos", async () => {
  const m = mockFetch([{ body: { id: "p1", post_id: "999_2" } }]);
  try {
    const r = await publishToPlatform("facebook", ctx({ mediaUrls: ["https://cdn.example/a.jpg"] }));
    assertEquals(r.id, "999_2");
    assertEquals(m.calls[0].url, `${META_GRAPH_URL}/999/photos`);
  } finally {
    m.restore();
  }
});

Deno.test("Instagram creates a container then publishes it", async () => {
  const m = mockFetch([{ body: { id: "container1" } }, { body: { status_code: "FINISHED" } }, { body: { id: "media1" } }, { body: { permalink: "https://www.instagram.com/p/AbC123/" } }]);
  try {
    const r = await publishToPlatform("instagram", ctx({ account: { external_id: "ig1" }, mediaUrls: ["https://cdn.example/a.jpg"] }));
    assertEquals(r.id, "media1");
    assertEquals(m.calls[0].url, `${META_GRAPH_URL}/ig1/media`);
    assertEquals(m.calls[0].body, { image_url: "https://cdn.example/a.jpg", caption: "Hello world", access_token: "page-token" });
    assertEquals(m.calls[2].url, `${META_GRAPH_URL}/ig1/media_publish`);
    assertEquals(m.calls[2].body, { creation_id: "container1", access_token: "page-token" });
    assertEquals(m.calls[3].url, `${META_GRAPH_URL}/media1?fields=permalink`);
    assertEquals(r.permalink, "https://www.instagram.com/p/AbC123/");
  } finally {
    m.restore();
  }
});

Deno.test("Instagram post still succeeds when the link lookup fails", async () => {
  const m = mockFetch([{ body: { id: "container1" } }, { body: { status_code: "FINISHED" } }, { body: { id: "media1" } }, { status: 500, body: {} }]);
  try {
    const r = await publishToPlatform("instagram", ctx({ account: { external_id: "ig1" }, mediaUrls: ["https://cdn.example/a.jpg"] }));
    assertEquals([r.id, r.permalink], ["media1", ""]);
  } finally {
    m.restore();
  }
});

Deno.test("Instagram waits until the image is processed before publishing", async () => {
  const m = mockFetch([
    { body: { id: "container1" } },
    { body: { status_code: "IN_PROGRESS" } },
    { body: { status_code: "FINISHED" } },
    { body: { id: "media1" } },
    { body: { permalink: "https://www.instagram.com/p/AbC123/" } },
  ]);
  try {
    const r = await publishToPlatform("instagram", ctx({ account: { external_id: "ig1" }, mediaUrls: ["https://cdn.example/a.jpg"] }));
    assertEquals(r.id, "media1");
    assert(m.calls[1].url.startsWith(`${META_GRAPH_URL}/container1?fields=status_code`));
    assertEquals(m.calls.filter((c) => c.url.endsWith("/media_publish")).length, 1);
  } finally {
    m.restore();
  }
});

Deno.test("Instagram never publishes a failed image; a not-ready image is retryable", async () => {
  let m = mockFetch([{ body: { id: "container1" } }, { body: { status_code: "ERROR", status: "Error: bad image" } }]);
  try {
    const e = await expectPublishError(publishToPlatform("instagram", ctx({ mediaUrls: ["https://cdn.example/a.jpg"] })));
    assertEquals([e.auth, e.retryable], [false, false]);
    assertEquals(m.calls.length, 2);
  } finally {
    m.restore();
  }
  m = mockFetch([{ body: { id: "container1" } }, { body: { status_code: "FINISHED" } }, { status: 400, body: { error: { code: 9007, message: "Media ID is not available" } } }]);
  try {
    const e = await expectPublishError(publishToPlatform("instagram", ctx({ mediaUrls: ["https://cdn.example/a.jpg"] })));
    assertEquals([e.auth, e.retryable], [false, true]);
  } finally {
    m.restore();
  }
});

Deno.test("Meta error mapping: expired token -> reconnect, rate limit / 5xx -> retryable", async () => {
  let m = mockFetch([{ status: 400, body: { error: { code: 190, message: "Session expired" } } }]);
  try {
    const e = await expectPublishError(publishToPlatform("facebook", ctx()));
    assertEquals([e.auth, e.retryable], [true, false]);
  } finally {
    m.restore();
  }
  m = mockFetch([{ status: 400, body: { error: { code: 4, message: "Rate limit" } } }]);
  try {
    const e = await expectPublishError(publishToPlatform("instagram", ctx({ mediaUrls: ["https://cdn.example/a.jpg"] })));
    assertEquals([e.auth, e.retryable], [false, true]);
  } finally {
    m.restore();
  }
  m = mockFetch([{ status: 503, body: {} }]);
  try {
    const e = await expectPublishError(publishToPlatform("facebook", ctx()));
    assertEquals([e.auth, e.retryable], [false, true]);
  } finally {
    m.restore();
  }
});

// ── LinkedIn ─────────────────────────────────────────────────

Deno.test("LinkedIn version is a YYYYMM string", () => {
  assert(/^20\d{2}(0[1-9]|1[0-2])$/.test(LINKEDIN_VERSION));
});

function assertLinkedInHeaders(c: Call) {
  assertEquals(c.headers["authorization"], "Bearer user-token");
  assertEquals(c.headers["linkedin-version"], LINKEDIN_VERSION);
  assertEquals(c.headers["x-restli-protocol-version"], "2.0.0");
}

Deno.test("LinkedIn text post goes to /rest/posts with versioned headers", async () => {
  const m = mockFetch([{ status: 201, headers: { "x-restli-id": "urn:li:share:123" } }]);
  try {
    const r = await publishToPlatform("linkedin", ctx({ content: "Hi (team) #launch" }));
    assertEquals(r, { id: "urn:li:share:123", permalink: "https://www.linkedin.com/feed/update/urn:li:share:123" });
    assertEquals(m.calls.length, 1);
    assertEquals(m.calls[0].url, "https://api.linkedin.com/rest/posts");
    assertEquals(m.calls[0].method, "POST");
    assertLinkedInHeaders(m.calls[0]);
    assertEquals(m.calls[0].body, {
      author: "urn:li:person:abc123",
      commentary: "Hi \\(team\\) #launch",
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    });
  } finally {
    m.restore();
  }
});

Deno.test("LinkedIn link post sends article content", async () => {
  const m = mockFetch([{ status: 201, headers: { "x-restli-id": "urn:li:share:9" } }]);
  try {
    await publishToPlatform("linkedin", ctx({ linkUrl: "https://example.com/post" }));
    const body = m.calls[0].body as Record<string, unknown>;
    assertEquals(body.content, { article: { source: "https://example.com/post", title: "example.com" } });
  } finally {
    m.restore();
  }
});

Deno.test("LinkedIn image post uses the Images API upload flow", async () => {
  const m = mockFetch([
    { status: 200, body: new Uint8Array([1, 2, 3]), headers: { "content-type": "image/png" } },
    { status: 200, body: { value: { uploadUrl: "https://www.linkedin.com/dms-uploads/x", image: "urn:li:image:IMG1" } } },
    { status: 201 },
    { status: 201, headers: { "x-restli-id": "urn:li:share:77" } },
  ]);
  try {
    const r = await publishToPlatform("linkedin", ctx({ mediaUrls: ["https://cdn.example/a.png"] }));
    assertEquals(r.id, "urn:li:share:77");
    assertEquals(m.calls[0].url, "https://cdn.example/a.png");
    assertEquals(m.calls[1].url, "https://api.linkedin.com/rest/images?action=initializeUpload");
    assertLinkedInHeaders(m.calls[1]);
    assertEquals(m.calls[1].body, { initializeUploadRequest: { owner: "urn:li:person:abc123" } });
    assertEquals(m.calls[2].url, "https://www.linkedin.com/dms-uploads/x");
    assertEquals(m.calls[2].method, "PUT");
    assertEquals(m.calls[3].url, "https://api.linkedin.com/rest/posts");
    assertEquals((m.calls[3].body as Record<string, unknown>).content, { media: { id: "urn:li:image:IMG1" } });
  } finally {
    m.restore();
  }
});

Deno.test("LinkedIn error mapping: 401 -> reconnect, 429 / 5xx -> retryable, 422 -> final", async () => {
  const cases: [number, boolean, boolean][] = [
    [401, true, false],
    [429, false, true],
    [500, false, true],
    [503, false, true],
    [422, false, false],
  ];
  for (const [status, auth, retryable] of cases) {
    const m = mockFetch([{ status, body: { message: "err", status } }]);
    try {
      const e = await expectPublishError(publishToPlatform("linkedin", ctx()));
      assertEquals([e.auth, e.retryable], [auth, retryable], `HTTP ${status}`);
      assert(!e.message.includes("user-token"));
    } finally {
      m.restore();
    }
  }
});

Deno.test("escapeLittleText escapes reserved characters but keeps hashtags", () => {
  assertEquals(escapeLittleText("a_b *c* [d](e) @f #g"), "a\\_b \\*c\\* \\[d\\]\\(e\\) \\@f #g");
});
