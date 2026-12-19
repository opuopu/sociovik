'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { PLATFORMS } from '@/lib/ai-engine';
import { GeneratedMedia } from '@/components/ai/generated-media';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { Library, Search, Copy, Trash2, Heart, Check, Sparkles, LayoutGrid, List } from 'lucide-react';
import Link from 'next/link';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { MotionList } from '@/components/ux/motion-list';
import { SlidingIndicator } from '@/components/ux/sliding-indicator';
import { Spinner } from '@/components/ux/spinner';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { ContentCard, ContentAction } from '@/components/content/content-card';

interface LibraryItem {
  id: string;
  title: string;
  content: string;
  platform: string;
  content_type: string;
  tags: string[];
  is_favourite: boolean;
  use_count: number;
  created_at: string;
  generation: { output_url: string | null; image_url: string | null; studio_type: string | null } | null;
}

const mediaUrl = (item: LibraryItem) => item.generation?.output_url || item.generation?.image_url || null;

export default function LibraryPage() {
  const { user } = useAuth();
  const { workspace, loading: workspaceLoading } = useWorkspace();
  const { toast } = useToast();
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [filterPlatform, setFilterPlatform] = useState('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const fetchItems = async () => {
    if (!user || workspaceLoading) return;
    if (!workspace) { setItems([]); setLoading(false); return; }
    // Items saved before workspaces existed have no workspace_id, so their owner still sees them
    const { data, error } = await supabase
      .from('ai_content_library')
      .select('*, generation:ai_generations(output_url, image_url, studio_type)')
      .or(`workspace_id.eq.${workspace.id},and(workspace_id.is.null,user_id.eq.${user.id})`)
      .order('created_at', { ascending: false });
    setLoadError(error?.message ?? '');
    setItems((data ?? []) as LibraryItem[]);
    setLoading(false);
  };

  useEffect(() => { fetchItems(); }, [user, workspace, workspaceLoading]);

  const showError = (title: string, message: string) => toast({ title, description: message, variant: 'destructive' });

  const handleCopy = async (item: LibraryItem) => {
    await navigator.clipboard.writeText(item.content);
    setCopiedId(item.id);
    setTimeout(() => setCopiedId(null), 2000);
    const useCount = (item.use_count ?? 0) + 1;
    const { error } = await supabase.from('ai_content_library').update({ use_count: useCount }).eq('id', item.id);
    if (!error) setItems((prev) => prev.map((i) => i.id === item.id ? { ...i, use_count: useCount } : i));
    toast({ title: 'Copied to clipboard' });
  };

  const toggleFavourite = async (item: LibraryItem) => {
    const newVal = !item.is_favourite;
    const { error } = await supabase.from('ai_content_library').update({ is_favourite: newVal }).eq('id', item.id);
    if (error) { showError('Could not update the favourite', error.message); return; }
    setItems((prev) => prev.map((i) => i.id === item.id ? { ...i, is_favourite: newVal } : i));
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Remove this item from your library?')) return;
    const { error } = await supabase.from('ai_content_library').delete().eq('id', id);
    if (error) { showError('Could not remove the item', error.message); return; }
    setItems((prev) => prev.filter((i) => i.id !== id));
    toast({ title: 'Removed from library' });
  };

  const filtered = items.filter((item) => {
    const matchSearch = !search || item.content?.toLowerCase().includes(search.toLowerCase()) || item.title?.toLowerCase().includes(search.toLowerCase());
    const matchPlatform = filterPlatform === 'all' || item.platform === filterPlatform;
    return matchSearch && matchPlatform;
  });

  const favourites = filtered.filter((i) => i.is_favourite);
  const rest = filtered.filter((i) => !i.is_favourite);


  const cardProps = { copiedId, onCopy: handleCopy, onFav: toggleFavourite, onDelete: handleDelete };
  const listClass = viewMode === 'grid' ? 'grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3' : 'space-y-2';

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Content Library"
        icon={Library}
        description="Your saved AI-generated content pieces"
        actions={
          <Button asChild>
            <Link href="/dashboard/generate"><Sparkles className="mr-1.5 h-4 w-4" />Generate more</Link>
          </Button>
        }
      />

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative min-w-0 flex-1 sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            placeholder="Search library..."
            aria-label="Search library"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-10 pl-9"
          />
        </div>
        <div className="flex items-center gap-3">
          <Select value={filterPlatform} onValueChange={setFilterPlatform}>
            <SelectTrigger className="h-10 w-full sm:w-48" aria-label="Filter by platform">
              <SelectValue placeholder="All platforms" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All platforms</SelectItem>
              {PLATFORMS.map((p) => (
                <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="group/slide relative isolate flex shrink-0 items-center gap-1 rounded-lg bg-muted p-1" role="group" aria-label="View mode">
            <button
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              aria-pressed={viewMode === 'grid'}
              className={`flex h-9 w-9 items-center justify-center rounded-md transition-colors ${viewMode === 'grid' ? 'bg-background text-foreground shadow-card group-data-[slide=ready]/slide:bg-transparent group-data-[slide=ready]/slide:shadow-none' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
            <button
              onClick={() => setViewMode('list')}
              aria-label="List view"
              aria-pressed={viewMode === 'list'}
              className={`flex h-9 w-9 items-center justify-center rounded-md transition-colors ${viewMode === 'list' ? 'bg-background text-foreground shadow-card group-data-[slide=ready]/slide:bg-transparent group-data-[slide=ready]/slide:shadow-none' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <List className="h-4 w-4" />
            </button>
            <SlidingIndicator className="rounded-md bg-background shadow-card" />
          </div>
        </div>
        {items.length > 0 && (
          <span className="text-sm text-muted-foreground">{filtered.length} of {items.length} items</span>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <Spinner label="Loading library" className="h-6 w-6" />
        </div>
      ) : loadError ? (
        <ErrorState title="Could not load your library" message={loadError} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Library}
          title={items.length === 0 ? 'Your library is empty' : 'No results found'}
          description={items.length === 0
            ? 'Generate content and save your best pieces here for easy reuse.'
            : 'Try adjusting your search or filters.'}
          actionLabel={items.length === 0 ? 'Generate your first piece' : undefined}
          actionHref={items.length === 0 ? '/dashboard/generate' : undefined}
        />
      ) : (
        <div className="space-y-8">
          {favourites.length > 0 && (
            <section>
              <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-foreground">
                <Heart className="h-4 w-4 fill-brand text-brand" aria-hidden="true" />Favourites
                <span className="text-sm font-normal text-muted-foreground">({favourites.length})</span>
              </h2>
              <MotionList className={listClass}>
                {favourites.map((item) => (
                  <LibraryCard key={item.id} item={item} {...cardProps} listMode={viewMode === 'list'} />
                ))}
              </MotionList>
            </section>
          )}
          {rest.length > 0 && (
            <section>
              {favourites.length > 0 && (
                <h2 className="mb-3 text-lg font-semibold text-foreground">
                  All content <span className="text-sm font-normal text-muted-foreground">({rest.length})</span>
                </h2>
              )}
              <MotionList className={listClass}>
                {rest.map((item) => (
                  <LibraryCard key={item.id} item={item} {...cardProps} listMode={viewMode === 'list'} />
                ))}
              </MotionList>
            </section>
          )}
        </div>
      )}
    </PageContainer>
  );
}

function LibraryCard({ item, copiedId, onCopy, onFav, onDelete, listMode }: {
  item: LibraryItem;
  copiedId: string | null;
  onCopy: (i: LibraryItem) => void;
  onFav: (i: LibraryItem) => void;
  onDelete: (id: string) => void;
  listMode: boolean;
}) {
  const favButton = (
    <ContentAction
      label={item.is_favourite ? 'Remove from favourites' : 'Add to favourites'}
      aria-pressed={item.is_favourite}
      icon={<Heart className={`h-4 w-4 ${item.is_favourite ? 'fill-brand text-brand' : ''}`} />}
      onClick={() => onFav(item)}
    />
  );
  const copyButton = (
    <ContentAction
      label={copiedId === item.id ? 'Copied' : 'Copy'}
      icon={copiedId === item.id ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
      onClick={() => onCopy(item)}
    />
  );
  const deleteButton = (
    <ContentAction label="Remove from library" tone="destructive" icon={<Trash2 className="h-4 w-4" />} onClick={() => onDelete(item.id)} />
  );

  if (listMode) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-card px-4 py-2 shadow-card transition-shadow hover:shadow-card-hover">
        <Badge variant="info" className="flex-shrink-0 capitalize">{item.platform}</Badge>
        <p className="min-w-0 flex-1 truncate text-sm text-foreground">{item.content}</p>
        <span className="flex-shrink-0 text-xs text-muted-foreground">
          {new Date(item.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
        </span>
        <div className="flex flex-shrink-0 items-center">
          {favButton}
          {copyButton}
          {deleteButton}
        </div>
      </div>
    );
  }

  return (
    <ContentCard
      badges={
        <>
          <Badge variant="info" className="capitalize">{item.platform}</Badge>
          <Badge variant="neutral" className="capitalize">{item.content_type?.replace('_', ' ')}</Badge>
        </>
      }
      title={item.title || undefined}
      meta={
        <>
          <span>{new Date(item.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' })}</span>
          {item.use_count > 0 && <span>Used {item.use_count}×</span>}
        </>
      }
      actions={
        <>
          {favButton}
          {copyButton}
          {deleteButton}
        </>
      }
    >
      {mediaUrl(item) && <div className="mb-2"><GeneratedMedia url={mediaUrl(item)!} type={item.generation?.studio_type ?? null} /></div>}
      <p className="line-clamp-3 text-sm leading-relaxed text-muted-foreground">{item.content}</p>
    </ContentCard>
  );
}
