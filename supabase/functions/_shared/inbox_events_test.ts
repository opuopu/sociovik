import { assertEquals, assertNotEquals } from "jsr:@std/assert@1";
import { type InboxAccount, type Json, splitWebhook, toIso, toItem, verifyMetaSignature } from "./inbox_events.ts";

const bytes = (s: string) => new TextEncoder().encode(s);
const FB: InboxAccount = { platform: "facebook", external_id: "200", username: "My Page" };
const IG: InboxAccount = { platform: "instagram", external_id: "178", username: "@MyShop" };
const T = 1_790_000_000;
const AT = new Date(T * 1000).toISOString();

const page = (...entry: Json[]) => ({ object: "page", entry });
const insta = (...entry: Json[]) => ({ object: "instagram", entry });
const messaging = (account: InboxAccount, m: Json) => toItem({ field: "messaging", time: T * 1000, value: m }, account);
const feed = (value: Json, time = T) => toItem({ field: "feed", time, value: { item: "comment", verb: "add", post_id: "200_9", created_time: T, ...value } }, FB);
const comment = (value: Json) => toItem({ field: "comments", time: T, value }, IG);

Deno.test("signature: only the exact body with the right secret passes", async () => {
  const body = '{"object":"page"}';
  const key = await crypto.subtle.importKey("raw", bytes("s3cret"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const hex = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, bytes(body))), (b) => b.toString(16).padStart(2, "0")).join("");
  const check = (b: string, header: string | null, secret = "s3cret") => verifyMetaSignature(bytes(b), header, secret);
  assertEquals(await check(body, `sha256=${hex}`), true);
  assertEquals(await check(`${body} `, `sha256=${hex}`), false);
  assertEquals(await check(body, `sha256=${hex}`, "other"), false);
  for (const header of [null, "", hex, `sha1=${hex}`, `sha256=${hex.slice(2)}`, `sha256=${hex}00`, `sha256=${"0".repeat(64)}`, `sha256=${"zz".repeat(32)}`]) {
    assertEquals(await check(body, header), false, String(header));
  }
  assertEquals(await check(body, `sha256=${hex}`, ""), false);
});

Deno.test("split: only wanted events, the same key for a repeat, another key for another event", async () => {
  const call = page(
    { id: "200", time: 1, messaging: [
      { sender: { id: "5" }, recipient: { id: "200" }, timestamp: 1, message: { mid: "m1", text: "a" } },
      { sender: { id: "5" }, recipient: { id: "200" }, timestamp: 2, read: { watermark: 1 } },
      { sender: { id: "5" }, recipient: { id: "200" }, timestamp: 3, message: { admin_text: "handoff" } },
    ] },
    { id: 200, time: 5, changes: [
      { field: "feed", value: { item: "comment", comment_id: "9_1", verb: "add" } },
      { field: "feed", value: { item: "reaction", verb: "add", comment_id: "9_1" } },
      { field: "feed", value: { item: "status", verb: "add" } },
      { field: "mention", value: { post_id: "7_7", verb: "add" } },
      { field: "name", value: "New name" },
    ] },
  );
  const events = await splitWebhook(call);
  assertEquals(events.map((e) => [e.platform, e.external_id, e.payload.field]), [
    ["facebook", "200", "messaging"], ["facebook", "200", "feed"], ["facebook", "200", "mention"],
  ]);
  assertEquals((await splitWebhook(call)).map((e) => e.key), events.map((e) => e.key));
  assertEquals(new Set(events.map((e) => e.key)).size, 3);

  const hide = (time: number) => page({ id: "200", time, changes: [{ field: "feed", value: { item: "comment", comment_id: "9_1", verb: "hide" } }] });
  assertNotEquals((await splitWebhook(hide(1)))[0].key, (await splitWebhook(hide(2)))[0].key);
  assertEquals((await splitWebhook(insta({ id: "178", time: 1, changes: [
    { field: "comments", value: { id: "c1" } }, { field: "comments", value: { comment_id: "c2" } },
    { field: "mentions", value: { media_id: "p" } }, { field: "live_comments", value: { id: "c3" } }, { field: "feed", value: { item: "comment", comment_id: "x" } },
  ] }))).map((e) => e.payload.field), ["comments", "comments", "mentions"]);
  for (const odd of [null, [], "x", {}, { object: "user", entry: [{ id: "1" }] }, { object: "page" }, page({}), page({ id: "1", messaging: [null, 3], changes: "x" })]) {
    assertEquals(await splitWebhook(odd), []);
  }
});

Deno.test("times: seconds, milliseconds and ISO texts", () => {
  assertEquals([T, T * 1000, String(T), "2026-09-21T14:13:20+0000"].map(toIso), [AT, AT, AT, "2026-09-21T14:13:20.000Z"]);
  assertEquals([undefined, null, "", "x", 0, -5, NaN].map(toIso), Array(7).fill(undefined));
});

