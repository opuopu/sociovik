'use client';

import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { saveToDrafts } from '@/lib/ai-engine';
import {
  studioGenerate, saveToStudioLibrary, fetchStudioHistory,
  AGENTS, TEXT_TOOLS, STUDIO_PLATFORMS, STYLE_PRESETS, COMMON_NEGATIVES, ASPECT_RATIOS, TRANSLATE_LANGUAGES,
  type StudioType, type StudioGenerateResult, type TextToolId,
} from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import { uploadMedia } from '@/lib/media-upload';
import {
  DEFAULT_IMAGE_TASK_MODEL, DEFAULT_MEDIA_MODEL, MEDIA_MODELS, MEDIA_VOICES, SPEECH_SPEED, findMediaModel,
  imageTaskOf, mediaTokenCost, textModeCost, type ImageTask,
} from '@/supabase/functions/ai-generate/models';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState } from '@/components/ux/states';
import { Spinner } from '@/components/ux/spinner';
import { Collapse } from '@/components/ux/collapse';
import { Segmented, segmentItem } from '@/components/ux/segmented';
import { startRouteProgress } from '@/components/ux/route-progress';
import { PostingTimes } from '@/components/ai/posting-times';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Slider } from '@/components/ui/slider';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  PenLine, Zap, Copy, Check, BookmarkPlus, Download, Upload, X, AlertCircle, ChevronDown,
  Image as ImageIcon, Video, Music, Bot, Search, Layers, Share2, PenTool, Target, Palette,
  MessageCircle, KeyRound, Hash, TrendingUp, Eye, Users, Briefcase, Calendar, Filter, Megaphone,
  FileText, MousePointerClick, Package, Mail, Layout, Newspaper, Lightbulb, BarChart3, Star, Undo2,
  type LucideIcon,
} from 'lucide-react';

const ICON_MAP: Record<string, any> = {
  Share2, PenTool, Target, Palette, MessageCircle, Search, KeyRound, Hash, TrendingUp, Eye, Users,
  Briefcase, Calendar, Filter, Megaphone, FileText, Zap, Layers, MousePointerClick, Package, Mail,
  Layout, Newspaper, Lightbulb, Star, BarChart3,
};

const IMPROVE_COST = textModeCost('improve_prompt');

// What the image studio can do, and the content type the server expects for it
const IMAGE_TASKS: { id: ImageTask; label: string; contentType: string; needsPrompt: boolean }[] = [
  { id: 'generate', label: 'Create', contentType: 'ai_image', needsPrompt: true },
  { id: 'edit', label: 'Edit photo', contentType: 'image_edit', needsPrompt: true },
  { id: 'remove-background', label: 'Remove background', contentType: 'remove_background', needsPrompt: false },
  { id: 'upscale', label: 'Upscale', contentType: 'upscale', needsPrompt: false },
];

