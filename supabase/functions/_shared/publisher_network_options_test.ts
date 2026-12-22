// Request shapes for Instagram user tags and location, Facebook place and LinkedIn document posts.
import { assert, assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1";
import { type PublishContext, PublishError, publishToPlatform } from "./publisher.ts";
import { facebookPlaceId, instagramLocationId, instagramUserTags, linkedInDocument } from "./post_options.ts";
import { META_GRAPH_URL } from "./tokens.ts";

// deno-lint-ignore no-explicit-any
type Any = any;
interface Call {
  url: string;
  method: string;
  headers: Headers;
  body: Any;
}
type Reply = { status?: number; body?: unknown; bytes?: number; headers?: Record<string, string> };

const JPG = "https://cdn.example/a.jpg";
const PNG = "https://cdn.example/b.png";
const MP4 = "https://cdn.example/v.mp4";
const PDF = "https://cdn.example/deck.pdf";
const LI = "https://api.linkedin.com/rest";

async function withFetch(replies: Reply[], fn: (calls: Call[]) => Promise<void>) {
  const original = globalThis.fetch;
  const originalTimeout = globalThis.setTimeout;
  const calls: Call[] = [];
  globalThis.setTimeout = ((f: () => void) => originalTimeout(f, 0)) as typeof setTimeout;
  globalThis.fetch = ((input: string, init?: RequestInit) => {
    const raw = init?.body;
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
      body: typeof raw === "string" ? JSON.parse(raw) : raw,
    });
    const r = replies.shift();
    if (!r) throw new Error(`Unexpected request to ${input}`);
    const payload = r.bytes !== undefined ? new Uint8Array(r.bytes) : r.body === undefined ? null : JSON.stringify(r.body);
    const headers = new Headers(r.headers);
    if (r.bytes !== undefined) headers.set("content-length", String(r.bytes));
    return Promise.resolve(new Response(payload, { status: r.status ?? 200, headers }));
  }) as typeof fetch;
  try {
    await fn(calls);
    assertEquals(replies.length, 0, "unused replies");
  } finally {
    globalThis.fetch = original;
    globalThis.setTimeout = originalTimeout;
  }
}

const META = {
  instagram: {
    userTags: [
      { url: JPG, tags: [{ username: "@ana.b", x: 0.25, y: 0.5 }, { username: "bad name!", x: 0.1, y: 0.1 }, { username: "cy", x: 2, y: 0 }] },
      { url: PNG, tags: [{ username: "dee_1", x: 1, y: 0 }] },
    ],
    location: { id: "110843418940484", name: "Dhaka" },
  },
  facebook: { place: { id: "110843418940484", name: "Dhaka" } },
  linkedin: { document: { url: PDF, title: "Our plan" } },
};

function ctx(mediaUrls: string[], metadata: Any = META): PublishContext {
  return {
    token: "tok",
    extra: { page_access_token: "page-tok" },
    account: { external_id: "u1", page_id: "999" },
    post: { metadata },
    content: "Hello",
    mediaUrls,
    linkUrl: "",
  };
}

Deno.test("options: only valid tags, ids and documents are read", () => {
  const post = { metadata: META };
  assertEquals(instagramUserTags(post, JPG), [{ username: "ana.b", x: 0.25, y: 0.5 }]);
  assertEquals(instagramUserTags(post, "https://other"), []);
  assertEquals(instagramLocationId(post), "110843418940484");
  assertEquals(facebookPlaceId(post), "110843418940484");
  assertEquals(linkedInDocument(post), { url: PDF, title: "Our plan" });
  const bad = { metadata: { instagram: { location: { id: "1; drop" } }, linkedin: { document: { url: "http://x/a.pdf" } } } };
  assertEquals(instagramLocationId(bad), "");
  assertEquals(linkedInDocument(bad), null);
  assertEquals(instagramUserTags({}, JPG), []);
  assertEquals(linkedInDocument({ metadata: { linkedin: { document: { url: PDF } } } })?.title, "Document");
});

Deno.test("instagram: single image carries user_tags and location_id", async () => {
  await withFetch([{ body: { id: "c1" } }, { body: { status_code: "FINISHED" } }, { body: { id: "m1" } }, { body: { permalink: "p" } }], async (calls) => {
    await publishToPlatform("instagram", ctx([JPG]));
    assertEquals(calls[0].url, `${META_GRAPH_URL}/u1/media`);
    assertEquals(calls[0].body, {
      image_url: JPG,
      caption: "Hello",
      user_tags: [{ username: "ana.b", x: 0.25, y: 0.5 }],
      location_id: "110843418940484",
      access_token: "page-tok",
    });
  });
});

Deno.test("instagram: carousel items carry their own tags, the carousel carries the location", async () => {
  const done = { body: { status_code: "FINISHED" } };
  await withFetch([
    { body: { id: "k1" } },
    { body: { id: "k2" } },
    done,
    done,
    { body: { id: "car" } },
    done,
    { body: { id: "m2" } },
    { body: { permalink: "p" } },
  ], async (calls) => {
    await publishToPlatform("instagram", ctx([JPG, PNG]));
    assertEquals(calls[0].body.user_tags, [{ username: "ana.b", x: 0.25, y: 0.5 }]);
    assertEquals(calls[1].body.user_tags, [{ username: "dee_1", x: 1, y: 0 }]);
    assert(!("location_id" in calls[0].body));
    assertEquals(calls[4].body.location_id, "110843418940484");
    assertEquals(calls[4].body.media_type, "CAROUSEL");
  });
});