Deno.test("messages: from a customer, our own copy, deleted, edited, button, story and unsupported ones", () => {
  const inbound = messaging(FB, { sender: { id: "5" }, recipient: { id: "200" }, timestamp: T * 1000, message: { mid: "m1", text: "Hi", reply_to: { mid: "m0" } } })!;
  assertEquals([inbound.op, inbound.thread_id, inbound.external_id, inbound.direction, inbound.author_id, inbound.text, inbound.parent_id, inbound.created_at],
    ["save", "5", "m1", "inbound", "5", "Hi", "m0", AT]);

  const ref = "00000000-0000-4000-8000-0000000000a1";
  const echo = (metadata: string) => messaging(FB, { sender: { id: "200" }, recipient: { id: "5" }, timestamp: T * 1000, message: { mid: "m2", is_echo: true, text: "Hello", metadata } })!;
  assertEquals([echo(ref).thread_id, echo(ref).direction, echo(ref).reply_ref, echo(ref).author_id], ["5", "outbound", ref, undefined]);
  assertEquals(echo("from another app").reply_ref, undefined);

  const ig = (message: Json, sender = "5", recipient = "178") => messaging(IG, { sender: { id: sender }, recipient: { id: recipient }, timestamp: T * 1000, message: { mid: "m3", ...message } });
  assertEquals([ig({ is_deleted: true })?.op, ig({ is_echo: true, text: "x" }, "178", "5")?.thread_id], ["delete", "5"]);
  assertEquals(ig({ is_self: true, text: "test" }, "178", "178"), null);
  assertEquals(ig({ is_unsupported: true })?.text, "This message cannot be shown here");
  assertEquals(ig({ attachments: [{ type: "ephemeral" }] })?.text, "This message cannot be shown here");
  const story = ig({ text: "", reply_to: { story: { url: "https://cdn.test/s", id: "1" } }, attachments: [{ type: "image", payload: { url: "https://cdn.test/i" } }] })!;
  assertEquals([story.text, story.parent_id, story.attachments], ["", undefined, [{ type: "image", url: "https://cdn.test/i" }, { type: "story", url: "https://cdn.test/s" }]]);

  const edit = messaging(IG, { sender: { id: "5" }, recipient: { id: "178" }, timestamp: T * 1000, message_edit: { mid: "m3", text: "New", num_edit: 1 } })!;
  const button = messaging(IG, { sender: { id: "5" }, recipient: { id: "178" }, timestamp: T * 1000, postback: { mid: "m4", title: "Price?", payload: "P" } })!;
  assertEquals([edit.op, edit.external_id, edit.text, button.op, button.external_id, button.text], ["edit", "m3", "New", "save", "m4", "Price?"]);
});

Deno.test("facebook comments: thread, own comments, verbs", () => {
  const first = feed({ comment_id: "9_1", parent_id: "200_9", from: { id: "5", name: "Ann" }, message: "Nice" })!;
  assertEquals([first.kind, first.thread_id, first.parent_id, first.direction, first.author_name, first.post_id], ["comment", "9_1", undefined, "inbound", "Ann", "200_9"]);
  // For a photo the parent can be written in another way than post_id.
  assertEquals(feed({ comment_id: "9_1", parent_id: "200_88" })?.thread_id, "9_1");
  const answer = feed({ comment_id: "9_2", parent_id: "9_1", from: { id: "200", name: "My Page" } })!;
  assertEquals([answer.thread_id, answer.parent_id, answer.direction, answer.author_id], ["9_1", "9_1", "outbound", undefined]);
  assertEquals(["add", "edited", "hide", "unhide", "remove", "mute"].map((verb) => feed({ comment_id: "9_1", verb })?.op), ["save", "edit", "hide", "hide", "delete", undefined]);
  assertEquals(["hide", "unhide"].map((verb) => feed({ comment_id: "9_1", verb, is_hidden: true })?.is_hidden), [true, false]);
  assertEquals(feed({ comment_id: "9_1", verb: "edited" }, T + 60)?.changed_at, new Date((T + 60) * 1000).toISOString());
  assertEquals(feed({ comment_id: "9_1", photo: "https://cdn.test/p" })?.attachments, [{ type: "image", url: "https://cdn.test/p" }]);
});

Deno.test("mentions: facebook has the text, instagram only ids, own ones are left out", () => {
  const fb = (value: Json) => toItem({ field: "mention", time: T, value: { verb: "add", ...value } }, FB);
  const post = fb({ post_id: "7_7", item: "post", message: "With @My Page", from: { id: "5", name: "Ann" } })!;
  assertEquals([post.kind, post.external_id, post.thread_id, post.text], ["mention", "7_7", "7_7", "With @My Page"]);
  assertEquals(fb({ post_id: "7_7", comment_id: "7_8" })?.external_id, "7_8");
  assertEquals(fb({ post_id: "7_7", from: { id: "200" } }), null);
  const ig = toItem({ field: "mentions", time: T, value: { media_id: "p1", comment_id: "c1" } }, IG)!;
  assertEquals([ig.kind, ig.external_id, ig.post_id, ig.text], ["mention", "c1", "p1", undefined]);
  assertEquals(toItem({ field: "mentions", time: T, value: { media_id: "p1" } }, IG)?.external_id, "p1");
});

Deno.test("instagram comments: both forms of the id, answers, and our own account in every form", () => {
  const a = comment({ id: "c1", text: "Hi", from: { id: "5", username: "ann" }, media: { id: "p1" } })!;
  assertEquals([a.external_id, a.thread_id, a.author_handle, a.direction, a.created_at, a.post_id], ["c1", "c1", "ann", "inbound", AT, "p1"]);
  const b = comment({ comment_id: "c2", parent_id: "c1", text: "Yes" })!;
  assertEquals([b.external_id, b.thread_id, b.parent_id], ["c2", "c1", "c1"]);
  for (const from of [{ id: "178" }, { id: "99", username: "myshop" }, { id: "99", self_ig_scoped_id: "99" }]) {
    assertEquals(comment({ id: "c3", from })?.direction, "outbound");
  }
});
