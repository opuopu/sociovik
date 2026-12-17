import { assert, assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1";
import { detectMedia, type PublishContext, PublishError, publishToPlatform, tiktokChunks } from "./publisher.ts";
import { META_GRAPH_URL } from "./tokens.ts";

// deno-lint-ignore no-explicit-any
type Any = any;
interface Call {
  url: string;
  method: string;
  headers: Headers;
  body: Any;
}
type Reply = { status?: number; body?: unknown; bytes?: number; headers?: Record<string, string> } | Error;

const MB = 1024 * 1024;
const JPG = "https://cdn.example/a.jpg";
const PNG = "https://cdn.example/b.png";
const GIF = "https://cdn.example/c.gif";
const MP4 = "https://cdn.example/v.mp4";
const MOV = "https://cdn.example/v.mov";

/** Replies in order, with timers made instant. Fails when a reply is left over or missing. */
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
    if (r instanceof Error) return Promise.reject(r);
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

function ctx(mediaUrls: string[], over: Partial<PublishContext> = {}): PublishContext {
  return {
    token: "tok",
    extra: { page_access_token: "page-tok", channel_id: "@chan", default_board_id: "b1" },
    account: { external_id: "u1", page_id: "999" },
    post: {},
    content: "Hello",
    mediaUrls,
    linkUrl: "",
    ...over,
  };
}

async function refused(platform: string, c: PublishContext, text: string, retryable = false): Promise<PublishError> {
  const e = await assertRejects(() => publishToPlatform(platform, c), PublishError) as PublishError;
  assertStringIncludes(e.message, text);
  assertEquals(e.retryable, retryable, e.message);
  return e;
}

// ── Detection ────────────────────────────────────────────────

Deno.test("media type comes from the URL, else from a HEAD request", async () => {
  await withFetch([
    { headers: { "content-type": "video/mp4; x=1" } },
    { status: 404 },
    new TypeError("offline"),
  ], async (calls) => {
    assertEquals((await detectMedia("https://cdn.example/A.JPG?x=.mp4")).kind, "image");
    assertEquals((await detectMedia(MOV)).type, "video/quicktime");
    assertEquals(calls.length, 0);
    assertEquals((await detectMedia("https://cdn.example/file")).kind, "video");
    assertEquals(calls[0].method, "HEAD");
    assertEquals((await detectMedia("https://cdn.example/gone")).kind, "unknown");
    assertEquals((await detectMedia("https://cdn.example/down")).kind, "unknown");
  });
});

Deno.test("media a network cannot take is refused before any request", async () => {
  const cases: [string, string[], string][] = [
    ["facebook", [JPG, MP4], "cannot combine"],
    ["linkedin", [JPG, MP4], "cannot combine"],
    ["linkedin", [MOV], "only MP4"],
    ["linkedin", [JPG, "https://cdn.example/w.webp"], "JPEG, PNG and GIF"],
    ["linkedin", Array(21).fill(JPG), "up to 20"],
    ["x", [JPG, MP4], "cannot combine"],
    ["x", [JPG, GIF], "one GIF"],
    ["x", Array(21).fill(JPG), "up to 20"],
    ["instagram", Array(11).fill(JPG), "up to 10"],
    ["telegram", Array(11).fill(JPG), "up to 10"],
    ["telegram", [JPG, GIF], "GIF"],
    ["threads", [JPG, PNG], "not supported yet"],
    ["pinterest", [MP4], "video to Pinterest is not supported yet"],
    ["pinterest", [JPG, PNG], "not supported yet"],
    ["tiktok", [JPG], "not an image"],
    ["tiktok", [MP4, MP4], "one video"],
    ["youtube", [MP4, MP4], "one video"],
  ];
  for (const [platform, urls, text] of cases) {
    await withFetch([], async () => void await refused(platform, ctx(urls), text));
  }
});

Deno.test("a group with a file of unknown type is refused", async () => {
  await withFetch([{ status: 404 }], async () => void await refused("facebook", ctx([JPG, "https://cdn.example/x"]), "type of one media file"));
});

// ── Facebook ─────────────────────────────────────────────────

Deno.test("facebook: video goes to the videos edge by URL", async () => {
  await withFetch([{ body: { id: "v1" } }], async (calls) => {
    const r = await publishToPlatform("facebook", ctx([MP4]));
    assertEquals(r, { id: "v1", permalink: "https://www.facebook.com/999/videos/v1" });
    assertEquals(calls[0].url, `${META_GRAPH_URL.replace("//graph.", "//graph-video.")}/999/videos`);
    assertEquals(calls[0].body, { file_url: MP4, description: "Hello", access_token: "page-tok" });
  });
});

Deno.test("facebook: several photos are uploaded unpublished, then posted once", async () => {
  await withFetch([{ body: { id: "p1" } }, { body: { id: "p2" } }, { body: { id: "999_5" } }], async (calls) => {
    const r = await publishToPlatform("facebook", ctx([JPG, PNG]));
    assertEquals(r.id, "999_5");
    assertEquals(calls[0].body, { url: JPG, published: false, access_token: "page-tok" });
    assertEquals(calls[1].body.url, PNG);
    assertEquals(calls[2].url, `${META_GRAPH_URL}/999/feed`);
    assertEquals(calls[2].body.attached_media, [{ media_fbid: "p1" }, { media_fbid: "p2" }]);
  });
});

Deno.test("facebook: a failed photo upload stops before the post and keeps its retry class", async () => {
  await withFetch([{ body: { id: "p1" } }, { status: 503, body: {} }], async (calls) => {
    await refused("facebook", ctx([JPG, PNG]), "photo upload failed", true);
    assert(!calls.some((c) => c.url.endsWith("/feed")));
  });
});

// ── No double posts ──────────────────────────────────────────

Deno.test("an unknown outcome of the final request is not retried; a clear refusal is classified", async () => {
  const cases: [Reply, string, boolean][] = [
    [new TypeError("connection reset"), "may already be live", false],
    [{ status: 502, body: {} }, "may already be live", false],
    [{ status: 400, body: { error: { code: 2, message: "temporary" } } }, "may already be live", false],
    [{ status: 400, body: { error: { code: 4, message: "rate limit" } } }, "rate limit", true],
    [{ status: 400, body: { error: { code: 100, message: "bad file" } } }, "bad file", false],
  ];
  for (const [reply, text, retryable] of cases) {
    await withFetch([reply], async () => void await refused("facebook", ctx([MP4]), text, retryable));
  }
  await withFetch([{ status: 400, body: { error: { code: 190, message: "expired" } } }], async () => {
    assertEquals((await refused("facebook", ctx([MP4]), "expired")).auth, true);
  });
});

Deno.test("nothing is posted once the time budget is used up", async () => {
  await withFetch([], async () => void await refused("facebook", ctx([MP4], { deadline: Date.now() - 1 }), "Nothing was posted", true));
});

// ── Instagram ────────────────────────────────────────────────

Deno.test("instagram: video is a reel and is published after processing", async () => {
  await withFetch([
    { body: { id: "c1" } },
    // More checks than a single image gets.
    ...Array.from({ length: 15 }, () => ({ body: { status_code: "IN_PROGRESS" } })),
    { body: { status_code: "FINISHED" } },
    { body: { id: "m1" } },
    { body: { permalink: "https://www.instagram.com/reel/x/" } },
  ], async (calls) => {
    const r = await publishToPlatform("instagram", ctx([MP4]));
    assertEquals(r, { id: "m1", permalink: "https://www.instagram.com/reel/x/" });
    assertEquals(calls[0].body, {
      media_type: "REELS",
      video_url: MP4,
      caption: "Hello",
      share_to_feed: true,
      access_token: "page-tok",
    });
    assertEquals(calls[17].body, { creation_id: "c1", access_token: "page-tok" });
  });
});

Deno.test("instagram: a slow video is retryable, a broken one is final, neither is published", async () => {
  await withFetch([{ body: { id: "c1" } }, { body: { status_code: "IN_PROGRESS" } }], async () => {
    await refused("instagram", ctx([MP4], { deadline: Date.now() + 4_000 }), "still processing the video", true);
  });
  await withFetch([{ body: { id: "c1" } }, { body: { status_code: "ERROR", status: "bad codec" } }], async () => {
    await refused("instagram", ctx([MP4]), "bad codec");
  });
});

Deno.test("instagram: carousel of images and a video", async () => {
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
    const r = await publishToPlatform("instagram", ctx([JPG, MP4]));
    assertEquals(r.id, "m2");
    assertEquals(calls[0].body, { image_url: JPG, is_carousel_item: true, access_token: "page-tok" });
    assertEquals(calls[1].body, { media_type: "VIDEO", video_url: MP4, is_carousel_item: true, access_token: "page-tok" });
    assertEquals(calls[4].body, { media_type: "CAROUSEL", children: "k1,k2", caption: "Hello", access_token: "page-tok" });
    assertEquals(calls[6].body.creation_id, "car");
  });
});

