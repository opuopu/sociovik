import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  AccessError, authorizeConnect, type ConnectRequest, disconnectAccount, findConnectTarget, optionalId, saveConnection,
} from "../_shared/account_access.ts";
import { BlueskyError, checkPdsUrl, createBlueskySession, normalizeHandle } from "../_shared/bluesky.ts";
import { decryptToken, encryptToken } from "../_shared/crypto.ts";
import { MetaError, metaScopes, setUpInbox } from "../_shared/inbox_meta.ts";
import { youtubeScopes } from "../_shared/insight_scopes.ts";
import { checkWhatsAppNumber, isMetaId, subscribeWhatsApp } from "../_shared/inbox_whatsapp.ts";
import {
  boardOnConnect, fetchPinterestProfile, fetchTikTokProfile, listPinterestBoards, pinterestBoards, PINTEREST_SCOPE, TIKTOK_SCOPE,
} from "../_shared/pinterest_tiktok.ts";
import { expiresAtFromSeconds, META_DIALOG_URL, META_GRAPH_URL } from "../_shared/tokens.ts";
import { listTumblrBlogs, pickTumblrBlog, TUMBLR_AUTH_URL, TUMBLR_SCOPE, TUMBLR_TOKEN_URL, tumblrConfigured } from "../_shared/tumblr.ts";
import { requireAccountRoom, requireWorkspaceMfa, WorkspaceSecurityError } from "../_shared/workspace_security.ts";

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
        authUrl: META_DIALOG_URL,
        tokenUrl: `${META_GRAPH_URL}/oauth/access_token`,
        clientId: Deno.env.get("FACEBOOK_APP_ID") ?? "",
        clientSecret: Deno.env.get("FACEBOOK_APP_SECRET") ?? "",
        scope: metaScopes(platform),
      };
    case "linkedin":
      return {
        authUrl: "https://www.linkedin.com/oauth/v2/authorization",
        tokenUrl: "https://www.linkedin.com/oauth/v2/accessToken",
        clientId: Deno.env.get("LINKEDIN_CLIENT_ID") ?? "",
        clientSecret: Deno.env.get("LINKEDIN_CLIENT_SECRET") ?? "",
        scope: "openid profile email w_member_social",
      };
    case "twitter":
      return {
        authUrl: "https://twitter.com/i/oauth2/authorize",
        tokenUrl: "https://api.twitter.com/2/oauth2/token",
        clientId: Deno.env.get("TWITTER_CLIENT_ID") ?? "",
        clientSecret: Deno.env.get("TWITTER_CLIENT_SECRET") ?? "",
        scope: "tweet.read tweet.write users.read media.write offline.access",
      };
    case "youtube":
      return {
        authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
        tokenUrl: "https://oauth2.googleapis.com/token",
        clientId: Deno.env.get("GOOGLE_CLIENT_ID") ?? "",
        clientSecret: Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "",
        scope: youtubeScopes(),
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
        scope: PINTEREST_SCOPE,
      };
    case "tiktok":
      return {
        authUrl: "https://www.tiktok.com/v2/auth/authorize/",
        tokenUrl: "https://open.tiktokapis.com/v2/oauth/token/",
        clientId: Deno.env.get("TIKTOK_CLIENT_KEY") ?? "",
        clientSecret: Deno.env.get("TIKTOK_CLIENT_SECRET") ?? "",
        scope: TIKTOK_SCOPE,
      };
    case "tumblr":
      return {
        authUrl: TUMBLR_AUTH_URL,
        tokenUrl: TUMBLR_TOKEN_URL,
        clientId: Deno.env.get("TUMBLR_CLIENT_ID") ?? "",
        clientSecret: Deno.env.get("TUMBLR_CLIENT_SECRET") ?? "",
        scope: TUMBLR_SCOPE,
      };
    case "telegram":
      return null;
    case "whatsapp":
      return {
        authUrl: META_DIALOG_URL,
        tokenUrl: `${META_GRAPH_URL}/oauth/access_token`,
        clientId: Deno.env.get("FACEBOOK_APP_ID") ?? "",
        clientSecret: Deno.env.get("FACEBOOK_APP_SECRET") ?? "",
        scope: "whatsapp_business_management,whatsapp_business_messaging",
      };
    default:
      return null;
  }
}

// ── Connection errors (message is a short code shown in the redirect) ──
class ConnectError extends Error {}

