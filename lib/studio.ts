import { supabase } from './supabase';
import { isPlanRequiredError, PLAN_REQUIRED_TEXT } from './pricing';

// ── Studio Types ──────────────────────────────────────────────
export type StudioType = 'agent' | 'image' | 'video' | 'audio';

export interface FalModel {
  model_key: string;
  display_name: string;
  category: 'image' | 'video' | 'audio' | 'text';
  fal_endpoint: string;
  description: string;
  capabilities: string[];
  default_params: Record<string, any>;
  token_cost: number;
  is_active: boolean;
  sort_order: number;
}

export interface AgentDef {
  id: string;
  name: string;
  icon: string;
  description: string;
  systemPrompt: string;
}

export interface StudioGenerateOptions {
  prompt: string;
  contentType: string;
  platform: string;
  tone?: string;
  keywords?: string;
  userId: string;
  workspaceId?: string;
  studioType: Exclude<StudioType, 'agent'> | 'text';
  promptFor?: 'text' | 'image' | 'video' | 'audio';
  falModelId?: string;
  negativePrompt?: string;
  guidanceScale?: number;
  seed?: number;
  imageSize?: string;
  aspectRatio?: string;
  duration?: string;
  voice?: string;
  speed?: number;
  emotion?: string;
  agentType?: string;
  brandVoice?: string;
  referenceImageBase64?: string;
  targetLanguage?: string;
  context?: string;
  rating?: number;
  mediaUrl?: string;
}

export interface StudioGenerateResult {
  success: boolean;
  text?: string;
  items?: string[];
  srt?: string;
  language?: string;
  warning?: string;
  imageUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  generationId?: string;
  provider?: string;
  model?: string;
  tokensUsed?: number;
  tokenBank?: number;
  latency?: number;
  error?: string;
  code?: string;
}

// ── Agent Definitions ────────────────────────────────────────
export const AGENTS: AgentDef[] = [
  { id: 'social-media-agent', name: 'Social Media Agent', icon: 'Share2', description: 'Platform-optimized posts with captions, hashtags & CTAs', systemPrompt: 'social-media-agent' },
  { id: 'copywriting-agent', name: 'Copywriting Agent', icon: 'PenTool', description: 'Persuasive copy that converts across channels', systemPrompt: 'copywriting-agent' },
  { id: 'campaign-strategist', name: 'Campaign Strategist', icon: 'Target', description: 'Multi-channel campaign strategies with KPIs', systemPrompt: 'campaign-strategist' },
  { id: 'creative-director', name: 'Creative Director', icon: 'Palette', description: 'High-level creative concepts & visual direction', systemPrompt: 'creative-director' },
  { id: 'brand-voice-agent', name: 'Brand Voice Agent', icon: 'MessageCircle', description: 'Ensure content matches brand tone & personality', systemPrompt: 'brand-voice-agent' },
  { id: 'seo-agent', name: 'SEO Agent', icon: 'Search', description: 'Optimize content for search engines', systemPrompt: 'seo-agent' },
  { id: 'keyword-research-agent', name: 'Keyword Research', icon: 'KeyRound', description: 'Keyword ideas grouped by search intent', systemPrompt: 'keyword-research-agent' },
  { id: 'hashtag-generator', name: 'Hashtag Generator', icon: 'Hash', description: 'Relevant hashtags for your topic', systemPrompt: 'hashtag-generator' },
  { id: 'trend-hunter', name: 'Trend Hunter', icon: 'TrendingUp', description: 'Timely angles and formats (no live trend data)', systemPrompt: 'trend-hunter' },
  { id: 'competitor-analysis', name: 'Competitor Analysis', icon: 'Eye', description: 'Analyzes the competitor details you provide', systemPrompt: 'competitor-analysis' },
  { id: 'audience-research', name: 'Audience Research', icon: 'Users', description: 'Target audiences with demographics & psychographics', systemPrompt: 'audience-research' },
  { id: 'marketing-strategy', name: 'Marketing Strategy', icon: 'Briefcase', description: 'Comprehensive marketing strategies', systemPrompt: 'marketing-strategy' },
  { id: 'content-calendar', name: 'Content Calendar', icon: 'Calendar', description: 'Strategic, detailed content calendars', systemPrompt: 'content-calendar' },
  { id: 'funnel-planner', name: 'Funnel Planner', icon: 'Filter', description: 'Conversion-optimized marketing funnels', systemPrompt: 'funnel-planner' },
  { id: 'ad-copy-generator', name: 'Ad Copy Generator', icon: 'Megaphone', description: 'High-converting ad copy for multiple platforms', systemPrompt: 'ad-copy-generator' },
  { id: 'script-writer', name: 'Script Writer', icon: 'FileText', description: 'Engaging video & audio scripts', systemPrompt: 'script-writer' },
  { id: 'reel-hook-generator', name: 'Reel Hook Generator', icon: 'Zap', description: 'Scroll-stopping hooks for reels', systemPrompt: 'reel-hook-generator' },
  { id: 'carousel-generator', name: 'Carousel Generator', icon: 'Layers', description: 'Multi-slide carousel narratives', systemPrompt: 'carousel-generator' },
  { id: 'cta-generator', name: 'CTA Generator', icon: 'MousePointerClick', description: 'Compelling calls-to-action that drive action', systemPrompt: 'cta-generator' },
  { id: 'product-description-agent', name: 'Product Description', icon: 'Package', description: 'Persuasive, SEO-optimized product descriptions', systemPrompt: 'product-description-agent' },
  { id: 'email-marketing-agent', name: 'Email Marketing', icon: 'Mail', description: 'Email sequences that convert', systemPrompt: 'email-marketing-agent' },
  { id: 'landing-page-copy-agent', name: 'Landing Page Copy', icon: 'Layout', description: 'High-converting landing page copy', systemPrompt: 'landing-page-copy-agent' },
  { id: 'pr-press-release-agent', name: 'PR & Press Release', icon: 'Newspaper', description: 'Professional press releases & media pitches', systemPrompt: 'pr-press-release-agent' },
  { id: 'ugc-idea-generator', name: 'UGC Idea Generator', icon: 'Lightbulb', description: 'Authentic user-generated content ideas', systemPrompt: 'ugc-idea-generator' },
  { id: 'influencer-campaign-planner', name: 'Influencer Campaign', icon: 'Star', description: 'Influencer campaign strategies', systemPrompt: 'influencer-campaign-planner' },
  { id: 'performance-marketing-advisor', name: 'Performance Marketing', icon: 'BarChart3', description: 'Optimize ad spend & ROI', systemPrompt: 'performance-marketing-advisor' },
];