// ── Telegram ─────────────────────────────────────────────────

Deno.test("telegram: a small MP4 is sent by URL", async () => {
  await withFetch([
    { headers: { "content-length": String(3 * MB) } },
    { body: { ok: true, result: { message_id: 7, chat: { username: "chan" } } } },
  ], async (calls) => {
    const r = await publishToPlatform("telegram", ctx([MP4]));
    assertEquals(r, { id: "7", permalink: "https://t.me/chan/7" });
    assertEquals(calls[1].url, "https://api.telegram.org/bottok/sendVideo");
    assertEquals(calls[1].body, { chat_id: "@chan", video: MP4, caption: "Hello", supports_streaming: true });
  });
});

Deno.test("telegram: a video over 20 MB, or a MOV, is uploaded", async () => {
  for (const [url, size, name] of [[MP4, 21 * MB, "file0.mp4"], [MOV, 1000, "file0.mov"]] as [string, number, string][]) {
    await withFetch([
      { headers: { "content-length": String(size) } },
      { bytes: size },
      { body: { ok: true, result: { message_id: 8 } } },
    ], async (calls) => {
      await publishToPlatform("telegram", ctx([url]));
      const form = calls[2].body as FormData;
      assertEquals(form.get("video"), "attach://file0");
      assertEquals(form.get("chat_id"), "@chan");
      const file = form.get("file0") as File;
      assertEquals([file.size, file.name], [size, name]);
    });
  }
});

