import { supabase } from './supabase';

export const PLATFORM_META: Record<string, {
  label: string;
  color: string;
  bgColor: string;
  textColor: string;
  borderColor: string;
  oauthSupported: boolean;
  tokenBased: boolean;
  requiresMedia: boolean;
  maxChars: number;
  icon: string;
}> = {
  twitter: {
    label: 'X / Twitter', color: '#000000', bgColor: 'bg-black', textColor: 'text-black',
    borderColor: 'border-gray-200', oauthSupported: true, tokenBased: false,
    requiresMedia: false, maxChars: 280, icon: '𝕏',
  },
  facebook: {
    label: 'Facebook', color: '#1877F2', bgColor: 'bg-blue-600', textColor: 'text-blue-600',
    borderColor: 'border-blue-200', oauthSupported: true, tokenBased: false,
    requiresMedia: false, maxChars: 63206, icon: 'f',
  },
  instagram: {
    label: 'Instagram', color: '#E1306C', bgColor: 'bg-pink-600', textColor: 'text-pink-600',
    borderColor: 'border-pink-200', oauthSupported: true, tokenBased: false,
    requiresMedia: true, maxChars: 2200, icon: '◎',
  },
  linkedin: {
    label: 'LinkedIn', color: '#0A66C2', bgColor: 'bg-sky-700', textColor: 'text-sky-700',
    borderColor: 'border-sky-200', oauthSupported: true, tokenBased: false,
    requiresMedia: false, maxChars: 3000, icon: 'in',
  },
  youtube: {
    label: 'YouTube', color: '#FF0000', bgColor: 'bg-red-600', textColor: 'text-red-600',
    borderColor: 'border-red-200', oauthSupported: true, tokenBased: false,
    requiresMedia: true, maxChars: 5000, icon: '▶',
  },
  threads: {
    label: 'Threads', color: '#000000', bgColor: 'bg-gray-900', textColor: 'text-gray-900',
    borderColor: 'border-gray-200', oauthSupported: true, tokenBased: false,
    requiresMedia: false, maxChars: 500, icon: '@',
  },
  pinterest: {
    label: 'Pinterest', color: '#E60023', bgColor: 'bg-red-600', textColor: 'text-red-600',
    borderColor: 'border-red-100', oauthSupported: true, tokenBased: false,
    requiresMedia: true, maxChars: 500, icon: 'P',
  },
  tiktok: {
    label: 'TikTok', color: '#010101', bgColor: 'bg-gray-950', textColor: 'text-gray-900',
    borderColor: 'border-gray-200', oauthSupported: true, tokenBased: false,
    requiresMedia: true, maxChars: 2200, icon: '♪',
  },
  telegram: {
    label: 'Telegram', color: '#229ED9', bgColor: 'bg-sky-500', textColor: 'text-sky-600',
    borderColor: 'border-sky-100', oauthSupported: false, tokenBased: true,
    requiresMedia: false, maxChars: 4096, icon: '✈',
  },
  bluesky: {
    label: 'Bluesky', color: '#1185FE', bgColor: 'bg-blue-500', textColor: 'text-blue-600',
    borderColor: 'border-blue-100', oauthSupported: false, tokenBased: true,
    requiresMedia: false, maxChars: 300, icon: 'b',
  },
  tumblr: {
    label: 'Tumblr', color: '#001935', bgColor: 'bg-slate-900', textColor: 'text-slate-900',
    borderColor: 'border-slate-200', oauthSupported: true, tokenBased: false,
    requiresMedia: false, maxChars: 4096, icon: 't',
  },
  whatsapp: {
    label: 'WhatsApp', color: '#25D366', bgColor: 'bg-green-500', textColor: 'text-green-600',
    borderColor: 'border-green-100', oauthSupported: false, tokenBased: true,
    requiresMedia: false, maxChars: 4096, icon: '✆',
  },
};

// WhatsApp is connected for the Social Inbox only (ADR-013): it has no feed posts, so it is no publish target.
export const ALL_PLATFORMS = Object.keys(PLATFORM_META);

/**
 * Networks whose app keys are not on the server yet. Their Connect button says "Not set up yet".
 * Tumblr: set NEXT_PUBLIC_TUMBLR_ENABLED=true once TUMBLR_CLIENT_ID and TUMBLR_CLIENT_SECRET are set.
 */
