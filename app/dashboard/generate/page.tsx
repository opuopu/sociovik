'use client';

import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { saveToDrafts } from '@/lib/ai-engine';
import {
  studioGenerate, saveToStudioLibrary, fetchStudioHistory,
  AGENTS, TEXT_TOOLS, STUDIO_PLATFORMS, STYLE_PRESETS, COMMON_NEGATIVES, ASPECT_RATIOS,
  type StudioType, type StudioGenerateResult, type TextToolId,
} from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import {
  DEFAULT_MEDIA_MODEL, MEDIA_MODELS, MEDIA_VOICES, SPEECH_SPEED, findMediaModel,
} from '@/supabase/functions/ai-generate/models';
import { PostingTimes } from '@/components/ai/posting-times';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Slider } from '@/components/ui/slider';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Sparkles, Zap, Loader2, Copy, Check, BookmarkPlus, Download, Upload, X, AlertCircle, ChevronDown,
  Image as ImageIcon, Video, Music, Bot, Search, History, Layers, Share2, PenTool, Target, Palette,
  MessageCircle, KeyRound, Hash, TrendingUp, Eye, Users, Briefcase, Calendar, Filter, Megaphone,
  FileText, MousePointerClick, Package, Mail, Layout, Newspaper, Lightbulb, BarChart3, Star, Undo2,
} from 'lucide-react';

const ICON_MAP: Record<string, any> = {
  Share2, PenTool, Target, Palette, MessageCircle, Search, KeyRound, Hash, TrendingUp, Eye, Users,
  Briefcase, Calendar, Filter, Megaphone, FileText, Zap, Layers, MousePointerClick, Package, Mail,
  Layout, Newspaper, Lightbulb, Star, BarChart3,
};

const TOKEN_COST: Record<StudioType, number> = { agent: 50, image: 50, video: 300, audio: 100 };

// What produced the output on screen. The form can change after that, so saving uses this.
interface LastRun {
  prompt: string;
  platform: string;
  contentType: string;
}

// Image, video and audio are saved jobs. They keep running on the server when this page is closed.
type MediaResult = StudioGenerateResult & { jobId?: string; status?: 'pending' | 'completed' | 'failed' };
const CHECK_EVERY_MS = 5000;

// Asks for the job until it ends. Returns null when the page was left.
async function waitForMediaJob(jobId: string, isOpen: () => boolean): Promise<MediaResult | null> {
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, CHECK_EVERY_MS));
    if (!isOpen()) return null;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return { success: false, error: 'You were signed out. Sign in again to see the result.' };
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/ai-generate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
          Apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        },
        body: JSON.stringify({ action: 'status', jobId }),
      });
      const data = await res.json();
      if (res.ok && data.status !== 'pending') return data;
      if (res.status === 401 || res.status === 404) return { success: false, error: data.error };
    } catch {
      // A lost connection does not stop the job, so ask again
    }
  }
}