Deno.test("telegram: files over the limits are refused before posting", async () => {
  await withFetch([{ headers: { "content-length": String(51 * MB) } }], async () => void await refused("telegram", ctx([MP4]), "up to 50 MB"));
  const big = { headers: { "content-length": String(30 * MB) } };
  await withFetch([big, big], async () => void await refused("telegram", ctx([MP4, MP4]), "too large"));
});

Deno.test("telegram: several items are one media group with one caption", async () => {
  await withFetch([
    {},
    {},
    { body: { ok: true, result: [{ message_id: 10, chat: { username: "chan" } }, { message_id: 11 }] } },
  ], async (calls) => {
    const r = await publishToPlatform("telegram", ctx([JPG, MP4]));
    assertEquals(r, { id: "10", permalink: "https://t.me/chan/10" });
    assertEquals(calls[2].url, "https://api.telegram.org/bottok/sendMediaGroup");
    assertEquals(calls[2].body, {
      chat_id: "@chan",
      media: [{ type: "photo", media: JPG, caption: "Hello" }, { type: "video", media: MP4 }],
    });
  });
});

// ── LinkedIn ─────────────────────────────────────────────────

const LI_PARTS = [
  { uploadUrl: "https://up.example/1", firstByte: 0, lastByte: 4194303 },
  { uploadUrl: "https://up.example/2", firstByte: 4194304, lastByte: 4194313 },
];

