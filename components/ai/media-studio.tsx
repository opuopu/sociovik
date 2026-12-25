'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle, Download, Eraser, Image as ImageIcon, Maximize2, PenLine, Share2, Upload, Video, X, Zap,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { studioGenerate, fetchStudioHistory, ASPECT_RATIOS, STYLE_PRESETS, type StudioGenerateResult } from '@/lib/studio';
import {
  DEFAULT_IMAGE_TASK_MODEL, DEFAULT_MEDIA_MODEL, MEDIA_MODELS, findMediaModel, imageTaskOf, mediaTokenCost, textModeCost,
} from '@/supabase/functions/ai-generate/models';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Segmented, segmentItem } from '@/components/ux/segmented';
import { Spinner } from '@/components/ux/spinner';
import { EmptyState } from '@/components/ux/states';
import { startRouteProgress } from '@/components/ux/route-progress';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

type MediaResult = StudioGenerateResult & { jobId?: string; status?: 'pending' | 'completed' | 'failed' };
type Mode = 'create' | 'edit';
const CHECK_EVERY_MS = 5000;
const MAX_REFERENCE_BYTES = 4 * 1024 * 1024;
const IMPROVE_COST = textModeCost('improve_prompt');

// A piece of media on screen: a running job, a failed one, or a saved result from the history
interface Item {
  key: string;
  state: 'running' | 'failed' | 'done';
  prompt: string;
  url?: string;
  error?: string;
  label?: string;
  jobId?: string;
}

async function waitForJob(jobId: string, isOpen: () => boolean): Promise<MediaResult | null> {
  for (let first = true; ; first = false) {
    // Ask at once the first time: the job may already be finished (the page was closed meanwhile)
    if (!first) await new Promise((resolve) => setTimeout(resolve, CHECK_EVERY_MS));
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

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(',')[1]);
    reader.onerror = () => reject(new Error('The image could not be read.'));
    reader.readAsDataURL(blob);
  });
}

