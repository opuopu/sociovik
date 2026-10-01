import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

// ── AES-256-GCM Decryption ───────────────────────────────────
const ENCRYPTION_KEY_HEX = Deno.env.get("TOKEN_ENCRYPTION_KEY") ?? "";

async function getEncryptionKey(): Promise<CryptoKey> {
  if (!ENCRYPTION_KEY_HEX) throw new Error("TOKEN_ENCRYPTION_KEY not configured");
  const keyBytes = new Uint8Array(ENCRYPTION_KEY_HEX.match(/.{1,2}/g)!.map((b) => parseInt(b, 16)));
  return crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

function base64Decode(str: string): Uint8Array {
  return Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
}

async function decryptToken(ciphertext: string, iv: string): Promise<string> {
  if (!ciphertext || !iv) return "";
  const key = await getEncryptionKey();
  const ivBytes = base64Decode(iv);
  const ciphertextBytes = base64Decode(ciphertext);
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: ivBytes }, key, ciphertextBytes);
  return new TextDecoder().decode(decrypted);
}

interface PublishPayload {
  postId: string;
  accountId: string;
  content: string;
  mediaUrls?: string[];
  linkUrl?: string;
  platform: string;
  userId: string;
}

// ── Platform publishers ──────────────────────────────────────

async function publishToTwitter(account: any, content: string, mediaUrls: string[]): Promise<{ id: string; permalink: string }> {
  const body: any = { text: content.slice(0, 280) };
  const res = await fetch("https://api.twitter.com/2/tweets", {
    method: "POST",
    headers: { Authorization: `Bearer ${account.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? data.title ?? "Twitter publish failed");
  const tweetId = data.data?.id;
  return { id: tweetId, permalink: `https://twitter.com/i/web/status/${tweetId}` };
}

async function publishToFacebook(account: any, content: string, mediaUrls: string[], linkUrl: string): Promise<{ id: string; permalink: string }> {
  const pageId = account.page_id || account.external_id;
  const token = account.extra_data?.page_access_token || account.access_token;
  const body: any = { message: content, access_token: token };
  if (linkUrl) body.link = linkUrl;

  if (mediaUrls.length > 0) {
    const photoRes = await fetch(`https://graph.facebook.com/v19.0/${pageId}/photos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: mediaUrls[0], message: content, access_token: token }),
    });
    const photoData = await photoRes.json();
    if (!photoRes.ok) throw new Error(photoData.error?.message ?? "Facebook photo post failed");
    return { id: photoData.post_id ?? photoData.id, permalink: `https://www.facebook.com/${photoData.post_id ?? photoData.id}` };
  }

  const res = await fetch(`https://graph.facebook.com/v19.0/${pageId}/feed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message ?? "Facebook publish failed");
  return { id: data.id, permalink: `https://www.facebook.com/${data.id}` };
}

async function publishToInstagram(account: any, content: string, mediaUrls: string[]): Promise<{ id: string; permalink: string }> {
  const igId = account.external_id;
  const token = account.extra_data?.page_access_token || account.access_token;

  if (mediaUrls.length === 0) throw new Error("Instagram requires at least one image or video URL");

  const containerRes = await fetch(`https://graph.facebook.com/v19.0/${igId}/media`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ image_url: mediaUrls[0], caption: content, access_token: token }),
  });
  const container = await containerRes.json();
  if (!containerRes.ok) throw new Error(container.error?.message ?? "Instagram media container failed");

  const pubRes = await fetch(`https://graph.facebook.com/v19.0/${igId}/media_publish`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ creation_id: container.id, access_token: token }),
  });
  const pub = await pubRes.json();
  if (!pubRes.ok) throw new Error(pub.error?.message ?? "Instagram publish failed");
  return { id: pub.id, permalink: `https://www.instagram.com/p/${pub.id}` };
}

