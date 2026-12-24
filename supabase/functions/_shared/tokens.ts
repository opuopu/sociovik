// Access-token retrieval and refresh for social accounts (ADR-002 sections 2-3).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { BSKY_DEFAULT_PDS, refreshBlueskySession } from "./bluesky.ts";
import { decryptToken, encryptToken } from "./crypto.ts";
import { refreshTumblrToken } from "./tumblr.ts";

export const REFRESH_WINDOW_MS = 5 * 60 * 1000;

/**
 * Meta Graph API version used by every Facebook / Instagram / WhatsApp call
 * (OAuth dialog, token exchange, publishing). Change it here only.
 * See https://developers.facebook.com/docs/graph-api/changelog
 */
export const META_GRAPH_VERSION = "v27.0";
export const META_GRAPH_URL = `https://graph.facebook.com/${META_GRAPH_VERSION}`;
export const META_DIALOG_URL = `https://www.facebook.com/${META_GRAPH_VERSION}/dialog/oauth`;

/**
 * Facebook Login scopes. Facebook posts to a Page; Instagram publishes through the
 * IG professional account linked to a Page (Instagram API with Facebook Login).
 */
export const META_SCOPES = {
  facebook: "pages_show_list,pages_manage_posts,pages_read_engagement,pages_read_user_content",
  instagram: "instagram_basic,instagram_content_publish,pages_show_list,pages_read_engagement",
} as const;

export interface SocialAccountRow {
  id: string;
  platform: string;
  access_token_encrypted?: string | null;
  refresh_token_encrypted?: string | null;
  /** jsonb column holding a "v1:..." string (or legacy {} when empty). */
  extra_data_encrypted?: unknown;
  extra_data?: Record<string, unknown> | null;
  token_expires_at?: string | null;
  connection_status?: string | null;
  page_id?: string | null;
  [key: string]: unknown;
}

export class ReconnectRequiredError extends Error {
  accountId: string;
  platform: string;
  constructor(accountId: string, platform: string, reason: string) {
    super(`Reconnect required for ${platform} account: ${reason}`);
    this.name = "ReconnectRequiredError";
    this.accountId = accountId;
    this.platform = platform;
  }
}

/** Pure: true when the token expires within `windowMs` of `now`. Null/invalid expiry = never expires. */
export function needsRefresh(expiresAt: string | null | undefined, now: Date = new Date(), windowMs = REFRESH_WINDOW_MS): boolean {
  if (!expiresAt) return false;
  const t = Date.parse(expiresAt);
  if (Number.isNaN(t)) return false;
  return t - now.getTime() <= windowMs;
}

export type RefreshStrategy = "refresh_token" | "threads" | "reconnect";

/** Pure: how a platform's expiring token is renewed. */
export function refreshStrategy(platform: string): RefreshStrategy {
  switch (platform) {
    case "youtube":
    case "twitter":
    case "tiktok":
    case "pinterest":
    case "bluesky":
    case "tumblr":
      return "refresh_token";
    case "threads":
      return "threads";
    default:
      return "reconnect"; // linkedin, whatsapp, anything else
  }
}

/** Pure: ISO expiry from an OAuth `expires_in` (seconds), or null. */
export function expiresAtFromSeconds(expiresIn: unknown, now: Date = new Date()): string | null {
  const s = Number(expiresIn);
  if (!expiresIn || !Number.isFinite(s) || s <= 0) return null;
  return new Date(now.getTime() + s * 1000).toISOString();
}

/** Decrypts extra_data_encrypted (a "v1:..." string). Anything else yields {}. */
export async function decryptExtra(value: unknown): Promise<Record<string, unknown>> {
  if (typeof value !== "string" || !value) return {};
  const json = await decryptToken(value);
  try {
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

interface RefreshResult {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
}

async function callRefresh(
  platform: string,
  accessToken: string,
  refreshToken: string,
  extra: Record<string, unknown> = {},
): Promise<RefreshResult | null> {
  if (platform === "bluesky") {
    // The refresh token rotates: the new one replaces the old one.
    const s = await refreshBlueskySession(typeof extra.pds === "string" && extra.pds ? extra.pds : BSKY_DEFAULT_PDS, refreshToken);
    if (!s) return null;
    const left = s.expiresAt ? Math.floor((Date.parse(s.expiresAt) - Date.now()) / 1000) : 0;
    return { accessToken: s.accessJwt, refreshToken: s.refreshJwt, expiresIn: left > 0 ? left : 3600 };
  }
  // Tumblr rotates the refresh token too.
  if (platform === "tumblr") return await refreshTumblrToken(refreshToken);
  const env = (k: string) => Deno.env.get(k) ?? "";
  const form = (o: Record<string, string>) => new URLSearchParams(o).toString();
  const formHeaders = { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" };
  let res: Response;

  switch (platform) {
    case "youtube":
      res = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: formHeaders,
        body: form({ client_id: env("GOOGLE_CLIENT_ID"), client_secret: env("GOOGLE_CLIENT_SECRET"), refresh_token: refreshToken, grant_type: "refresh_token" }),
      });
      break;
    case "twitter":
      res = await fetch("https://api.twitter.com/2/oauth2/token", {
        method: "POST",
        headers: { ...formHeaders, Authorization: `Basic ${btoa(`${env("TWITTER_CLIENT_ID")}:${env("TWITTER_CLIENT_SECRET")}`)}` },
        body: form({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: env("TWITTER_CLIENT_ID") }),
      });
      break;
    case "tiktok":
      res = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
        method: "POST",
        headers: formHeaders,
        body: form({ client_key: env("TIKTOK_CLIENT_KEY"), client_secret: env("TIKTOK_CLIENT_SECRET"), grant_type: "refresh_token", refresh_token: refreshToken }),
      });
      break;
    case "pinterest":
      res = await fetch("https://api.pinterest.com/v5/oauth/token", {
        method: "POST",
        headers: { ...formHeaders, Authorization: `Basic ${btoa(`${env("PINTEREST_APP_ID")}:${env("PINTEREST_APP_SECRET")}`)}` },
        body: form({ grant_type: "refresh_token", refresh_token: refreshToken }),
      });
      break;
    case "threads": {
      const qs = new URLSearchParams({ grant_type: "th_refresh_token", access_token: accessToken });
      res = await fetch(`https://graph.threads.net/refresh_access_token?${qs.toString()}`);
      break;
    }
    default:
      return null;
  }

  if (!res.ok) return null;
  const d = await res.json().catch(() => null);
  if (!d?.access_token) return null;
  return { accessToken: d.access_token, refreshToken: d.refresh_token || undefined, expiresIn: d.expires_in };
}

