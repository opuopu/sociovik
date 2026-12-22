// Steps after a post is published (ADR-011): the next occurrence of a recurring post, the first comment and the
// YouTube thumbnail. Called by the scheduler and by social-publish after the post is recorded as published.
// Never throws and never changes the post status: every outcome goes to publishing_posts.publish_extras.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { LINKEDIN_API, linkedInHeaders, redact } from "./publisher.ts";
import { firstCommentPlan, nextOccurrence, parseRecurrence, videoThumbnailFor } from "./post_options.ts";
import { getValidAccessToken, META_GRAPH_URL } from "./tokens.ts";
import { withCustomFields } from "./custom_fields.ts";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

const CALL_MS = 15_000;
const THUMB_MAX_BYTES = 2 * 1024 * 1024;

export interface AfterPublishOptions {
  /** Time (ms) after which no new network request is started. */
  deadline?: number;
  now?: Date;
}

async function saveExtra(admin: SupabaseClient, postId: string, key: string, value: unknown): Promise<void> {
  const { data } = await admin.from("publishing_posts").select("publish_extras").eq("id", postId).maybeSingle();
  const extras = data?.publish_extras && typeof data.publish_extras === "object" ? data.publish_extras : {};
  const { error } = await admin.from("publishing_posts").update({ publish_extras: { ...extras, [key]: value } }).eq("id", postId);
  if (error) console.error("[after-publish] could not save", key, "for post", postId, error.message);
}

async function errorText(res: Response): Promise<string> {
  try {
    const body = await res.json();
    const msg = body?.error?.message ?? body?.message ?? "";
    return redact(`HTTP ${res.status}${msg ? `: ${String(msg).slice(0, 300)}` : ""}`);
  } catch {
    return `HTTP ${res.status}`;
  }
}

async function send(url: string, init: RequestInit): Promise<Response> {
  return await fetch(url, { ...init, signal: AbortSignal.timeout(CALL_MS) });
}

function jsonPost(body: unknown, headers: Record<string, string> = {}): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) };
}

/** Posts the comment once. Returns the comment id. */
async function postComment(post: Row, account: Row, token: string, text: string): Promise<string> {
  const target = String(post.external_post_id ?? "");
  if (!target) throw new Error("The post id is missing");
  let res: Response;
  switch (post.platform) {
    case "facebook":
    case "instagram":
      res = await send(`${META_GRAPH_URL}/${encodeURIComponent(target)}/comments`, jsonPost({ message: text, access_token: token }));
      break;
    case "youtube":
      res = await send(
        "https://www.googleapis.com/youtube/v3/commentThreads?part=snippet",
        jsonPost({ snippet: { videoId: target, topLevelComment: { snippet: { textOriginal: text } } } }, {
          Authorization: `Bearer ${token}`,
        }),
      );
      break;
    case "linkedin":
      res = await send(
        `${LINKEDIN_API}/socialActions/${encodeURIComponent(target)}/comments`,
        jsonPost({ actor: `urn:li:person:${account.external_id}`, object: target, message: { text } }, linkedInHeaders(token)),
      );
      break;
    default:
      throw new Error("This network does not take a first comment");
  }
  if (!res.ok) throw new Error(await errorText(res));
  const data = await res.json().catch(() => ({}));
  return String(data?.id ?? res.headers.get("x-restli-id") ?? "");
}

async function setYouTubeThumbnail(videoId: string, token: string, url: string): Promise<void> {
  const src = await send(url, {});
  if (!src.ok) {
    await src.body?.cancel();
    throw new Error(`Could not download the thumbnail (HTTP ${src.status})`);
  }
  const type = (src.headers.get("content-type") ?? "").split(";")[0].trim();
  if (!["image/jpeg", "image/png"].includes(type)) {
    await src.body?.cancel();
    throw new Error("The thumbnail must be a JPEG or PNG image");
  }
  const bytes = new Uint8Array(await src.arrayBuffer());
  if (bytes.length > THUMB_MAX_BYTES) throw new Error("YouTube takes thumbnails up to 2 MB");
  const res = await send(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": type },
    body: bytes,
  });
  if (!res.ok) throw new Error(await errorText(res));
  await res.body?.cancel();
}