Deno.test("instagram: a reel carries the location; no options means no extra fields", async () => {
  await withFetch([{ body: { id: "c1" } }, { body: { status_code: "FINISHED" } }, { body: { id: "m1" } }, { body: { permalink: "p" } }], async (calls) => {
    await publishToPlatform("instagram", ctx([MP4]));
    assertEquals(calls[0].body.location_id, "110843418940484");
    assert(!("user_tags" in calls[0].body));
  });
  await withFetch([{ body: { id: "c1" } }, { body: { status_code: "FINISHED" } }, { body: { id: "m1" } }, { body: { permalink: "p" } }], async (calls) => {
    await publishToPlatform("instagram", ctx([JPG], {}));
    assertEquals(calls[0].body, { image_url: JPG, caption: "Hello", access_token: "page-tok" });
  });
});

Deno.test("facebook: place goes on text, photo and multi-photo posts, not on videos", async () => {
  await withFetch([{ body: { id: "999_1" } }], async (calls) => {
    await publishToPlatform("facebook", ctx([]));
    assertEquals(calls[0].body, { message: "Hello", place: "110843418940484", access_token: "page-tok" });
  });
  await withFetch([{ body: { id: "ph", post_id: "999_2" } }], async (calls) => {
    await publishToPlatform("facebook", ctx([JPG]));
    assertEquals(calls[0].url, `${META_GRAPH_URL}/999/photos`);
    assertEquals(calls[0].body.place, "110843418940484");
  });
  await withFetch([{ body: { id: "p1" } }, { body: { id: "p2" } }, { body: { id: "999_3" } }], async (calls) => {
    await publishToPlatform("facebook", ctx([JPG, PNG]));
    assert(!("place" in calls[0].body));
    assertEquals(calls[2].body.place, "110843418940484");
  });
  await withFetch([{ body: { id: "v1" } }], async (calls) => {
    await publishToPlatform("facebook", ctx([MP4]));
    assert(!("place" in calls[0].body));
  });
});

Deno.test("linkedin: a document is uploaded, checked and posted with its title", async () => {
  await withFetch([
    { bytes: 12 },
    { body: { value: { uploadUrl: "https://upload.example/doc", document: "urn:li:document:D1" } } },
    { status: 201 },
    { body: { status: "PROCESSING" } },
    { body: { status: "AVAILABLE" } },
    { status: 201, headers: { "x-restli-id": "urn:li:share:9" } },
  ], async (calls) => {
    // Images are left out of a document post.
    const r = await publishToPlatform("linkedin", ctx([], META));
    assertEquals(r, { id: "urn:li:share:9", permalink: "https://www.linkedin.com/feed/update/urn:li:share:9" });
    assertEquals(calls[0].url, PDF);
    assertEquals(calls[1].url, `${LI}/documents?action=initializeUpload`);
    assertEquals(calls[1].body, { initializeUploadRequest: { owner: "urn:li:person:u1" } });
    assertEquals(calls[1].headers.get("LinkedIn-Version") !== null, true);
    assertEquals(calls[2].method, "PUT");
    assertEquals(calls[2].url, "https://upload.example/doc");
    assertEquals(calls[2].headers.get("Authorization"), "Bearer tok");
    assertEquals((calls[2].body as Uint8Array).length, 12);
    assertEquals(calls[3].url, `${LI}/documents/${encodeURIComponent("urn:li:document:D1")}`);
    assertEquals(calls[5].url, `${LI}/posts`);
    assertEquals(calls[5].body.content, { media: { title: "Our plan", id: "urn:li:document:D1" } });
    assertEquals(calls[5].body.author, "urn:li:person:u1");
  });
});

Deno.test("linkedin: a document LinkedIn cannot read is not posted", async () => {
  await withFetch([
    { bytes: 12 },
    { body: { value: { uploadUrl: "https://upload.example/doc", document: "urn:li:document:D1" } } },
    { status: 201 },
    { body: { status: "PROCESSING_FAILED" } },
  ], async (calls) => {
    const e = await assertRejects(() => publishToPlatform("linkedin", ctx([], META)), PublishError) as PublishError;
    assertStringIncludes(e.message, "300 pages");
    assertEquals(e.retryable, false);
    assert(!calls.some((c) => c.url.endsWith("/posts")));
  });
});

Deno.test("place search keeps only Pages that are places", async () => {
  const { placesFromSearch } = await import("./post_options.ts");
  assertEquals(placesFromSearch({
    data: [
      { id: "1", name: "Dhaka", location: { city: "Dhaka", country: "Bangladesh" } },
      { id: "2", name: "A brand page" },
      { id: "x3", name: "Bad id", location: { city: "X" } },
    ],
  }), [{ id: "1", name: "Dhaka", where: "Dhaka, Bangladesh" }]);
  assertEquals(placesFromSearch(null), []);
});