interface ConnectResult {
  profile: {
    external_id: string;
    username?: string;
    display_name?: string;
    avatar_url?: string;
    profile_url?: string;
    page_id?: string;
    followers_count?: number;
  };
  accessToken: string;
  refreshToken: string;
  expiresAt: string | null;
  extra?: Record<string, unknown>;
  /** Not secret: stored readable in extra_data. */
  plainExtra?: Record<string, unknown>;
}

const GRAPH = META_GRAPH_URL;

// ── Facebook / Instagram: long-lived user token + non-expiring Page token ──
// `wantedId` is the network id of the account being reconnected: a user can manage several Pages.
async function metaConnect(platform: "facebook" | "instagram", shortToken: string, wantedId?: string | null): Promise<ConnectResult> {
  const cfg = getPlatformConfig(platform)!;
  const qs = new URLSearchParams({ grant_type: "fb_exchange_token", client_id: cfg.clientId, client_secret: cfg.clientSecret, fb_exchange_token: shortToken });
  const llRes = await fetch(`${GRAPH}/oauth/access_token?${qs.toString()}`);
  const ll = await llRes.json().catch(() => ({}));
  if (!llRes.ok || !ll.access_token) throw new ConnectError("long_lived_token_exchange_failed");
  const userToken: string = ll.access_token;

  const pagesRes = await fetch(`${GRAPH}/me/accounts?fields=id,name,access_token,link,picture&access_token=${encodeURIComponent(userToken)}`);
  const pages = await pagesRes.json().catch(() => ({}));
  const list: any[] = Array.isArray(pages.data) ? pages.data : [];
  if (!list.length) throw new ConnectError("no_facebook_page_found");

  if (platform === "facebook") {
    const page = list.find((p) => String(p.id) === wantedId) ?? list[0];
    if (!page.id || !page.access_token) throw new ConnectError("no_facebook_page_found");
    return {
      profile: { external_id: String(page.id), username: page.name, display_name: page.name, avatar_url: page.picture?.data?.url ?? "", profile_url: page.link ?? "", page_id: String(page.id) },
      accessToken: userToken,
      refreshToken: "",
      expiresAt: null, // publishing uses the Page token, which does not expire
      extra: { page_access_token: page.access_token },
    };
  }

  let first: ConnectResult | null = null;
  for (const page of list) {
    if (!page.id || !page.access_token) continue;
    const igRes = await fetch(`${GRAPH}/${page.id}?fields=instagram_business_account&access_token=${encodeURIComponent(page.access_token)}`);
    const igData = await igRes.json().catch(() => ({}));
    const igId = igData.instagram_business_account?.id;
    if (!igId || (first && String(igId) !== wantedId)) continue;
    const profRes = await fetch(`${GRAPH}/${igId}?fields=id,username,name,profile_picture_url&access_token=${encodeURIComponent(page.access_token)}`);
    const prof = await profRes.json().catch(() => ({}));
    const found: ConnectResult = {
      profile: { external_id: String(igId), username: prof.username, display_name: prof.name ?? prof.username, avatar_url: prof.profile_picture_url ?? "", page_id: String(page.id) },
      accessToken: userToken,
      refreshToken: "",
      expiresAt: null,
      extra: { page_access_token: page.access_token },
    };
    if (!wantedId || String(igId) === wantedId) return found;
    first = found;
  }
  if (first) return first;
  throw new ConnectError("no_instagram_business_account_found");
}

// ── Threads: swap the 1 h token for a 60-day token ──
async function threadsLongLived(shortToken: string): Promise<{ token: string; expiresAt: string | null }> {
  const cfg = getPlatformConfig("threads")!;
  const qs = new URLSearchParams({ grant_type: "th_exchange_token", client_secret: cfg.clientSecret, access_token: shortToken });
  const res = await fetch(`https://graph.threads.net/access_token?${qs.toString()}`);
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.access_token) throw new ConnectError("long_lived_token_exchange_failed");
  return { token: d.access_token, expiresAt: expiresAtFromSeconds(d.expires_in) };
}