// Text tools that work on a file and need no written prompt
const NO_PROMPT_TOOLS = new Set<TextToolId>(['alt_text', 'subtitles']);
// Tools whose input is a whole text, so the box takes more
const LONG_TEXT_TOOLS = new Set<TextToolId>(['rewrite', 'translate', 'repurpose', 'brand_voice']);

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
  const [showAgents, setShowAgents] = useState(false);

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
  const [targetLanguage, setTargetLanguage] = useState('Hindi');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const [srt, setSrt] = useState('');

  // Image task
  const [imageTask, setImageTask] = useState<ImageTask>('generate');
  const imageTaskInfo = IMAGE_TASKS.find((t) => t.id === imageTask)!;

  const tokenBank = profile?.token_bank ?? 0;

  const models = MEDIA_MODELS.filter((m) => m.kind === activeStudio && (activeStudio !== 'image' || imageTaskOf(m) === imageTask));
  const model = findMediaModel(activeStudio, selectedModel);
  const tool = selectedTool ? TEXT_TOOLS.find((t) => t.id === selectedTool) : undefined;
  const promptOptional = activeStudio === 'agent'
    ? !!selectedTool && NO_PROMPT_TOOLS.has(selectedTool)
    : activeStudio === 'image' && !imageTaskInfo.needsPrompt;
  const hasPrompt = !!prompt.trim() || promptOptional;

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
    setSrt('');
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
    if (studio === 'image') chooseModel(studio, DEFAULT_IMAGE_TASK_MODEL[imageTask]);
    else if (studio !== 'agent') chooseModel(studio, DEFAULT_MEDIA_MODEL[studio]);
    setActiveStudio(studio);
  };

  const changeImageTask = (task: ImageTask) => {
    clearOutput();
    setImageTask(task);
    chooseModel('image', DEFAULT_IMAGE_TASK_MODEL[task]);
  };

  const tokenCost = activeStudio === 'agent'
    ? textModeCost(selectedTool ?? '', selectedTool ? undefined : selectedAgent || undefined)
    : model ? mediaTokenCost(model) : 0;
  const canGenerate = tokenBank >= tokenCost;
  const needsStartImage = (activeStudio === 'video' && videoMode === 'image-to-video' && !referenceImage)
    || (activeStudio === 'image' && !!model?.needsImage && !referenceImage);
  const needsTextInput = activeStudio === 'agent' && (
    (tool?.input === 'image' && !referenceImage) || (tool?.input === 'media' && !mediaFile)
  );

  const handleMediaFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) {
      toast({ title: 'File too large', description: 'Max size is 50MB.', variant: 'destructive' });
      return;
    }
    setMediaFile(file);
  };

  const clearMediaFile = () => {
    setMediaFile(null);
    if (mediaInputRef.current) mediaInputRef.current.value = '';
  };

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
    setSrt(result.srt ?? '');
    setOutputItems(result.items ?? []);
    setOutputUrl(result.imageUrl ?? result.videoUrl ?? result.audioUrl ?? '');
    setGenerationId(result.generationId);
    setLastRun(run);
    toast(result.warning
      ? { title: 'Done, but not saved to history', description: result.warning, variant: 'destructive' }
      : { title: 'Generation complete', description: result.tokensUsed !== undefined ? `${result.tokensUsed} tokens used` : undefined, variant: 'success' });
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
    if (!hasPrompt || !canGenerate || !user || needsStartImage || needsTextInput || busy.current) return;
    busy.current = true;
    setLoading(true);
    clearOutput();

    const contentType = activeStudio === 'image' ? imageTaskInfo.contentType
      : activeStudio === 'video' ? 'video_concept'
      : activeStudio === 'audio' ? 'description'
      : selectedTool ?? 'post';
    const common = { prompt, contentType, platform, userId: user.id, workspaceId: workspace?.id };

    try {
      // Subtitles read a video the user uploads to their media library first
      let mediaUrl: string | undefined;
      if (activeStudio === 'agent' && tool?.input === 'media' && mediaFile) {
        if (!workspace) throw new Error('Choose a workspace before uploading a video.');
        const upload = await uploadMedia([mediaFile], user.id, workspace.id);
        if (!upload.uploaded.length) throw new Error(upload.errors[0] ?? 'The video could not be uploaded.');
        mediaUrl = upload.uploaded[0].file_url;
      }
      const result = activeStudio === 'agent'
        ? await studioGenerate({
          ...common, studioType: 'text', tone,
          keywords: keywords.trim() || undefined,
          brandVoice: brandVoice.trim() || undefined,
          agentType: selectedTool ? undefined : selectedAgent,
          targetLanguage: tool?.input === 'language' ? targetLanguage : undefined,
          referenceImageBase64: tool?.input === 'image' ? referenceImage ?? undefined : undefined,
          mediaUrl,
        })
        : activeStudio === 'image'
        ? await studioGenerate({
          ...common, studioType: 'image', falModelId: selectedModel, imageSize, seed,
          guidanceScale: model?.hasGuidance ? guidanceScale : undefined,
          negativePrompt: negativePrompt.trim() || undefined,
          referenceImageBase64: model?.imageEndpoint || model?.needsImage ? referenceImage ?? undefined : undefined,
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
    toast({ title: 'Copied to clipboard', variant: 'success' });
  };

  const savingRef = useRef(false);
  const [savingAs, setSavingAs] = useState<'post' | 'draft' | 'library' | null>(null);

  // One save at a time. It stays locked when the page is being left for the composer.
  const runSave = async (kind: 'post' | 'draft' | 'library', save: () => Promise<boolean | void>) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSavingAs(kind);
    let leaving: boolean | void = false;
    try {
      leaving = await save();
    } finally {
      if (!leaving) {
        savingRef.current = false;
        setSavingAs(null);
      }
    }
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
    else toast({ title: 'Saved to library', variant: 'success' });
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
    else toast({ title: 'Saved to drafts', variant: 'success' });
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
    startRouteProgress();
    router.push(`/dashboard/publish/compose?draft=${encodeURIComponent(data.id)}`);
    return true;
  };

  const selected = selectedTool ? TEXT_TOOLS.find((t) => t.id === selectedTool) : AGENTS.find((a) => a.id === selectedAgent);

  const improvePanel = (
    <div className="flex flex-wrap items-center gap-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-10 px-3"
        pending={improving}
        onClick={handleImprove}
        disabled={!prompt.trim() || improving || loading || tokenBank < IMPROVE_COST}
      >
        <PenLine className="mr-1.5 h-4 w-4 text-primary" aria-hidden="true" />Improve prompt · {IMPROVE_COST} tokens
      </Button>
      {previousPrompt !== null && !improving && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-10 animate-fade-in px-3 text-muted-foreground"
          onClick={() => { setPrompt(previousPrompt); setPreviousPrompt(null); }}
        >
          <Undo2 className="mr-1.5 h-4 w-4" aria-hidden="true" />Undo
        </Button>
      )}
    </div>
  );

  // ── Render Icon helper ──────────────────────────────────────
  const renderIcon = (name: string, className?: string) => {
    const Icon = ICON_MAP[name] ?? PenLine;
    return <Icon className={className} aria-hidden="true" />;
  };

  // ── Parts shared by the four studios ────────────────────────
  const hasResult = loading || !!errorMsg || !!output || !!outputUrl;
  const RESULT_COLUMN = cn('min-w-0 space-y-6 lg:col-span-2', hasResult && 'order-first lg:order-none');
  const FIELD_LABEL = 'mb-1.5 block text-sm font-medium text-foreground';
  const choice = (active: boolean, className: string) => cn(
    'rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
    active ? 'border-primary bg-primary/5 text-foreground' : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
    className,
  );

  const composer = (o: {
    label: string; placeholder: string; rows: number; button: string; icon: LucideIcon;
    disabled: boolean; header?: React.ReactNode; extra?: React.ReactNode;
  }) => (
    <section className="space-y-4 rounded-xl border border-border/70 bg-card p-4 shadow-card sm:p-6">
      {o.header}
      <div>
        <div className="mb-2 flex items-center justify-between gap-3">
          <Label htmlFor="studio-prompt" className="text-base font-semibold text-foreground">{o.label}</Label>
          <span className="text-xs tabular-nums text-muted-foreground">{prompt.length} chars</span>
        </div>
        <Textarea
          id="studio-prompt"
          placeholder={o.placeholder}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          maxLength={activeStudio === 'agent' && selectedTool && LONG_TEXT_TOOLS.has(selectedTool) ? 12000 : 4000}
          disabled={improving}
          rows={o.rows}
          aria-describedby={promptError ? 'studio-prompt-error' : undefined}
          className="resize-none text-base leading-relaxed sm:text-sm"
        />
        {promptError && <p id="studio-prompt-error" role="alert" className="mt-2 text-sm text-destructive">{promptError}</p>}
      </div>
      {o.extra}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        {improvePanel}
        <Button size="lg" className="w-full sm:w-auto" pending={loading} onClick={handleGenerate} disabled={o.disabled}>
          <o.icon className="mr-2 h-4 w-4" aria-hidden="true" />{o.button} · {tokenCost} tokens
        </Button>
      </div>
    </section>
  );

  const moreOptions = (id: string, inUse: boolean, children: React.ReactNode) => (
    <div className="border-t border-border/70 pt-2">
      <button
        type="button"
        onClick={() => setShowAdvanced(!showAdvanced)}
        aria-expanded={showAdvanced}
        aria-controls={id}
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span>More options{inUse && <span className="ml-2 text-xs font-medium text-primary">In use</span>}</span>
        <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform duration-200', showAdvanced && 'rotate-180')} aria-hidden="true" />
      </button>
      <Collapse id={id} open={showAdvanced} clipClassName="-mx-1 px-1">
        <div className="space-y-4 pb-1 pt-2">{children}</div>
      </Collapse>
    </div>
  );

  const modelSelect = (studio: StudioType) => (
    <div>
      <Label htmlFor="studio-model" className={FIELD_LABEL}>Model</Label>
      <Select value={selectedModel} onValueChange={(key) => chooseModel(studio, key)}>
        <SelectTrigger id="studio-model"><SelectValue /></SelectTrigger>
        <SelectContent>
          {models.map((m) => (
            <SelectItem key={m.key} value={m.key} className="text-sm">{m.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      {model?.description && <p className="mt-1.5 text-xs text-muted-foreground">{model.description}</p>}
    </div>
  );

  const imagePicker = (accept: string, hint: string) => (
    <>
      {referenceImage ? (
        <div className="flex min-h-11 items-center gap-2 rounded-lg border border-border bg-muted pl-3">
          <ImageIcon className="h-4 w-4 flex-shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-sm text-foreground">{referenceImageName}</span>
          <Button type="button" variant="ghost" size="icon" onClick={clearReferenceImage} aria-label="Remove image"><X className="h-4 w-4" /></Button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border px-3 text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Upload className="h-4 w-4" aria-hidden="true" />{hint}
        </button>
      )}
      <input ref={fileInputRef} type="file" accept={accept} className="hidden" onChange={handleReferenceImageUpload} />
    </>
  );

  const resultPanel = (o: { icon: LucideIcon; empty: string; hint?: string; wait?: string }, ready: React.ReactNode) => (
    <section aria-live="polite" aria-busy={loading || undefined}>
      {loading ? (
        <div className="flex min-h-[18rem] flex-col items-center justify-center gap-3 rounded-xl bg-muted px-6 py-12 text-center animate-fade-in sm:min-h-[26rem]">
          <Spinner className="h-9 w-9" />
          <p className="text-base font-semibold text-foreground">Generating...</p>
          {o.wait && <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">{o.wait}</p>}
        </div>
      ) : errorMsg ? (
        <div role="alert" className="flex items-start gap-3 rounded-xl bg-destructive-soft p-5 animate-fade-in">
          <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0 text-destructive" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-destructive">Generation failed</p>
            <p className="mt-1 break-words text-sm text-destructive">{errorMsg}</p>
          </div>
        </div>
      ) : ready || (
        <div className="flex min-h-[18rem] items-center justify-center rounded-xl bg-muted sm:min-h-[26rem]">
          <EmptyState icon={o.icon} title={o.empty} description={o.hint} />
        </div>
      )}
    </section>
  );

  const mediaActions = (
    <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
      <Button variant="outline" asChild>
        <a href={outputUrl} download target="_blank" rel="noopener noreferrer"><Download className="mr-2 h-4 w-4" aria-hidden="true" />Download</a>
      </Button>
      <Button pending={savingAs === 'library'} disabled={savingAs !== null} onClick={() => runSave('library', handleSaveLibrary)}>
        <BookmarkPlus className="mr-2 h-4 w-4" aria-hidden="true" />Save to library
      </Button>
    </div>
  );

  const mediaBlocked = !hasPrompt || !canGenerate || loading || improving || needsStartImage;

  // What the chosen text tool needs besides the text box
  const textToolInput = tool?.input === 'language' ? (
    <div className="animate-fade-in">
      <Label htmlFor="studio-language" className={FIELD_LABEL}>Translate into</Label>
      <Select value={targetLanguage} onValueChange={setTargetLanguage}>
        <SelectTrigger id="studio-language"><SelectValue /></SelectTrigger>
        <SelectContent>
          {TRANSLATE_LANGUAGES.map((l) => <SelectItem key={l} value={l} className="text-sm">{l}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  ) : tool?.input === 'image' ? (
    <div className="animate-fade-in">
      <p className={FIELD_LABEL}>Image</p>
      {imagePicker('image/jpeg,image/png,image/webp', 'Upload image (max 4MB)')}
    </div>
  ) : tool?.input === 'media' ? (
    <div className="animate-fade-in">
      <p className={FIELD_LABEL}>Video (MP4, max 50MB)</p>
      {mediaFile ? (
        <div className="flex min-h-11 items-center gap-2 rounded-lg border border-border bg-muted pl-3">
          <Video className="h-4 w-4 flex-shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-sm text-foreground">{mediaFile.name}</span>
          <Button type="button" variant="ghost" size="icon" onClick={clearMediaFile} aria-label="Remove video"><X className="h-4 w-4" /></Button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => mediaInputRef.current?.click()}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border px-3 text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Upload className="h-4 w-4" aria-hidden="true" />Upload video
        </button>
      )}
      <input ref={mediaInputRef} type="file" accept="video/mp4" className="hidden" onChange={handleMediaFile} />
      <p className="mt-1.5 text-xs text-muted-foreground">The video is also saved to your media library.</p>
    </div>
  ) : null;

  const downloadSrt = () => {
    const url = URL.createObjectURL(new Blob([srt], { type: 'application/x-subrip' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'subtitles.srt';
    a.click();
    URL.revokeObjectURL(url);
  };
  const OPTIONS = 'space-y-5 rounded-xl border border-border/70 bg-card p-5 shadow-card lg:self-start';

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="AI Studio"
        description="Text, image, video and audio"
        actions={
          <>
            <div className="flex h-10 items-center gap-1.5 rounded-full bg-accent px-4" aria-label="Token balance">
              <Zap className="h-4 w-4 text-primary" aria-hidden="true" />
              <span className="text-sm font-semibold tabular-nums text-accent-foreground">{tokenBank.toLocaleString()}</span>
              <span className="text-xs text-muted-foreground">tokens</span>
            </div>
            <Button asChild variant="outline">
              <Link href="/billing">Upgrade</Link>
            </Button>
          </>
        }
      />

      <Tabs value={activeStudio} onValueChange={(v) => changeStudio(v as StudioType)}>
        <TabsList className="w-full sm:w-fit" aria-label="Studio">
          {([
            { id: 'agent', label: 'Text', icon: Bot },
            { id: 'image', label: 'Image', icon: ImageIcon },
            { id: 'video', label: 'Video', icon: Video },
            { id: 'audio', label: 'Audio', icon: Music },
          ] as { id: StudioType; label: string; icon: LucideIcon }[]).map((t) => (
            <TabsTrigger key={t.id} value={t.id} disabled={loading || improving} aria-label={`${t.label} Studio`} className="flex-1 sm:flex-none">
              <t.icon className="mr-2 hidden h-4 w-4 sm:block" aria-hidden="true" />{t.label}
            </TabsTrigger>
          ))}
        </TabsList>

        {/* ═══════════════ TEXT STUDIO ═══════════════ */}
        <TabsContent value="agent" className="space-y-6">
          {composer({
            label: selectedTool && LONG_TEXT_TOOLS.has(selectedTool) ? 'Your text'
              : selectedTool && NO_PROMPT_TOOLS.has(selectedTool) ? 'Note (optional)' : 'Brief / Instructions',
            placeholder: selectedTool && LONG_TEXT_TOOLS.has(selectedTool) ? 'Paste the text to work on...'
              : selectedTool && NO_PROMPT_TOOLS.has(selectedTool) ? 'Anything the result should mention (optional)'
              : 'What is it about? Include the facts you want mentioned.',
            rows: selectedTool && LONG_TEXT_TOOLS.has(selectedTool) ? 8 : 4,
            button: 'Generate',
            icon: PenLine,
            disabled: !hasPrompt || needsTextInput || !canGenerate || loading || improving || !selected,
            extra: textToolInput,
            header: selected && (
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-accent">
                  {renderIcon(selected.icon, 'h-5 w-5 text-accent-foreground')}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">{selected.name}</p>
                  <p className="text-xs text-muted-foreground">{selected.description}</p>
                </div>
              </div>
            ),
          })}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className={OPTIONS}>
              <div>
                <h2 className="mb-2 text-sm font-medium text-foreground">What to write</h2>
                <div className="grid grid-cols-2 gap-2">
                  {TEXT_TOOLS.map((tool) => (
                    <button
                      key={tool.id}
                      type="button"
                      title={`${tool.description} · ${textModeCost(tool.id)} tokens`}
                      aria-pressed={selectedTool === tool.id}
                      onClick={() => { setSelectedTool(tool.id); setSelectedAgent(''); }}
                      className={choice(selectedTool === tool.id, 'flex min-h-11 items-center gap-2 px-3 py-2 text-left text-sm font-medium')}
                    >
                      {renderIcon(tool.icon, 'h-4 w-4 flex-shrink-0 text-primary')}{tool.name}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setShowAgents(!showAgents)}
                  aria-expanded={showAgents}
                  aria-controls="studio-agents"
                  className="mt-1 flex min-h-11 w-full items-center justify-between gap-2 rounded-lg text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>All agents ({AGENTS.length})</span>
                  <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform duration-200', showAgents && 'rotate-180')} aria-hidden="true" />
                </button>
                <Collapse id="studio-agents" open={showAgents} clipClassName="-mx-1 px-1">
                  <div className="relative py-1">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <Input
                      placeholder="Search agents..."
                      aria-label="Search agents"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="pl-9"
                    />
                  </div>
                  <div className="mt-2 grid max-h-96 grid-cols-1 gap-2 overflow-y-auto p-1">
                    {AGENTS.filter((a) => !searchQuery || a.name.toLowerCase().includes(searchQuery.toLowerCase()) || a.description.toLowerCase().includes(searchQuery.toLowerCase())).map((agent) => (
                      <button
                        key={agent.id}
                        type="button"
                        aria-pressed={selectedAgent === agent.id}
                        onClick={() => { setSelectedAgent(agent.id); setSelectedTool(null); setSearchQuery(''); }}
                        className={choice(selectedAgent === agent.id, 'flex items-start gap-3 p-3 text-left')}
                      >
                        {renderIcon(agent.icon, 'mt-0.5 h-4 w-4 flex-shrink-0 text-primary')}
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-foreground">{agent.name}</span>
                          <span className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{agent.description}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </Collapse>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0">
                  <Label htmlFor="studio-platform" className={FIELD_LABEL}>Platform</Label>
                  <Select value={platform} onValueChange={setPlatform}>
                    <SelectTrigger id="studio-platform"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {STUDIO_PLATFORMS.map((p) => (
                        <SelectItem key={p.value} value={p.value} className="text-sm">{p.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="min-w-0">
                  <Label htmlFor="studio-tone" className={FIELD_LABEL}>Tone</Label>
                  <Select value={tone} onValueChange={setTone}>
                    <SelectTrigger id="studio-tone"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {['Professional', 'Casual', 'Humorous', 'Inspirational', 'Authoritative', 'Friendly', 'Urgent', 'Educational', 'Storytelling', 'Minimalist'].map((t) => (
                        <SelectItem key={t} value={t} className="text-sm">{t}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {moreOptions('text-options', !!keywords.trim() || !!brandVoice.trim(), (
                <>
                  <div>
                    <Label htmlFor="studio-keywords" className={FIELD_LABEL}>Keywords to include (optional)</Label>
                    <Input
                      id="studio-keywords"
                      placeholder="e.g. arabica, cold brew"
                      value={keywords}
                      maxLength={500}
                      onChange={(e) => setKeywords(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label htmlFor="studio-voice" className={FIELD_LABEL}>Brand Voice (optional)</Label>
                    <Input
                      id="studio-voice"
                      placeholder="e.g. Bold, innovative, witty..."
                      value={brandVoice}
                      maxLength={500}
                      onChange={(e) => setBrandVoice(e.target.value)}
                    />
                  </div>
                </>
              ))}
            </div>

            <div className={RESULT_COLUMN}>
              {resultPanel({ icon: Bot, empty: 'Your text will appear here', hint: 'Choose a tool or an agent, then describe what you need' }, output && (
                <div className="space-y-4 rounded-xl border border-border/70 bg-card p-5 shadow-card animate-fade-up sm:p-6">
                  <h2 className="text-lg font-semibold text-foreground">Result <span className="text-xs font-normal text-muted-foreground">· {output.length} characters</span></h2>
                  {srt && (
                    <Button variant="outline" size="sm" onClick={downloadSrt}>
                      <Download className="mr-2 h-4 w-4" aria-hidden="true" />Download subtitles (.srt)
                    </Button>
                  )}
                  {lastRun?.contentType === 'title' && outputItems.length > 0 ? (
                    <ul className="divide-y divide-border/70">
                      {outputItems.map((item) => (
                        <li key={item} className="flex items-center gap-3 py-2 text-base text-foreground">
                          <span className="min-w-0 flex-1 break-words">{item}</span>
                          <Button variant="ghost" size="icon" onClick={() => handleCopy(item)} aria-label="Copy this title">
                            {copied === item ? <Check className="h-4 w-4 animate-pop text-success" /> : <Copy className="h-4 w-4" />}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="min-h-[120px] max-w-[70ch] whitespace-pre-wrap break-words text-base leading-relaxed text-foreground">
                      {output}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2 border-t border-border/70 pt-4 sm:flex sm:flex-wrap">
                    <Button className="px-3 sm:px-5" pending={savingAs === 'post'} disabled={savingAs !== null} onClick={() => runSave('post', handleUseInPost)}>
                      <Share2 className="mr-2 h-4 w-4" aria-hidden="true" />Use in post
                    </Button>
                    <Button variant="outline" className="px-3 sm:px-5" onClick={() => handleCopy(output)}>
                      {copied === output ? <><Check className="mr-2 h-4 w-4 animate-pop text-success" aria-hidden="true" />Copied</> : <><Copy className="mr-2 h-4 w-4" aria-hidden="true" />{outputItems.length > 1 ? 'Copy all' : 'Copy'}</>}
                    </Button>
                    <Button variant="ghost" className="px-3" pending={savingAs === 'draft'} disabled={savingAs !== null} onClick={() => runSave('draft', handleSaveDraft)}>
                      <FileText className="mr-2 h-4 w-4" aria-hidden="true" />Save as draft
                    </Button>
                    <Button variant="ghost" className="px-3" pending={savingAs === 'library'} disabled={savingAs !== null} onClick={() => runSave('library', handleSaveLibrary)}>
                      <BookmarkPlus className="mr-2 h-4 w-4" aria-hidden="true" />Save to library
                    </Button>
                  </div>
                </div>
              ))}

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
        <TabsContent value="image" className="space-y-6">
          {composer({
            label: imageTask === 'edit' ? 'What to change' : imageTaskInfo.needsPrompt ? 'Prompt' : 'Note (optional)',
            placeholder: imageTask === 'edit' ? 'e.g. Replace the background with a beach at sunset'
              : imageTaskInfo.needsPrompt ? 'Describe the image you want to create...' : 'Not needed for this tool',
            rows: imageTaskInfo.needsPrompt ? 4 : 2,
            button: imageTask === 'generate' ? 'Generate Image' : imageTaskInfo.label,
            icon: ImageIcon,
            disabled: mediaBlocked,
            header: (
              <Segmented label="Image tool" className="w-full flex-wrap sm:w-fit">
                {IMAGE_TASKS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={imageTask === t.id}
                    disabled={loading || improving}
                    onClick={() => changeImageTask(t.id)}
                    className={segmentItem(imageTask === t.id, 'flex-1 sm:flex-none')}
                  >
                    {t.label}
                  </button>
                ))}
              </Segmented>
            ),
            extra: model?.needsImage ? (
              <div className="animate-fade-in">
                <p className={FIELD_LABEL}>Image to work on</p>
                {imagePicker('image/jpeg,image/png,image/webp', 'Upload image (max 4MB)')}
              </div>
            ) : (
              <div>
                <p className="mb-2 text-xs text-muted-foreground">Add style words to the prompt</p>
                <div className="flex flex-wrap gap-2">
                  {STYLE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.words}
                      disabled={!prompt.trim() || improving || prompt.includes(preset.words)}
                      onClick={() => setPrompt((current) => `${current.trim()}, ${preset.words}`)}
                      className="min-h-10 rounded-full bg-secondary px-4 text-sm text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            ),
          })}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className={OPTIONS}>
              {imageTask === 'generate' && (
              <div>
                <p className={FIELD_LABEL}>Aspect ratio</p>
                <div className="grid grid-cols-3 gap-2" role="group" aria-label="Aspect ratio">
                  {ASPECT_RATIOS.map((ar) => (
                    <button
                      key={ar.value}
                      type="button"
                      aria-pressed={imageSize === ar.value}
                      onClick={() => setImageSize(ar.value)}
                      className={choice(imageSize === ar.value, 'min-h-12 px-1 py-2 text-center text-xs')}
                    >
                      <span className="block font-semibold">{ar.label}</span>
                      <span className="block text-muted-foreground">{ar.dims}</span>
                    </button>
                  ))}
                </div>
              </div>
              )}

              {modelSelect('image')}

              {imageTask === 'generate' && moreOptions('image-options', !!negativePrompt.trim() || seed !== undefined || (!!model?.imageEndpoint && !!referenceImage), (
                <>
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <Label htmlFor="studio-negative" className="text-sm font-medium text-foreground">Negative prompt</Label>
                      <button type="button" onClick={() => setNegativePrompt(COMMON_NEGATIVES)} className="min-h-10 rounded-md text-xs font-medium text-primary hover:underline">Use common list</button>
                    </div>
                    <Textarea
                      id="studio-negative"
                      placeholder="What to avoid..."
                      value={negativePrompt}
                      onChange={(e) => setNegativePrompt(e.target.value)}
                      maxLength={1000}
                      rows={2}
                      className="resize-none text-sm"
                    />
                  </div>
                  {model?.hasGuidance && (
                    <div>
                      <div className="mb-3 flex justify-between">
                        <Label className="text-sm font-medium text-foreground">Guidance scale</Label>
                        <span className="text-sm font-medium tabular-nums text-primary">{guidanceScale.toFixed(1)}</span>
                      </div>
                      <Slider value={[guidanceScale]} min={1} max={20} step={0.5} onValueChange={(v) => setGuidanceScale(v[0])} />
                    </div>
                  )}
                  <div>
                    <Label htmlFor="studio-seed" className={FIELD_LABEL}>Seed (optional)</Label>
                    <Input
                      id="studio-seed"
                      type="number"
                      placeholder="Random"
                      value={seed ?? ''}
                      onChange={(e) => setSeed(e.target.value ? parseInt(e.target.value) : undefined)}
                    />
                  </div>
                  {model?.imageEndpoint && (
                    <div>
                      <p className={FIELD_LABEL}>Reference Image (optional)</p>
                      {imagePicker('image/jpeg,image/png,image/webp', 'Upload reference (max 4MB)')}
                    </div>
                  )}
                </>
              ))}
            </div>

            <div className={RESULT_COLUMN}>
              {resultPanel({ icon: ImageIcon, empty: 'Your generated images will appear here', hint: 'Write a prompt and hit generate', wait: 'Image generation may take 5-15 seconds' }, outputUrl && (
                <div className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-card animate-fade-up">
                  <img src={outputUrl} alt="AI Generated" className="max-h-[80vh] w-full bg-muted object-contain" />
                  <div className="p-4">{mediaActions}</div>
                </div>
              ))}

              {/* History strip */}
              {history.length > 0 && (
                <div>
                  <div className="mb-2 flex min-h-10 items-center justify-between">
                    <h2 className="text-lg font-semibold text-foreground">Recent</h2>
                    {history.length > 4 && (
                      <Button variant="ghost" size="sm" aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}>{showHistory ? 'Hide' : 'Show all'}</Button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {(showHistory ? history : history.slice(0, 4)).map((gen) => (
                      <button key={gen.id} type="button" className="lift overflow-hidden rounded-xl border border-border/70 bg-card text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => {
                        if (loading || improving) return;
                        clearOutput();
                        setOutput(gen.output ?? '');
                        setOutputUrl(gen.output_url ?? '');
                        setPrompt(gen.prompt);
                        setGenerationId(gen.id);
                        setLastRun({ prompt: gen.prompt, platform: gen.platform, contentType: gen.content_type });
                      }}>
                        {gen.output_url ? (
                          <img src={gen.output_url} alt="" loading="lazy" className="aspect-square w-full object-cover" />
                        ) : (
                          <span className="flex aspect-square w-full items-center justify-center bg-secondary"><FileText className="h-5 w-5 text-muted-foreground" aria-hidden="true" /></span>
                        )}
                        <span className="block truncate px-3 py-2 text-xs text-muted-foreground">{gen.prompt}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </TabsContent>

        {/* ═══════════════ VIDEO STUDIO ═══════════════ */}
        <TabsContent value="video" className="space-y-6">
          {composer({
            label: 'Prompt',
            placeholder: 'Describe the video scene...',
            rows: 4,
            button: 'Generate Video',
            icon: Video,
            disabled: mediaBlocked,
            header: (
              <Segmented label="Start from" className="w-full sm:w-fit">
                {([['text-to-video', 'Text to Video'], ['image-to-video', 'Image to Video']] as const).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={videoMode === mode}
                    onClick={() => setVideoMode(mode)}
                    className={segmentItem(videoMode === mode, 'flex-1 sm:flex-none')}
                  >
                    {label}
                  </button>
                ))}
              </Segmented>
            ),
            extra: videoMode === 'image-to-video' && (
              <div className="animate-fade-in">
                <p className={FIELD_LABEL}>Start image</p>
                {imagePicker('image/jpeg,image/png', 'Upload start frame')}
              </div>
            ),
          })}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className={OPTIONS}>
              {/* Aspect ratio: a start image sets the shape itself */}
              {videoMode === 'text-to-video' && model?.aspectRatios && (
                <div>
                  <p className={FIELD_LABEL}>Aspect ratio</p>
                  <div className="grid grid-cols-3 gap-2" role="group" aria-label="Aspect ratio">
                    {ASPECT_RATIOS.filter((ar) => model.aspectRatios!.includes(ar.value)).map((ar) => (
                      <button key={ar.value} type="button" aria-pressed={aspectRatio === ar.value} onClick={() => setAspectRatio(ar.value)} className={choice(aspectRatio === ar.value, 'min-h-10 px-1 text-xs font-semibold')}>
                        {ar.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <p className={FIELD_LABEL}>Duration</p>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Duration">
                  {model?.durations?.map((d) => (
                    <button key={d} type="button" aria-pressed={duration === d} onClick={() => setDuration(d)} className={choice(duration === d, 'min-h-10 px-4 text-sm font-semibold')}>
                      {d}s
                    </button>
                  ))}
                </div>
              </div>

              {modelSelect('video')}
            </div>

            <div className={RESULT_COLUMN}>
              {resultPanel({ icon: Video, empty: 'Your generated videos will appear here', wait: 'This can take a few minutes. You can leave this page: when the video is ready, you will find it on the History page.' }, outputUrl && (
                <div className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-card animate-fade-up">
                  <video src={outputUrl} controls className="max-h-[80vh] w-full bg-muted" />
                  <div className="p-4">{mediaActions}</div>
                </div>
              ))}
            </div>
          </div>
        </TabsContent>

        {/* ═══════════════ AUDIO STUDIO ═══════════════ */}
        <TabsContent value="audio" className="space-y-6">
          {composer({
            label: 'Text / Script',
            placeholder: 'Enter the text you want to turn into speech...',
            rows: 5,
            button: 'Generate Audio',
            icon: Music,
            disabled: mediaBlocked,
          })}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className={OPTIONS}>
              <div>
                <Label htmlFor="studio-speaker" className={FIELD_LABEL}>Voice</Label>
                <Select value={voice} onValueChange={setVoice}>
                  <SelectTrigger id="studio-speaker"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {MEDIA_VOICES.map((v) => (
                      <SelectItem key={v} value={v} className="text-sm">{v}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <div className="mb-3 flex justify-between">
                  <Label className="text-sm font-medium text-foreground">Speaking speed</Label>
                  <span className="text-sm font-medium tabular-nums text-primary">{speed.toFixed(1)}x</span>
                </div>
                <Slider value={[speed]} min={SPEECH_SPEED.min} max={SPEECH_SPEED.max} step={0.1} onValueChange={(v) => setSpeed(v[0])} />
              </div>

              {modelSelect('audio')}
            </div>

            <div className={RESULT_COLUMN}>
              {resultPanel({ icon: Music, empty: 'Your generated audio will appear here' }, outputUrl && (
                <div className="space-y-5 rounded-xl border border-border/70 bg-card p-5 shadow-card animate-fade-up sm:p-6">
                  <h2 className="text-lg font-semibold text-foreground">Audio output</h2>
                  <audio src={outputUrl} controls className="w-full" />
                  {mediaActions}
                </div>
              ))}
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* Insufficient tokens warning */}
      {!canGenerate && (
        <div className="fixed inset-x-4 bottom-4 z-30 flex items-center gap-3 rounded-xl border border-destructive/20 bg-card p-4 shadow-float animate-fade-up sm:left-auto sm:max-w-sm">
          <AlertCircle className="h-5 w-5 flex-shrink-0 text-destructive" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-destructive">Insufficient tokens</p>
            <p className="mt-0.5 text-xs text-destructive">Need {tokenCost} tokens, have {tokenBank}.</p>
          </div>
          <Button size="sm" variant="destructive" className="flex-shrink-0" asChild>
            <Link href="/billing">Upgrade</Link>
          </Button>
        </div>
      )}
    </PageContainer>
  );
}
