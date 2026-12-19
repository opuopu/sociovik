'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { PLATFORMS, CONTENT_TYPES, saveToDrafts, saveToLibrary } from '@/lib/ai-engine';
import { GeneratedMedia } from '@/components/ai/generated-media';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { Clock, Copy, Check, BookmarkPlus, FileText, RefreshCw, ChevronDown } from 'lucide-react';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { Spinner } from '@/components/ux/spinner';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { ContentCard, ContentAction } from '@/components/content/content-card';

interface Generation {
  id: string;
  prompt: string;
  output: string;
  output_url: string | null;
  image_url: string | null;
  studio_type: string | null;
  platform: string;
  content_type: string;
  provider_slug: string;
  tokens_used: number | null;
  is_saved: boolean;
  created_at: string;
}

const mediaUrl = (gen: Generation) => gen.output_url || gen.image_url || null;

export default function HistoryPage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const { toast } = useToast();
  const [generations, setGenerations] = useState<Generation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [hasMore, setHasMore] = useState(true);
  const [page, setPage] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [filterPlatform, setFilterPlatform] = useState('all');
  const [filterType, setFilterType] = useState('all');
  const [expanded, setExpanded] = useState<string | null>(null);

  const PAGE_SIZE = 15;

  const fetchGenerations = async (reset = false) => {
    if (!user) return;
    const currentPage = reset ? 0 : page;
    const from = currentPage * PAGE_SIZE;

    if (reset) setLoading(true); else setLoadingMore(true);

    let query = supabase
      .from('ai_generations')
      .select('id, prompt, output, output_url, image_url, studio_type, platform, content_type, provider_slug, tokens_used, is_saved, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .range(from, from + PAGE_SIZE - 1);

    if (filterPlatform !== 'all') query = query.eq('platform', filterPlatform);
    if (filterType !== 'all') query = query.eq('content_type', filterType);

    const { data, error } = await query;
    setLoadError(error?.message ?? '');
    if (error) {
      setLoading(false);
      setLoadingMore(false);
      return;
    }
    const rows = data ?? [];
    if (reset) setGenerations(rows);
    else setGenerations((prev) => [...prev, ...rows]);
    setHasMore(rows.length === PAGE_SIZE);
    setPage(reset ? 1 : currentPage + 1);
    setLoading(false);
    setLoadingMore(false);
  };

  useEffect(() => { fetchGenerations(true); }, [user, filterPlatform, filterType]);

  const handleCopy = async (gen: Generation) => {
    await navigator.clipboard.writeText(gen.output);
    setCopiedId(gen.id);
    setTimeout(() => setCopiedId(null), 2000);
    toast({ title: 'Copied to clipboard' });
  };

  const saveFields = (gen: Generation) => ({
    userId: user!.id, workspaceId: workspace?.id, content: gen.output, title: gen.prompt.slice(0, 60),
    platform: gen.platform, contentType: gen.content_type, generationId: gen.id,
  });

  const handleSaveDraft = async (gen: Generation) => {
    if (!user) return;
    const { error } = await saveToDrafts(saveFields(gen));
    if (error) toast({ title: 'Could not save the draft', description: error.message, variant: 'destructive' });
    else toast({ title: 'Saved to drafts', variant: 'success' });
  };

  const handleSaveLibrary = async (gen: Generation) => {
    if (!user) return;
    const { error } = await saveToLibrary({ ...saveFields(gen), tags: [gen.platform, gen.content_type] });
    if (error) {
      toast({ title: 'Could not save to the library', description: error.message, variant: 'destructive' });
      return;
    }
    const { error: markError } = await supabase.from('ai_generations').update({ is_saved: true }).eq('id', gen.id);
    if (markError) console.error('[History] Could not mark as saved:', markError.message);
    setGenerations((prev) => prev.map((g) => g.id === gen.id ? { ...g, is_saved: true } : g));
    toast({ title: 'Saved to library', variant: 'success' });
  };

  return (
    <PageContainer size="default" className="animate-fade-up">
      <PageHeader
        title="Generation History"
        icon={Clock}
        description="All your AI-generated content"
        actions={
          <Button variant="outline" onClick={() => fetchGenerations(true)}>
            <RefreshCw className="mr-1.5 h-4 w-4" />Refresh
          </Button>
        }
      />

      <div className="mb-6 flex flex-col gap-3 sm:flex-row">
        <Select value={filterPlatform} onValueChange={setFilterPlatform}>
          <SelectTrigger className="h-10 w-full sm:w-48" aria-label="Filter by platform">
            <SelectValue placeholder="All platforms" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All platforms</SelectItem>
            {PLATFORMS.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filterType} onValueChange={setFilterType}>
          <SelectTrigger className="h-10 w-full sm:w-52" aria-label="Filter by type">
            <SelectValue placeholder="All types" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            {CONTENT_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Spinner label="Loading history" className="h-6 w-6" /></div>
      ) : loadError ? (
        <ErrorState title="Could not load your history" message={loadError} />
      ) : generations.length === 0 ? (
        <EmptyState icon={Clock} title="No generations yet" description="Content you generate will show up here." actionLabel="Open the generator" actionHref="/dashboard/generate" />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {generations.map((gen) => (
              <ContentCard
                key={gen.id}
                badges={
                  <>
                    <Badge variant="info" className="capitalize">{gen.platform}</Badge>
                    <Badge variant="neutral" className="capitalize">{gen.content_type?.replace('_', ' ')}</Badge>
                    {gen.is_saved && <Badge variant="success"><Check className="mr-1 h-3 w-3" aria-hidden="true" />Saved</Badge>}
                  </>
                }
                meta={
                  <>
                    <span className="flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {new Date(gen.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <span>{gen.provider_slug}</span>
                    <span>{gen.tokens_used ?? 0} tokens</span>
                  </>
                }
                actions={
                  gen.output ? (
                    <>
                      <ContentAction showLabel label={copiedId === gen.id ? 'Copied' : 'Copy'}
                        icon={copiedId === gen.id ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
                        onClick={() => handleCopy(gen)} />
                      {!mediaUrl(gen) && (
                        <ContentAction showLabel label="Draft" icon={<FileText className="h-4 w-4" />} onClick={() => handleSaveDraft(gen)} />
                      )}
                      {!gen.is_saved && (
                        <ContentAction showLabel label="Save" icon={<BookmarkPlus className="h-4 w-4" />} onClick={() => handleSaveLibrary(gen)} />
                      )}
                    </>
                  ) : undefined
                }
              >
                <p className="mb-2 line-clamp-1 text-xs italic text-muted-foreground">&quot;{gen.prompt}&quot;</p>
                {mediaUrl(gen) ? (
                  <GeneratedMedia url={mediaUrl(gen)!} type={gen.studio_type} />
                ) : (
                  <p className={`text-sm leading-relaxed text-foreground ${expanded === gen.id ? '' : 'line-clamp-3'}`}>
                    {gen.output}
                  </p>
                )}
                {!mediaUrl(gen) && gen.output && gen.output.length > 200 && (
                  <button
                    onClick={() => setExpanded(expanded === gen.id ? null : gen.id)}
                    aria-expanded={expanded === gen.id}
                    className="mt-1 flex min-h-10 items-center gap-0.5 text-sm font-medium text-primary hover:underline"
                  >
                    {expanded === gen.id ? 'Show less' : 'Show more'}
                    <ChevronDown className={`h-3.5 w-3.5 transition-transform ${expanded === gen.id ? 'rotate-180' : ''}`} />
                  </button>
                )}
              </ContentCard>
            ))}
          </div>

          {hasMore && (
            <div className="mt-6 text-center">
              <Button variant="outline" onClick={() => fetchGenerations()} pending={loadingMore} className="gap-2">
                <ChevronDown className="h-4 w-4" />
                Load more
              </Button>
            </div>
          )}
        </>
      )}
    </PageContainer>
  );
}