// ── Tumblr: the blog that posts go to. A reconnect keeps its blog, a new connection takes the primary one ──
async function tumblrConnect(tokens: any, wantedId?: string | null): Promise<ConnectResult> {
  const blogs = await listTumblrBlogs(tokens.access_token).catch(() => {
    throw new ConnectError("profile_fetch_failed");
  });
  const blog = pickTumblrBlog(blogs, wantedId);
  if (!blog) throw new ConnectError("no_tumblr_blog_found");
  return {
    profile: { external_id: blog.uuid, username: blog.name, display_name: blog.title, avatar_url: blog.avatar, profile_url: blog.url, followers_count: blog.followers },
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? "",
    expiresAt: expiresAtFromSeconds(tokens.expires_in),
    plainExtra: { blog: blog.name, blog_uuid: blog.uuid },
  };
}

// ── Fetch platform profile after OAuth (non-Meta platforms) ──
async function fetchPlatformProfile(platform: string, accessToken: string, extra?: any): Promise<ConnectResult["profile"]> {
  try {
    if (platform === "linkedin") {
      const res = await fetch("https://api.linkedin.com/v2/userinfo", { headers: { Authorization: `Bearer ${accessToken}` } });
      const d = await res.json();
      return { external_id: d.sub ?? "", username: d.name, display_name: d.name, avatar_url: d.picture ?? "" };
    }
    if (platform === "twitter") {
      const res = await fetch("https://api.twitter.com/2/users/me?user.fields=profile_image_url,username,name,public_metrics", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const d = await res.json();
      const u = d.data ?? {};
      return { external_id: u.id ?? "", username: u.username, display_name: u.name, avatar_url: u.profile_image_url ?? "", followers_count: u.public_metrics?.followers_count ?? 0 };
    }
    if (platform === "youtube") {
      const res = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const d = await res.json();
      const ch = d.items?.[0];
      return { external_id: ch?.id ?? "", username: ch?.snippet?.customUrl ?? ch?.snippet?.title, display_name: ch?.snippet?.title, avatar_url: ch?.snippet?.thumbnails?.default?.url ?? "", followers_count: parseInt(ch?.statistics?.subscriberCount ?? "0") };
    }
    if (platform === "threads") {
      const res = await fetch(`https://graph.threads.net/v1.0/me?fields=id,username,name,threads_profile_picture_url&access_token=${encodeURIComponent(accessToken)}`);
      const d = await res.json();
      return { external_id: d.id ?? "", username: d.username, display_name: d.name, avatar_url: d.threads_profile_picture_url ?? "" };
    }
    if (platform === "pinterest") return await fetchPinterestProfile(accessToken);
    if (platform === "tiktok") return await fetchTikTokProfile(accessToken);
    if (platform === "whatsapp") {
      return { external_id: extra?.phone_number_id ?? "", username: "WhatsApp Business", display_name: "WhatsApp Business" };
    }
  } catch (_) { /* fall through: empty external_id is rejected by the caller */ }
  return { external_id: "", username: platform, display_name: platform };
}

// ── Exchange code for tokens ─────────────────────────────────
async function exchangeCode(platform: string, code: string, redirectUri: string, codeVerifier?: string) {
  const cfg = getPlatformConfig(platform);
  if (!cfg) throw new ConnectError("unsupported_platform");
  const formHeaders = { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" };
  const basic = `Basic ${btoa(`${cfg.clientId}:${cfg.clientSecret}`)}`;

  let res: Response;
  if (platform === "twitter") {
    res = await fetch(cfg.tokenUrl, {
      method: "POST",
      headers: { ...formHeaders, Authorization: basic },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        ...(codeVerifier ? { code_verifier: codeVerifier } : {}),
      }).toString(),
    });
  } else if (platform === "pinterest") {
    res = await fetch(cfg.tokenUrl, {
      method: "POST",
      headers: { ...formHeaders, Authorization: basic },
      body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri }).toString(),
    });
  } else if (platform === "tiktok") {
    res = await fetch(cfg.tokenUrl, {
      method: "POST",
      headers: formHeaders,
      body: new URLSearchParams({ client_key: cfg.clientId, client_secret: cfg.clientSecret, code, grant_type: "authorization_code", redirect_uri: redirectUri }).toString(),
    });
  } else {
    res = await fetch(cfg.tokenUrl, {
      method: "POST",
      headers: formHeaders,
      body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, code, redirect_uri: redirectUri, grant_type: "authorization_code" }).toString(),
    });
  }
  return res.json().catch(() => ({}));
}