/** Makes the next occurrence of a recurring post. Safe to call again: the database keeps one next occurrence. */
async function scheduleNext(admin: SupabaseClient, post: Row, now: Date): Promise<void> {
  const rule = parseRecurrence(post.recurrence);
  if (!rule) return;
  let timezone: string | null = null;
  if (!rule.timezone && post.workspace_id) {
    const { data } = await admin.from("workspaces").select("timezone").eq("id", post.workspace_id).maybeSingle();
    timezone = data?.timezone ?? null;
  }
  const anchor = new Date(post.recurrence_anchor_at ?? post.scheduled_at ?? post.published_at ?? now.toISOString());
  const next = nextOccurrence({ rule, anchor, index: Number(post.recurrence_index ?? 0), now, timezone });
  if (!next) {
    await saveExtra(admin, post.id, "recurrence", { status: "ended" });
    return;
  }
  const { data, error } = await admin.rpc("create_next_occurrence", {
    p_post_id: post.id,
    p_index: next.index,
    p_scheduled_at: next.at.toISOString(),
  });
  if (error) {
    console.error("[after-publish] next occurrence failed for post", post.id, error.message);
    await saveExtra(admin, post.id, "recurrence", { status: "failed", error: "The next post could not be scheduled" });
    return;
  }
  await saveExtra(admin, post.id, "recurrence", data
    ? { status: "scheduled", next_post_id: data, next_at: next.at.toISOString() }
    : { status: "ended", reason: "The account can no longer be used, or the series is over" });
}

export async function afterPublish(admin: SupabaseClient, postId: string, opts: AfterPublishOptions = {}): Promise<void> {
  const now = opts.now ?? new Date();
  const timeLeft = () => opts.deadline === undefined || Date.now() + CALL_MS < opts.deadline;
  try {
    const { data: post, error } = await admin.from("publishing_posts").select("*").eq("id", postId).maybeSingle();
    if (error || !post || post.status !== "published") return;

    if (post.recurrence) await scheduleNext(admin, post, now);

    let commentText: unknown = post.first_comment;
    if (commentText && post.social_account_id) {
      try {
        commentText = (await withCustomFields(admin, post, post.social_account_id)).first_comment;
      } catch {
        await saveExtra(admin, postId, "first_comment", { status: "failed", error: "Could not read the custom fields" });
        commentText = "";
      }
    }
    const comment = firstCommentPlan(String(post.platform), commentText);
    const thumb = post.platform === "youtube" ? videoThumbnailFor("youtube", post) : "";
    if (!comment && !thumb) return;
    if (comment && "skip" in comment) {
      await saveExtra(admin, postId, "first_comment", { status: "skipped", error: comment.skip });
    }
    const wantComment = comment && "text" in comment ? comment.text : "";
    if (!wantComment && !thumb) return;

    const { data: account } = await admin.from("social_accounts").select("*").eq("id", post.social_account_id).maybeSingle();
    let token = "";
    try {
      if (account) token = (await getValidAccessToken(admin, account, { keepStatus: true })).token;
    } catch {
      token = "";
    }

    if (wantComment) {
      if (!token) {
        await saveExtra(admin, postId, "first_comment", { status: "failed", error: "The account needs to be reconnected" });
      } else if (!timeLeft()) {
        await saveExtra(admin, postId, "first_comment", { status: "failed", error: "Not enough time was left to post it" });
      } else {
        // Saved first, so a stopped run shows that the comment may have been sent.
        await saveExtra(admin, postId, "first_comment", { status: "sending" });
        try {
          const id = await postComment(post, account!, token, wantComment);
          await saveExtra(admin, postId, "first_comment", { status: "posted", id, at: new Date().toISOString() });
        } catch (e) {
          await saveExtra(admin, postId, "first_comment", {
            status: "failed",
            error: redact(e instanceof Error ? e.message : String(e)).slice(0, 500),
          });
        }
      }
    }

    if (thumb) {
      if (!token || !timeLeft()) {
        await saveExtra(admin, postId, "thumbnail", { status: "failed", error: token ? "Not enough time was left" : "The account needs to be reconnected" });
      } else {
        try {
          await setYouTubeThumbnail(String(post.external_post_id ?? ""), token, thumb);
          await saveExtra(admin, postId, "thumbnail", { status: "set" });
        } catch (e) {
          await saveExtra(admin, postId, "thumbnail", {
            status: "failed",
            error: redact(e instanceof Error ? e.message : String(e)).slice(0, 500),
          });
        }
      }
    }
  } catch (e) {
    console.error("[after-publish] post", postId, e instanceof Error ? e.message : String(e));
  }
}