const NETWORK_SET_UP: Record<string, boolean> = {
  tumblr: process.env.NEXT_PUBLIC_TUMBLR_ENABLED === 'true',
};
export const networkSetUp = (platform: string): boolean => NETWORK_SET_UP[platform] ?? true;

export type EdgeResult<T = Record<string, any>> = T & { error?: string; code?: string };

// Central helper for edge function calls. Never throws; always returns { error } on failure.
export async function callEdge<T = Record<string, any>>(path: string, body: unknown): Promise<EdgeResult<T>> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return { error: 'Not authenticated' } as EdgeResult<T>;

    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
        'Apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      },
      body: JSON.stringify(body),
    });

    const text = await res.text();
    let json: any = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }

    if (!res.ok) {
      const msg = (json && (json.error || json.message)) || `Request failed (${res.status})`;
      const code = json && typeof json.code === 'string' ? json.code : undefined;
      return { error: typeof msg === 'string' ? msg : JSON.stringify(msg), code } as EdgeResult<T>;
    }
    if (json === null || typeof json !== 'object') {
      return { error: 'Unexpected response from server' } as EdgeResult<T>;
    }
    return json as EdgeResult<T>;
  } catch (err: any) {
    return { error: err?.message ?? 'Network error' } as EdgeResult<T>;
  }
}

// workspaceId: share a new connection with that workspace. accountId: reconnect that account (same network account).
export interface ConnectScope { workspaceId?: string; accountId?: string }

export async function initiateOAuth(
  platform: string, brandId?: string, scope: ConnectScope = {},
): Promise<{ authUrl?: string; mode?: string; message?: string; error?: string }> {
  return callEdge('social-oauth/initiate', { platform, brandId, workspaceId: scope.workspaceId, accountId: scope.accountId });
}

export async function connectWithToken(
  platform: string, token: string, username: string, displayName: string,
  brandId?: string, channelId?: string, scope: ConnectScope = {},
): Promise<EdgeResult<{ accountId?: string; account_id?: string; shared?: boolean | number }>> {
  const { workspaceId, accountId } = scope;
  if (platform === 'telegram') {
    return callEdge('social-oauth/connect-token', { platform: 'telegram', botToken: token, channelId, brandId, workspaceId, accountId });
  }
  return callEdge('social-oauth/connect-token', { platform, token, username, displayName, brandId, workspaceId, accountId });
}

/** A WhatsApp Business number. Without a token the server tries the user's own Facebook login. */
export async function connectWhatsApp(
  phoneNumberId: string, businessAccountId: string, accessToken: string, brandId?: string, scope: ConnectScope = {},
): Promise<EdgeResult<{ shared?: boolean; warning?: string | null }>> {
  return callEdge('social-oauth/connect-whatsapp', {
    phoneNumberId, businessAccountId, accessToken, brandId, workspaceId: scope.workspaceId, accountId: scope.accountId,
  });
}

/** Bluesky: a handle and an app password. The server keeps only the session tokens, encrypted. */
export async function connectBluesky(
  handle: string, appPassword: string, pdsUrl: string, brandId?: string, scope: ConnectScope = {},
): Promise<EdgeResult<{ shared?: boolean }>> {
  return callEdge('social-oauth/connect-bluesky', {
    handle, appPassword, pdsUrl, brandId, workspaceId: scope.workspaceId, accountId: scope.accountId,
  });
}

export async function disconnectAccount(accountId: string): Promise<EdgeResult> {
  return callEdge('social-oauth/disconnect', { accountId });
}

export interface PinterestBoard { id: string; name: string }

export async function listPinterestBoards(accountId: string): Promise<EdgeResult<{ boards?: PinterestBoard[] }>> {
  return callEdge('social-oauth/pinterest-boards', { accountId });
}

export async function savePinterestBoard(accountId: string, boardId: string): Promise<EdgeResult<{ board?: PinterestBoard }>> {
  return callEdge('social-oauth/pinterest-boards', { accountId, boardId });
}

// ADR-001: the post row must already exist in publishing_posts (status 'publishing').
export async function publishPost(postId: string): Promise<{ success: boolean; error?: string }> {
  const res = await callEdge<{ success?: boolean }>('social-publish', { postId });
  if (res.error) return { success: false, error: res.error };
  if (res.success === false) return { success: false, error: 'Publish failed' };
  return { success: true };
}
