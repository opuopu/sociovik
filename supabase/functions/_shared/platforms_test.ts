import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { publishPost } from "./publisher.ts";
import { encryptToken } from "./crypto.ts";

Deno.env.set("TOKEN_ENCRYPTION_KEY", "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff");

const TOKEN = "tok_plain_123";
const USER = "user-1";

interface Call {
  url: string;
  method: string;
  headers: Headers;
  body: unknown;
}

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

async function makeAdmin(platform: string, post: Row, accountExtra: Row = {}) {
  const account: Row = {
    id: "acc-1",
    user_id: USER,
    platform,
    is_active: true,
    connection_status: "connected",
    access_token_encrypted: await encryptToken(TOKEN),
    token_expires_at: null,
    external_id: "ext-1",
    extra_data: accountExtra,
  };
  const postRow: Row = {
    id: "post-1",
    user_id: USER,
    social_account_id: "acc-1",
    platform,
    content: "Hello world",
    media_urls: [],
    link_url: "",
    ...post,
  };
  const updates: Row[] = [];
  const admin = {
    rpc: () => Promise.resolve({ data: null, error: null }), // post_publish_refusal: allowed
    from(table: string) {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve({ data: table === "publishing_posts" ? postRow : account, error: null }),
          }),
        }),
        update: (v: Row) => ({
          eq: () => {
            updates.push({ table, ...v });
            return Promise.resolve({ error: null });
          },
        }),
      };
    },
  };
  // deno-lint-ignore no-explicit-any
  return { admin: admin as any, updates };
}

type Reply = { status?: number; body?: unknown };