// ── Platform list for Agent Studio ─────────────────────────────
export const STUDIO_PLATFORMS = [
  { value: 'facebook', label: 'Facebook' },
  { value: 'instagram', label: 'Instagram' },
  { value: 'linkedin', label: 'LinkedIn' },
  { value: 'twitter', label: 'Twitter/X' },
  { value: 'threads', label: 'Threads' },
  { value: 'pinterest', label: 'Pinterest' },
  { value: 'tiktok', label: 'TikTok' },
  { value: 'youtube', label: 'YouTube' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'telegram', label: 'Telegram' },
  { value: 'general', label: 'General' },
];

// ── Single-purpose text tools ─────────────────────────────────
export type TextToolId =
  | 'caption' | 'title' | 'hashtags' | 'description'
  | 'content_ideas' | 'long_form' | 'ad_copy' | 'video_script'
  | 'rewrite' | 'translate' | 'repurpose' | 'brand_voice'
  | 'alt_text' | 'subtitles';

/** `input` says what else the tool needs besides the text box. */
export const TEXT_TOOLS: { id: TextToolId; name: string; icon: string; description: string; input?: 'language' | 'image' | 'media' }[] = [
  { id: 'caption', name: 'Caption', icon: 'MessageCircle', description: 'One caption for the chosen platform' },
  { id: 'title', name: 'Titles', icon: 'PenTool', description: 'Up to 5 title options to pick from' },
  { id: 'hashtags', name: 'Hashtags', icon: 'Hash', description: 'Relevant hashtags, sized for the platform' },
  { id: 'description', name: 'Description', icon: 'FileText', description: 'A clear, informative description' },
  { id: 'content_ideas', name: 'Content ideas', icon: 'Lightbulb', description: '10 post ideas with a format and angle' },
  { id: 'long_form', name: 'Long-form', icon: 'Newspaper', description: 'A blog post or article with sections' },
  { id: 'ad_copy', name: 'Ad copy', icon: 'Megaphone', description: 'Headline, body and call to action' },
  { id: 'video_script', name: 'Video script', icon: 'FileText', description: 'Hook, scenes and closing for a short video' },
  { id: 'rewrite', name: 'Rewrite', icon: 'PenTool', description: 'Paste your text to make it clearer' },
  { id: 'translate', name: 'Translate', icon: 'Share2', description: 'Translate and localise your text', input: 'language' },
  { id: 'repurpose', name: 'Repurpose', icon: 'Layers', description: 'Turn your text into a post for the chosen platform' },
  { id: 'brand_voice', name: 'Brand voice', icon: 'Palette', description: 'Rewrite your text in your brand voice and tone' },
  { id: 'alt_text', name: 'Alt text', icon: 'Eye', description: 'Describe an image for screen readers', input: 'image' },
  { id: 'subtitles', name: 'Subtitles', icon: 'FileText', description: 'Transcript and SRT subtitles from a video', input: 'media' },
];