async function markExpired(admin: SupabaseClient, account: SocialAccountRow, reason: string, keepStatus = false): Promise<never> {
  if (keepStatus) throw new ReconnectRequiredError(account.id, account.platform, reason);
  const { error } = await admin.from("social_accounts")
    .update({ connection_status: "expired", updated_at: new Date().toISOString() })
    .eq("id", account.id);
  if (error) console.error(`markExpired failed for account ${account.id}: ${error.message}`);
  throw new ReconnectRequiredError(account.id, account.platform, reason);
}

function pickToken(platform: string, accessToken: string, extra: Record<string, unknown>): string {
  // Facebook/Instagram publish with the non-expiring Page token captured at connect time.
  if ((platform === "facebook" || platform === "instagram") && typeof extra.page_access_token === "string" && extra.page_access_token) {
    return extra.page_access_token;
  }
  return accessToken;
}

/**
 * Returns a usable access token for the account, refreshing it when it expires within 5 minutes.
 * `extra` merges plaintext extra_data with decrypted extra_data_encrypted (e.g. channel_id, page_access_token).
 * Throws ReconnectRequiredError (and sets connection_status='expired') when the user must reconnect.
 * With `keepStatus` the status is left alone: background reads must never disconnect an account,
 * because a short outage at the network looks the same as a refused refresh.
 */
export async function getValidAccessToken(
  admin: SupabaseClient,
  account: SocialAccountRow,
  { keepStatus = false }: { keepStatus?: boolean } = {},
): Promise<{ token: string; extra?: Record<string, unknown> }> {
  if (account.connection_status && account.connection_status !== "connected") {
    throw new ReconnectRequiredError(account.id, account.platform, `status is ${account.connection_status}`);
  }

  const accessToken = await decryptToken(account.access_token_encrypted ?? "");
  const extra = { ...(account.extra_data ?? {}), ...(await decryptExtra(account.extra_data_encrypted)) };
  if (!accessToken) return markExpired(admin, account, "no stored access token", keepStatus);

  if (!needsRefresh(account.token_expires_at)) {
    return { token: pickToken(account.platform, accessToken, extra), extra };
  }

  const strategy = refreshStrategy(account.platform);
  if (strategy === "reconnect") return markExpired(admin, account, "token expired and cannot be refreshed", keepStatus);

  const refreshToken = await decryptToken(account.refresh_token_encrypted ?? "");
  if (strategy === "refresh_token" && !refreshToken) return markExpired(admin, account, "no refresh token", keepStatus);

  let result: RefreshResult | null = null;
  try {
    result = await callRefresh(account.platform, accessToken, refreshToken, extra);
  } catch {
    result = null;
  }

  if (!result) {
    // Another run may have refreshed (and rotated) the token concurrently: use the fresh row if so.
    const { data: fresh } = await admin.from("social_accounts")
      .select("access_token_encrypted, token_expires_at, connection_status")
      .eq("id", account.id)
      .maybeSingle();
    if (fresh && fresh.connection_status === "connected" && fresh.access_token_encrypted &&
        fresh.access_token_encrypted !== account.access_token_encrypted && !needsRefresh(fresh.token_expires_at)) {
      const token = await decryptToken(fresh.access_token_encrypted);
      return { token: pickToken(account.platform, token, extra), extra };
    }
    return markExpired(admin, account, "token refresh failed", keepStatus);
  }

  const newRefresh = result.refreshToken ?? refreshToken;
  const { error } = await admin.from("social_accounts").update({
    access_token_encrypted: await encryptToken(result.accessToken),
    refresh_token_encrypted: await encryptToken(newRefresh),
    token_expires_at: expiresAtFromSeconds(result.expiresIn),
    updated_at: new Date().toISOString(),
  }).eq("id", account.id);
  if (error) throw new Error(`Failed to save refreshed token: ${error.message}`);

  return { token: pickToken(account.platform, result.accessToken, extra), extra };
}