Deno.test("linkedin: video is uploaded in parts, finished and posted", async () => {
  // A refused status check (write-only permission) does not stop the post.
  for (const status of [{ body: { status: "AVAILABLE" } }, { status: 403, body: {} }]) {
    await withFetch([
      { bytes: 4194314 },
      { body: { value: { video: "urn:li:video:V1", uploadToken: "ut", uploadInstructions: LI_PARTS } } },
      { headers: { etag: '"e1"' } },
      { headers: { etag: "e2" } },
      {},
      status,
      { status: 201, headers: { "x-restli-id": "urn:li:share:5" } },
    ], async (calls) => {
      const r = await publishToPlatform("linkedin", ctx([MP4], { post: { title: "My video" } }));
      assertEquals(r.id, "urn:li:share:5");
      assertEquals(calls[1].url, "https://api.linkedin.com/rest/videos?action=initializeUpload");
      assertEquals(calls[1].body.initializeUploadRequest.fileSizeBytes, 4194314);
      assertEquals([calls[2].body.length, calls[3].body.length], [4194304, 10]);
      assertEquals(calls[2].headers.get("authorization"), null);
      assertEquals(calls[4].body, {
        finalizeUploadRequest: { video: "urn:li:video:V1", uploadToken: "ut", uploadedPartIds: ["e1", "e2"] },
      });
      assertEquals(calls[5].url, "https://api.linkedin.com/rest/videos/urn%3Ali%3Avideo%3AV1");
      assertEquals(calls[6].body.content, { media: { title: "My video", id: "urn:li:video:V1" } });
    });
  }
});

Deno.test("linkedin: a video that fails processing is not posted", async () => {
  await withFetch([
    { bytes: 10 },
    { body: { value: { video: "urn:li:video:V1", uploadInstructions: [{ uploadUrl: "https://up.example/1", firstByte: 0, lastByte: 9 }] } } },
    { headers: { etag: "e1" } },
    {},
    { body: { status: "PROCESSING" } },
    { body: { status: "PROCESSING_FAILED", processingFailureReason: "bad file" } },
  ], async () => void await refused("linkedin", ctx([MP4]), "bad file"));
});

Deno.test("linkedin: several images are one multiImage post", async () => {
  const image = (n: number): Reply[] => [
    { bytes: 3 },
    { body: { value: { uploadUrl: `https://up.example/${n}`, image: `urn:li:image:${n}` } } },
    { status: 201 },
  ];
  await withFetch([...image(1), ...image(2), { status: 201, headers: { "x-restli-id": "urn:li:share:6" } }], async (calls) => {
    const r = await publishToPlatform("linkedin", ctx([JPG, PNG]));
    assertEquals(r.id, "urn:li:share:6");
    assertEquals([calls[0].url, calls[3].url], [JPG, PNG]);
    assertEquals(calls[6].body.content, { multiImage: { images: [{ id: "urn:li:image:1" }, { id: "urn:li:image:2" }] } });
  });
});

// ── Threads ──────────────────────────────────────────────────

Deno.test("threads: video waits for processing, then is published", async () => {
  await withFetch([
    { body: { id: "t1" } },
    { body: { status: "IN_PROGRESS" } },
    { body: { status: "FINISHED" } },
    { body: { id: "th1" } },
  ], async (calls) => {
    const r = await publishToPlatform("threads", ctx([MP4]));
    assertEquals(r.id, "th1");
    assertEquals(calls[0].body, { text: "Hello", access_token: "tok", media_type: "VIDEO", video_url: MP4 });
    assertStringIncludes(calls[1].url, "/v1.0/t1?fields=status,error_message");
    assertEquals(calls[3].body, { creation_id: "t1", access_token: "tok" });
  });
  await withFetch([{ body: { id: "t1" } }, { body: { status: "ERROR", error_message: "FAILED_DOWNLOADING_VIDEO" } }], async () => {
    await refused("threads", ctx([MP4]), "FAILED_DOWNLOADING_VIDEO");
  });
});

// ── X ────────────────────────────────────────────────────────

Deno.test("x: several images are uploaded and attached in order", async () => {
  await withFetch([
    { bytes: 3 },
    { body: { data: { id: "11" } } },
    { bytes: 4 },
    { body: { data: { id: "12" } } },
    { status: 201, body: { data: { id: "tw" } } },
  ], async (calls) => {
    const r = await publishToPlatform("x", ctx([JPG, PNG]));
    assertEquals(r.id, "tw");
    const form = calls[1].body as FormData;
    assertEquals(form.get("media_category"), "tweet_image");
    assertEquals((form.get("media") as File).type, "image/jpeg");
    assertEquals(calls[1].headers.get("authorization"), "Bearer tok");
    assertEquals(calls[4].body, { media: { media_ids: ["11", "12"] }, text: "Hello" });
  });
});