export const TRANSLATE_LANGUAGES = [
  'English', 'Hindi', 'Bengali', 'Tamil', 'Telugu', 'Marathi', 'Gujarati', 'Kannada', 'Malayalam', 'Punjabi', 'Urdu',
  'Odia', 'Arabic', 'Spanish', 'French', 'German', 'Portuguese', 'Indonesian', 'Japanese', 'Chinese (Simplified)',
];

// ── Style words for images: plain text added to the prompt, no AI call ──
export const STYLE_PRESETS = [
  { id: 'professional', label: 'Studio photo', words: 'professional photography, studio quality, polished finish' },
  { id: 'cinematic', label: 'Cinematic', words: 'cinematic lighting, dramatic atmosphere, film grain, depth of field' },
  { id: 'photorealistic', label: 'Photorealistic', words: 'photorealistic, natural lighting, 85mm lens' },
  { id: 'creative', label: 'Artistic', words: 'artistic interpretation, unique perspective, imaginative composition' },
];
export const COMMON_NEGATIVES = 'blurry, low quality, distorted, watermark, text, logo, deformed, extra limbs, bad anatomy';

// ── Aspect ratios ──────────────────────────────────────────────
export const ASPECT_RATIOS = [
  { value: '1:1', label: 'Square', dims: '1:1' },
  { value: '4:5', label: 'Portrait', dims: '4:5' },
  { value: '16:9', label: 'Landscape', dims: '16:9' },
  { value: '9:16', label: 'Story', dims: '9:16' },
  { value: '3:4', label: 'Classic', dims: '3:4' },
  { value: '4:3', label: 'Standard', dims: '4:3' },
];

// ── Video durations ────────────────────────────────────────────
export const VIDEO_DURATIONS = ['5s', '10s', '15s', '30s'];

// ── Voice options ──────────────────────────────────────────────
export const VOICE_OPTIONS = [
  { value: 'rachel', label: 'Rachel — Natural' },
  { value: 'domi', label: 'Domi — Strong' },
  { value: 'bella', label: 'Bella — Soft' },
  { value: 'antoni', label: 'Antoni — Deep' },
  { value: 'elli', label: 'Elli — Emotive' },
  { value: 'josh', label: 'Josh — Calm' },
  { value: 'arnold', label: 'Arnold — Crisp' },
  { value: 'adam', label: 'Adam — Assertive' },
];

// ── Emotions ───────────────────────────────────────────────────
export const EMOTIONS = ['Neutral', 'Happy', 'Sad', 'Angry', 'Surprised', 'Calm', 'Excited'];

export const DEFAULT_MODELS = { image: 'flux-dev', video: 'kling-25-turbo', audio: 'elevenlabs' } as const;

// ── Fetch Fal.ai models from DB ────────────────────────────────
export async function fetchFalModels(category: string): Promise<{ models: FalModel[]; error: string | null }> {
  const { data, error } = await supabase.from('fal_models').select('*').eq('is_active', true).eq('category', category).order('sort_order');
  if (error) return { models: [], error: error.message };
  // "Auto" entries only point to one fixed model, and Whisper turns speech into text
  const models = (data ?? []).filter((m: FalModel) => !m.model_key.startsWith('auto-') && m.model_key !== 'whisper');
  return { models, error: null };
}

// ── Generate via AI Studio ─────────────────────────────────────
export async function studioGenerate(options: StudioGenerateOptions): Promise<StudioGenerateResult> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { success: false, error: 'Not authenticated' };

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  let res: Response;
  try {
    res = await fetch(`${supabaseUrl}/functions/v1/ai-generate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
        Apikey: anonKey!,
      },
      body: JSON.stringify(options),
    });
  } catch (err: any) {
    return { success: false, error: 'Network error: ' + err.message };
  }

  const data = await res.json().catch(() => ({ error: 'Parse error' }));
  if (!res.ok && isPlanRequiredError(data)) return { success: false, error: PLAN_REQUIRED_TEXT, code: 'PLAN_REQUIRED' };
  if (!res.ok) return { success: false, error: data?.error ?? `HTTP ${res.status}`, code: data?.code };
  return data;
}

// ── Save to library ────────────────────────────────────────────
// Images, video and audio are read through generation_id; the library table has no URL column.
export async function saveToStudioLibrary(params: {
  userId: string;
  workspaceId?: string;
  content: string;
  title: string;
  platform: string;
  contentType: string;
  generationId?: string;
  tags?: string[];
}) {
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

// ── Fetch generation history ───────────────────────────────────
export async function fetchStudioHistory(userId: string, studioType?: string, limit = 20) {
  let query = supabase.from('ai_generations')
    .select('id, prompt, output, output_url, platform, content_type, provider_slug, fal_model_id, studio_type, tokens_used, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (studioType) query = query.eq('studio_type', studioType);
  const { data, error } = await query;
  if (error) console.error('[AI Studio] Could not load history:', error.message);
  return data ?? [];
}
