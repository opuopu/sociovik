import { supabase } from './supabase';
import { isPlanRequiredError, PLAN_REQUIRED_TEXT } from './pricing';

export type ContentType =
  | 'post' | 'caption' | 'title' | 'description' | 'hashtags' | 'keywords' | 'improve_prompt'
  | 'cta' | 'ad_copy' | 'campaign_ideas' | 'content_calendar'
  | 'blog_ideas' | 'video_concept' | 'image_variation' | 'ai_image';

export type SocialPlatform =
  | 'facebook' | 'instagram' | 'linkedin' | 'twitter' | 'youtube'
  | 'threads' | 'pinterest' | 'tiktok' | 'whatsapp' | 'telegram'
  | 'sharechat' | 'moj' | 'josh' | 'chingari' | 'general';

export type ImageSize = '1:1' | '4:5' | '16:9' | '9:16';

export const IMAGE_SIZES: { value: ImageSize; label: string; dimensions: string }[] = [
  { value: '1:1',  label: 'Square',   dimensions: '1:1'  },
  { value: '4:5',  label: 'Portrait',  dimensions: '4:5'  },
  { value: '16:9', label: 'Landscape', dimensions: '16:9' },
  { value: '9:16', label: 'Story',     dimensions: '9:16' },
];

export const IMAGE_CONTENT_TYPES = new Set<ContentType>(['ai_image', 'image_variation']);

export interface GenerateOptions {
  prompt: string;
  contentType: ContentType;
  platform: SocialPlatform;
  provider?: string;
  tone?: string;
  keywords?: string;
  userId: string;
  imageSize?: ImageSize;
  referenceImageBase64?: string;
}

export interface GenerateResult {
  success: boolean;
  generationId?: string;
  text?: string;
  imageUrl?: string;
  provider?: string;
  tokensUsed?: number;
  tokenBank?: number;
  latency?: number;
  error?: string;
  code?: string;
}

export const CONTENT_TYPES: { value: ContentType; label: string; icon: string; isImage?: boolean }[] = [
  { value: 'post', label: 'Social Post', icon: '📝' },
  { value: 'caption', label: 'Caption', icon: '💬' },
  { value: 'title', label: 'Titles', icon: '🏷️' },
  { value: 'description', label: 'Description', icon: '📄' },
  { value: 'hashtags', label: 'Hashtags', icon: '#️⃣' },
  { value: 'keywords', label: 'Keywords', icon: '🔑' },
  { value: 'cta', label: 'Call-to-Action', icon: '🎯' },
  { value: 'ad_copy', label: 'Ad Copy', icon: '📣' },
  { value: 'campaign_ideas', label: 'Campaign Ideas', icon: '💡' },
  { value: 'content_calendar', label: 'Content Calendar', icon: '📅' },
  { value: 'blog_ideas', label: 'Blog Ideas', icon: '✍️' },
  { value: 'video_concept', label: 'Video Concept', icon: '🎬' },
  { value: 'improve_prompt', label: 'Improved Prompt', icon: '✨' },
  { value: 'ai_image', label: 'AI Image', icon: '🖼️', isImage: true },
  { value: 'image_variation', label: 'Image Variations', icon: '🎨', isImage: true },
];