// ── Telegram: validate bot + channel ─────────────────────────
async function telegramCall(botToken: string, method: string, params: Record<string, string> = {}) {
  const qs = new URLSearchParams(params).toString();
  try {
    const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/${method}${qs ? `?${qs}` : ""}`);
    return await res.json();
  } catch {
    // Never surface the raw error: it can contain the request URL, which includes the bot token.
    return { ok: false };
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

/** User tokens of the Facebook logins this person made themselves, newest first. Never a teammate's token. */
async function ownFacebookTokens(userId: string): Promise<string[]> {
  const db = createClient(SUPABASE_URL, SERVICE_KEY);
  const { data } = await db.from("social_accounts").select("access_token_encrypted")
    .eq("platform", "facebook").eq("connection_status", "connected")
    .or(`last_connected_by.eq.${userId},and(last_connected_by.is.null,user_id.eq.${userId})`)
    .order("updated_at", { ascending: false }).limit(3);
  const out: string[] = [];
  for (const row of data ?? []) {
    try {
      const t = await decryptToken(row.access_token_encrypted ?? "");
      if (t && !out.includes(t)) out.push(t);
    } catch { /* a token that cannot be read is skipped */ }
  }
  return out;
}

// ── Main handler ─────────────────────────────────────────────
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/social-oauth\/?/, "");
  const db = createClient(SUPABASE_URL, SERVICE_KEY);

  // ── GET /callback — handle OAuth redirect ────────────────
  // All failures go through the single redirect in the catch block.
  if (req.method === "GET" && path === "callback") {
    try {
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      const providerError = url.searchParams.get("error");

      if (providerError) throw new ConnectError(providerError);
      if (!code || !state) throw new ConnectError("missing_params");

      const { data: stateRow, error: stateErr } = await db.from("platform_oauth_state").select("*").eq("state_token", state).gt("expires_at", new Date().toISOString()).maybeSingle();
      if (stateErr) throw new ConnectError("state_lookup_failed");
      if (!stateRow) throw new ConnectError("invalid_state");

      const { platform, user_id, brand_id, metadata } = stateRow as any;
      const { error: delErr } = await db.from("platform_oauth_state").delete().eq("state_token", state);
      if (delErr) throw new ConnectError("state_cleanup_failed");

      const request: ConnectRequest = {
        userId: user_id,
        platform,
        workspaceId: optionalId(metadata?.workspace_id),
        accountId: optionalId(metadata?.account_id),
      };
      const reconnect = await authorizeConnect(db, request);

      const redirectUri = `${FUNCTION_BASE}/callback`;
      const codeVerifier = metadata?.code_verifier ?? undefined;
      const tokens = await exchangeCode(platform, code, redirectUri, codeVerifier);
      if (!tokens?.access_token) throw new ConnectError("token_exchange_failed");

      let result: ConnectResult;
      if (platform === "facebook" || platform === "instagram") {
        result = await metaConnect(platform, tokens.access_token, reconnect?.external_id);
      } else if (platform === "threads") {
        const ll = await threadsLongLived(tokens.access_token);
        result = { profile: await fetchPlatformProfile(platform, ll.token), accessToken: ll.token, refreshToken: "", expiresAt: ll.expiresAt };
      } else if (platform === "tumblr") {
        result = await tumblrConnect(tokens, reconnect?.external_id);
      } else {
        result = {
          profile: await fetchPlatformProfile(platform, tokens.access_token),
          accessToken: tokens.access_token,
          refreshToken: tokens.refresh_token ?? "",
          expiresAt: expiresAtFromSeconds(tokens.expires_in),
        };
      }

      const profile = result.profile;
      if (!profile.external_id) throw new ConnectError("profile_fetch_failed");

      const now = new Date().toISOString();
      const accountData = {
        platform,
        external_id: profile.external_id,
        account_username: profile.username ?? platform,
        account_display_name: profile.display_name ?? platform,
        account_avatar_url: profile.avatar_url ?? "",
        access_token: "",
        access_token_encrypted: await encryptToken(result.accessToken),
        refresh_token: "",
        refresh_token_encrypted: await encryptToken(result.refreshToken),
        encryption_iv: "",
        token_type: tokens.token_type ?? "Bearer",
        scope: typeof tokens.scope === "string" ? tokens.scope : "",
        token_expires_at: result.expiresAt,
        connection_status: "connected",
        is_active: true,
        followers_count: profile.followers_count ?? 0,
        profile_url: profile.profile_url ?? "",
        page_id: profile.page_id ?? "",
        extra_data: (result.plainExtra ?? {}) as Record<string, unknown>,
        extra_data_encrypted: result.extra ? await encryptToken(JSON.stringify(result.extra)) : "",
        last_synced_at: now,
        updated_at: now,
      };

      // The user was away at the network: the rights are checked again here.
      const existing = await findConnectTarget(db, request, profile.external_id);

      if (platform === "pinterest") {
        // A failed board list must not stop the connection: the user can choose later.
        const previous = existing?.extra_data ?? {};
        accountData.extra_data = await listPinterestBoards(result.accessToken)
          .then((boards) => boardOnConnect(boards, previous.default_board_id))
          .catch(() => previous);
      }

      await requireAccountRoom(db, request.userId, request.workspaceId, existing);
      const saved = await saveConnection(db, request, existing, accountData, brand_id ?? null);

      if (platform === "facebook" || platform === "instagram") {
        await setUpInbox(db, {
          accountId: saved.id, platform, pageId: profile.page_id ?? "",
          userToken: result.accessToken, pageToken: String(result.extra?.page_access_token ?? ""),
        });
      }

      const done = new URLSearchParams({ connected: platform });
      if (request.workspaceId) done.set("shared", saved.shared ? "1" : "0");
      return Response.redirect(`${APP_URL}/dashboard/accounts?${done}`, 302);
    } catch (err) {
      const msg = err instanceof AccessError ? err.code : err instanceof ConnectError || err instanceof WorkspaceSecurityError ? err.message : "connection_failed";
      if (msg === "connection_failed") console.error("social-oauth callback error:", err instanceof Error ? err.name : "unknown");
      return Response.redirect(`${APP_URL}/dashboard/accounts?error=${encodeURIComponent(msg)}`, 302);
    }
  }

  try {
    // ── POST /initiate — start OAuth flow ────────────────────
    if (req.method === "POST" && path === "initiate") {
      const authHeader = req.headers.get("Authorization");
      if (!authHeader) return json({ error: "Unauthorized" }, 401);

      const { data: { user } } = await createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } } }).auth.getUser();
      if (!user) return json({ error: "Unauthorized" }, 401);

      // Rate limiting
      const { data: rl } = await db.rpc("check_rate_limit", { p_identifier: `user:${user.id}`, p_function_name: "social-oauth", p_max_requests: 10, p_window_seconds: 60 });
      if (rl && !rl.allowed) return json({ error: "Rate limit exceeded" }, 429);

      const { platform, brandId, workspaceId, accountId } = (await req.json().catch(() => null)) ?? {};
      const request: ConnectRequest = { userId: user.id, platform, workspaceId: optionalId(workspaceId), accountId: optionalId(accountId) };
      const target = await authorizeConnect(db, request);
      // A reconnect sent with the account id alone is still held to the rule of the account's workspace.
      await requireWorkspaceMfa(db, target?.workspace_id ?? request.workspaceId, authHeader);
      if (!request.accountId) await requireAccountRoom(db, user.id, request.workspaceId, null);

      if (platform === "telegram") {
        return json({ mode: "token", message: "Enter your Telegram bot token and channel (@username or ID)." });
      }
      if (platform === "whatsapp") {
        return json({ mode: "token", message: "Enter the phone number ID and WhatsApp Business account ID from Meta." });
      }
      if (platform === "bluesky") {
        return json({ mode: "token", message: "Enter your Bluesky handle and an app password." });
      }

      if (platform === "tumblr" && !tumblrConfigured()) {
        return json({ error: "Tumblr is not set up yet. Ask your admin to add the key.", code: "not_set_up" }, 400);
      }

      const cfg = getPlatformConfig(platform);
      if (!cfg || !cfg.clientId) {
        return json({ error: `${platform} OAuth not configured. Add credentials in environment variables.` }, 400);
      }

      const stateToken = crypto.randomUUID();
      const redirectUri = `${FUNCTION_BASE}/callback`;
      const params = new URLSearchParams({ client_id: cfg.clientId, redirect_uri: redirectUri, response_type: "code", scope: cfg.scope, state: stateToken });

      // Google: ask for a refresh token (offline access, forced consent)
      if (platform === "youtube") {
        params.set("access_type", "offline");
        params.set("prompt", "consent");
      }

      // TikTok uses client_key instead of client_id
      if (platform === "tiktok") {
        params.delete("client_id");
        params.set("client_key", cfg.clientId);
      }

      // Twitter PKCE: dynamic code_verifier and code_challenge
      let codeVerifier: string | null = null;
      if (platform === "twitter") {
        codeVerifier = generateCodeVerifier();
        const codeChallenge = await generateCodeChallenge(codeVerifier);
        params.set("code_challenge", codeChallenge);
        params.set("code_challenge_method", "S256");
      }

      const metadata = {
        ...(codeVerifier ? { code_verifier: codeVerifier } : {}),
        ...(request.workspaceId ? { workspace_id: request.workspaceId } : {}),
        ...(request.accountId ? { account_id: request.accountId } : {}),
      };
      const { error: stateErr } = await db.from("platform_oauth_state").insert({
        user_id: user.id,
        state_token: stateToken,
        platform,
        brand_id: brandId ?? null,
        expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
        redirect_to: `/dashboard/accounts`,
        metadata: Object.keys(metadata).length ? metadata : null,
      });
      if (stateErr) return json({ error: "Could not start the connection. Try again." }, 500);

      const authUrl = `${cfg.authUrl}?${params.toString()}`;
      return json({ authUrl, state: stateToken });
    }

    // ── POST /connect-token — Telegram bot token + channel ───
    if (req.method === "POST" && path === "connect-token") {
      const authHeader = req.headers.get("Authorization");
      if (!authHeader) return json({ error: "Unauthorized" }, 401);

      const { data: { user } } = await createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } } }).auth.getUser();
      if (!user) return json({ error: "Unauthorized" }, 401);

      const body = await req.json().catch(() => ({}));
      const { platform, brandId } = body ?? {};
      // Pasted values often carry spaces, line breaks or invisible characters.
      const clean = (v: string) => v.replace(/[\s​-‍⁠﻿]/g, "");
      const botToken = typeof body?.botToken === "string" ? clean(body.botToken).replace(/^bot(?=\d)/i, "") : "";
      let channelId = typeof body?.channelId === "string" || typeof body?.channelId === "number" ? clean(String(body.channelId)) : "";
      const link = channelId.match(/^(?:https?:\/\/)?t\.me\/([A-Za-z0-9_]{5,})$/i);
      if (link) channelId = `@${link[1]}`;

      if (platform !== "telegram") return json({ error: "Only Telegram supports token connection" }, 400);
      if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(botToken)) return json({ error: "Invalid Telegram bot token format" }, 400);
      if (!channelId) return json({ error: "Channel @username or ID is required" }, 400);

      const request: ConnectRequest = {
        userId: user.id,
        platform,
        workspaceId: optionalId(body?.workspaceId),
        accountId: optionalId(body?.accountId),
      };
      const target = await authorizeConnect(db, request);
      // A reconnect sent with the account id alone is still held to the rule of the account's workspace.
      await requireWorkspaceMfa(db, target?.workspace_id ?? request.workspaceId, authHeader);

      const me = await telegramCall(botToken, "getMe");
      if (!me.ok || !me.result?.id) return json({ error: "Invalid Telegram bot token" }, 400);

      const chat = await telegramCall(botToken, "getChat", { chat_id: channelId });
      if (!chat.ok || chat.result?.id === undefined) {
        return json({ error: "Channel not found. Add the bot to the channel as an admin and check the @username or ID." }, 400);
      }

      const member = await telegramCall(botToken, "getChatMember", { chat_id: String(chat.result.id), user_id: String(me.result.id) });
      if (!member.ok || !["administrator", "creator"].includes(member.result?.status)) {
        return json({ error: "The bot must be an admin of the channel to post." }, 400);
      }

      const chatId = String(chat.result.id);
      const now = new Date().toISOString();
      const accountData = {
        platform: "telegram",
        external_id: chatId,
        account_username: chat.result.username ? `@${chat.result.username}` : (chat.result.title ?? me.result.username),
        account_display_name: chat.result.title ?? me.result.first_name ?? "Telegram",
        access_token: "",
        access_token_encrypted: await encryptToken(botToken),
        refresh_token: "",
        refresh_token_encrypted: "",
        encryption_iv: "",
        token_expires_at: null,
        page_id: chatId,
        extra_data: { channel_id: chatId, bot_username: me.result.username ?? "" },
        connection_status: "connected",
        is_active: true,
        last_synced_at: now,
        updated_at: now,
      };

      const existing = await findConnectTarget(db, request, chatId);
      await requireAccountRoom(db, request.userId, request.workspaceId, existing);
      const saved = await saveConnection(db, request, existing, accountData, brandId ?? null);

      return json({ success: true, username: accountData.account_username, shared: saved.shared });
    }

    // ── POST /connect-bluesky — handle + app password; only the session tokens are kept ──
    if (req.method === "POST" && path === "connect-bluesky") {
      const authHeader = req.headers.get("Authorization");
      if (!authHeader) return json({ error: "Unauthorized" }, 401);

      const { data: { user } } = await createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } } }).auth.getUser();
      if (!user) return json({ error: "Unauthorized" }, 401);

      const { data: rl } = await db.rpc("check_rate_limit", { p_identifier: `user:${user.id}`, p_function_name: "connect-bluesky", p_max_requests: 10, p_window_seconds: 60 });
      if (rl && !rl.allowed) return json({ error: "Rate limit exceeded" }, 429);

      const body = await req.json().catch(() => ({}));
      const request: ConnectRequest = {
        userId: user.id,
        platform: "bluesky",
        workspaceId: optionalId(body?.workspaceId),
        accountId: optionalId(body?.accountId),
      };
      let session;
      let pds: string;
      try {
        const handle = normalizeHandle(body?.handle);
        const appPassword = typeof body?.appPassword === "string" ? body.appPassword : "";
        const target = await authorizeConnect(db, request);
        // A reconnect sent with the account id alone is still held to the rule of the account's workspace.
        await requireWorkspaceMfa(db, target?.workspace_id ?? request.workspaceId, authHeader);
        pds = await checkPdsUrl(body?.pdsUrl);
        session = await createBlueskySession(pds, handle, appPassword);
      } catch (e) {
        if (e instanceof BlueskyError) return json({ error: e.message }, 400);
        throw e;
      }

      const now = new Date().toISOString();
      const accountData = {
        platform: "bluesky",
        external_id: session.did,
        account_username: `@${session.handle}`,
        account_display_name: session.handle,
        profile_url: `https://bsky.app/profile/${session.handle}`,
        access_token: "",
        access_token_encrypted: await encryptToken(session.accessJwt),
        refresh_token: "",
        refresh_token_encrypted: await encryptToken(session.refreshJwt),
        encryption_iv: "",
        token_expires_at: session.expiresAt,
        extra_data: { did: session.did, handle: session.handle, pds },
        connection_status: "connected",
        is_active: true,
        last_synced_at: now,
        updated_at: now,
      };

      const existing = await findConnectTarget(db, request, session.did);
      await requireAccountRoom(db, request.userId, request.workspaceId, existing);
      const saved = await saveConnection(db, request, existing, accountData, body?.brandId ?? null);

      return json({ success: true, username: accountData.account_username, shared: saved.shared });
    }

    // ── POST /connect-whatsapp — WhatsApp Business number (ADR-013) ──
    if (req.method === "POST" && path === "connect-whatsapp") {
      const authHeader = req.headers.get("Authorization");
      if (!authHeader) return json({ error: "Unauthorized" }, 401);

      const { data: { user } } = await createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } } }).auth.getUser();
      if (!user) return json({ error: "Unauthorized" }, 401);

      const { data: rl } = await db.rpc("check_rate_limit", { p_identifier: `user:${user.id}`, p_function_name: "connect-whatsapp", p_max_requests: 10, p_window_seconds: 60 });
      if (rl && !rl.allowed) return json({ error: "Rate limit exceeded" }, 429);

      const body = await req.json().catch(() => ({}));
      const clean = (v: unknown) => typeof v === "string" ? v.replace(/[\s\u200B-\u200D\u2060\uFEFF]/g, "") : "";
      const phoneId = clean(body?.phoneNumberId);
      const wabaId = clean(body?.businessAccountId);
      const typed = clean(body?.accessToken);
      if (!isMetaId(phoneId)) return json({ error: "Enter the phone number ID: digits only, from WhatsApp Manager or the app dashboard." }, 400);
      if (!isMetaId(wabaId)) return json({ error: "Enter the WhatsApp Business account ID: digits only." }, 400);
      if (typed && !/^[A-Za-z0-9_\-.|]{20,1000}$/.test(typed)) return json({ error: "This access token does not look right." }, 400);

      const request: ConnectRequest = {
        userId: user.id,
        platform: "whatsapp",
        workspaceId: optionalId(body?.workspaceId),
        accountId: optionalId(body?.accountId),
      };
      const target = await authorizeConnect(db, request);
      // A reconnect sent with the account id alone is still held to the rule of the account's workspace.
      await requireWorkspaceMfa(db, target?.workspace_id ?? request.workspaceId, authHeader);

      // A typed token (a system user token) first. Without one, the token of a Facebook login of this same person.
      const tokens: string[] = typed ? [typed] : await ownFacebookTokens(user.id);
      if (!tokens.length) return json({ error: "Enter an access token: a system user token with the WhatsApp permissions." }, 400);
      let token = "";
      let number: { phone: string; name: string } | null = null;
      let refused: MetaError["kind"] | null = null;
      for (const t of tokens) {
        try {
          number = await checkWhatsAppNumber(t, wabaId, phoneId);
          token = t;
          break;
        } catch (e) {
          refused = e instanceof MetaError ? e.kind : "unclear";
        }
      }
      if (!number) {
        const why = refused === "invalid"
          ? "This phone number ID is not in that WhatsApp Business account."
          : typed
          ? "Meta did not accept this token for that WhatsApp Business account. It needs whatsapp_business_management and whatsapp_business_messaging."
          : "Your Facebook login cannot use this WhatsApp Business account. Enter a system user token instead.";
        return json({ error: why }, 400);
      }

      let problem: string | null = null;
      try {
        await subscribeWhatsApp(token, wabaId);
      } catch {
        problem = "Messages cannot reach the inbox yet. Connect this number again.";
      }

      const now = new Date().toISOString();
      const accountData = {
        platform: "whatsapp",
        external_id: phoneId,
        account_username: number.phone,
        account_display_name: number.name,
        access_token: "",
        access_token_encrypted: await encryptToken(token),
        refresh_token: "",
        refresh_token_encrypted: "",
        encryption_iv: "",
        token_expires_at: null,
        page_id: wabaId,
        extra_data: { phone_number_id: phoneId, business_account_id: wabaId },
        connection_status: "connected",
        is_active: true,
        last_synced_at: now,
        updated_at: now,
      };
      const existing = await findConnectTarget(db, request, phoneId);
      await requireAccountRoom(db, request.userId, request.workspaceId, existing);
      const saved = await saveConnection(db, request, existing, accountData, typeof body?.brandId === "string" ? body.brandId : null);
      const { error: setupErr } = await db.rpc("save_inbox_setup", {
        p_account_id: saved.id, p_enabled: !problem, p_missing: [], p_window_hours: 24, p_error: problem,
      });
      if (setupErr) console.error("[connect-whatsapp] inbox setup was not saved for account", saved.id);

      return json({ success: true, username: number.phone, shared: saved.shared, warning: problem });
    }

    // ── POST /pinterest-boards — list boards, or save one ────
    if (req.method === "POST" && path === "pinterest-boards") {
      const authHeader = req.headers.get("Authorization");
      if (!authHeader) return json({ error: "Unauthorized" }, 401);

      const { data: { user } } = await createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } } }).auth.getUser();
      if (!user) return json({ error: "Unauthorized" }, 401);

      const { data: rl } = await db.rpc("check_rate_limit", { p_identifier: `user:${user.id}`, p_function_name: "pinterest-boards", p_max_requests: 30, p_window_seconds: 60 });
      if (rl && !rl.allowed) return json({ error: "Rate limit exceeded" }, 429);

      const body = await req.json().catch(() => ({}));
      const result = await pinterestBoards(db, user.id, body?.accountId, body?.boardId);
      return json(result.body, result.status);
    }

    // ── POST /disconnect ─────────────────────────────────────
    if (req.method === "POST" && path === "disconnect") {
      const authHeader = req.headers.get("Authorization");
      if (!authHeader) return json({ error: "Unauthorized" }, 401);

      const { data: { user } } = await createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } } }).auth.getUser();
      if (!user) return json({ error: "Unauthorized" }, 401);

      const body = await req.json().catch(() => null);
      await disconnectAccount(db, user.id, body?.accountId);
      return json({ success: true });
    }

    return json({ error: "Not found" }, 404);
  } catch (err: any) {
    if (err instanceof AccessError) return json({ error: err.message, code: err.code }, err.status);
    if (err instanceof WorkspaceSecurityError) return json({ error: err.message, code: err.code }, err.status);
    return json({ error: err?.message ?? "Internal error" }, 500);
  }
});
