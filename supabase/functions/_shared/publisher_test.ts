import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  backoffDelayMs,
  classifyHttpError,
  constantTimeEqual,
  contentRange,
  decideAfterAttempt,
  normalizePostStatus,
  parseUploadedBytes,
  redact,
  YT_CHUNK_BYTES,
} from "./publisher.ts";

const MIN = 60_000;

Deno.test("backoff is 1, 5, 15 minutes and caps at 15", () => {
  assertEquals(backoffDelayMs(1), 1 * MIN);
  assertEquals(backoffDelayMs(2), 5 * MIN);
  assertEquals(backoffDelayMs(3), 15 * MIN);
  assertEquals(backoffDelayMs(9), 15 * MIN);
  assertEquals(backoffDelayMs(0), 1 * MIN);
});

Deno.test("success is published / done", () => {
  assertEquals(decideAfterAttempt({ ok: true, attempts: 1 }), {
    postStatus: "published",
    queueStatus: "done",
    retryAt: null,
  });
});

Deno.test("retryable failure backs off and goes back to scheduled / pending", () => {
  const now = new Date("2026-12-09T10:00:00Z");
  const first = decideAfterAttempt({ ok: false, retryable: true, attempts: 1, maxAttempts: 3, now });
  assertEquals(first.postStatus, "scheduled");
  assertEquals(first.queueStatus, "pending");
  assertEquals(first.retryAt?.toISOString(), "2026-12-09T10:01:00.000Z");
  const second = decideAfterAttempt({ ok: false, retryable: true, attempts: 2, maxAttempts: 3, now });
  assertEquals(second.retryAt?.toISOString(), "2026-12-09T10:05:00.000Z");
});

Deno.test("third failed attempt is final", () => {
  const r = decideAfterAttempt({ ok: false, retryable: true, attempts: 3, maxAttempts: 3 });
  assertEquals(r, { postStatus: "failed", queueStatus: "failed", retryAt: null });
});

Deno.test("missing max_attempts defaults to 3", () => {
  assertEquals(decideAfterAttempt({ ok: false, retryable: true, attempts: 3, maxAttempts: null }).postStatus, "failed");
});

Deno.test("non-retryable failure is final on the first attempt", () => {
  const r = decideAfterAttempt({ ok: false, retryable: false, attempts: 1, maxAttempts: 3 });
  assertEquals(r.postStatus, "failed");
  assertEquals(r.retryAt, null);
});

Deno.test("legacy queued status maps to scheduled", () => {
  assertEquals(normalizePostStatus("queued"), "scheduled");
  assertEquals(normalizePostStatus("published"), "published");
  assertEquals(normalizePostStatus("bogus"), "draft");
});

Deno.test("generic HTTP error classes", () => {
  assertEquals(classifyHttpError("twitter", 0, {}), { retryable: true, auth: false });
  assertEquals(classifyHttpError("twitter", 429, {}), { retryable: true, auth: false });
  assertEquals(classifyHttpError("linkedin", 503, {}), { retryable: true, auth: false });
  assertEquals(classifyHttpError("linkedin", 401, {}), { retryable: false, auth: true });
  assertEquals(classifyHttpError("pinterest", 400, {}), { retryable: false, auth: false });
});

Deno.test("Meta error codes", () => {
  assertEquals(classifyHttpError("facebook", 400, { error: { code: 190 } }), { retryable: false, auth: true });
  assertEquals(classifyHttpError("instagram", 400, { error: { code: 4 } }), { retryable: true, auth: false });
  assertEquals(classifyHttpError("threads", 400, { error: { code: 100 } }), { retryable: false, auth: false });
});

Deno.test("Telegram error codes", () => {
  assertEquals(classifyHttpError("telegram", 429, { error_code: 429 }), { retryable: true, auth: false });
  assertEquals(classifyHttpError("telegram", 401, { error_code: 401 }), { retryable: false, auth: true });
  assertEquals(classifyHttpError("telegram", 400, { error_code: 400 }), { retryable: false, auth: false });
});

Deno.test("YouTube 403: rate limit retries, quota does not", () => {
  const rate = { error: { errors: [{ reason: "rateLimitExceeded" }] } };
  const quota = { error: { errors: [{ reason: "quotaExceeded" }] } };
  assertEquals(classifyHttpError("youtube", 403, rate).retryable, true);
  assertEquals(classifyHttpError("youtube", 403, quota).retryable, false);
});

Deno.test("redact strips bot tokens and bearer tokens", () => {
  const msg = redact("error sending request for url (https://api.telegram.org/bot123:ABC/sendMessage) Bearer abc.def");
  assert(!msg.includes("123:ABC"));
  assert(!msg.includes("abc.def"));
  assert(redact("x?access_token=secret&y=1").includes("access_token=***"));
});

Deno.test("resumable upload helpers", () => {
  assertEquals(YT_CHUNK_BYTES % (256 * 1024), 0);
  assertEquals(parseUploadedBytes("bytes=0-1023"), 1024);
  assertEquals(parseUploadedBytes(null), 0);
  assertEquals(contentRange(0, 10, null), "bytes 0-9/*");
  assertEquals(contentRange(10, 5, 15), "bytes 10-14/15");
  assertEquals(contentRange(15, 0, 15), "bytes */15");
});

Deno.test("constantTimeEqual", async () => {
  assert(await constantTimeEqual("s3cret", "s3cret"));
  assert(!(await constantTimeEqual("s3cret", "s3creT")));
  assert(!(await constantTimeEqual("s3cret", "s3cret-longer")));
  assert(!(await constantTimeEqual("", "x")));
});
