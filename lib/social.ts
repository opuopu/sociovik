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
  whatsapp: {
    label: 'WhatsApp', color: '#25D366', bgColor: 'bg-green-500', textColor: 'text-green-600',
    borderColor: 'border-green-100', oauthSupported: true, tokenBased: false,
    requiresMedia: false, maxChars: 4096, icon: '✆',
  },
};

export const ALL_PLATFORMS = Object.keys(PLATFORM_META);

export async function initiateOAuth(platform: string, brandId?: string): Promise<{ authUrl?: string; mode?: string; message?: string; error?: string }> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { error: 'Not authenticated' };

  const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/social-oauth/initiate`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
      'Apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    },
    body: JSON.stringify({ platform, brandId }),
  });
  return res.json();
}

export async function connectWithToken(platform: string, token: string, username: string, displayName: string, brandId?: string) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { error: 'Not authenticated' };

  const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/social-oauth/connect-token`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
      'Apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    },
    body: JSON.stringify({ platform, token, username, displayName, brandId }),
  });
  return res.json();
}

export async function disconnectAccount(accountId: string) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { error: 'Not authenticated' };

  const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/social-oauth/disconnect`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
      'Apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    },
    body: JSON.stringify({ accountId }),
  });
  return res.json();
}

export async function publishPost(params: {
  postId: string;
  accountId: string;
  content: string;
  mediaUrls?: string[];
  linkUrl?: string;
  platform: string;
  userId: string;
}) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { success: false, error: 'Not authenticated' };

  const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/social-publish`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
      'Apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    },
    body: JSON.stringify(params),
  });
  return res.json();
}
