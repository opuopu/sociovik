import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const APP_URL = Deno.env.get("APP_URL") ?? "https://sociovik.com";
const FUNCTION_BASE = `${SUPABASE_URL}/functions/v1/social-oauth`;

// ── AES-256-GCM Encryption helpers ────────────────────────────
const ENCRYPTION_KEY_HEX = Deno.env.get("TOKEN_ENCRYPTION_KEY") ?? "";

async function getEncryptionKey(): Promise<CryptoKey> {
  if (!ENCRYPTION_KEY_HEX) throw new Error("TOKEN_ENCRYPTION_KEY not configured");
  const keyBytes = new Uint8Array(ENCRYPTION_KEY_HEX.match(/.{1,2}/g)!.map((b) => parseInt(b, 16)));
  return crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

function base64Encode(buf: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(buf)));
}

function base64Decode(str: string): Uint8Array {
  return Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
}

async function encryptToken(plaintext: string): Promise<{ ciphertext: string; iv: string }> {
  if (!plaintext) return { ciphertext: "", iv: "" };
  const key = await getEncryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  return { ciphertext: base64Encode(ciphertext), iv: base64Encode(iv.buffer) };
}

export async function decryptToken(ciphertext: string, iv: string): Promise<string> {
  if (!ciphertext || !iv) return "";
  const key = await getEncryptionKey();
  const ivBytes = base64Decode(iv);
  const ciphertextBytes = base64Decode(ciphertext);
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: ivBytes }, key, ciphertextBytes);
  return new TextDecoder().decode(decrypted);
}