async function publishToLinkedIn(account: any, content: string, mediaUrls: string[]): Promise<{ id: string; permalink: string }> {
  const authorUrn = `urn:li:person:${account.external_id}`;
  const body: any = {
    author: authorUrn,
    lifecycleState: "PUBLISHED",
    specificContent: {
      "com.linkedin.ugc.ShareContent": {
        shareCommentary: { text: content },
        shareMediaCategory: mediaUrls.length > 0 ? "IMAGE" : "NONE",
        ...(mediaUrls.length > 0 ? { media: [{ status: "READY", originalUrl: mediaUrls[0] }] } : {}),
      },
    },
    visibility: { "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC" },
  };
  const res = await fetch("https://api.linkedin.com/v2/ugcPosts", {
    method: "POST",
    headers: { Authorization: `Bearer ${account.access_token}`, "Content-Type": "application/json", "X-Restli-Protocol-Version": "2.0.0" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message ?? "LinkedIn publish failed");
  const postId = data.id ?? "";
  return { id: postId, permalink: `https://www.linkedin.com/feed/update/${postId}` };
}

async function publishToYouTube(account: any, content: string, mediaUrls: string[]): Promise<{ id: string; permalink: string }> {
  if (mediaUrls.length === 0) throw new Error("YouTube requires a video URL");
  const body = {
    snippet: { title: content.slice(0, 100), description: content, tags: [] },
    status: { privacyStatus: "public" },
  };
  const res = await fetch("https://www.googleapis.com/youtube/v3/videos?part=snippet,status", {
    method: "POST",
    headers: { Authorization: `Bearer ${account.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message ?? "YouTube publish failed");
  const vid = data.id ?? "";
  return { id: vid, permalink: `https://www.youtube.com/watch?v=${vid}` };
}

async function publishToThreads(account: any, content: string, mediaUrls: string[]): Promise<{ id: string; permalink: string }> {
  const token = account.access_token;
  const userId = account.external_id;
  const containerBody: any = { text: content, access_token: token, media_type: mediaUrls.length > 0 ? "IMAGE" : "TEXT" };
  if (mediaUrls.length > 0) containerBody.image_url = mediaUrls[0];

  const cRes = await fetch(`https://graph.threads.net/v1.0/${userId}/threads`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(containerBody),
  });
  const cData = await cRes.json();
  if (!cRes.ok) throw new Error(cData.error?.message ?? "Threads container failed");

  const pRes = await fetch(`https://graph.threads.net/v1.0/${userId}/threads_publish`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ creation_id: cData.id, access_token: token }),
  });
  const pData = await pRes.json();
  if (!pRes.ok) throw new Error(pData.error?.message ?? "Threads publish failed");
  return { id: pData.id, permalink: `https://www.threads.net/t/${pData.id}` };
}

async function publishToPinterest(account: any, content: string, mediaUrls: string[], linkUrl: string): Promise<{ id: string; permalink: string }> {
  if (mediaUrls.length === 0) throw new Error("Pinterest requires an image URL");
  const body = { title: content.slice(0, 100), description: content, link: linkUrl || undefined, media_source: { source_type: "image_url", url: mediaUrls[0] }, board_id: account.extra_data?.default_board_id ?? "" };
  const res = await fetch("https://api.pinterest.com/v5/pins", {
    method: "POST", headers: { Authorization: `Bearer ${account.access_token}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message ?? "Pinterest publish failed");
  return { id: data.id, permalink: `https://www.pinterest.com/pin/${data.id}` };
}

async function publishToTikTok(account: any, content: string, mediaUrls: string[]): Promise<{ id: string; permalink: string }> {
  if (mediaUrls.length === 0) throw new Error("TikTok requires a video URL");
  const initRes = await fetch("https://open.tiktokapis.com/v2/post/publish/video/init/", {
    method: "POST",
    headers: { Authorization: `Bearer ${account.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ post_info: { title: content.slice(0, 150), privacy_level: "PUBLIC_TO_EVERYONE", disable_duet: false, disable_comment: false, disable_stitch: false }, source_info: { source: "PULL_FROM_URL", video_url: mediaUrls[0] } }),
  });
  const initData = await initRes.json();
  if (!initRes.ok) throw new Error(initData.error?.message ?? "TikTok publish failed");
  return { id: initData.data?.publish_id ?? "", permalink: "https://www.tiktok.com" };
}

async function publishToTelegram(account: any, content: string, mediaUrls: string[]): Promise<{ id: string; permalink: string }> {
  const token = account.access_token;
  const chatId = account.extra_data?.channel_id || account.page_id || account.external_id;
  let res, data;

  if (mediaUrls.length > 0) {
    res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, photo: mediaUrls[0], caption: content }),
    });
  } else {
    res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: content, parse_mode: "HTML" }),
    });
  }
  data = await res.json();
  if (!data.ok) throw new Error(data.description ?? "Telegram publish failed");
  return { id: String(data.result.message_id), permalink: "" };
}

async function publishToWhatsApp(account: any, content: string, mediaUrls: string[]): Promise<{ id: string; permalink: string }> {
  const token = account.access_token;
  const phoneNumberId = account.extra_data?.phone_number_id || account.external_id;
  const wabaId = account.extra_data?.waba_id;

  const body: any = mediaUrls.length > 0
    ? { messaging_product: "whatsapp", type: "image", to: wabaId, image: { link: mediaUrls[0], caption: content } }
    : { messaging_product: "whatsapp", type: "text", to: wabaId, text: { body: content } };

  const res = await fetch(`https://graph.facebook.com/v19.0/${phoneNumberId}/messages`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message ?? "WhatsApp publish failed");
  return { id: data.messages?.[0]?.id ?? "", permalink: "" };
}

// ── Route publish to correct platform ───────────────────────
async function publishToPlatform(platform: string, account: any, content: string, mediaUrls: string[], linkUrl: string) {
  switch (platform) {
    case "twitter": return publishToTwitter(account, content, mediaUrls);
    case "facebook": return publishToFacebook(account, content, mediaUrls, linkUrl);
    case "instagram": return publishToInstagram(account, content, mediaUrls);
    case "linkedin": return publishToLinkedIn(account, content, mediaUrls);
    case "youtube": return publishToYouTube(account, content, mediaUrls);
    case "threads": return publishToThreads(account, content, mediaUrls);
    case "pinterest": return publishToPinterest(account, content, mediaUrls, linkUrl);
    case "tiktok": return publishToTikTok(account, content, mediaUrls);
    case "telegram": return publishToTelegram(account, content, mediaUrls);
    case "whatsapp": return publishToWhatsApp(account, content, mediaUrls);
    default: throw new Error(`Unsupported platform: ${platform}`);
  }
}

// ── Main ─────────────────────────────────────────────────────
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

    const { data: { user } } = await createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } } }).auth.getUser();
    if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

    const db = createClient(SUPABASE_URL, SERVICE_KEY);

    // Rate limiting
    const { data: rl } = await db.rpc("check_rate_limit", { p_identifier: `user:${user.id}`, p_function_name: "social-publish", p_max_requests: 15, p_window_seconds: 60 });
    if (rl && !rl.allowed) return new Response(JSON.stringify({ error: "Rate limit exceeded" }), { status: 429, headers: corsHeaders });

    const body: PublishPayload = await req.json();
    const { postId, accountId, content, mediaUrls = [], linkUrl = "", platform, userId } = body;

    if (userId !== user.id) return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers: corsHeaders });

    // Load post and account
    const { data: post } = await db.from("publishing_posts").select("*").eq("id", postId).eq("user_id", user.id).maybeSingle();
    if (!post) return new Response(JSON.stringify({ error: "Post not found" }), { status: 404, headers: corsHeaders });

    const { data: account } = await db.from("social_accounts").select("*").eq("id", accountId).eq("user_id", user.id).maybeSingle();
    if (!account) return new Response(JSON.stringify({ error: "Account not found" }), { status: 404, headers: corsHeaders });

    // ── Decrypt the access token before publishing ──────────
    let decryptedAccessToken = "";
    if (account.access_token_encrypted && account.encryption_iv) {
      decryptedAccessToken = await decryptToken(account.access_token_encrypted, account.encryption_iv);
    } else {
      // Fallback: plaintext token (for accounts connected before encryption was added)
      decryptedAccessToken = account.access_token ?? "";
    }

    if (!decryptedAccessToken) {
      return new Response(JSON.stringify({ error: "Account not connected. Please reconnect." }), { status: 400, headers: corsHeaders });
    }

    // Decrypt extra_data if encrypted
    let decryptedExtraData: any = account.extra_data ?? {};
    if (account.extra_data_encrypted?.ciphertext && account.extra_data_encrypted?.iv) {
      try {
        const decExtra = await decryptToken(account.extra_data_encrypted.ciphertext, account.extra_data_encrypted.iv);
        decryptedExtraData = JSON.parse(decExtra);
      } catch (_) { /* fallback to plaintext extra_data */ }
    }

    // Build a decrypted account object for the publishers
    const decryptedAccount = {
      ...account,
      access_token: decryptedAccessToken,
      extra_data: decryptedExtraData,
    };

    // Mark as publishing
    await db.from("publishing_posts").update({ status: "publishing" }).eq("id", postId);

    const start = Date.now();
    try {
      const result = await publishToPlatform(platform, decryptedAccount, content, mediaUrls, linkUrl);

      await db.from("publishing_posts").update({
        status: "published",
        published_at: new Date().toISOString(),
        external_post_id: result.id,
        external_permalink: result.permalink,
        platform_response: result,
        error_message: "",
      }).eq("id", postId);

      // Update queue entry
      await db.from("publishing_queue").update({ status: "done" }).eq("post_id", postId).eq("status", "processing");

      return new Response(JSON.stringify({ success: true, postId, externalId: result.id, permalink: result.permalink, latency: Date.now() - start }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    } catch (publishError: any) {
      await db.from("publishing_posts").update({
        status: "failed",
        error_message: publishError.message,
        retry_count: (post.retry_count ?? 0) + 1,
        last_retry_at: new Date().toISOString(),
      }).eq("id", postId);

      await db.from("publishing_queue").update({ status: "failed", error_message: publishError.message }).eq("post_id", postId);

      return new Response(JSON.stringify({ success: false, error: publishError.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