Deno.test("x: video uses the chunked upload and waits for processing", async () => {
  const size = 4 * MB + 5;
  await withFetch([
    { bytes: size },
    { body: { data: { id: "21" } } },
    { body: {} },
    { status: 204 },
    { body: { data: { id: "21", processing_info: { state: "pending", check_after_secs: 1 } } } },
    { body: { data: { processing_info: { state: "succeeded" } } } },
    { status: 201, body: { data: { id: "tw2" } } },
  ], async (calls) => {
    await publishToPlatform("twitter", ctx([MOV]));
    const base = "https://api.x.com/2/media/upload";
    assertEquals(calls[1].url, `${base}/initialize`);
    assertEquals(calls[1].body, { media_type: "video/quicktime", total_bytes: size, media_category: "tweet_video" });
    assertEquals(calls.slice(2, 4).map((c) => [c.url, c.body.get("segment_index"), c.body.get("media").size]), [
      [`${base}/21/append`, "0", 4 * MB],
      [`${base}/21/append`, "1", 5],
    ]);
    assertEquals(calls[4].url, `${base}/21/finalize`);
    assertEquals(calls[5].url, `${base}?command=STATUS&media_id=21`);
    assertEquals(calls[6].body.media.media_ids, ["21"]);
  });
});

Deno.test("x: missing scope or access level gives a clear final error and no post", async () => {
  for (const status of [402, 403]) {
    await withFetch([{ bytes: 3 }, { status, body: { detail: "Forbidden" } }], async () => {
      const e = await refused("x", ctx([JPG]), "media.write");
      assertEquals(e.auth, false);
    });
  }
  await withFetch([{ bytes: 5 * MB + 1 }], async () => void await refused("x", ctx([JPG]), "up to 5 MB"));
});

// ── TikTok ───────────────────────────────────────────────────

