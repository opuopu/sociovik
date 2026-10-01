'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '@/lib/auth-context';
import { supabase, PLAN_CONFIG, Plan } from '@/lib/supabase';
import {
  studioGenerate, fetchFalModels, saveToStudioLibrary, fetchStudioHistory,
  AGENTS, STUDIO_PLATFORMS, PROMPT_MODES, ASPECT_RATIOS, VIDEO_DURATIONS,
  VOICE_OPTIONS, EMOTIONS,
  type StudioType, type FalModel,
} from '@/lib/studio';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Slider } from '@/components/ui/slider';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import Link from 'next/link';
import * as LucideIcons from 'lucide-react';
import {
  Sparkles, Zap, Loader2, Copy, Check, BookmarkPlus, Download, Heart,
  Upload, X, Clock, RefreshCw, AlertCircle, Settings, ChevronDown,
  Wand2, Image as ImageIcon, Video, Music, Bot, Trash2, Search,
  FolderOpen, History, Star, Layers, Maximize2, Minimize2, Ban,
  Share2, PenTool, Target, Palette, MessageCircle, SearchIcon,
  KeyRound, Hash, TrendingUp, Eye, Users, Briefcase, Calendar,
  Filter, Megaphone, FileText, MousePointerClick,
  Package, Mail, Layout, Newspaper, Lightbulb,
  BarChart3, Film, Camera, Shield, Maximize, Minimize, Cpu,
} from 'lucide-react';

const ICON_MAP: Record<string, any> = {
  Share2, PenTool, Target, Palette, MessageCircle, SearchIcon, KeyRound, Hash,
  TrendingUp, Eye, Users, Briefcase, Calendar, Filter, Megaphone, FileText,
  MousePointerClick, Package, Mail, Layout, Newspaper, Lightbulb,
  BarChart3, Layers, Sparkles, Wand2, ImageIcon, Video, Music, Bot,
  Maximize2, Minimize2, Ban, Maximize, Minimize, Film, Camera, Shield, Cpu, Clock, Search,
  Trash2, Heart, Download, Copy, Check, RefreshCw, AlertCircle, X, Upload,
  BookmarkPlus, Settings, ChevronDown, Star, History, FolderOpen, Zap,
};

const LOADING_MESSAGES = [
  'Connecting to Fal.ai...',
  'Processing your prompt...',
  'Generating creative output...',
  'Optimizing for platform...',
  'Almost done...',
];

