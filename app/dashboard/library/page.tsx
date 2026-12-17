'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { PLATFORMS } from '@/lib/ai-engine';
import { GeneratedMedia } from '@/components/ai/generated-media';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { Library, Search, Copy, Trash2, Heart, Check, Loader2, Sparkles, LayoutGrid, List } from 'lucide-react';
import Link from 'next/link';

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

  const platformColor = (p: string) => PLATFORMS.find((x) => x.value === p)?.color ?? 'bg-gray-100 text-gray-600';

  return (
    <div className="p-6 lg:p-8 max-w-6xl animate-fade-in">
      {/* Header */}
      <div className="flex items-start justify-between mb-6 gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Content Library</h1>
          <p className="text-gray-500 text-sm mt-0.5">Your saved AI-generated content pieces</p>
        </div>
        <Button className="bg-blue-600 hover:bg-blue-700 text-white gap-2 flex-shrink-0" asChild>
          <Link href="/dashboard/generate"><Sparkles className="w-4 h-4" />Generate more</Link>
        </Button>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-3 mb-6 flex-wrap">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search library..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-9"
          />
        </div>
        <Select value={filterPlatform} onValueChange={setFilterPlatform}>
          <SelectTrigger className="h-9 w-36">
            <SelectValue placeholder="All platforms" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All platforms</SelectItem>
            {PLATFORMS.map((p) => (
              <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex items-center gap-1 bg-gray-100 rounded-lg p-1">
          <button
            onClick={() => setViewMode('grid')}
            className={`p-1.5 rounded-md transition-colors ${viewMode === 'grid' ? 'bg-white shadow-sm text-gray-700' : 'text-gray-400 hover:text-gray-600'}`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setViewMode('list')}
            className={`p-1.5 rounded-md transition-colors ${viewMode === 'list' ? 'bg-white shadow-sm text-gray-700' : 'text-gray-400 hover:text-gray-600'}`}
          >
            <List className="w-3.5 h-3.5" />
          </button>
        </div>
        {items.length > 0 && (
          <span className="text-xs text-gray-400">{filtered.length} of {items.length} items</span>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
        </div>
      ) : loadError ? (
        <div role="alert" className="text-center py-12 bg-red-50 rounded-2xl border border-red-100 px-6">
          <p className="text-sm font-medium text-red-700">Could not load your library</p>
          <p className="text-xs text-red-600 mt-1">{loadError}</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 bg-gray-50 rounded-2xl border border-dashed border-gray-200 text-center px-6">
          <div className="w-12 h-12 bg-blue-50 rounded-xl flex items-center justify-center mb-3">
            <Library className="w-6 h-6 text-blue-400" />
          </div>
          <p className="text-sm font-medium text-gray-700 mb-1">
            {items.length === 0 ? 'Your library is empty' : 'No results found'}
          </p>
          <p className="text-xs text-gray-400 mb-4">
            {items.length === 0
              ? 'Generate content and save your best pieces here for easy reuse.'
              : 'Try adjusting your search or filters.'}
          </p>
          {items.length === 0 && (
            <Button size="sm" className="bg-blue-600 hover:bg-blue-700 text-white h-8 text-xs" asChild>
              <Link href="/dashboard/generate">Generate your first piece</Link>
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {favourites.length > 0 && (
            <section>
              <h2 className="text-sm font-semibold text-gray-600 mb-3 flex items-center gap-1.5">
                <Heart className="w-3.5 h-3.5 text-red-400 fill-red-400" />Favourites
                <span className="text-gray-400 font-normal">({favourites.length})</span>
              </h2>
              <div className={viewMode === 'grid' ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3' : 'space-y-2'}>
                {favourites.map((item) => (
                  <LibraryCard key={item.id} item={item} copiedId={copiedId} onCopy={handleCopy} onFav={toggleFavourite} onDelete={handleDelete} platformColor={platformColor} listMode={viewMode === 'list'} />
                ))}
              </div>
            </section>
          )}
          {rest.length > 0 && (
            <section>
              {favourites.length > 0 && (
                <h2 className="text-sm font-semibold text-gray-600 mb-3">
                  All content <span className="text-gray-400 font-normal">({rest.length})</span>
                </h2>
              )}
              <div className={viewMode === 'grid' ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3' : 'space-y-2'}>
                {rest.map((item) => (
                  <LibraryCard key={item.id} item={item} copiedId={copiedId} onCopy={handleCopy} onFav={toggleFavourite} onDelete={handleDelete} platformColor={platformColor} listMode={viewMode === 'list'} />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

function LibraryCard({ item, copiedId, onCopy, onFav, onDelete, platformColor, listMode }: {
  item: LibraryItem;
  copiedId: string | null;
  onCopy: (i: LibraryItem) => void;
  onFav: (i: LibraryItem) => void;
  onDelete: (id: string) => void;
  platformColor: (p: string) => string;
  listMode: boolean;
}) {
  if (listMode) {
    return (
      <div className="flex items-center gap-3 px-4 py-3 bg-white rounded-xl border border-gray-100 hover:border-gray-200 hover:shadow-sm transition-all">
        <Badge className={`text-xs border capitalize flex-shrink-0 ${platformColor(item.platform)}`}>{item.platform}</Badge>
        <p className="text-sm text-gray-700 flex-1 truncate">{item.content}</p>
        <span className="text-xs text-gray-400 flex-shrink-0">
          {new Date(item.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
        </span>
        <div className="flex items-center gap-1 flex-shrink-0">
          <button onClick={() => onFav(item)} className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors">
            <Heart className={`w-3.5 h-3.5 ${item.is_favourite ? 'text-red-400 fill-red-400' : 'text-gray-300'}`} />
          </button>
          <button onClick={() => onCopy(item)} className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors">
            {copiedId === item.id ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5 text-gray-400" />}
          </button>
          <button onClick={() => onDelete(item.id)} className="p-1.5 rounded-lg hover:bg-red-50 transition-colors">
            <Trash2 className="w-3.5 h-3.5 text-gray-300 hover:text-red-400" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <Card className="border-gray-100 shadow-none hover:border-blue-100 hover:shadow-sm transition-all">
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-2 mb-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Badge className={`text-xs border capitalize ${platformColor(item.platform)}`}>{item.platform}</Badge>
            <Badge variant="secondary" className="text-xs capitalize">{item.content_type?.replace('_', ' ')}</Badge>
          </div>
          <div className="flex items-center gap-1 flex-shrink-0">
            <button onClick={() => onFav(item)} className="p-1 rounded hover:bg-gray-100 transition-colors">
              <Heart className={`w-3.5 h-3.5 ${item.is_favourite ? 'text-red-400 fill-red-400' : 'text-gray-300'}`} />
            </button>
            <button onClick={() => onCopy(item)} className="p-1 rounded hover:bg-gray-100 transition-colors">
              {copiedId === item.id ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5 text-gray-400" />}
            </button>
            <button onClick={() => onDelete(item.id)} className="p-1 rounded hover:bg-red-50 transition-colors">
              <Trash2 className="w-3.5 h-3.5 text-gray-300 hover:text-red-400" />
            </button>
          </div>
        </div>
        {mediaUrl(item) && <div className="mb-2"><GeneratedMedia url={mediaUrl(item)!} type={item.generation?.studio_type ?? null} /></div>}
        <p className="text-sm text-gray-700 line-clamp-3 leading-relaxed">{item.content}</p>
        {item.title && (
          <p className="text-xs font-medium text-gray-500 mt-1 truncate">{item.title}</p>
        )}
        <div className="flex items-center justify-between mt-3 pt-2 border-t border-gray-50">
          <p className="text-xs text-gray-400">
            {new Date(item.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' })}
          </p>
          {item.use_count > 0 && <p className="text-xs text-gray-400">Used {item.use_count}×</p>}
        </div>
      </CardContent>
    </Card>
  );
}