export const PLATFORMS: { value: SocialPlatform; label: string; color: string }[] = [
  { value: 'instagram', label: 'Instagram', color: 'bg-pink-50 text-pink-700 border-pink-100' },
  { value: 'twitter', label: 'X / Twitter', color: 'bg-gray-100 text-gray-800 border-gray-200' },
  { value: 'linkedin', label: 'LinkedIn', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  { value: 'facebook', label: 'Facebook', color: 'bg-blue-50 text-blue-600 border-blue-100' },
  { value: 'youtube', label: 'YouTube', color: 'bg-red-50 text-red-600 border-red-100' },
  { value: 'threads', label: 'Threads', color: 'bg-gray-100 text-gray-700 border-gray-200' },
  { value: 'tiktok', label: 'TikTok', color: 'bg-gray-100 text-gray-800 border-gray-200' },
  { value: 'pinterest', label: 'Pinterest', color: 'bg-red-50 text-red-700 border-red-100' },
  { value: 'whatsapp', label: 'WhatsApp', color: 'bg-green-50 text-green-700 border-green-100' },
  { value: 'telegram', label: 'Telegram', color: 'bg-sky-50 text-sky-700 border-sky-100' },
  { value: 'sharechat', label: 'ShareChat', color: 'bg-orange-50 text-orange-700 border-orange-100' },
  { value: 'moj', label: 'Moj', color: 'bg-yellow-50 text-yellow-700 border-yellow-100' },
  { value: 'josh', label: 'Josh', color: 'bg-gray-100 text-gray-700 border-gray-200' },
  { value: 'chingari', label: 'Chingari', color: 'bg-rose-50 text-rose-700 border-rose-100' },
  { value: 'general', label: 'General', color: 'bg-gray-100 text-gray-600 border-gray-200' },
];

export const TONES = [
  'Professional', 'Casual', 'Humorous', 'Inspirational', 'Authoritative',
  'Friendly', 'Urgent', 'Educational', 'Storytelling', 'Minimalist',
];

export async function generateContent(options: GenerateOptions): Promise<GenerateResult> {
  console.log('[AI Engine] generateContent called:', {
    contentType: options.contentType,
    platform: options.platform,
    provider: options.provider,
    tone: options.tone,
    promptLength: options.prompt.length,
  });

  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) {
    console.error('[AI Engine] Session error:', sessionError.message);
    return { success: false, error: 'Failed to get session: ' + sessionError.message };
  }
  if (!session) {
    console.error('[AI Engine] No active session');
    return { success: false, error: 'Not authenticated — please log in again' };
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !anonKey) {
    console.error('[AI Engine] Missing env vars — SUPABASE_URL or SUPABASE_ANON_KEY not set');
    return { success: false, error: 'Client configuration error — missing Supabase URL or key' };
  }

  const endpoint = `${supabaseUrl}/functions/v1/ai-generate`;
  console.log('[AI Engine] Calling edge function:', endpoint);

  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
        'Apikey': anonKey,
      },
      body: JSON.stringify(options),
    });
  } catch (networkErr: any) {
    console.error('[AI Engine] Network error calling edge function:', networkErr.message);
    return { success: false, error: 'Network error — could not reach AI service: ' + networkErr.message };
  }

  console.log('[AI Engine] Edge function response status:', res.status);

  let data: any;
  try {
    data = await res.json();
  } catch (parseErr: any) {
    console.error('[AI Engine] Failed to parse response JSON. Status:', res.status, '| Error:', parseErr.message);
    return { success: false, error: `Unexpected response from AI service (HTTP ${res.status})` };
  }

  if (!res.ok) {
    console.error('[AI Engine] Generation failed. Status:', res.status, '| Error:', data?.error, '| Code:', data?.code);
    // The free trial ended without a plan (ADR-014): say what to do instead of the raw error.
    if (isPlanRequiredError(data)) return { success: false, error: PLAN_REQUIRED_TEXT, code: 'PLAN_REQUIRED' };
    return { success: false, error: data?.error ?? `HTTP ${res.status} error`, code: data?.code };
  }

  console.log('[AI Engine] Generation success:', {
    provider: data.provider,
    tokensUsed: data.tokensUsed,
    tokenBank: data.tokenBank,
    latency: data.latency,
    hasText: !!data.text,
    hasImage: !!data.imageUrl,
  });

  return data;
}

export async function saveToDrafts(params: {
  userId: string;
  workspaceId?: string;
  content: string;
  title: string;
  platform: string;
  contentType: string;
  generationId?: string;
}) {
  console.log('[AI Engine] Saving to drafts — platform:', params.platform, '| contentType:', params.contentType);
  return supabase.from('ai_drafts').insert({
    user_id: params.userId,
    workspace_id: params.workspaceId ?? null,
    content: params.content,
    title: params.title,
    platform: params.platform,
    content_type: params.contentType,
    generation_id: params.generationId ?? null,
    status: 'draft',
  }).select().single();
}

export async function saveToLibrary(params: {
  userId: string;
  workspaceId?: string;
  content: string;
  title: string;
  platform: string;
  contentType: string;
  generationId?: string;
  tags?: string[];
}) {
  console.log('[AI Engine] Saving to library — platform:', params.platform, '| contentType:', params.contentType);
  return supabase.from('ai_content_library').insert({
    user_id: params.userId,
    workspace_id: params.workspaceId ?? null,
    content: params.content,
    title: params.title,
    platform: params.platform,
    content_type: params.contentType,
    generation_id: params.generationId ?? null,
    tags: params.tags ?? [],
  }).select().single();
}