// ── PKCE helpers ──────────────────────────────────────────────
function generateCodeVerifier(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function generateCodeChallenge(verifier: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

// ── Platform OAuth config ────────────────────────────────────
function getPlatformConfig(platform: string) {
  switch (platform) {
    case "facebook":
    case "instagram":
      return {
        authUrl: "https://www.facebook.com/v19.0/dialog/oauth",
        tokenUrl: "https://graph.facebook.com/v19.0/oauth/access_token",
        clientId: Deno.env.get("FACEBOOK_APP_ID") ?? "",
        clientSecret: Deno.env.get("FACEBOOK_APP_SECRET") ?? "",
        scope: platform === "instagram"
          ? "instagram_basic,instagram_content_publish,pages_read_engagement,pages_manage_posts"
          : "pages_show_list,pages_manage_posts,pages_read_engagement,publish_video",
      };
    case "linkedin":
      return {
        authUrl: "https://www.linkedin.com/oauth/v2/authorization",
        tokenUrl: "https://www.linkedin.com/oauth/v2/accessToken",
        clientId: Deno.env.get("LINKEDIN_CLIENT_ID") ?? "",
        clientSecret: Deno.env.get("LINKEDIN_CLIENT_SECRET") ?? "",
        scope: "openid,profile,email,w_member_social",
      };
    case "twitter":
      return {
        authUrl: "https://twitter.com/i/oauth2/authorize",
        tokenUrl: "https://api.twitter.com/2/oauth2/token",
        clientId: Deno.env.get("TWITTER_CLIENT_ID") ?? "",
        clientSecret: Deno.env.get("TWITTER_CLIENT_SECRET") ?? "",
        scope: "tweet.read tweet.write users.read offline.access",
      };
    case "youtube":
      return {
        authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
        tokenUrl: "https://oauth2.googleapis.com/token",
        clientId: Deno.env.get("GOOGLE_CLIENT_ID") ?? "",
        clientSecret: Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "",
        scope: "https://www.googleapis.com/auth/youtube https://www.googleapis.com/auth/youtube.upload",
      };
    case "threads":
      return {
        authUrl: "https://threads.net/oauth/authorize",
        tokenUrl: "https://graph.threads.net/oauth/access_token",
        clientId: Deno.env.get("THREADS_APP_ID") ?? "",
        clientSecret: Deno.env.get("THREADS_APP_SECRET") ?? "",
        scope: "threads_basic,threads_content_publish",
      };
    case "pinterest":
      return {
        authUrl: "https://www.pinterest.com/oauth/",
        tokenUrl: "https://api.pinterest.com/v5/oauth/token",
        clientId: Deno.env.get("PINTEREST_APP_ID") ?? "",
        clientSecret: Deno.env.get("PINTEREST_APP_SECRET") ?? "",
        scope: "boards:read,boards:write,pins:read,pins:write",
      };
    case "tiktok":
      return {
        authUrl: "https://www.tiktok.com/v2/auth/authorize/",
        tokenUrl: "https://open.tiktokapis.com/v2/oauth/token/",
        clientId: Deno.env.get("TIKTOK_CLIENT_KEY") ?? "",
        clientSecret: Deno.env.get("TIKTOK_CLIENT_SECRET") ?? "",
        scope: "user.info.basic,video.publish",
      };
    case "telegram":
      return null;
    case "whatsapp":
      return {
        authUrl: "https://www.facebook.com/v19.0/dialog/oauth",
        tokenUrl: "https://graph.facebook.com/v19.0/oauth/access_token",
        clientId: Deno.env.get("FACEBOOK_APP_ID") ?? "",
        clientSecret: Deno.env.get("FACEBOOK_APP_SECRET") ?? "",
        scope: "whatsapp_business_management,whatsapp_business_messaging",
      };
    default:
      return null;
  }
}

// ── Fetch platform profile after OAuth ──────────────────────
async function fetchPlatformProfile(platform: string, accessToken: string, extra?: any) {
  try {
    if (platform === "facebook") {
      const res = await fetch(`https://graph.facebook.com/v19.0/me?fields=id,name,picture,link&access_token=${accessToken}`);
      const d = await res.json();
      return { external_id: d.id, username: d.name, display_name: d.name, avatar_url: d.picture?.data?.url ?? "", profile_url: d.link ?? "" };
    }
    if (platform === "instagram") {
      const pagesRes = await fetch(`https://graph.facebook.com/v19.0/me/accounts?access_token=${accessToken}`);
      const pages = await pagesRes.json();
      const page = pages.data?.[0];
      if (!page) return { external_id: "", username: "Instagram", display_name: "Instagram Business" };
      const igRes = await fetch(`https://graph.facebook.com/v19.0/${page.id}?fields=instagram_business_account&access_token=${page.access_token}`);
      const igData = await igRes.json();
      const igId = igData.instagram_business_account?.id;
      if (!igId) return { external_id: "", username: "Instagram", display_name: "Instagram Business", page_id: page.id };
      const profileRes = await fetch(`https://graph.facebook.com/v19.0/${igId}?fields=id,username,name,profile_picture_url&access_token=${page.access_token}`);
      const profile = await profileRes.json();
      return { external_id: igId, username: profile.username, display_name: profile.name, avatar_url: profile.profile_picture_url ?? "", page_id: page.id, extra_data: { page_access_token: page.access_token } };
    }
    if (platform === "linkedin") {
      const res = await fetch("https://api.linkedin.com/v2/userinfo", { headers: { Authorization: `Bearer ${accessToken}` } });
      const d = await res.json();
      return { external_id: d.sub, username: d.name, display_name: d.name, avatar_url: d.picture ?? "" };
    }
    if (platform === "twitter") {
      const res = await fetch("https://api.twitter.com/2/users/me?user.fields=profile_image_url,username,name,public_metrics", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const d = await res.json();
      const u = d.data ?? {};
      return { external_id: u.id, username: u.username, display_name: u.name, avatar_url: u.profile_image_url ?? "", followers_count: u.public_metrics?.followers_count ?? 0 };
    }
    if (platform === "youtube") {
      const res = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const d = await res.json();
      const ch = d.items?.[0];
      return { external_id: ch?.id, username: ch?.snippet?.customUrl ?? ch?.snippet?.title, display_name: ch?.snippet?.title, avatar_url: ch?.snippet?.thumbnails?.default?.url ?? "", followers_count: parseInt(ch?.statistics?.subscriberCount ?? "0") };
    }
    if (platform === "threads") {
      const res = await fetch(`https://graph.threads.net/v1.0/me?fields=id,username,name,threads_profile_picture_url&access_token=${accessToken}`);
      const d = await res.json();
      return { external_id: d.id, username: d.username, display_name: d.name, avatar_url: d.threads_profile_picture_url ?? "" };
    }
    if (platform === "pinterest") {
      const res = await fetch("https://api.pinterest.com/v5/user_account", { headers: { Authorization: `Bearer ${accessToken}` } });
      const d = await res.json();
      return { external_id: d.username, username: d.username, display_name: `${d.first_name} ${d.last_name}`, avatar_url: d.profile_image ?? "" };
    }
    if (platform === "tiktok") {
      const res = await fetch("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url,follower_count", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const d = await res.json();
      const u = d.data?.user ?? {};
      return { external_id: u.open_id, username: u.display_name, display_name: u.display_name, avatar_url: u.avatar_url ?? "", followers_count: u.follower_count ?? 0 };
    }
    if (platform === "whatsapp") {
      return { external_id: extra?.phone_number_id ?? "", username: "WhatsApp Business", display_name: "WhatsApp Business" };
    }
  } catch (_) { /* fallback */ }
  return { external_id: "", username: platform, display_name: platform };
}

// ── Exchange code for tokens ─────────────────────────────────
async function exchangeCode(platform: string, code: string, redirectUri: string, codeVerifier?: string) {
  const cfg = getPlatformConfig(platform);
  if (!cfg) throw new Error("Unsupported platform");

  if (platform === "twitter") {
    const params = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      ...(codeVerifier ? { code_verifier: codeVerifier } : {}),
    });
    const res = await fetch(cfg.tokenUrl, {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${cfg.clientId}:${cfg.clientSecret}`)}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    });
    return res.json();
  }

  if (platform === "tiktok") {
    const res = await fetch(cfg.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_key: cfg.clientId, client_secret: cfg.clientSecret, code, grant_type: "authorization_code", redirect_uri: redirectUri }).toString(),
    });
    return res.json();
  }

  const res = await fetch(cfg.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, code, redirect_uri: redirectUri, grant_type: "authorization_code" }).toString(),
  });
  return res.json();
}

// ── Main handler ─────────────────────────────────────────────
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/social-oauth\/?/, "");
  const db = createClient(SUPABASE_URL, SERVICE_KEY);

  try {
    // ── POST /initiate — start OAuth flow ────────────────────
    if (req.method === "POST" && path === "initiate") {
      const authHeader = req.headers.get("Authorization");
      if (!authHeader) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const { data: { user } } = await createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } } }).auth.getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      // Rate limiting
      const { data: rl } = await db.rpc("check_rate_limit", { p_identifier: `user:${user.id}`, p_function_name: "social-oauth", p_max_requests: 10, p_window_seconds: 60 });
      if (rl && !rl.allowed) return new Response(JSON.stringify({ error: "Rate limit exceeded" }), { status: 429, headers: corsHeaders });

      const { platform, brandId } = await req.json();
      const cfg = getPlatformConfig(platform);

      if (platform === "telegram") {
        return new Response(JSON.stringify({ mode: "token", message: "Enter your Telegram Bot Token below." }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      if (!cfg || !cfg.clientId) {
        return new Response(JSON.stringify({ error: `${platform} OAuth not configured. Add credentials in environment variables.` }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      const stateToken = crypto.randomUUID();
      const redirectUri = `${FUNCTION_BASE}/callback`;
      const params = new URLSearchParams({ client_id: cfg.clientId, redirect_uri: redirectUri, response_type: "code", scope: cfg.scope, state: stateToken });

      // ── Twitter PKCE: generate dynamic code_verifier and code_challenge ──
      let codeVerifier: string | null = null;
      if (platform === "twitter") {
        codeVerifier = generateCodeVerifier();
        const codeChallenge = await generateCodeChallenge(codeVerifier);
        params.set("code_challenge", codeChallenge);
        params.set("code_challenge_method", "S256");
      }

      // Store state + PKCE verifier in the database
      await db.from("platform_oauth_state").insert({
        user_id: user.id,
        state_token: stateToken,
        platform,
        brand_id: brandId ?? null,
        expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
        redirect_to: `/dashboard/accounts`,
        metadata: codeVerifier ? { code_verifier: codeVerifier } : null,
      });

      const authUrl = `${cfg.authUrl}?${params.toString()}`;
      return new Response(JSON.stringify({ authUrl, state: stateToken }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ── GET /callback — handle OAuth redirect ────────────────
    if (req.method === "GET" && path === "callback") {
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      const error = url.searchParams.get("error");

      if (error) {
        return Response.redirect(`${APP_URL}/dashboard/accounts?error=${encodeURIComponent(error)}`);
      }

      if (!code || !state) {
        return Response.redirect(`${APP_URL}/dashboard/accounts?error=missing_params`);
      }

      const { data: stateRow } = await db.from("platform_oauth_state").select("*").eq("state_token", state).gt("expires_at", new Date().toISOString()).maybeSingle();
      if (!stateRow) return Response.redirect(`${APP_URL}/dashboard/accounts?error=invalid_state`);

      const { platform, user_id, brand_id, metadata } = stateRow as any;
      await db.from("platform_oauth_state").delete().eq("state_token", state);

      const redirectUri = `${FUNCTION_BASE}/callback`;
      const codeVerifier = metadata?.code_verifier ?? undefined;
      const tokens = await exchangeCode(platform, code, redirectUri, codeVerifier);

      if (!tokens.access_token) {
        return Response.redirect(`${APP_URL}/dashboard/accounts?error=token_exchange_failed`);
      }

      const profile = await fetchPlatformProfile(platform, tokens.access_token);

      // ── Encrypt tokens before storing ──────────────────────
      const encAccess = await encryptToken(tokens.access_token);
      const encRefresh = await encryptToken(tokens.refresh_token ?? "");

      // Encrypt sensitive extra_data (e.g., page_access_token for Instagram/Facebook)
      let extraDataEncrypted: any = {};
      if ((profile as any).extra_data) {
        const encExtra = await encryptToken(JSON.stringify((profile as any).extra_data));
        extraDataEncrypted = { ciphertext: encExtra.ciphertext, iv: encExtra.iv };
      }

      const now = new Date().toISOString();
      const expiresAt = tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000).toISOString() : null;

      const { data: existing } = await db.from("social_accounts")
        .select("id")
        .eq("user_id", user_id)
        .eq("platform", platform)
        .eq("external_id", profile.external_id ?? "")
        .maybeSingle();

      const accountData = {
        user_id,
        brand_id: brand_id ?? null,
        platform,
        external_id: profile.external_id ?? "",
        account_username: profile.username ?? platform,
        account_display_name: profile.display_name ?? platform,
        account_avatar_url: (profile as any).avatar_url ?? "",
        access_token: "",
        access_token_encrypted: encAccess.ciphertext,
        refresh_token: "",
        refresh_token_encrypted: encRefresh.ciphertext,
        encryption_iv: encAccess.iv,
        token_type: tokens.token_type ?? "Bearer",
        scope: tokens.scope ?? "",
        token_expires_at: expiresAt,
        connection_status: "connected",
        is_active: true,
        followers_count: (profile as any).followers_count ?? 0,
        profile_url: (profile as any).profile_url ?? "",
        page_id: (profile as any).page_id ?? "",
        extra_data: {},
        extra_data_encrypted: extraDataEncrypted,
        last_synced_at: now,
        updated_at: now,
      };

      if (existing) {
        await db.from("social_accounts").update(accountData).eq("id", existing.id);
      } else {
        await db.from("social_accounts").insert(accountData);
      }

      return Response.redirect(`${APP_URL}/dashboard/accounts?connected=${platform}`);
    }

    // ── POST /connect-token — Telegram Bot Token / Manual ────
    if (req.method === "POST" && path === "connect-token") {
      const authHeader = req.headers.get("Authorization");
      if (!authHeader) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const { data: { user } } = await createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } } }).auth.getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const { platform, token, username, displayName, brandId } = await req.json();

      let profile: any = { external_id: username, username, display_name: displayName };

      if (platform === "telegram") {
        const res = await fetch(`https://api.telegram.org/bot${token}/getMe`);
        const d = await res.json();
        if (!d.ok) throw new Error("Invalid Telegram bot token");
        profile = { external_id: String(d.result.id), username: d.result.username, display_name: d.result.first_name };
      }

      const { data: existing } = await db.from("social_accounts").select("id").eq("user_id", user.id).eq("platform", platform).eq("external_id", profile.external_id).maybeSingle();

      // ── Encrypt the token ──────────────────────────────────
      const encToken = await encryptToken(token);

      const accountData = {
        user_id: user.id,
        brand_id: brandId ?? null,
        platform,
        external_id: profile.external_id,
        account_username: profile.username,
        account_display_name: profile.display_name,
        access_token: "",
        access_token_encrypted: encToken.ciphertext,
        refresh_token: "",
        refresh_token_encrypted: "",
        encryption_iv: encToken.iv,
        connection_status: "connected",
        is_active: true,
        last_synced_at: new Date().toISOString(),
      };

      if (existing) {
        await db.from("social_accounts").update(accountData).eq("id", existing.id);
      } else {
        await db.from("social_accounts").insert(accountData);
      }

      return new Response(JSON.stringify({ success: true, username: profile.username }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ── POST /disconnect ─────────────────────────────────────
    if (req.method === "POST" && path === "disconnect") {
      const authHeader = req.headers.get("Authorization");
      if (!authHeader) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const { data: { user } } = await createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } } }).auth.getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const { accountId } = await req.json();
      await db.from("social_accounts").update({
        access_token: "",
        access_token_encrypted: "",
        refresh_token: "",
        refresh_token_encrypted: "",
        encryption_iv: "",
        connection_status: "error",
        is_active: false,
      }).eq("id", accountId).eq("user_id", user.id);

      return new Response(JSON.stringify({ success: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    return new Response(JSON.stringify({ error: "Not found" }), { status: 404, headers: corsHeaders });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