const TT = "https://open.tiktokapis.com/v2/post/publish";
const TT_CREATOR = {
  body: { data: { privacy_level_options: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"], duet_disabled: true }, error: { code: "ok" } },
};
const TT_INIT = { body: { data: { publish_id: "p1", upload_url: "https://up.tiktok/1?t=2" }, error: { code: "ok" } } };
const ttStatus = (status: string, fail_reason?: string) => ({ body: { data: { status, fail_reason }, error: { code: "ok" } } });

Deno.test("tiktok: chunk plan follows the documented limits", () => {
  assertEquals(tiktokChunks(3 * MB), { chunkSize: 3 * MB, count: 1 });
  assertEquals(tiktokChunks(20 * MB - 1), { chunkSize: 20 * MB - 1, count: 1 });
  for (const size of [20 * MB, 65 * MB + 7, 4096 * MB]) {
    const { chunkSize, count } = tiktokChunks(size);
    assertEquals(count, Math.floor(size / chunkSize));
    const last = size - chunkSize * (count - 1);
    assert(chunkSize >= 5 * MB && chunkSize <= 64 * MB && last <= 128 * MB && count <= 1000);
  }
});

Deno.test("tiktok: the file is uploaded in order, marked before the last chunk, then checked", async () => {
  const size = 25 * MB + 3;
  await withFetch([
    TT_CREATOR,
    { bytes: size },
    TT_INIT,
    { status: 206 },
    { status: 201 },
    ttStatus("PROCESSING_UPLOAD"),
    ttStatus("PUBLISH_COMPLETE"),
  ], async (calls) => {
    let markedAt = -1;
    const r = await publishToPlatform("tiktok", ctx([MOV], { beforeFinalCall: () => Promise.resolve(void (markedAt = calls.length)) }));
    assertEquals(r, { id: "p1", permalink: "" });
    assertEquals(calls[0].url, `${TT}/creator_info/query/`);
    assertEquals(calls[2].body.source_info, { source: "FILE_UPLOAD", video_size: size, chunk_size: 10 * MB, total_chunk_count: 2 });
    assertEquals([calls[2].body.post_info.privacy_level, calls[2].body.post_info.disable_duet], ["SELF_ONLY", true]);
    assertEquals(calls.slice(3, 5).map((c) => [c.method, c.url, c.headers.get("content-range"), c.headers.get("content-type"), c.body.length]), [
      ["PUT", "https://up.tiktok/1?t=2", `bytes 0-${10 * MB - 1}/${size}`, "video/quicktime", 10 * MB],
      ["PUT", "https://up.tiktok/1?t=2", `bytes ${10 * MB}-${size - 1}/${size}`, "video/quicktime", 15 * MB + 3],
    ]);
    assertEquals(calls[3].headers.get("authorization"), null);
    assertEquals(markedAt, 4);
    assertEquals([calls[5].url, calls[5].body], [`${TT}/status/fetch/`, { publish_id: "p1" }]);
  });
});

Deno.test("tiktok: TikTok's own reason is returned", async () => {
  const audit = { status: 403, body: { error: { code: "unaudited_client_can_only_post_to_private_accounts", message: "Review the guidelines" } } };
  await withFetch([TT_CREATOR, { bytes: 9 }, audit], async () => {
    const e = await refused("tiktok", ctx([MP4]), "Review the guidelines");
    assertStringIncludes(e.message, "[unaudited_client_can_only_post_to_private_accounts]");
    assertStringIncludes(e.message, "must be set to private");
  });
  await withFetch([TT_CREATOR, { bytes: 9 }, TT_INIT, { status: 201 }, ttStatus("FAILED", "duration_check_failed")], async () => {
    await refused("tiktok", ctx([MP4]), "duration_check_failed");
  });
  await withFetch([{ body: { data: { privacy_level_options: ["PUBLIC_TO_EVERYONE"] } } }], async () => {
    await refused("tiktok", ctx([MP4]), "does not allow the privacy level SELF_ONLY");
  });
});

Deno.test("tiktok: only a failure before the last chunk is retried; a failed status check is not an error", async () => {
  const start = [TT_CREATOR, { bytes: 20 * MB }, TT_INIT];
  await withFetch([...start, { status: 503 }], async () => void await refused("tiktok", ctx([MP4]), "Nothing was posted", true));
  for (const last of [new TypeError("reset"), { status: 502 }, { status: 206 }]) {
    await withFetch([...start, { status: 206 }, last], async () => void await refused("tiktok", ctx([MP4]), "may already be live"));
  }
  await withFetch([...start, { status: 206 }, { status: 201 }, new TypeError("offline"), { status: 500, body: {} }, ttStatus("PUBLISH_COMPLETE")], async () => {
    assertEquals((await publishToPlatform("tiktok", ctx([MP4]))).id, "p1");
  });
});

// ── Mark before the final request ────────────────────────────

Deno.test("every network is marked before its final request, and nothing is sent when the mark fails", async () => {
  // Number of requests that are allowed before the final one.
  const cases: [string, string[], Reply[]][] = [
    ["x", [], []],
    ["facebook", [], []],
    ["facebook", [JPG], []],
    ["facebook", [MP4], []],
    ["instagram", [JPG], [{ body: { id: "c" } }, { body: { status_code: "FINISHED" } }]],
    ["linkedin", [], []],
    ["threads", [], [{ body: { id: "c" } }]],
    ["pinterest", [JPG], []],
    ["telegram", [], []],
    ["telegram", [JPG], []],
    ["youtube", [MP4], [{ bytes: 5, headers: { "content-type": "video/mp4" } }, { headers: { location: "https://up.yt/1" } }]],
  ];
  for (const [platform, urls, before] of cases) {
    await withFetch([...before], async (calls) => {
      const c = ctx(urls, { beforeFinalCall: () => Promise.reject(new Error("mark failed")) });
      await assertRejects(() => publishToPlatform(platform, c), Error, "mark failed");
      assertEquals(calls.length, before.length, platform);
    });
  }
});