export default function GeneratePage() {
  const { user, profile, refreshProfile } = useAuth();
  const { workspace } = useWorkspace();
  const { toast } = useToast();
  const router = useRouter();
  const [activeStudio, setActiveStudio] = useState<StudioType>('image');
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [improving, setImproving] = useState(false);
  const [previousPrompt, setPreviousPrompt] = useState<string | null>(null);
  const [promptError, setPromptError] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [output, setOutput] = useState('');
  const [outputUrl, setOutputUrl] = useState('');
  const [outputItems, setOutputItems] = useState<string[]>([]);
  const [lastRun, setLastRun] = useState<LastRun | null>(null);
  const [generationId, setGenerationId] = useState<string | undefined>();
  const [copied, setCopied] = useState('');
  const [history, setHistory] = useState<any[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>(DEFAULT_MEDIA_MODEL.image);
  const [showHistory, setShowHistory] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const busy = useRef(false);
  const [referenceImage, setReferenceImage] = useState<string | null>(null);
  const [referenceImageName, setReferenceImageName] = useState('');

  // Image controls
  const [imageSize, setImageSize] = useState('1:1');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [guidanceScale, setGuidanceScale] = useState(3.5);
  const [seed, setSeed] = useState<number | undefined>(undefined);
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Video controls
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [duration, setDuration] = useState('5');
  const [videoMode, setVideoMode] = useState<'text-to-video' | 'image-to-video'>('text-to-video');

  // Audio controls
  const [voice, setVoice] = useState('Rachel');
  const [speed, setSpeed] = useState(1.0);

  // Agent controls
  const [selectedTool, setSelectedTool] = useState<TextToolId | null>('caption');
  const [selectedAgent, setSelectedAgent] = useState<string>('');
  const [keywords, setKeywords] = useState('');
  const [platform, setPlatform] = useState('instagram');
  const [tone, setTone] = useState('Professional');
  const [brandVoice, setBrandVoice] = useState('');

  const tokenBank = profile?.token_bank ?? 0;

  const models = MEDIA_MODELS.filter((m) => m.kind === activeStudio);
  const model = findMediaModel(activeStudio, selectedModel);

  const chooseModel = (studio: StudioType, key: string) => {
    setSelectedModel(key);
    const next = findMediaModel(studio, key);
    if (next?.durations && !next.durations.includes(duration)) setDuration(next.durations[0]);
  };

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // Load history
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    fetchStudioHistory(user.id, activeStudio === 'agent' ? 'text' : activeStudio, 30).then((rows) => { if (!cancelled) setHistory(rows); });
    return () => { cancelled = true; };
  }, [user, activeStudio]);

  const clearOutput = () => {
    setOutput('');
    setOutputUrl('');
    setOutputItems([]);
    setErrorMsg('');
    setGenerationId(undefined);
    setLastRun(null);
  };

  const changeStudio = (studio: StudioType) => {
    clearOutput();
    setPromptError('');
    setPreviousPrompt(null);
    setSearchQuery('');
    if (studio !== 'agent') chooseModel(studio, DEFAULT_MEDIA_MODEL[studio]);
    setActiveStudio(studio);
  };

  const tokenCost = TOKEN_COST[activeStudio];
  const canGenerate = tokenBank >= tokenCost;
  const needsStartImage = activeStudio === 'video' && videoMode === 'image-to-video' && !referenceImage;

  const handleReferenceImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      toast({ title: 'Image too large', description: 'Max size is 4MB.', variant: 'destructive' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = (reader.result as string).split(',')[1];
      setReferenceImage(base64);
      setReferenceImageName(file.name);
    };
    reader.readAsDataURL(file);
  };

  const clearReferenceImage = () => {
    setReferenceImage(null);
    setReferenceImageName('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const showResult = async (first: MediaResult, run: LastRun, studio: StudioType) => {
    if (!user) return;
    let result: MediaResult | null = first;
    if (first.status === 'pending' && first.jobId) {
      refreshProfile(); // the tokens are already taken
      result = await waitForMediaJob(first.jobId, () => mounted.current);
    }
    if (!result || !mounted.current) return;
    if (!result.success) {
      setErrorMsg(result.error ?? 'Generation failed');
      await refreshProfile();
      return;
    }

    setOutput(result.text ?? '');
    setOutputItems(result.items ?? []);
    setOutputUrl(result.imageUrl ?? result.videoUrl ?? result.audioUrl ?? '');
    setGenerationId(result.generationId);
    setLastRun(run);
    toast(result.warning
      ? { title: 'Done, but not saved to history', description: result.warning, variant: 'destructive' }
      : { title: 'Generation complete', description: `${result.tokensUsed ?? TOKEN_COST[studio]} tokens used` });
    await refreshProfile();
    setHistory(await fetchStudioHistory(user.id, studio === 'agent' ? 'text' : studio, 30));
  };

  // Continue with a file that was still being made when the page was closed
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase.from('media_jobs')
        .select('id, kind, prompt, platform, content_type')
        .eq('user_id', user.id).eq('status', 'pending')
        .order('created_at', { ascending: false }).limit(1);
      if (error) { console.error('[AI Studio] Could not load open jobs:', error.message); return; }
      const job = data?.[0];
      if (!job || cancelled || busy.current) return;
      busy.current = true;
      changeStudio(job.kind as StudioType);
      setLoading(true);
      try {
        await showResult(
          { success: true, status: 'pending', jobId: job.id },
          { prompt: job.prompt, platform: job.platform, contentType: job.content_type },
          job.kind as StudioType,
        );
      } finally {
        busy.current = false;
        setLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // Only when the user is known, not on every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const handleGenerate = async () => {
    if (!prompt.trim() || !canGenerate || !user || needsStartImage || busy.current) return;
    busy.current = true;
    setLoading(true);
    clearOutput();

    const contentType = activeStudio === 'image' ? 'ai_image'
      : activeStudio === 'video' ? 'video_concept'
      : activeStudio === 'audio' ? 'description'
      : selectedTool ?? 'post';
    const common = { prompt, contentType, platform, userId: user.id, workspaceId: workspace?.id };

    try {
      const result = activeStudio === 'agent'
        ? await studioGenerate({
          ...common, studioType: 'text', tone,
          keywords: keywords.trim() || undefined,
          brandVoice: brandVoice.trim() || undefined,
          agentType: selectedTool ? undefined : selectedAgent,
        })
        : activeStudio === 'image'
        ? await studioGenerate({
          ...common, studioType: 'image', falModelId: selectedModel, imageSize, seed,
          guidanceScale: model?.hasGuidance ? guidanceScale : undefined,
          negativePrompt: negativePrompt.trim() || undefined,
          referenceImageBase64: model?.imageEndpoint ? referenceImage ?? undefined : undefined,
        })
        : activeStudio === 'video'
        ? await studioGenerate({
          ...common, studioType: 'video', falModelId: selectedModel, duration,
          aspectRatio: model?.aspectRatios ? aspectRatio : undefined,
          referenceImageBase64: videoMode === 'image-to-video' ? referenceImage ?? undefined : undefined,
        })
        : await studioGenerate({
          ...common, studioType: 'audio', falModelId: selectedModel, speed, voice,
        });

      await showResult(result, { prompt, platform, contentType }, activeStudio);
    } catch (err: any) {
      setErrorMsg(err.message ?? 'Unexpected error');
    } finally {
      busy.current = false;
      setLoading(false);
    }
  };

  const handleImprove = async () => {
    if (!prompt.trim() || !user || improving) return;
    setImproving(true);
    setPromptError('');
    try {
      const result = await studioGenerate({
        prompt, platform, userId: user.id, workspaceId: workspace?.id,
        contentType: 'improve_prompt', studioType: 'text',
        promptFor: activeStudio === 'agent' ? 'text' : activeStudio,
      });
      if (!result.success || !result.text) {
        setPromptError(result.error ?? 'Could not improve the prompt');
        return;
      }
      setPreviousPrompt(prompt);
      setPrompt(result.text);
      await refreshProfile();
    } catch (err: any) {
      setPromptError(err.message ?? 'Could not improve the prompt');
    } finally {
      setImproving(false);
    }
  };

  const handleCopy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(text);
    setTimeout(() => setCopied(''), 2000);
    toast({ title: 'Copied to clipboard' });
  };

  const handleSaveLibrary = async () => {
    if (!user || !lastRun) return;
    if (outputUrl && !generationId) {
      toast({ title: 'Could not save', description: 'This file has no history record. Please download it instead.', variant: 'destructive' });
      return;
    }
    const { error } = await saveToStudioLibrary({
      userId: user.id,
      workspaceId: workspace?.id,
      content: output || lastRun.prompt,
      title: lastRun.prompt.slice(0, 60),
      platform: lastRun.platform,
      contentType: lastRun.contentType,
      generationId,
      tags: [lastRun.platform, lastRun.contentType],
    });
    if (error) toast({ title: 'Could not save to the library', description: error.message, variant: 'destructive' });
    else toast({ title: 'Saved to library' });
  };

  const handleSaveDraft = async () => {
    if (!user || !lastRun || !output) return;
    const { error } = await saveToDrafts({
      userId: user.id,
      workspaceId: workspace?.id,
      content: output,
      title: lastRun.prompt.slice(0, 60),
      platform: lastRun.platform,
      contentType: lastRun.contentType,
      generationId,
    });
    if (error) toast({ title: 'Could not save the draft', description: error.message, variant: 'destructive' });
    else toast({ title: 'Saved to drafts' });
  };

  const handleUseInPost = async () => {
    if (!user || !lastRun || !output) return;
    const { data, error } = await saveToDrafts({
      userId: user.id,
      workspaceId: workspace?.id,
      content: output,
      title: lastRun.prompt.slice(0, 60),
      platform: lastRun.platform,
      contentType: lastRun.contentType,
      generationId,
    });
    if (error || !data) { toast({ title: 'Could not open the composer', description: error?.message ?? 'The draft was not saved.', variant: 'destructive' }); return; }
    router.push(`/dashboard/publish/compose?draft=${encodeURIComponent(data.id)}`);
  };

  const selected = selectedTool ? TEXT_TOOLS.find((t) => t.id === selectedTool) : AGENTS.find((a) => a.id === selectedAgent);

  const improvePanel = (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={handleImprove}
          disabled={!prompt.trim() || improving || loading || tokenBank < TOKEN_COST.agent}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/5 text-xs text-gray-300 hover:bg-white/10 hover:text-white transition-all disabled:opacity-50"
        >
          {improving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
          {improving ? 'Improving...' : `Improve prompt · ${TOKEN_COST.agent} tokens`}
        </button>
        {previousPrompt !== null && !improving && (
          <button
            type="button"
            onClick={() => { setPrompt(previousPrompt); setPreviousPrompt(null); }}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-gray-400 hover:text-white"
          >
            <Undo2 className="w-3 h-3" />Undo
          </button>
        )}
      </div>
      {promptError && <p role="alert" className="text-xs text-red-400">{promptError}</p>}
    </div>
  );

  // ── Render Icon helper ──────────────────────────────────────
  const renderIcon = (name: string, className?: string) => {
    const Icon = ICON_MAP[name] ?? Sparkles;
    return <Icon className={className} />;
  };

  return (
    <div className="min-h-screen bg-[#0a0a0f] text-gray-100">
      {/* Top bar */}
      <div className="sticky top-0 z-30 backdrop-blur-xl bg-[#0a0a0f]/80 border-b border-white/5">
        <div className="flex items-center justify-between px-4 lg:px-8 py-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-cyan-400 flex items-center justify-center">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-white">AI Studio</h1>
              <p className="text-xs text-gray-500">Text, image, video and audio</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/5 border border-white/10">
              <Zap className="w-3.5 h-3.5 text-cyan-400" />
              <span className="text-sm font-semibold text-cyan-300">{tokenBank.toLocaleString()}</span>
              <span className="text-xs text-gray-500">tokens</span>
            </div>
            <Link href="/billing">
              <Button size="sm" variant="outline" className="h-8 text-xs border-white/10 bg-white/5 text-gray-300 hover:bg-white/10">
                Upgrade
              </Button>
            </Link>
          </div>
        </div>
      </div>

      {/* Studio tabs */}
      <div className="px-4 lg:px-8 pt-4">
        <Tabs value={activeStudio} onValueChange={(v) => changeStudio(v as StudioType)}>
          <TabsList className="bg-white/5 border border-white/10 rounded-xl p-1 h-auto">
            <TabsTrigger value="agent" disabled={loading || improving} className="data-[state=active]:bg-white/10 data-[state=active]:text-white text-gray-400 rounded-lg px-4 py-2 text-sm font-medium transition-all">
              <Bot className="w-4 h-4 mr-2" />Text Studio
            </TabsTrigger>
            <TabsTrigger value="image" disabled={loading || improving} className="data-[state=active]:bg-white/10 data-[state=active]:text-white text-gray-400 rounded-lg px-4 py-2 text-sm font-medium transition-all">
              <ImageIcon className="w-4 h-4 mr-2" />Image Studio
            </TabsTrigger>
            <TabsTrigger value="video" disabled={loading || improving} className="data-[state=active]:bg-white/10 data-[state=active]:text-white text-gray-400 rounded-lg px-4 py-2 text-sm font-medium transition-all">
              <Video className="w-4 h-4 mr-2" />Video Studio
            </TabsTrigger>
            <TabsTrigger value="audio" disabled={loading || improving} className="data-[state=active]:bg-white/10 data-[state=active]:text-white text-gray-400 rounded-lg px-4 py-2 text-sm font-medium transition-all">
              <Music className="w-4 h-4 mr-2" />Audio Studio
            </TabsTrigger>
          </TabsList>

          {/* ═══════════════ AGENT STUDIO ═══════════════ */}
          <TabsContent value="agent" className="mt-4">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Agent grid */}
              <div className="lg:col-span-1 space-y-3 max-h-[calc(100vh-200px)] overflow-y-auto pr-2">
                <div className="grid grid-cols-2 gap-2">
                  {TEXT_TOOLS.map((tool) => (
                    <button
                      key={tool.id}
                      onClick={() => { setSelectedTool(tool.id); setSelectedAgent(''); }}
                      className={`p-3 rounded-xl border transition-all text-left ${
                        selectedTool === tool.id
                          ? 'bg-white/10 border-white/20'
                          : 'bg-white/[0.02] border-white/5 hover:bg-white/5 hover:border-white/10'
                      }`}
                    >
                      <p className="text-sm font-semibold text-gray-200 flex items-center gap-2">{renderIcon(tool.icon, 'w-4 h-4 text-cyan-400')}{tool.name}</p>
                      <p className="text-xs text-gray-500 mt-0.5">{tool.description}</p>
                    </button>
                  ))}
                </div>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
                  <Input
                    placeholder="Search agents..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="bg-white/5 border-white/10 text-gray-200 placeholder-gray-600 pl-9 h-9"
                  />
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {AGENTS.filter((a) => !searchQuery || a.name.toLowerCase().includes(searchQuery.toLowerCase()) || a.description.toLowerCase().includes(searchQuery.toLowerCase())).map((agent) => (
                    <button
                      key={agent.id}
                      onClick={() => { setSelectedAgent(agent.id); setSelectedTool(null); setSearchQuery(''); }}
                      className={`flex items-start gap-3 p-3 rounded-xl border transition-all text-left ${
                        selectedAgent === agent.id
                          ? 'bg-white/10 border-white/20'
                          : 'bg-white/[0.02] border-white/5 hover:bg-white/5 hover:border-white/10'
                      }`}
                    >
                      <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-blue-500/20 to-cyan-400/10 flex items-center justify-center flex-shrink-0">
                        {renderIcon(agent.icon, 'w-4.5 h-4.5 text-cyan-400')}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-200">{agent.name}</p>
                        <p className="text-xs text-gray-500 mt-0.5 line-clamp-2">{agent.description}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Agent workspace */}
              <div className="lg:col-span-2 space-y-4">
                {/* Floating glass panel */}
                <div className="rounded-2xl bg-white/[0.03] border border-white/10 backdrop-blur-xl p-5 space-y-4">
                  {selected && (
                    <div className="flex items-center gap-3 pb-3 border-b border-white/5">
                      <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500/20 to-cyan-400/10 flex items-center justify-center">
                        {renderIcon(selected.icon, 'w-5 h-5 text-cyan-400')}
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-white">{selected.name}</p>
                        <p className="text-xs text-gray-500">{selected.description}</p>
                      </div>
                    </div>
                  )}

                  {/* Platform + tone */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label className="text-xs text-gray-400 mb-1.5 block">Platform</Label>
                      <Select value={platform} onValueChange={setPlatform}>
                        <SelectTrigger className="bg-white/5 border-white/10 text-gray-200 h-9 text-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {STUDIO_PLATFORMS.map((p) => (
                            <SelectItem key={p.value} value={p.value} className="text-sm">{p.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-xs text-gray-400 mb-1.5 block">Tone</Label>
                      <Select value={tone} onValueChange={setTone}>
                        <SelectTrigger className="bg-white/5 border-white/10 text-gray-200 h-9 text-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {['Professional', 'Casual', 'Humorous', 'Inspirational', 'Authoritative', 'Friendly', 'Urgent', 'Educational', 'Storytelling', 'Minimalist'].map((t) => (
                            <SelectItem key={t} value={t} className="text-sm">{t}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {/* Prompt */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <Label className="text-sm font-semibold text-gray-300">Brief / Instructions</Label>
                      <span className="text-xs text-gray-600">{prompt.length} chars</span>
                    </div>
                    <Textarea
                      placeholder="What is it about? Include the facts you want mentioned."
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      maxLength={4000}
                      disabled={improving}
                      rows={4}
                      className="bg-white/5 border-white/10 text-gray-200 placeholder-gray-600 resize-none text-sm rounded-xl"
                    />
                  </div>

                  {improvePanel}

                  <div>
                    <Label className="text-xs text-gray-400 mb-1.5 block">Keywords to include (optional)</Label>
                    <Input
                      placeholder="e.g. arabica, cold brew"
                      value={keywords}
                      maxLength={500}
                      onChange={(e) => setKeywords(e.target.value)}
                      className="bg-white/5 border-white/10 text-gray-200 placeholder-gray-600 h-9 text-sm rounded-xl"
                    />
                  </div>

                  {/* Brand voice */}
                  <div>
                    <Label className="text-xs text-gray-400 mb-1.5 block">Brand Voice (optional)</Label>
                    <Input
                      placeholder="e.g. Bold, innovative, witty..."
                      value={brandVoice}
                      maxLength={500}
                      onChange={(e) => setBrandVoice(e.target.value)}
                      className="bg-white/5 border-white/10 text-gray-200 placeholder-gray-600 h-9 text-sm rounded-xl"
                    />
                  </div>

                  <Button
                    onClick={handleGenerate}
                    disabled={!prompt.trim() || !canGenerate || loading || improving || !selected}
                    className="w-full h-11 bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-white font-medium rounded-xl transition-all"
                  >
                    {loading ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Generating...</> : <><Sparkles className="w-4 h-4 mr-2" />Generate · {tokenCost} tokens</>}
                  </Button>
                </div>

                {/* Output */}
                {loading ? (
                  <div className="rounded-2xl bg-white/[0.02] border border-white/5 p-8 flex flex-col items-center gap-3">
                    <div className="relative w-12 h-12">
                      <div className="absolute inset-0 rounded-full border-2 border-white/5 border-t-cyan-400 animate-spin" />
                      <div className="absolute inset-3 rounded-full border-2 border-white/5 border-t-blue-400/40 animate-spin" style={{ animationDuration: '1.5s', animationDirection: 'reverse' }} />
                    </div>
                    <p className="text-sm text-gray-400 animate-pulse">Generating...</p>
                  </div>
                ) : errorMsg ? (
                  <div className="rounded-2xl bg-red-500/5 border border-red-500/10 p-4 flex items-start gap-3">
                    <AlertCircle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-red-300">Generation failed</p>
                      <p className="text-xs text-red-400/70 mt-1">{errorMsg}</p>
                    </div>
                  </div>
                ) : output ? (
                  <div className="rounded-2xl bg-white/[0.03] border border-white/10 backdrop-blur-xl p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-semibold text-gray-300">Result <span className="text-xs font-normal text-gray-500">· {output.length} characters</span></p>
                      <div className="flex gap-1.5">
                        <Button variant="ghost" size="sm" className="h-7 text-xs gap-1 text-gray-400 hover:text-white" onClick={() => handleCopy(output)}>
                          {copied === output ? <><Check className="w-3 h-3 text-green-400" />Copied</> : <><Copy className="w-3 h-3" />{outputItems.length > 1 ? 'Copy all' : 'Copy'}</>}
                        </Button>
                        <Button variant="ghost" size="sm" className="h-7 text-xs gap-1 text-gray-400 hover:text-white" onClick={handleUseInPost}>
                          <Share2 className="w-3 h-3" />Use in post
                        </Button>
                        <Button variant="ghost" size="sm" className="h-7 text-xs gap-1 text-gray-400 hover:text-white" onClick={handleSaveDraft}>
                          <FileText className="w-3 h-3" />Save as draft
                        </Button>
                        <Button variant="ghost" size="sm" className="h-7 text-xs gap-1 text-gray-400 hover:text-white" onClick={handleSaveLibrary}>
                          <BookmarkPlus className="w-3 h-3" />Save to library
                        </Button>
                      </div>
                    </div>
                    {lastRun?.contentType === 'title' && outputItems.length > 0 ? (
                      <ul className="space-y-2">
                        {outputItems.map((item) => (
                          <li key={item} className="flex items-start gap-3 bg-white/[0.02] rounded-xl px-4 py-3 text-sm text-gray-300">
                            <span className="flex-1">{item}</span>
                            <button onClick={() => handleCopy(item)} aria-label="Copy this title" className="text-gray-500 hover:text-white">
                              {copied === item ? <Check className="w-4 h-4 text-green-400" /> : <Copy className="w-4 h-4" />}
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div className="bg-white/[0.02] rounded-xl p-4 text-sm text-gray-300 whitespace-pre-wrap leading-relaxed min-h-[120px]">
                        {output}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-2xl bg-white/[0.02] border border-white/5 p-8 flex flex-col items-center gap-3">
                    <div className="w-12 h-12 rounded-xl bg-white/5 flex items-center justify-center">
                      <Bot className="w-6 h-6 text-gray-700" />
                    </div>
                    <p className="text-sm text-gray-600">Choose a tool or an agent, then describe what you need</p>
                  </div>
                )}

                {user && (
                  <PostingTimes
                    userId={user.id}
                    workspaceId={workspace?.id}
                    platform={platform}
                    platformLabel={STUDIO_PLATFORMS.find((p) => p.value === platform)?.label ?? platform}
                  />
                )}
              </div>
            </div>
          </TabsContent>

          {/* ═══════════════ IMAGE STUDIO ═══════════════ */}
          <TabsContent value="image" className="mt-4">
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
              {/* Controls panel */}
              <div className="lg:col-span-2 space-y-4 max-h-[calc(100vh-200px)] overflow-y-auto pr-2">
                <div className="rounded-2xl bg-white/[0.03] border border-white/10 backdrop-blur-xl p-5 space-y-4">
                  {/* Model selector */}
                  <div>
                    <Label className="text-sm font-semibold text-gray-300 mb-2 block">Model</Label>
                    <div className="grid grid-cols-2 gap-2">
                      {models.map((m) => (
                        <button
                          key={m.key}
                          onClick={() => chooseModel('image', m.key)}
                          className={`p-2.5 rounded-xl border text-left transition-all ${
                            selectedModel === m.key
                              ? 'bg-white/10 border-white/20'
                              : 'bg-white/[0.02] border-white/5 hover:bg-white/5'
                          }`}
                        >
                          <p className="text-xs font-semibold text-gray-200">{m.name}</p>
                          <p className="text-[10px] text-gray-500 mt-0.5 line-clamp-1">{m.description}</p>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Prompt */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <Label className="text-sm font-semibold text-gray-300">Prompt</Label>
                      <span className="text-xs text-gray-600">{prompt.length} chars</span>
                    </div>
                    <Textarea
                      placeholder="Describe the image you want to create..."
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      maxLength={4000}
                      disabled={improving}
                      rows={4}
                      className="bg-white/5 border-white/10 text-gray-200 placeholder-gray-600 resize-none text-sm rounded-xl"
                    />
                  </div>

                  {improvePanel}

                  <div>
                    <Label className="text-xs text-gray-400 mb-1.5 block">Add style words to the prompt</Label>
                    <div className="flex flex-wrap gap-1.5">
                      {STYLE_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.words}
                          disabled={!prompt.trim() || improving || prompt.includes(preset.words)}
                          onClick={() => setPrompt((current) => `${current.trim()}, ${preset.words}`)}
                          className="px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/5 text-xs text-gray-400 hover:bg-white/10 hover:text-white transition-all disabled:opacity-50"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Aspect ratio */}
                  <div>
                    <Label className="text-xs text-gray-400 mb-2 block">Aspect Ratio</Label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {ASPECT_RATIOS.map((ar) => (
                        <button
                          key={ar.value}
                          onClick={() => setImageSize(ar.value)}
                          className={`p-2 rounded-lg border text-xs font-medium transition-all ${
                            imageSize === ar.value
                              ? 'bg-white/10 border-white/20 text-white'
                              : 'bg-white/[0.02] border-white/5 text-gray-500 hover:bg-white/5'
                          }`}
                        >
                          <div className="font-semibold">{ar.label}</div>
                          <div className="text-[10px] opacity-60">{ar.dims}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Advanced toggle */}
                  <button onClick={() => setShowAdvanced(!showAdvanced)} className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-300 transition-colors">
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showAdvanced ? 'rotate-180' : ''}`} />
                    Advanced controls
                  </button>

                  {showAdvanced && (
                    <div className="space-y-3 pt-2 border-t border-white/5">
                      {/* Negative prompt */}
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <Label className="text-xs text-gray-400">Negative Prompt</Label>
                          <button type="button" onClick={() => setNegativePrompt(COMMON_NEGATIVES)} className="text-xs text-gray-500 hover:text-white">Use common list</button>
                        </div>
                        <Textarea
                          placeholder="What to avoid..."
                          value={negativePrompt}
                          onChange={(e) => setNegativePrompt(e.target.value)}
                          maxLength={1000}
                          rows={2}
                          className="bg-white/5 border-white/10 text-gray-200 placeholder-gray-600 resize-none text-xs rounded-lg"
                        />
                      </div>
                      {/* Guidance scale */}
                      {model?.hasGuidance && (
                        <div>
                          <div className="flex justify-between mb-1.5">
                            <Label className="text-xs text-gray-400">Guidance Scale</Label>
                            <span className="text-xs text-cyan-400">{guidanceScale.toFixed(1)}</span>
                          </div>
                          <Slider value={[guidanceScale]} min={1} max={20} step={0.5} onValueChange={(v) => setGuidanceScale(v[0])} />
                        </div>
                      )}
                      {/* Seed */}
                      <div>
                        <Label className="text-xs text-gray-400 mb-1.5 block">Seed (optional)</Label>
                        <Input
                          type="number"
                          placeholder="Random"
                          value={seed ?? ''}
                          onChange={(e) => setSeed(e.target.value ? parseInt(e.target.value) : undefined)}
                          className="bg-white/5 border-white/10 text-gray-200 placeholder-gray-600 h-8 text-xs rounded-lg"
                        />
                      </div>
                      {/* Reference image */}
                      {model?.imageEndpoint && (
                        <div>
                          <Label className="text-xs text-gray-400 mb-1.5 block">Reference Image (optional)</Label>
                          {referenceImage ? (
                            <div className="flex items-center gap-2 p-2 bg-white/5 border border-white/10 rounded-lg">
                              <ImageIcon className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" />
                              <span className="text-xs text-gray-300 flex-1 truncate">{referenceImageName}</span>
                              <button onClick={clearReferenceImage} className="text-gray-500 hover:text-white"><X className="w-3.5 h-3.5" /></button>
                            </div>
                          ) : (
                            <button
                              onClick={() => fileInputRef.current?.click()}
                              className="w-full flex items-center justify-center gap-2 p-3 border-2 border-dashed border-white/10 rounded-lg text-xs text-gray-500 hover:border-white/20 hover:text-gray-300 transition-colors"
                            >
                              <Upload className="w-3.5 h-3.5" />Upload reference (max 4MB)
                            </button>
                          )}
                          <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleReferenceImageUpload} />
                        </div>
                      )}
                    </div>
                  )}

                  <Button
                    onClick={handleGenerate}
                    disabled={!prompt.trim() || !canGenerate || loading || improving || needsStartImage}
                    className="w-full h-11 bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-white font-medium rounded-xl"
                  >
                    {loading ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Generating...</> : <><ImageIcon className="w-4 h-4 mr-2" />Generate Image · {tokenCost} tokens</>}
                  </Button>
                </div>
              </div>

              {/* Output + History */}
              <div className="lg:col-span-3 space-y-4">
                {loading ? (
                  <div className="rounded-2xl bg-white/[0.02] border border-white/5 p-12 flex flex-col items-center gap-4">
                    <div className="relative w-14 h-14">
                      <div className="absolute inset-0 rounded-full border-2 border-white/5 border-t-cyan-400 animate-spin" />
                      <div className="absolute inset-3 rounded-full border-2 border-white/5 border-t-blue-400/40 animate-spin" style={{ animationDuration: '1.5s', animationDirection: 'reverse' }} />
                    </div>
                    <p className="text-sm text-gray-400 animate-pulse">Generating...</p>
                    <p className="text-xs text-gray-600">Image generation may take 5-15 seconds</p>
                  </div>
                ) : errorMsg ? (
                  <div className="rounded-2xl bg-red-500/5 border border-red-500/10 p-4 flex items-start gap-3">
                    <AlertCircle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />
                    <div><p className="text-sm font-semibold text-red-300">Generation failed</p><p className="text-xs text-red-400/70 mt-1">{errorMsg}</p></div>
                  </div>
                ) : outputUrl ? (
                  <div className="rounded-2xl bg-white/[0.03] border border-white/10 backdrop-blur-xl overflow-hidden">
                    <img src={outputUrl} alt="AI Generated" className="w-full object-cover" />
                    <div className="p-4 flex gap-2">
                      <Button variant="outline" size="sm" className="flex-1 h-9 text-xs border-white/10 bg-white/5 text-gray-300 hover:bg-white/10" asChild>
                        <a href={outputUrl} download target="_blank" rel="noopener noreferrer"><Download className="w-3.5 h-3.5 mr-1.5" />Download</a>
                      </Button>
                      <Button size="sm" className="flex-1 h-9 text-xs bg-gradient-to-r from-blue-600 to-cyan-500 text-white" onClick={handleSaveLibrary}>
                        <BookmarkPlus className="w-3.5 h-3.5 mr-1.5" />Save
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-white/[0.02] border border-white/5 p-12 flex flex-col items-center gap-3">
                    <div className="w-14 h-14 rounded-xl bg-white/5 flex items-center justify-center">
                      <ImageIcon className="w-7 h-7 text-gray-700" />
                    </div>
                    <p className="text-sm text-gray-600">Your generated images will appear here</p>
                    <p className="text-xs text-gray-700">Write a prompt and hit generate</p>
                  </div>
                )}

                {/* History strip */}
                {history.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-sm font-semibold text-gray-400 flex items-center gap-2"><History className="w-4 h-4" />Recent</h3>
                      <button onClick={() => setShowHistory(!showHistory)} className="text-xs text-gray-500 hover:text-white">{showHistory ? 'Hide' : 'Show all'}</button>
                    </div>
                    <div className={`grid grid-cols-3 sm:grid-cols-4 gap-2 ${showHistory ? '' : 'max-h-32 overflow-hidden'}`}>
                      {history.map((gen) => (
                        <div key={gen.id} className="rounded-xl bg-white/[0.02] border border-white/5 p-2 cursor-pointer hover:border-white/10 transition-all group" onClick={() => {
                          if (loading || improving) return;
                          clearOutput();
                          setOutput(gen.output ?? '');
                          setOutputUrl(gen.output_url ?? '');
                          setPrompt(gen.prompt);
                          setGenerationId(gen.id);
                          setLastRun({ prompt: gen.prompt, platform: gen.platform, contentType: gen.content_type });
                        }}>
                          {gen.output_url ? (
                            <img src={gen.output_url} alt="" className="w-full h-20 object-cover rounded-lg" />
                          ) : (
                            <div className="w-full h-20 bg-white/5 rounded-lg flex items-center justify-center"><FileText className="w-4 h-4 text-gray-700" /></div>
                          )}
                          <p className="text-[10px] text-gray-600 mt-1.5 line-clamp-1">{gen.prompt}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </TabsContent>

          {/* ═══════════════ VIDEO STUDIO ═══════════════ */}
          <TabsContent value="video" className="mt-4">
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
              <div className="lg:col-span-2 space-y-4 max-h-[calc(100vh-200px)] overflow-y-auto pr-2">
                <div className="rounded-2xl bg-white/[0.03] border border-white/10 backdrop-blur-xl p-5 space-y-4">
                  {/* Mode toggle */}
                  <div className="flex gap-2">
                    <button onClick={() => setVideoMode('text-to-video')} className={`flex-1 p-2.5 rounded-xl border text-xs font-medium transition-all ${videoMode === 'text-to-video' ? 'bg-white/10 border-white/20 text-white' : 'bg-white/[0.02] border-white/5 text-gray-500'}`}>
                      Text to Video
                    </button>
                    <button onClick={() => setVideoMode('image-to-video')} className={`flex-1 p-2.5 rounded-xl border text-xs font-medium transition-all ${videoMode === 'image-to-video' ? 'bg-white/10 border-white/20 text-white' : 'bg-white/[0.02] border-white/5 text-gray-500'}`}>
                      Image to Video
                    </button>
                  </div>

                  {/* Model selector */}
                  <div>
                    <Label className="text-sm font-semibold text-gray-300 mb-2 block">Model</Label>
                    <Select value={selectedModel} onValueChange={(key) => chooseModel('video', key)}>
                      <SelectTrigger className="bg-white/5 border-white/10 text-gray-200 h-9 text-sm rounded-xl"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {models.map((m) => (
                          <SelectItem key={m.key} value={m.key} className="text-sm">{m.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Prompt */}
                  <div>
                    <Label className="text-sm font-semibold text-gray-300 mb-2 block">Prompt</Label>
                    <Textarea
                      placeholder="Describe the video scene..."
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      maxLength={4000}
                      disabled={improving}
                      rows={4}
                      className="bg-white/5 border-white/10 text-gray-200 placeholder-gray-600 resize-none text-sm rounded-xl"
                    />
                  </div>

                  {improvePanel}

                  {/* Aspect ratio: a start image sets the shape itself */}
                  {videoMode === 'text-to-video' && model?.aspectRatios && (
                    <div>
                      <Label className="text-xs text-gray-400 mb-2 block">Aspect Ratio</Label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {ASPECT_RATIOS.filter((ar) => model.aspectRatios!.includes(ar.value)).map((ar) => (
                          <button key={ar.value} onClick={() => setAspectRatio(ar.value)} className={`p-2 rounded-lg border text-xs font-medium transition-all ${aspectRatio === ar.value ? 'bg-white/10 border-white/20 text-white' : 'bg-white/[0.02] border-white/5 text-gray-500'}`}>
                            {ar.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Duration */}
                  <div>
                    <Label className="text-xs text-gray-400 mb-2 block">Duration</Label>
                    <div className="flex gap-1.5">
                      {model?.durations?.map((d) => (
                        <button key={d} onClick={() => setDuration(d)} className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-all ${duration === d ? 'bg-white/10 border-white/20 text-white' : 'bg-white/[0.02] border-white/5 text-gray-500'}`}>
                          {d}s
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Image upload for i2v */}
                  {videoMode === 'image-to-video' && (
                    <div>
                      <Label className="text-xs text-gray-400 mb-1.5 block">Start Image</Label>
                      {referenceImage ? (
                        <div className="flex items-center gap-2 p-2 bg-white/5 border border-white/10 rounded-lg">
                          <ImageIcon className="w-3.5 h-3.5 text-cyan-400" />
                          <span className="text-xs text-gray-300 flex-1 truncate">{referenceImageName}</span>
                          <button onClick={clearReferenceImage} className="text-gray-500"><X className="w-3.5 h-3.5" /></button>
                        </div>
                      ) : (
                        <button onClick={() => fileInputRef.current?.click()} className="w-full flex items-center justify-center gap-2 p-3 border-2 border-dashed border-white/10 rounded-lg text-xs text-gray-500 hover:border-white/20">
                          <Upload className="w-3.5 h-3.5" />Upload start frame
                        </button>
                      )}
                      <input ref={fileInputRef} type="file" accept="image/jpeg,image/png" className="hidden" onChange={handleReferenceImageUpload} />
                    </div>
                  )}

                  <Button onClick={handleGenerate} disabled={!prompt.trim() || !canGenerate || loading || improving || needsStartImage} className="w-full h-11 bg-gradient-to-r from-purple-600 to-pink-500 hover:from-purple-500 hover:to-pink-400 text-white font-medium rounded-xl">
                    {loading ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Generating...</> : <><Video className="w-4 h-4 mr-2" />Generate Video · {tokenCost} tokens</>}
                  </Button>
                </div>
              </div>

              <div className="lg:col-span-3 space-y-4">
                {loading ? (
                  <div className="rounded-2xl bg-white/[0.02] border border-white/5 p-12 flex flex-col items-center gap-4">
                    <div className="relative w-14 h-14">
                      <div className="absolute inset-0 rounded-full border-2 border-white/5 border-t-purple-400 animate-spin" />
                      <div className="absolute inset-3 rounded-full border-2 border-white/5 border-t-pink-400/40 animate-spin" style={{ animationDuration: '1.5s', animationDirection: 'reverse' }} />
                    </div>
                    <p className="text-sm text-gray-400 animate-pulse">Generating...</p>
                    <p className="text-xs text-gray-600">This can take a few minutes. You can leave this page: the video will be in your history when it is ready.</p>
                  </div>
                ) : errorMsg ? (
                  <div className="rounded-2xl bg-red-500/5 border border-red-500/10 p-4 flex items-start gap-3">
                    <AlertCircle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />
                    <div><p className="text-sm font-semibold text-red-300">Generation failed</p><p className="text-xs text-red-400/70 mt-1">{errorMsg}</p></div>
                  </div>
                ) : outputUrl ? (
                  <div className="rounded-2xl bg-white/[0.03] border border-white/10 backdrop-blur-xl overflow-hidden">
                    <video src={outputUrl} controls className="w-full" />
                    <div className="p-4 flex gap-2">
                      <Button variant="outline" size="sm" className="flex-1 h-9 text-xs border-white/10 bg-white/5 text-gray-300" asChild>
                        <a href={outputUrl} download target="_blank" rel="noopener noreferrer"><Download className="w-3.5 h-3.5 mr-1.5" />Download</a>
                      </Button>
                      <Button size="sm" className="flex-1 h-9 text-xs bg-gradient-to-r from-purple-600 to-pink-500 text-white" onClick={handleSaveLibrary}><BookmarkPlus className="w-3.5 h-3.5 mr-1.5" />Save</Button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-white/[0.02] border border-white/5 p-12 flex flex-col items-center gap-3">
                    <div className="w-14 h-14 rounded-xl bg-white/5 flex items-center justify-center"><Video className="w-7 h-7 text-gray-700" /></div>
                    <p className="text-sm text-gray-600">Your generated videos will appear here</p>
                  </div>
                )}
              </div>
            </div>
          </TabsContent>

          {/* ═══════════════ AUDIO STUDIO ═══════════════ */}
          <TabsContent value="audio" className="mt-4">
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
              <div className="lg:col-span-2 space-y-4 max-h-[calc(100vh-200px)] overflow-y-auto pr-2">
                <div className="rounded-2xl bg-white/[0.03] border border-white/10 backdrop-blur-xl p-5 space-y-4">
                  {/* Model selector */}
                  <div>
                    <Label className="text-sm font-semibold text-gray-300 mb-2 block">Model</Label>
                    <Select value={selectedModel} onValueChange={(key) => chooseModel('audio', key)}>
                      <SelectTrigger className="bg-white/5 border-white/10 text-gray-200 h-9 text-sm rounded-xl"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {models.map((m) => (
                          <SelectItem key={m.key} value={m.key} className="text-sm">{m.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Text input */}
                  <div>
                    <Label className="text-sm font-semibold text-gray-300 mb-2 block">Text / Script</Label>
                    <Textarea
                      placeholder="Enter the text you want to turn into speech..."
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      maxLength={4000}
                      disabled={improving}
                      rows={5}
                      className="bg-white/5 border-white/10 text-gray-200 placeholder-gray-600 resize-none text-sm rounded-xl"
                    />
                  </div>

                  {improvePanel}

                  {/* Voice */}
                  <div>
                    <Label className="text-xs text-gray-400 mb-1.5 block">Voice</Label>
                    <Select value={voice} onValueChange={setVoice}>
                      <SelectTrigger className="bg-white/5 border-white/10 text-gray-200 h-9 text-sm rounded-xl"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {MEDIA_VOICES.map((v) => (
                          <SelectItem key={v} value={v} className="text-sm">{v}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Speed */}
                  <div>
                    <div className="flex justify-between mb-1.5">
                      <Label className="text-xs text-gray-400">Speaking Speed</Label>
                      <span className="text-xs text-cyan-400">{speed.toFixed(1)}x</span>
                    </div>
                    <Slider value={[speed]} min={SPEECH_SPEED.min} max={SPEECH_SPEED.max} step={0.1} onValueChange={(v) => setSpeed(v[0])} />
                  </div>

                  <Button onClick={handleGenerate} disabled={!prompt.trim() || !canGenerate || loading || improving || needsStartImage} className="w-full h-11 bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white font-medium rounded-xl">
                    {loading ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Generating...</> : <><Music className="w-4 h-4 mr-2" />Generate Audio · {tokenCost} tokens</>}
                  </Button>
                </div>
              </div>

              <div className="lg:col-span-3 space-y-4">
                {loading ? (
                  <div className="rounded-2xl bg-white/[0.02] border border-white/5 p-12 flex flex-col items-center gap-4">
                    <div className="relative w-14 h-14">
                      <div className="absolute inset-0 rounded-full border-2 border-white/5 border-t-emerald-400 animate-spin" />
                      <div className="absolute inset-3 rounded-full border-2 border-white/5 border-t-teal-400/40 animate-spin" style={{ animationDuration: '1.5s', animationDirection: 'reverse' }} />
                    </div>
                    <p className="text-sm text-gray-400 animate-pulse">Generating...</p>
                  </div>
                ) : errorMsg ? (
                  <div className="rounded-2xl bg-red-500/5 border border-red-500/10 p-4 flex items-start gap-3">
                    <AlertCircle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />
                    <div><p className="text-sm font-semibold text-red-300">Generation failed</p><p className="text-xs text-red-400/70 mt-1">{errorMsg}</p></div>
                  </div>
                ) : outputUrl ? (
                  <div className="rounded-2xl bg-white/[0.03] border border-white/10 backdrop-blur-xl p-5 space-y-3">
                    <p className="text-sm font-semibold text-gray-300">Audio Output</p>
                    <audio src={outputUrl} controls className="w-full" />
                    <div className="flex gap-2">
                      <Button variant="outline" size="sm" className="flex-1 h-9 text-xs border-white/10 bg-white/5 text-gray-300" asChild>
                        <a href={outputUrl} download target="_blank" rel="noopener noreferrer"><Download className="w-3.5 h-3.5 mr-1.5" />Download</a>
                      </Button>
                      <Button size="sm" className="flex-1 h-9 text-xs bg-gradient-to-r from-emerald-600 to-teal-500 text-white" onClick={handleSaveLibrary}><BookmarkPlus className="w-3.5 h-3.5 mr-1.5" />Save</Button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-white/[0.02] border border-white/5 p-12 flex flex-col items-center gap-3">
                    <div className="w-14 h-14 rounded-xl bg-white/5 flex items-center justify-center"><Music className="w-7 h-7 text-gray-700" /></div>
                    <p className="text-sm text-gray-600">Your generated audio will appear here</p>
                  </div>
                )}
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </div>

      {/* Insufficient tokens warning */}
      {!canGenerate && (
        <div className="fixed bottom-4 right-4 flex items-center gap-3 p-4 bg-red-500/10 backdrop-blur-xl rounded-xl border border-red-500/20 max-w-sm">
          <AlertCircle className="w-5 h-5 text-red-400 flex-shrink-0" />
          <div className="flex-1">
            <p className="text-sm font-semibold text-red-300">Insufficient tokens</p>
            <p className="text-xs text-red-400/70 mt-0.5">Need {tokenCost} tokens, have {tokenBank}.</p>
          </div>
          <Button size="sm" className="bg-red-500 hover:bg-red-600 text-white h-8 text-xs flex-shrink-0" asChild>
            <Link href="/billing">Upgrade</Link>
          </Button>
        </div>
      )}
    </div>
  );
}