/** Replaces fetch with a queue of replies and records every request. */
async function withFetch(replies: Reply[], fn: (calls: Call[]) => Promise<void>) {
  const original = globalThis.fetch;
  const calls: Call[] = [];
  const queue = [...replies];
  globalThis.fetch = (input: string | URL | Request, init?: RequestInit) => {
    const raw = init?.body;
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
      body: typeof raw === "string" ? JSON.parse(raw) : raw,
    });
    const r = queue.shift() ?? { status: 500, body: {} };
    return Promise.resolve(
      new Response(JSON.stringify(r.body ?? {}), {
        status: r.status ?? 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
  };
  try {
    await fn(calls);
  } finally {
    globalThis.fetch = original;
  }
}

// ── X (Twitter) ──────────────────────────────────────────────

for (const platform of ["twitter", "x"]) {
  Deno.test(`${platform}: text post request and result`, async () => {
    const { admin } = await makeAdmin(platform, { content: "Hello X" });
    await withFetch([{ status: 201, body: { data: { id: "1789" } } }], async (calls) => {
      const r = await publishPost(admin, "post-1");
      assertEquals(r.ok, true);
      assertEquals(r.externalId, "1789");
      assertEquals(r.permalink, "https://twitter.com/i/web/status/1789");
      assertEquals(calls.length, 1);
      assertEquals(calls[0].url, "https://api.twitter.com/2/tweets");
      assertEquals(calls[0].method, "POST");
      assertEquals(calls[0].headers.get("authorization"), `Bearer ${TOKEN}`);
      assertEquals(calls[0].body, { text: "Hello X" });
    });
  });
}

Deno.test("twitter: text is cut to 280 characters", async () => {
  const { admin } = await makeAdmin("twitter", { content: "a".repeat(400) });
  await withFetch([{ status: 201, body: { data: { id: "1" } } }], async (calls) => {
    await publishPost(admin, "post-1");
    assertEquals((calls[0].body as Row).text.length, 280);
  });
});

Deno.test("twitter: an image is uploaded and attached to the post", async () => {
  const { admin } = await makeAdmin("twitter", { media_urls: ["https://cdn/x.png"] });
  await withFetch([{}, { body: { data: { id: "77" } } }, { status: 201, body: { data: { id: "1" } } }], async (calls) => {
    const r = await publishPost(admin, "post-1");
    assertEquals(r.ok, true);
    assertEquals(calls[1].url, "https://api.x.com/2/media/upload");
    assertEquals(calls[2].body, { media: { media_ids: ["77"] }, text: "Hello world" });
  });
});

Deno.test("twitter: 401 needs reconnect and marks the account expired", async () => {
  const { admin, updates } = await makeAdmin("twitter", {});
  await withFetch([{ status: 401, body: { title: "Unauthorized" } }], async () => {
    const r = await publishPost(admin, "post-1");
    assertEquals(r.ok, false);
    assertEquals(r.reconnectRequired, true);
    assertEquals(r.retryable, false);
    assertEquals(updates.some((u) => u.table === "social_accounts" && u.connection_status === "expired"), true);
  });
});

Deno.test("twitter: 429 and 5xx are retryable, 400 is permanent", async () => {
  for (const [status, retryable] of [[429, true], [500, true], [503, true], [400, false]] as const) {
    const { admin } = await makeAdmin("twitter", {});
    await withFetch([{ status, body: { detail: "nope" } }], async () => {
      const r = await publishPost(admin, "post-1");
      assertEquals(r.ok, false, `status ${status}`);
      assertEquals(r.retryable, retryable, `status ${status}`);
      assertEquals(r.reconnectRequired, undefined);
      assertStringIncludes(r.error ?? "", `HTTP ${status}`);
    });
  }
});

// ── TikTok ───────────────────────────────────────────────────

const TT_CREATOR = { body: { data: { privacy_level_options: ["SELF_ONLY"] }, error: { code: "ok" } } };
const TT_INIT = { body: { data: { publish_id: "pub-9", upload_url: "https://up.tiktok/1" }, error: { code: "ok" } } };
const TT_DONE = { body: { data: { status: "PUBLISH_COMPLETE" }, error: { code: "ok" } } };

Deno.test("tiktok: video post request and result", async () => {
  const { admin } = await makeAdmin("tiktok", { content: "My clip", media_urls: ["https://cdn/v.mp4"] });
  await withFetch([TT_CREATOR, {}, TT_INIT, { status: 201 }, TT_DONE], async (calls) => {
    const r = await publishPost(admin, "post-1");
    assertEquals(r.ok, true);
    assertEquals(r.externalId, "pub-9");
    assertEquals(r.permalink, "");
    assertEquals(calls[2].url, "https://open.tiktokapis.com/v2/post/publish/video/init/");
    assertEquals(calls[2].method, "POST");
    assertEquals(calls[2].headers.get("authorization"), `Bearer ${TOKEN}`);
    const b = calls[2].body as Row;
    assertEquals(b.post_info.title, "My clip");
    assertEquals(b.post_info.privacy_level, "SELF_ONLY");
    assertEquals(b.source_info, { source: "FILE_UPLOAD", video_size: 2, chunk_size: 2, total_chunk_count: 1 });
  });
});

Deno.test("tiktok: text-only post is refused without calling the API", async () => {
  const { admin } = await makeAdmin("tiktok", {});
  await withFetch([], async (calls) => {
    const r = await publishPost(admin, "post-1");
    assertEquals(r.ok, false);
    assertEquals(r.retryable, false);
    assertEquals(calls.length, 0);
  });
});

Deno.test("tiktok: title is cut to 2200 characters", async () => {
  const { admin } = await makeAdmin("tiktok", { content: "t".repeat(2500), media_urls: ["https://cdn/v.mp4"] });
  await withFetch([TT_CREATOR, {}, TT_INIT, { status: 201 }, TT_DONE], async (calls) => {
    await publishPost(admin, "post-1");
    assertEquals((calls[2].body as Row).post_info.title.length, 2200);
  });
});

Deno.test("tiktok: HTTP 200 with an error code is a permanent failure", async () => {
  const { admin } = await makeAdmin("tiktok", { media_urls: ["https://cdn/v.mp4"] });
  await withFetch([{ status: 200, body: { error: { code: "spam_risk_too_many_posts", message: "limit" } } }], async () => {
    const r = await publishPost(admin, "post-1");
    assertEquals(r.ok, false);
    assertEquals(r.retryable, false);
    assertStringIncludes(r.error ?? "", "limit");
  });
});

Deno.test("tiktok: 401 reconnect, 429/5xx retryable, 400 permanent", async () => {
  {
    const { admin, updates } = await makeAdmin("tiktok", { media_urls: ["https://cdn/v.mp4"] });
    await withFetch([{ status: 401, body: { error: { code: "access_token_invalid", message: "bad" } } }], async () => {
      const r = await publishPost(admin, "post-1");
      assertEquals(r.reconnectRequired, true);
      assertEquals(r.retryable, false);
      assert(updates.some((u) => u.connection_status === "expired"));
    });
  }
  for (const [status, retryable] of [[429, true], [502, true], [400, false]] as const) {
    const { admin } = await makeAdmin("tiktok", { media_urls: ["https://cdn/v.mp4"] });
    await withFetch([{ status, body: { error: { code: "x", message: "m" } } }], async () => {
      const r = await publishPost(admin, "post-1");
      assertEquals(r.ok, false, `status ${status}`);
      assertEquals(r.retryable, retryable, `status ${status}`);
    });
  }
});

// ── Pinterest ────────────────────────────────────────────────

const PIN = { content: "Nice pin", media_urls: ["https://cdn/p.jpg"], link_url: "https://example.com" };

Deno.test("pinterest: image pin request and result", async () => {
  const { admin } = await makeAdmin("pinterest", PIN, { default_board_id: "board-7" });
  await withFetch([{ status: 201, body: { id: "pin-55" } }], async (calls) => {
    const r = await publishPost(admin, "post-1");
    assertEquals(r.ok, true);
    assertEquals(r.externalId, "pin-55");
    assertEquals(r.permalink, "https://www.pinterest.com/pin/pin-55");
    assertEquals(calls[0].url, "https://api.pinterest.com/v5/pins");
    assertEquals(calls[0].method, "POST");
    assertEquals(calls[0].headers.get("authorization"), `Bearer ${TOKEN}`);
    assertEquals(calls[0].body, {
      title: "Nice pin",
      description: "Nice pin",
      link: "https://example.com",
      media_source: { source_type: "image_url", url: "https://cdn/p.jpg" },
      board_id: "board-7",
    });
  });
});

Deno.test("pinterest: no image or no board is refused without calling the API", async () => {
  {
    const { admin } = await makeAdmin("pinterest", { content: "x" }, { default_board_id: "b" });
    await withFetch([], async (calls) => {
      const r = await publishPost(admin, "post-1");
      assertEquals(r.ok, false);
      assertEquals(r.retryable, false);
      assertEquals(calls.length, 0);
    });
  }
  {
    const { admin } = await makeAdmin("pinterest", PIN, {});
    await withFetch([], async (calls) => {
      const r = await publishPost(admin, "post-1");
      assertEquals(r.ok, false);
      assertEquals(r.retryable, false);
      assertEquals(calls.length, 0);
    });
  }
});

Deno.test("pinterest: title is cut to 100 characters", async () => {
  const { admin } = await makeAdmin("pinterest", { ...PIN, content: "p".repeat(250) }, { default_board_id: "b" });
  await withFetch([{ status: 201, body: { id: "1" } }], async (calls) => {
    await publishPost(admin, "post-1");
    assertEquals((calls[0].body as Row).title.length, 100);
    assertEquals((calls[0].body as Row).description.length, 250);
  });
});

Deno.test("pinterest: 401 reconnect, 429/5xx retryable, 400 permanent", async () => {
  {
    const { admin, updates } = await makeAdmin("pinterest", PIN, { default_board_id: "b" });
    await withFetch([{ status: 401, body: { message: "Authentication failed" } }], async () => {
      const r = await publishPost(admin, "post-1");
      assertEquals(r.reconnectRequired, true);
      assertEquals(r.retryable, false);
      assert(updates.some((u) => u.connection_status === "expired"));
    });
  }
  for (const [status, retryable] of [[429, true], [500, true], [400, false]] as const) {
    const { admin } = await makeAdmin("pinterest", PIN, { default_board_id: "b" });
    await withFetch([{ status, body: { message: "m" } }], async () => {
      const r = await publishPost(admin, "post-1");
      assertEquals(r.ok, false, `status ${status}`);
      assertEquals(r.retryable, retryable, `status ${status}`);
    });
  }
});

// ── Threads ──────────────────────────────────────────────────

Deno.test("threads: text post creates a container then publishes it", async () => {
  const { admin } = await makeAdmin("threads", { content: "Hi threads" });
  await withFetch([{ body: { id: "cont-1" } }, { body: { id: "thr-9" } }], async (calls) => {
    const r = await publishPost(admin, "post-1");
    assertEquals(r.ok, true);
    assertEquals(r.externalId, "thr-9");
    assertEquals(r.permalink, "https://www.threads.net/t/thr-9");
    assertEquals(calls.length, 2);
    assertEquals(calls[0].url, "https://graph.threads.net/v1.0/ext-1/threads");
    assertEquals(calls[0].method, "POST");
    assertEquals(calls[0].body, { text: "Hi threads", access_token: TOKEN, media_type: "TEXT" });
    assertEquals(calls[1].url, "https://graph.threads.net/v1.0/ext-1/threads_publish");
    assertEquals(calls[1].method, "POST");
    assertEquals(calls[1].body, { creation_id: "cont-1", access_token: TOKEN });
  });
});

Deno.test("threads: image post sends IMAGE container with image_url", async () => {
  const { admin } = await makeAdmin("threads", { media_urls: ["https://cdn/i.jpg"] });
  await withFetch([{ body: { id: "c" } }, { body: { id: "t" } }], async (calls) => {
    await publishPost(admin, "post-1");
    const b = calls[0].body as Row;
    assertEquals(b.media_type, "IMAGE");
    assertEquals(b.image_url, "https://cdn/i.jpg");
  });
});

Deno.test("threads: 401 or Meta code 190 needs reconnect", async () => {
  for (const reply of [{ status: 401, body: {} }, { status: 400, body: { error: { code: 190, message: "expired" } } }]) {
    const { admin, updates } = await makeAdmin("threads", {});
    await withFetch([reply], async () => {
      const r = await publishPost(admin, "post-1");
      assertEquals(r.ok, false);
      assertEquals(r.reconnectRequired, true);
      assertEquals(r.retryable, false);
      assert(updates.some((u) => u.connection_status === "expired"));
    });
  }
});

Deno.test("threads: 429/5xx retryable, 400 permanent (container step)", async () => {
  for (const [status, retryable] of [[429, true], [500, true], [503, true], [400, false]] as const) {
    const { admin } = await makeAdmin("threads", {});
    await withFetch([{ status, body: { error: { message: "m" } } }], async (calls) => {
      const r = await publishPost(admin, "post-1");
      assertEquals(r.ok, false, `status ${status}`);
      assertEquals(r.retryable, retryable, `status ${status}`);
      assertEquals(calls.length, 1);
    });
  }
});

Deno.test("threads: a failure on the publish step is mapped the same way", async () => {
  {
    const { admin } = await makeAdmin("threads", {});
    await withFetch([{ body: { id: "c" } }, { status: 500, body: {} }], async (calls) => {
      const r = await publishPost(admin, "post-1");
      assertEquals(r.ok, false);
      assertEquals(r.retryable, true);
      assertEquals(calls.length, 2);
    });
  }
  {
    const { admin } = await makeAdmin("threads", {});
    await withFetch([{ body: { id: "c" } }, { status: 400, body: {} }], async () => {
      const r = await publishPost(admin, "post-1");
      assertEquals(r.ok, false);
      assertEquals(r.retryable, false);
    });
  }
});

Deno.test("network failure is retryable", async () => {
  const { admin } = await makeAdmin("twitter", {});
  const original = globalThis.fetch;
  globalThis.fetch = () => Promise.reject(new TypeError("connection reset"));
  try {
    const r = await publishPost(admin, "post-1");
    assertEquals(r.ok, false);
    assertEquals(r.retryable, true);
  } finally {
    globalThis.fetch = original;
  }
});
