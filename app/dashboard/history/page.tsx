'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { PLATFORMS, CONTENT_TYPES, saveToDrafts, saveToLibrary } from '@/lib/ai-engine';
import { GeneratedMedia } from '@/components/ai/generated-media';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { Clock, Copy, Check, BookmarkPlus, FileText, Loader2, RefreshCw, ChevronDown } from 'lucide-react';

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

const PROVIDER_ICONS: Record<string, string> = {
  llm: '🤖', fal: '🖼️', openai: '🤖', gemini: '✨', openrouter: '🔀', flux: '🖼️', sagemind: '🧠', nanobanana: '🍌',
};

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
    else toast({ title: 'Saved to drafts' });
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
    toast({ title: 'Saved to library' });
  };

  const platformColor = (p: string) => PLATFORMS.find((x) => x.value === p)?.color ?? 'bg-gray-100 text-gray-600';

  return (
    <div className="p-6 lg:p-8 max-w-5xl animate-fade-in">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Generation History</h1>
          <p className="text-gray-500 text-sm mt-0.5">All your AI-generated content</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => fetchGenerations(true)} className="gap-1.5 h-8">
          <RefreshCw className="w-3.5 h-3.5" />Refresh
        </Button>
      </div>

      {/* Filters */}
      <div className="flex gap-3 mb-6">
        <Select value={filterPlatform} onValueChange={setFilterPlatform}>
          <SelectTrigger className="h-9 w-36">
            <SelectValue placeholder="All platforms" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All platforms</SelectItem>
            {PLATFORMS.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filterType} onValueChange={setFilterType}>
          <SelectTrigger className="h-9 w-40">
            <SelectValue placeholder="All types" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            {CONTENT_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-blue-600" /></div>
      ) : loadError ? (
        <div role="alert" className="text-center py-12 bg-red-50 rounded-2xl border border-red-100 px-6">
          <p className="text-sm font-medium text-red-700">Could not load your history</p>
          <p className="text-xs text-red-600 mt-1">{loadError}</p>
        </div>
      ) : generations.length === 0 ? (
        <div className="text-center py-20 bg-gray-50 rounded-2xl border border-dashed border-gray-200">
          <Clock className="w-10 h-10 text-gray-300 mx-auto mb-3" />
          <p className="text-sm text-gray-400">No generations yet</p>
        </div>
      ) : (
        <>
          <div className="space-y-3">
            {generations.map((gen) => (
              <Card key={gen.id} className="border-gray-100 shadow-none hover:border-blue-100 transition-all">
                <CardContent className="p-4">
                  <div className="flex items-start gap-3">
                    <div className="text-xl flex-shrink-0 mt-0.5">
                      {PROVIDER_ICONS[gen.provider_slug] ?? '🤖'}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-2 flex-wrap">
                        <Badge className={`text-xs border capitalize ${platformColor(gen.platform)}`}>{gen.platform}</Badge>
                        <Badge variant="secondary" className="text-xs capitalize">{gen.content_type?.replace('_', ' ')}</Badge>
                        <span className="text-xs text-gray-400">{gen.provider_slug}</span>
                        {gen.is_saved && <Badge variant="secondary" className="text-xs bg-green-50 text-green-700">Saved</Badge>}
                      </div>

                      {/* Prompt */}
                      <p className="text-xs text-gray-400 mb-2 italic line-clamp-1">&quot;{gen.prompt}&quot;</p>

                      {/* Output */}
                      {mediaUrl(gen) ? (
                        <GeneratedMedia url={mediaUrl(gen)!} type={gen.studio_type} />
                      ) : (
                        <p className={`text-sm text-gray-700 leading-relaxed ${expanded === gen.id ? '' : 'line-clamp-3'}`}>
                          {gen.output}
                        </p>
                      )}
                      {!mediaUrl(gen) && gen.output && gen.output.length > 200 && (
                        <button
                          onClick={() => setExpanded(expanded === gen.id ? null : gen.id)}
                          className="text-xs text-blue-600 hover:underline mt-1 flex items-center gap-0.5"
                        >
                          {expanded === gen.id ? 'Show less' : 'Show more'}
                          <ChevronDown className={`w-3 h-3 transition-transform ${expanded === gen.id ? 'rotate-180' : ''}`} />
                        </button>
                      )}

                      <div className="flex items-center justify-between mt-3">
                        <p className="text-xs text-gray-400 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {new Date(gen.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                          <span className="ml-1">· {gen.tokens_used ?? 0} tokens</span>
                        </p>
                        {gen.output && (
                          <div className="flex items-center gap-1">
                            <Button variant="ghost" size="sm" className="h-7 text-xs gap-1" onClick={() => handleCopy(gen)}>
                              {copiedId === gen.id ? <Check className="w-3 h-3 text-green-600" /> : <Copy className="w-3 h-3" />}
                              Copy
                            </Button>
                            {!mediaUrl(gen) && (
                              <Button variant="ghost" size="sm" className="h-7 text-xs gap-1" onClick={() => handleSaveDraft(gen)}>
                                <FileText className="w-3 h-3" />Draft
                              </Button>
                            )}
                            {!gen.is_saved && (
                              <Button variant="ghost" size="sm" className="h-7 text-xs gap-1" onClick={() => handleSaveLibrary(gen)}>
                                <BookmarkPlus className="w-3 h-3" />Save
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {hasMore && (
            <div className="mt-4 text-center">
              <Button variant="outline" onClick={() => fetchGenerations()} disabled={loadingMore} className="gap-2">
                {loadingMore ? <Loader2 className="w-4 h-4 animate-spin" /> : <ChevronDown className="w-4 h-4" />}
                Load more
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
