import { supabase } from './supabase';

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
  studioType: StudioType | 'text';
  falModelId?: string;
  negativePrompt?: string;
  guidanceScale?: number;
  seed?: number;
  numImages?: number;
  imageSize?: string;
  aspectRatio?: string;
  duration?: string;
  fps?: number;
  resolution?: string;
  voice?: string;
  speed?: number;
  emotion?: string;
  agentType?: string;
  brandVoice?: string;
  referenceImageBase64?: string;
}

export interface StudioGenerateResult {
  success: boolean;
  text?: string;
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
  { id: 'keyword-research-agent', name: 'Keyword Research', icon: 'KeyRound', description: 'High-volume, low-competition keywords', systemPrompt: 'keyword-research-agent' },
  { id: 'hashtag-generator', name: 'Hashtag Generator', icon: 'Hash', description: 'Trending, relevant hashtags for maximum reach', systemPrompt: 'hashtag-generator' },
  { id: 'trend-hunter', name: 'Trend Hunter', icon: 'TrendingUp', description: 'Identify & leverage current trends', systemPrompt: 'trend-hunter' },
  { id: 'competitor-analysis', name: 'Competitor Analysis', icon: 'Eye', description: 'Analyze competitors & actionable insights', systemPrompt: 'competitor-analysis' },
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

// ── Prompt enhancement modes ──────────────────────────────────
export const PROMPT_MODES = [
  { id: 'improve', label: 'Improve Prompt', icon: 'Sparkles' },
  { id: 'expand', label: 'Expand Prompt', icon: 'Maximize2' },
  { id: 'simplify', label: 'Simplify Prompt', icon: 'Minimize2' },
  { id: 'creative', label: 'Creative Mode', icon: 'Palette' },
  { id: 'professional', label: 'Professional Mode', icon: 'Briefcase' },
  { id: 'marketing', label: 'Marketing Mode', icon: 'Megaphone' },
  { id: 'cinematic', label: 'Cinematic Mode', icon: 'Film' },
  { id: 'photorealistic', label: 'Photorealistic', icon: 'Camera' },
  { id: 'brand', label: 'Brand Consistency', icon: 'Shield' },
  { id: 'negative', label: 'Auto Negative', icon: 'Ban' },
];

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

// ── Fetch Fal.ai models from DB ────────────────────────────────
export async function fetchFalModels(category?: string): Promise<FalModel[]> {
  let query = supabase.from('fal_models').select('*').eq('is_active', true).order('sort_order');
  if (category) query = query.eq('category', category);
  const { data, error } = await query;
  if (error) return [];
  return data ?? [];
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
  if (!res.ok) return { success: false, error: data?.error ?? `HTTP ${res.status}`, code: data?.code };
  return data;
}

// ── Save to library ────────────────────────────────────────────
export async function saveToStudioLibrary(params: {
  userId: string;
  content: string;
  outputUrl?: string;
  title: string;
  platform: string;
  contentType: string;
  studioType: string;
  falModelId?: string;
  generationId?: string;
  tags?: string[];
  isFavorite?: boolean;
}) {
  return supabase.from('ai_content_library').insert({
    user_id: params.userId,
    content: params.content,
    output_url: params.outputUrl ?? null,
    title: params.title,
    platform: params.platform,
    content_type: params.contentType,
    generation_id: params.generationId ?? null,
    tags: params.tags ?? [],
    is_favorite: params.isFavorite ?? false,
  }).select().single();
}

// ── Fetch generation history ───────────────────────────────────
export async function fetchStudioHistory(userId: string, studioType?: string, limit = 20) {
  let query = supabase.from('ai_generations')
    .select('id, prompt, output, output_url, platform, content_type, provider_slug, fal_model_id, studio_type, total_tokens, latency_ms, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (studioType) query = query.eq('studio_type', studioType);
  const { data, error } = await query;
  if (error) return [];
  return data ?? [];
}