export function MediaStudio({ kind }: { kind: 'image' | 'video' }) {
  const { user, profile, refreshProfile } = useAuth();
  const { workspace } = useWorkspace();
  const { toast } = useToast();
  const router = useRouter();
  const mounted = useRef(true);
  const activeJobs = useRef(new Set<string>()); // one card and one poller per job
  const fileInput = useRef<HTMLInputElement>(null);
  const promptBox = useRef<HTMLTextAreaElement>(null);

  const [mode, setMode] = useState<Mode>('create');
  const [prompt, setPrompt] = useState('');
  const [modelKey, setModelKey] = useState(DEFAULT_MEDIA_MODEL[kind]);
  const [aspect, setAspect] = useState(kind === 'image' ? '1:1' : '16:9');
  const [count, setCount] = useState(1);
  const [duration, setDuration] = useState('5');
  const [reference, setReference] = useState<{ base64: string; name: string; preview: string } | null>(null);
  const [running, setRunning] = useState<Item[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [selected, setSelected] = useState<{ url: string; prompt: string } | null>(null);
  const [busyAction, setBusyAction] = useState('');
  const [improving, setImproving] = useState(false);

  const tokenBank = profile?.token_bank ?? 0;
  const task = kind === 'image' ? (mode === 'edit' ? 'edit' : 'generate') : undefined;
  const models = MEDIA_MODELS.filter((m) => m.kind === kind && (kind !== 'image' || imageTaskOf(m) === task));
  const model = findMediaModel(kind, modelKey);
  const unit = model ? mediaTokenCost(model) : 0;
  const runs = kind === 'image' ? count : 1;
  const total = unit * runs;
  const imageToVideo = kind === 'video' && !!reference;
  const needsReference = (kind === 'image' && !!model?.needsImage) && !reference;
  const canUseReference = kind === 'video' ? !!model?.imageEndpoint : !!(model?.needsImage || model?.imageEndpoint);
  const ratios = kind === 'image'
    ? ASPECT_RATIOS
    : ASPECT_RATIOS.filter((a) => model?.aspectRatios?.includes(a.value));
  const showRatio = kind === 'image' ? !model?.needsImage && !reference : !imageToVideo && ratios.length > 0;
  const hasEnough = tokenBank >= total;
  const generating = running.some((r) => r.state === 'running');
  const blocked = !prompt.trim() || !hasEnough || needsReference || improving;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const loadHistory = useCallback(async () => {
    if (!user) return;
    const rows = await fetchStudioHistory(user.id, kind, 40);
    if (mounted.current) setHistory(rows.filter((r: any) => r.output_url));
  }, [user, kind]);

  useEffect(() => { loadHistory(); }, [loadHistory]);

  const chooseModel = (key: string) => {
    setModelKey(key);
    const next = findMediaModel(kind, key);
    if (next?.durations && !next.durations.includes(duration)) setDuration(next.durations[0]);
    if (next?.aspectRatios && !next.aspectRatios.includes(aspect) && kind === 'video') setAspect(next.aspectRatios[0]);
    if (!next?.imageEndpoint && !next?.needsImage) setReference(null);
  };

  const changeMode = (next: Mode) => {
    setMode(next);
    setModelKey(next === 'edit' ? DEFAULT_IMAGE_TASK_MODEL.edit : DEFAULT_MEDIA_MODEL.image);
  };

  const readFile = async (file: File) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      toast({ title: 'Unsupported image', description: 'Use a JPG, PNG or WebP file.', variant: 'destructive' });
      return;
    }
    if (file.size > MAX_REFERENCE_BYTES) {
      toast({ title: 'Image too large', description: 'Max size is 4MB.', variant: 'destructive' });
      return;
    }
    setReference({ base64: await toBase64(file), name: file.name, preview: URL.createObjectURL(file) });
  };

  const clearReference = () => {
    if (reference) URL.revokeObjectURL(reference.preview);
    setReference(null);
    if (fileInput.current) fileInput.current.value = '';
  };

  // Runs one job to its end and updates its card. Returns the finished file link.
  const runJob = async (key: string, start: () => Promise<MediaResult>, runPrompt: string, knownJobId?: string) => {
    if (knownJobId && activeJobs.current.has(knownJobId)) return;
    if (knownJobId) activeJobs.current.add(knownJobId);
    let ownedJob = knownJobId;
    setRunning((list) => (list.some((r) => r.key === key) ? list : [{ key, state: 'running', prompt: runPrompt, jobId: knownJobId }, ...list]));
    try {
      let result = await start();
      if (result.status === 'pending' && result.jobId) {
        if (!ownedJob) {
          if (activeJobs.current.has(result.jobId)) {
            setRunning((list) => list.filter((r) => r.key !== key));
            return;
          }
          activeJobs.current.add(result.jobId);
          ownedJob = result.jobId;
          const id = result.jobId;
          setRunning((list) => list.map((r) => (r.key === key ? { ...r, jobId: id } : r)));
        }
        refreshProfile(); // the tokens are already taken
        const waited = await waitForJob(result.jobId, () => mounted.current);
        if (!waited) return;
        result = waited;
      }
      if (!mounted.current) return;
      if (!result.success) throw new Error(result.error ?? 'Generation failed');
      const url = result.imageUrl ?? result.videoUrl;
      setRunning((list) => list.filter((r) => r.key !== key));
      if (url) setSelected({ url, prompt: runPrompt });
      await loadHistory();
    } catch (err: any) {
      if (mounted.current) {
        setRunning((list) => list.map((r) => (r.key === key ? { ...r, state: 'failed', error: err.message ?? 'Generation failed' } : r)));
      }
    } finally {
      if (ownedJob) activeJobs.current.delete(ownedJob);
      if (mounted.current) await refreshProfile();
    }
  };

  // Safety net: any card whose job is already finished in the database is cleared and the gallery reloaded
  const runningJobIds = running.filter((r) => r.state === 'running' && r.jobId).map((r) => r.jobId!).join(',');
  useEffect(() => {
    if (!runningJobIds) return;
    const ids = runningJobIds.split(',');
    const timer = setInterval(async () => {
      const { data } = await supabase.from('media_jobs').select('id, status').in('id', ids);
      const done = (data ?? []).filter((j) => j.status === 'completed').map((j) => j.id);
      if (!done.length || !mounted.current) return;
      setRunning((list) => list.filter((r) => !(r.jobId && done.includes(r.jobId))));
      loadHistory();
    }, CHECK_EVERY_MS + 2000);
    return () => clearInterval(timer);
  }, [runningJobIds, loadHistory]);

  // A file that was still being made when the page was closed
  useEffect(() => {
    if (!user) return;
    (async () => {
      const { data, error } = await supabase.from('media_jobs')
        .select('id, prompt').eq('user_id', user.id).eq('status', 'pending').eq('kind', kind)
        .order('created_at', { ascending: false }).limit(4);
      if (error || !data?.length || !mounted.current) return;
      data.forEach((job) => {
        runJob(`resume-${job.id}`, async () => ({ success: true, status: 'pending', jobId: job.id }), job.prompt, job.id);
      });
    })();
    // Once, when the user is known
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, kind]);

  const generate = () => {
    if (!user || blocked || !model) return;
    const base = {
      prompt: prompt.trim(), contentType: kind === 'image' ? (mode === 'edit' ? 'image_edit' : 'ai_image') : 'video_concept',
      platform: 'general', userId: user.id, workspaceId: workspace?.id, falModelId: model.key,
    };
    const startedAt = Date.now();
    for (let i = 0; i < runs; i++) {
      runJob(`${startedAt}-${i}`, () => kind === 'image'
        ? studioGenerate({
          ...base, studioType: 'image', imageSize: aspect,
          referenceImageBase64: canUseReference ? reference?.base64 : undefined,
        })
        : studioGenerate({
          ...base, studioType: 'video', duration,
          aspectRatio: !imageToVideo && model.aspectRatios ? aspect : undefined,
          referenceImageBase64: reference?.base64,
        }), prompt.trim());
    }
  };

  const improve = async () => {
    if (!user || !prompt.trim() || improving) return;
    setImproving(true);
    try {
      const result = await studioGenerate({
        prompt, platform: 'general', userId: user.id, workspaceId: workspace?.id,
        contentType: 'improve_prompt', studioType: 'text', promptFor: kind,
      });
      if (result.success && result.text) { setPrompt(result.text); await refreshProfile(); }
      else toast({ title: 'Could not improve the prompt', description: result.error, variant: 'destructive' });
    } finally {
      setImproving(false);
    }
  };

  // Runs a tool on the picked image: upscale or background removal
  const runTool = async (tool: 'upscale' | 'remove_background') => {
    if (!selected || !user || busyAction) return;
    const toolModel = findMediaModel('image', DEFAULT_IMAGE_TASK_MODEL[tool === 'upscale' ? 'upscale' : 'remove-background'])!;
    if (tokenBank < mediaTokenCost(toolModel)) {
      toast({ title: 'Not enough tokens', description: `This needs ${mediaTokenCost(toolModel)} tokens.`, variant: 'destructive' });
      return;
    }
    setBusyAction(tool);
    try {
      const blob = await (await fetch(selected.url)).blob();
      if (blob.size > MAX_REFERENCE_BYTES) throw new Error('This image is over 4MB, so it cannot be processed again.');
      const base64 = await toBase64(blob);
      await runJob(`${tool}-${Date.now()}`, () => studioGenerate({
        prompt: selected.prompt, contentType: tool, platform: 'general', userId: user.id, workspaceId: workspace?.id,
        studioType: 'image', falModelId: toolModel.key, referenceImageBase64: base64,
      }), selected.prompt);
    } catch (err: any) {
      toast({ title: 'Could not start', description: err.message, variant: 'destructive' });
    } finally {
      setBusyAction('');
    }
  };

  // Moves the picked image into the edit form as the photo to work on
  const startEdit = async () => {
    if (!selected || busyAction) return;
    setBusyAction('edit');
    try {
      const blob = await (await fetch(selected.url)).blob();
      if (blob.size > MAX_REFERENCE_BYTES) throw new Error('This image is over 4MB, so it cannot be edited.');
      const base64 = await toBase64(blob);
      setMode('edit');
      setModelKey(DEFAULT_IMAGE_TASK_MODEL.edit);
      setReference({ base64, name: 'Picked image', preview: selected.url });
      setPrompt('');
      promptBox.current?.focus();
    } catch (err: any) {
      toast({ title: 'Could not open the editor', description: err.message, variant: 'destructive' });
    } finally {
      setBusyAction('');
    }
  };

  const useInPost = () => {
    if (!selected) return;
    startRouteProgress();
    router.push(`/dashboard/publish/compose?media=${encodeURIComponent(selected.url)}`);
  };

  const FIELD = 'mb-1.5 block text-sm font-medium text-foreground';
  const choice = (active: boolean) => cn(
    'rounded-lg border text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
    active ? 'border-primary bg-primary/5 text-foreground' : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
  );

  const Media = ({ url, className }: { url: string; className?: string }) => kind === 'video'
    ? <video src={url} muted playsInline preload="metadata" className={className} />
    : <img src={url} alt="" loading="lazy" className={className} />;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[22rem_1fr]">
      {/* Controls */}
      <section className="space-y-5 rounded-xl border border-border/70 bg-card p-5 shadow-card lg:self-start">
        {kind === 'image' && (
          <Segmented label="Image tool" className="w-full">
            {([['create', 'Create'], ['edit', 'Edit photo']] as const).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={mode === id} onClick={() => changeMode(id)} className={segmentItem(mode === id, 'flex-1')}>
                {label}
              </button>
            ))}
          </Segmented>
        )}

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <Label htmlFor={`${kind}-prompt`} className="text-sm font-semibold text-foreground">
              {mode === 'edit' ? 'What to change' : 'Prompt'}
            </Label>
            <span className="text-xs tabular-nums text-muted-foreground">{prompt.length}/4000</span>
          </div>
          <Textarea
            id={`${kind}-prompt`}
            ref={promptBox}
            value={prompt}
            maxLength={4000}
            rows={5}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={mode === 'edit' ? 'e.g. Replace the background with a beach at sunset'
              : kind === 'image' ? 'Describe the image you want to create...' : 'Describe the scene and how it moves...'}
            className="resize-none text-base leading-relaxed sm:text-sm"
          />
          <Button
            type="button" variant="ghost" size="sm" className="mt-1 h-9 px-2" pending={improving}
            disabled={!prompt.trim() || improving || tokenBank < IMPROVE_COST} onClick={improve}
          >
            <PenLine className="mr-1.5 h-4 w-4 text-primary" aria-hidden="true" />Improve prompt · {IMPROVE_COST} tokens
          </Button>
          {kind === 'image' && mode === 'create' && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {STYLE_PRESETS.map((preset) => (
                <button
                  key={preset.id} type="button" title={preset.words}
                  disabled={!prompt.trim() || prompt.includes(preset.words)}
                  onClick={() => setPrompt((cur) => `${cur.trim()}, ${preset.words}`)}
                  className="min-h-9 rounded-full bg-secondary px-3 text-xs text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {(canUseReference || kind === 'video') && (
          <div>
            <p className={FIELD}>
              {mode === 'edit' ? 'Photo to edit' : kind === 'video' ? 'Start image (optional)' : 'Reference image (optional)'}
            </p>
            {reference ? (
              <div className="flex items-center gap-2 rounded-lg border border-border bg-muted p-2">
                <img src={reference.preview} alt="" className="h-12 w-12 flex-shrink-0 rounded-md object-cover" />
                <span className="min-w-0 flex-1 truncate text-sm text-foreground">{reference.name}</span>
                <Button type="button" variant="ghost" size="icon" onClick={clearReference} aria-label="Remove image"><X className="h-4 w-4" /></Button>
              </div>
            ) : (
              <button
                type="button"
                disabled={!canUseReference}
                onClick={() => fileInput.current?.click()}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border px-3 text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                {canUseReference ? 'Upload image (max 4MB)' : 'This model does not use an image'}
              </button>
            )}
            <input
              ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) readFile(f); }}
            />
          </div>
        )}

        <div>
          <Label htmlFor={`${kind}-model`} className={FIELD}>Model</Label>
          <Select value={modelKey} onValueChange={chooseModel}>
            <SelectTrigger id={`${kind}-model`}><SelectValue /></SelectTrigger>
            <SelectContent>
              {models.map((m) => (
                <SelectItem key={m.key} value={m.key} className="text-sm">{m.name} · {mediaTokenCost(m)} tokens</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {model?.description && <p className="mt-1.5 text-xs text-muted-foreground">{model.description}</p>}
        </div>

        {showRatio && (
          <div>
            <p className={FIELD}>Aspect ratio</p>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Aspect ratio">
              {ratios.map((ar) => (
                <button key={ar.value} type="button" aria-pressed={aspect === ar.value} onClick={() => setAspect(ar.value)} className={cn(choice(aspect === ar.value), 'min-h-10 px-1')}>
                  {ar.value}
                </button>
              ))}
            </div>
          </div>
        )}
        {kind === 'video' && imageToVideo && (
          <p className="text-xs text-muted-foreground">The video keeps the shape of your start image.</p>
        )}

        {kind === 'video' && model?.durations && (
          <div>
            <p className={FIELD}>Duration</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Duration">
              {model.durations.map((d) => (
                <button key={d} type="button" aria-pressed={duration === d} onClick={() => setDuration(d)} className={cn(choice(duration === d), 'min-h-10 px-4')}>
                  {d}s
                </button>
              ))}
            </div>
          </div>
        )}

        {kind === 'image' && (
          <div>
            <p className={FIELD}>Number of images</p>
            <div className="flex gap-2" role="group" aria-label="Number of images">
              {[1, 2, 3, 4].map((n) => (
                <button key={n} type="button" aria-pressed={count === n} onClick={() => setCount(n)} className={cn(choice(count === n), 'min-h-10 flex-1')}>
                  {n}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-2 border-t border-border/70 pt-4">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Cost{runs > 1 ? ` (${runs} × ${unit})` : ''}</span>
            <span className="flex items-center gap-1 font-semibold tabular-nums text-foreground">
              <Zap className="h-4 w-4 text-primary" aria-hidden="true" />{total} tokens
            </span>
          </div>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Your balance</span><span className="tabular-nums">{tokenBank.toLocaleString()} tokens</span>
          </div>
          <Button size="lg" className="w-full" disabled={blocked} onClick={generate}>
            {kind === 'image' ? <ImageIcon className="mr-2 h-4 w-4" aria-hidden="true" /> : <Video className="mr-2 h-4 w-4" aria-hidden="true" />}
            {mode === 'edit' ? 'Edit image' : kind === 'image' ? 'Generate' : 'Generate video'} · {total} tokens
          </Button>
          {needsReference && <p className="text-xs text-muted-foreground">Upload the photo to edit first.</p>}
          {!hasEnough && (
            <p role="alert" className="flex items-center gap-1.5 text-xs text-destructive">
              <AlertCircle className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
              Not enough tokens. <Link href="/billing" className="underline">Upgrade</Link>
            </p>
          )}
        </div>
      </section>

      {/* Results */}
      <div className="min-w-0 space-y-6">
        {selected && (
          <section className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-card animate-fade-up" aria-label="Selected result">
            {kind === 'video'
              ? <video src={selected.url} controls className="max-h-[70vh] w-full bg-muted" />
              : <img src={selected.url} alt={selected.prompt} className="max-h-[70vh] w-full bg-muted object-contain" />}
            <div className="space-y-3 p-4">
              <p className="line-clamp-2 text-sm text-muted-foreground">{selected.prompt}</p>
              <div className="flex flex-wrap gap-2">
                <Button onClick={useInPost}><Share2 className="mr-2 h-4 w-4" aria-hidden="true" />Use in post</Button>
                <Button variant="outline" asChild>
                  <a href={selected.url} download target="_blank" rel="noopener noreferrer"><Download className="mr-2 h-4 w-4" aria-hidden="true" />Download</a>
                </Button>
                {kind === 'image' && (
                  <>
                    <Button variant="outline" pending={busyAction === 'upscale'} disabled={!!busyAction} onClick={() => runTool('upscale')}>
                      <Maximize2 className="mr-2 h-4 w-4" aria-hidden="true" />Upscale · {mediaTokenCost(findMediaModel('image', DEFAULT_IMAGE_TASK_MODEL.upscale)!)}
                    </Button>
                    <Button variant="outline" pending={busyAction === 'remove_background'} disabled={!!busyAction} onClick={() => runTool('remove_background')}>
                      <Eraser className="mr-2 h-4 w-4" aria-hidden="true" />Remove background · {mediaTokenCost(findMediaModel('image', DEFAULT_IMAGE_TASK_MODEL['remove-background'])!)}
                    </Button>
                    <Button variant="outline" pending={busyAction === 'edit'} disabled={!!busyAction} onClick={startEdit}>
                      <PenLine className="mr-2 h-4 w-4" aria-hidden="true" />Edit
                    </Button>
                  </>
                )}
                <Button variant="ghost" onClick={() => setSelected(null)}>Close</Button>
              </div>
            </div>
          </section>
        )}

        <section aria-live="polite" aria-label="Gallery">
          <h2 className="mb-3 text-lg font-semibold text-foreground">{kind === 'image' ? 'Your images' : 'Your videos'}</h2>
          {running.length === 0 && history.length === 0 ? (
            <div className="flex min-h-[18rem] items-center justify-center rounded-xl bg-muted">
              <EmptyState
                icon={kind === 'image' ? ImageIcon : Video}
                title={kind === 'image' ? 'Your images will appear here' : 'Your videos will appear here'}
                description="Write a prompt and press generate"
              />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {running.map((r) => (
                <div
                  key={r.key} role={r.state === 'failed' ? 'alert' : undefined}
                  className={cn(
                    'flex aspect-square flex-col items-center justify-center gap-2 rounded-xl p-3 text-center',
                    r.state === 'failed' ? 'bg-destructive-soft' : 'bg-muted',
                  )}
                >
                  {r.state === 'running' ? (
                    <>
                      <Spinner className="h-7 w-7" />
                      <p className="text-xs text-muted-foreground">{kind === 'video' ? 'Making your video. You can leave this page.' : 'Generating...'}</p>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="h-5 w-5 text-destructive" aria-hidden="true" />
                      <p className="line-clamp-4 break-words text-xs text-destructive">{r.error}</p>
                      <button type="button" className="min-h-10 px-3 text-xs font-medium text-destructive underline" onClick={() => setRunning((l) => l.filter((x) => x.key !== r.key))}>Dismiss</button>
                    </>
                  )}
                </div>
              ))}
              {history.map((gen) => (
                <button
                  key={gen.id} type="button" title={gen.prompt}
                  onClick={() => { setSelected({ url: gen.output_url, prompt: gen.prompt }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                  className={cn(
                    'lift overflow-hidden rounded-xl border bg-card text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    selected?.url === gen.output_url ? 'border-primary' : 'border-border/70',
                  )}
                >
                  <Media url={gen.output_url} className="aspect-square w-full bg-muted object-cover" />
                  <span className="block truncate px-3 py-2 text-xs text-muted-foreground">{gen.prompt}</span>
                </button>
              ))}
            </div>
          )}
          {generating && <p className="sr-only">Generation in progress</p>}
        </section>
      </div>
    </div>
  );
}