export default function GeneratePage() {
  const { user, profile, refreshProfile } = useAuth();
  const { toast } = useToast();
  const [activeStudio, setActiveStudio] = useState<StudioType>('image');
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState(LOADING_MESSAGES[0]);
  const [errorMsg, setErrorMsg] = useState('');
  const [output, setOutput] = useState('');
  const [outputUrl, setOutputUrl] = useState('');
  const [outputType, setOutputType] = useState<'text' | 'image' | 'video' | 'audio'>('text');
  const [generationId, setGenerationId] = useState<string | undefined>();
  const [copied, setCopied] = useState(false);
  const [history, setHistory] = useState<any[]>([]);
  const [favorites, setFavorites] = useState<any[]>([]);
  const [models, setModels] = useState<FalModel[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>('auto-image');
  const [showHistory, setShowHistory] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [referenceImage, setReferenceImage] = useState<string | null>(null);
  const [referenceImageName, setReferenceImageName] = useState('');

  // Image controls
  const [imageSize, setImageSize] = useState('1:1');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [guidanceScale, setGuidanceScale] = useState(3.5);
  const [seed, setSeed] = useState<number | undefined>(undefined);
  const [numImages, setNumImages] = useState(1);
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Video controls
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [duration, setDuration] = useState('5s');
  const [videoMode, setVideoMode] = useState<'text-to-video' | 'image-to-video'>('text-to-video');

  // Audio controls
  const [voice, setVoice] = useState('rachel');
  const [speed, setSpeed] = useState(1.0);
  const [emotion, setEmotion] = useState('Neutral');

  // Agent controls
  const [selectedAgent, setSelectedAgent] = useState<string>('');
  const [platform, setPlatform] = useState('instagram');
  const [tone, setTone] = useState('Professional');
  const [brandVoice, setBrandVoice] = useState('');

  const tokenBank = profile?.token_bank ?? 0;

  // Load models and history
  useEffect(() => {
    if (!user) return;
    const category = activeStudio === 'image' ? 'image' : activeStudio === 'video' ? 'video' : activeStudio === 'audio' ? 'audio' : null;
    if (category) {
      fetchFalModels(category).then(setModels);
    }
    fetchStudioHistory(user.id, activeStudio === 'agent' ? undefined : activeStudio, 30).then(setHistory);
  }, [user, activeStudio]);

  // Cycle loading messages
  useEffect(() => {
    if (!loading) return;
    let idx = 0;
    setLoadingMsg(LOADING_MESSAGES[0]);
    const iv = setInterval(() => {
      idx = (idx + 1) % LOADING_MESSAGES.length;
      setLoadingMsg(LOADING_MESSAGES[idx]);
    }, 1800);
    return () => clearInterval(iv);
  }, [loading]);

  // Set default model when studio changes
  useEffect(() => {
    if (activeStudio === 'image') setSelectedModel('auto-image');
    else if (activeStudio === 'video') setSelectedModel('auto-video');
    else if (activeStudio === 'audio') setSelectedModel('auto-audio');
  }, [activeStudio]);

  const getTokenCost = () => {
    if (activeStudio === 'video') return 300;
    if (activeStudio === 'audio') return 100;
    if (activeStudio === 'image') return 50;
    return 50;
  };
  const tokenCost = getTokenCost();
  const canGenerate = tokenBank >= tokenCost;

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

  const handleGenerate = async () => {
    if (!prompt.trim() || !canGenerate || !user) return;
    setLoading(true);
    setOutput('');
    setOutputUrl('');
    setErrorMsg('');

    try {
      const result = await studioGenerate({
        prompt,
        contentType: activeStudio === 'agent' ? 'post' : activeStudio === 'image' ? 'ai_image' : activeStudio === 'video' ? 'video_concept' : 'description',
        platform,
        tone,
        userId: user.id,
        studioType: activeStudio === 'agent' ? 'text' : activeStudio,
        falModelId: selectedModel,
        negativePrompt: negativePrompt || undefined,
        guidanceScale,
        seed,
        numImages,
        imageSize,
        aspectRatio,
        duration,
        voice,
        speed,
        emotion,
        agentType: activeStudio === 'agent' ? selectedAgent : undefined,
        brandVoice: brandVoice || undefined,
        referenceImageBase64: referenceImage || undefined,
      });

      if (!result.success) {
        setErrorMsg(result.error ?? 'Generation failed');
        if (result.code === 'INSUFFICIENT_TOKENS') {
          toast({ title: 'Insufficient tokens', description: 'Upgrade your plan for more tokens.', variant: 'destructive' });
        }
        return;
      }

      setOutput(result.text ?? '');
      setOutputUrl(result.imageUrl ?? result.videoUrl ?? result.audioUrl ?? '');
      setOutputType(activeStudio === 'image' ? 'image' : activeStudio === 'video' ? 'video' : activeStudio === 'audio' ? 'audio' : 'text');
      setGenerationId(result.generationId);
      toast({ title: 'Generation complete!', description: `${result.tokensUsed ?? tokenCost} tokens · via ${result.model ?? 'Fal.ai'}` });
      await refreshProfile();

      if (user) {
        const hist = await fetchStudioHistory(user.id, activeStudio === 'agent' ? undefined : activeStudio, 30);
        setHistory(hist);
      }
    } catch (err: any) {
      setErrorMsg(err.message ?? 'Unexpected error');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!output) return;
    await navigator.clipboard.writeText(output);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    toast({ title: 'Copied to clipboard' });
  };

  const handleSaveLibrary = async () => {
    if (!user) return;
    const { error } = await saveToStudioLibrary({
      userId: user.id,
      content: output || prompt.slice(0, 60),
      outputUrl: outputUrl || undefined,
      title: prompt.slice(0, 60),
      platform,
      contentType: activeStudio,
      studioType: activeStudio,
      falModelId: selectedModel,
      generationId,
      tags: [platform, activeStudio, selectedModel],
    });
    if (error) toast({ title: 'Error saving', description: error.message, variant: 'destructive' });
    else toast({ title: 'Saved to library' });
  };

  const enhancePrompt = (mode: string) => {
    if (!prompt.trim()) {
      toast({ title: 'Write a prompt first', variant: 'destructive' });
      return;
    }
    const enhancements: Record<string, (p: string) => string> = {
      improve: (p) => `${p}, high quality, detailed, professional, sharp focus, excellent lighting`,
      expand: (p) => `${p}, intricate details, rich textures, dynamic composition, atmospheric depth, cinematic quality, ultra-detailed, 8K resolution`,
      simplify: (p) => p.split(',').slice(0, 3).join(',').trim(),
      creative: (p) => `${p}, creative interpretation, artistic flair, unique perspective, imaginative composition`,
      professional: (p) => `${p}, professional photography, studio quality, commercial grade, polished finish`,
      marketing: (p) => `${p}, eye-catching, brand-ready, conversion-optimized, social media perfect`,
      cinematic: (p) => `${p}, cinematic lighting, dramatic atmosphere, film grain, depth of field, anamorphic lens`,
      photorealistic: (p) => `${p}, photorealistic, hyperrealistic, natural lighting, shot on Canon EOS R5, 85mm lens, f/1.4`,
      brand: (p) => `${p}, consistent brand identity, cohesive visual style, on-brand color palette`,
      negative: (p) => p,
    };
    if (mode === 'negative') {
      setNegativePrompt('blurry, low quality, distorted, watermark, text, logo, ugly, deformed, extra limbs, bad anatomy');
      toast({ title: 'Negative prompt added' });
      return;
    }
    setPrompt(enhancements[mode]?.(prompt) ?? prompt);
    toast({ title: `Prompt enhanced — ${mode} mode` });
  };

  const filteredHistory = history.filter((h) =>
    !searchQuery || h.prompt?.toLowerCase().includes(searchQuery.toLowerCase()) || h.output?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const currentModels = models.filter((m) => m.category === activeStudio || (activeStudio === 'agent' && m.category === 'text'));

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
              <p className="text-xs text-gray-500">Powered by Fal.ai</p>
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
        <Tabs value={activeStudio} onValueChange={(v) => setActiveStudio(v as StudioType)}>
          <TabsList className="bg-white/5 border border-white/10 rounded-xl p-1 h-auto">
            <TabsTrigger value="agent" className="data-[state=active]:bg-white/10 data-[state=active]:text-white text-gray-400 rounded-lg px-4 py-2 text-sm font-medium transition-all">
              <Bot className="w-4 h-4 mr-2" />Agent Studio
            </TabsTrigger>
            <TabsTrigger value="image" className="data-[state=active]:bg-white/10 data-[state=active]:text-white text-gray-400 rounded-lg px-4 py-2 text-sm font-medium transition-all">
              <ImageIcon className="w-4 h-4 mr-2" />Image Studio
            </TabsTrigger>
            <TabsTrigger value="video" className="data-[state=active]:bg-white/10 data-[state=active]:text-white text-gray-400 rounded-lg px-4 py-2 text-sm font-medium transition-all">
              <Video className="w-4 h-4 mr-2" />Video Studio
            </TabsTrigger>
            <TabsTrigger value="audio" className="data-[state=active]:bg-white/10 data-[state=active]:text-white text-gray-400 rounded-lg px-4 py-2 text-sm font-medium transition-all">
              <Music className="w-4 h-4 mr-2" />Audio Studio
            </TabsTrigger>
          </TabsList>

          {/* ═══════════════ AGENT STUDIO ═══════════════ */}
          <TabsContent value="agent" className="mt-4">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Agent grid */}
              <div className="lg:col-span-1 space-y-3 max-h-[calc(100vh-200px)] overflow-y-auto pr-2">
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
                      onClick={() => { setSelectedAgent(agent.id); setSearchQuery(''); }}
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
                  {selectedAgent && (
                    <div className="flex items-center gap-3 pb-3 border-b border-white/5">
                      <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500/20 to-cyan-400/10 flex items-center justify-center">
                        {renderIcon(AGENTS.find((a) => a.id === selectedAgent)?.icon ?? 'Sparkles', 'w-5 h-5 text-cyan-400')}
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-white">{AGENTS.find((a) => a.id === selectedAgent)?.name}</p>
                        <p className="text-xs text-gray-500">{AGENTS.find((a) => a.id === selectedAgent)?.description}</p>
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
                      placeholder="Describe what you need the agent to create..."
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      rows={4}
                      className="bg-white/5 border-white/10 text-gray-200 placeholder-gray-600 resize-none text-sm rounded-xl"
                    />
                  </div>

                  {/* Brand voice */}
                  <div>
                    <Label className="text-xs text-gray-400 mb-1.5 block">Brand Voice (optional)</Label>
                    <Input
                      placeholder="e.g. Bold, innovative, witty..."
                      value={brandVoice}
                      onChange={(e) => setBrandVoice(e.target.value)}
                      className="bg-white/5 border-white/10 text-gray-200 placeholder-gray-600 h-9 text-sm rounded-xl"
                    />
                  </div>

                  <Button
                    onClick={handleGenerate}
                    disabled={!prompt.trim() || !canGenerate || loading || !selectedAgent}
                    className="w-full h-11 bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-white font-medium rounded-xl transition-all"
                  >
                    {loading ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />{loadingMsg}</> : <><Sparkles className="w-4 h-4 mr-2" />Generate · {tokenCost} tokens</>}
                  </Button>
                </div>

                {/* Output */}
                {loading ? (
                  <div className="rounded-2xl bg-white/[0.02] border border-white/5 p-8 flex flex-col items-center gap-3">
                    <div className="relative w-12 h-12">
                      <div className="absolute inset-0 rounded-full border-2 border-white/5 border-t-cyan-400 animate-spin" />
                      <div className="absolute inset-3 rounded-full border-2 border-white/5 border-t-blue-400/40 animate-spin" style={{ animationDuration: '1.5s', animationDirection: 'reverse' }} />
                    </div>
                    <p className="text-sm text-gray-400 animate-pulse">{loadingMsg}</p>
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
                      <p className="text-sm font-semibold text-gray-300">Agent Output</p>
                      <div className="flex gap-1.5">
                        <Button variant="ghost" size="sm" className="h-7 text-xs text-gray-400 hover:text-white" onClick={handleCopy}>
                          {copied ? <><Check className="w-3 h-3 text-green-400" />Copied</> : <><Copy className="w-3 h-3" />Copy</>}
                        </Button>
                        <Button variant="ghost" size="sm" className="h-7 text-xs text-gray-400 hover:text-white" onClick={handleSaveLibrary}>
                          <BookmarkPlus className="w-3 h-3" />Save
                        </Button>
                      </div>
                    </div>
                    <div className="bg-white/[0.02] rounded-xl p-4 text-sm text-gray-300 whitespace-pre-wrap leading-relaxed min-h-[120px]">
                      {output}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-white/[0.02] border border-white/5 p-8 flex flex-col items-center gap-3">
                    <div className="w-12 h-12 rounded-xl bg-white/5 flex items-center justify-center">
                      <Bot className="w-6 h-6 text-gray-700" />
                    </div>
                    <p className="text-sm text-gray-600">Select an agent and describe your task</p>
                  </div>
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
                      {(models.length > 0 ? models : []).map((m) => (
                        <button
                          key={m.model_key}
                          onClick={() => setSelectedModel(m.model_key)}
                          className={`p-2.5 rounded-xl border text-left transition-all ${
                            selectedModel === m.model_key
                              ? 'bg-white/10 border-white/20'
                              : 'bg-white/[0.02] border-white/5 hover:bg-white/5'
                          }`}
                        >
                          <p className="text-xs font-semibold text-gray-200">{m.display_name}</p>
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
                      rows={4}
                      className="bg-white/5 border-white/10 text-gray-200 placeholder-gray-600 resize-none text-sm rounded-xl"
                    />
                  </div>

                  {/* Prompt enhancement buttons */}
                  <div className="flex flex-wrap gap-1.5">
                    {PROMPT_MODES.map((mode) => (
                      <button
                        key={mode.id}
                        onClick={() => enhancePrompt(mode.id)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/5 text-xs text-gray-400 hover:bg-white/10 hover:text-white transition-all"
                      >
                        {renderIcon(mode.icon, 'w-3 h-3')}
                        {mode.label}
                      </button>
                    ))}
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
                        <Label className="text-xs text-gray-400 mb-1.5 block">Negative Prompt</Label>
                        <Textarea
                          placeholder="What to avoid..."
                          value={negativePrompt}
                          onChange={(e) => setNegativePrompt(e.target.value)}
                          rows={2}
                          className="bg-white/5 border-white/10 text-gray-200 placeholder-gray-600 resize-none text-xs rounded-lg"
                        />
                      </div>
                      {/* Guidance scale */}
                      <div>
                        <div className="flex justify-between mb-1.5">
                          <Label className="text-xs text-gray-400">Guidance Scale</Label>
                          <span className="text-xs text-cyan-400">{guidanceScale.toFixed(1)}</span>
                        </div>
                        <Slider value={[guidanceScale]} min={0} max={20} step={0.5} onValueChange={(v) => setGuidanceScale(v[0])} />
                      </div>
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
                    </div>
                  )}

                  <Button
                    onClick={handleGenerate}
                    disabled={!prompt.trim() || !canGenerate || loading}
                    className="w-full h-11 bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-white font-medium rounded-xl"
                  >
                    {loading ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />{loadingMsg}</> : <><ImageIcon className="w-4 h-4 mr-2" />Generate Image · {tokenCost} tokens</>}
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
                    <p className="text-sm text-gray-400 animate-pulse">{loadingMsg}</p>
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
                {filteredHistory.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-sm font-semibold text-gray-400 flex items-center gap-2"><History className="w-4 h-4" />Recent</h3>
                      <button onClick={() => setShowHistory(!showHistory)} className="text-xs text-gray-500 hover:text-white">{showHistory ? 'Hide' : 'Show all'}</button>
                    </div>
                    <div className={`grid grid-cols-3 sm:grid-cols-4 gap-2 ${showHistory ? '' : 'max-h-32 overflow-hidden'}`}>
                      {filteredHistory.map((gen) => (
                        <div key={gen.id} className="rounded-xl bg-white/[0.02] border border-white/5 p-2 cursor-pointer hover:border-white/10 transition-all group" onClick={() => { setOutput(gen.output); setOutputUrl(gen.output_url ?? ''); setPrompt(gen.prompt); }}>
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
                    <Select value={selectedModel} onValueChange={setSelectedModel}>
                      <SelectTrigger className="bg-white/5 border-white/10 text-gray-200 h-9 text-sm rounded-xl"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(models.length > 0 ? models : []).map((m) => (
                          <SelectItem key={m.model_key} value={m.model_key} className="text-sm">{m.display_name}</SelectItem>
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
                      rows={4}
                      className="bg-white/5 border-white/10 text-gray-200 placeholder-gray-600 resize-none text-sm rounded-xl"
                    />
                  </div>

                  {/* Aspect ratio */}
                  <div>
                    <Label className="text-xs text-gray-400 mb-2 block">Aspect Ratio</Label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {ASPECT_RATIOS.slice(0, 4).map((ar) => (
                        <button key={ar.value} onClick={() => setAspectRatio(ar.value)} className={`p-2 rounded-lg border text-xs font-medium transition-all ${aspectRatio === ar.value ? 'bg-white/10 border-white/20 text-white' : 'bg-white/[0.02] border-white/5 text-gray-500'}`}>
                          {ar.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Duration */}
                  <div>
                    <Label className="text-xs text-gray-400 mb-2 block">Duration</Label>
                    <div className="flex gap-1.5">
                      {VIDEO_DURATIONS.map((d) => (
                        <button key={d} onClick={() => setDuration(d)} className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-all ${duration === d ? 'bg-white/10 border-white/20 text-white' : 'bg-white/[0.02] border-white/5 text-gray-500'}`}>
                          {d}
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

                  <Button onClick={handleGenerate} disabled={!prompt.trim() || !canGenerate || loading} className="w-full h-11 bg-gradient-to-r from-purple-600 to-pink-500 hover:from-purple-500 hover:to-pink-400 text-white font-medium rounded-xl">
                    {loading ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />{loadingMsg}</> : <><Video className="w-4 h-4 mr-2" />Generate Video · {tokenCost} tokens</>}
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
                    <p className="text-sm text-gray-400 animate-pulse">{loadingMsg}</p>
                    <p className="text-xs text-gray-600">Video generation may take 30-120 seconds</p>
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
                    <Select value={selectedModel} onValueChange={setSelectedModel}>
                      <SelectTrigger className="bg-white/5 border-white/10 text-gray-200 h-9 text-sm rounded-xl"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(models.length > 0 ? models : []).map((m) => (
                          <SelectItem key={m.model_key} value={m.model_key} className="text-sm">{m.display_name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Text input */}
                  <div>
                    <Label className="text-sm font-semibold text-gray-300 mb-2 block">Text / Script</Label>
                    <Textarea
                      placeholder="Enter the text you want to convert to speech or audio..."
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      rows={5}
                      className="bg-white/5 border-white/10 text-gray-200 placeholder-gray-600 resize-none text-sm rounded-xl"
                    />
                  </div>

                  {/* Voice */}
                  <div>
                    <Label className="text-xs text-gray-400 mb-1.5 block">Voice</Label>
                    <Select value={voice} onValueChange={setVoice}>
                      <SelectTrigger className="bg-white/5 border-white/10 text-gray-200 h-9 text-sm rounded-xl"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {VOICE_OPTIONS.map((v) => (
                          <SelectItem key={v.value} value={v.value} className="text-sm">{v.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Emotion */}
                  <div>
                    <Label className="text-xs text-gray-400 mb-1.5 block">Emotion</Label>
                    <div className="flex flex-wrap gap-1.5">
                      {EMOTIONS.map((e) => (
                        <button key={e} onClick={() => setEmotion(e)} className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all ${emotion === e ? 'bg-white/10 border border-white/20 text-white' : 'bg-white/[0.02] border border-white/5 text-gray-500'}`}>
                          {e}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Speed */}
                  <div>
                    <div className="flex justify-between mb-1.5">
                      <Label className="text-xs text-gray-400">Speaking Speed</Label>
                      <span className="text-xs text-cyan-400">{speed.toFixed(1)}x</span>
                    </div>
                    <Slider value={[speed]} min={0.5} max={2} step={0.1} onValueChange={(v) => setSpeed(v[0])} />
                  </div>

                  <Button onClick={handleGenerate} disabled={!prompt.trim() || !canGenerate || loading} className="w-full h-11 bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white font-medium rounded-xl">
                    {loading ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />{loadingMsg}</> : <><Music className="w-4 h-4 mr-2" />Generate Audio · {tokenCost} tokens</>}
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
                    <p className="text-sm text-gray-400 animate-pulse">{loadingMsg}</p>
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
