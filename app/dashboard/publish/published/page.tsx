'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { PLATFORM_PUBLISH_CONFIG, type PublishingPost } from '@/lib/publish';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CheckCircle, ExternalLink, Copy, Search, RefreshCw, Filter } from 'lucide-react';
import Link from 'next/link';

export default function PublishedPage() {
  const { user } = useAuth();
  const [posts, setPosts] = useState<PublishingPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterPlatform, setFilterPlatform] = useState('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      if (!user) return;
      const { data } = await supabase
        .from('publishing_posts')
        .select('*')
        .eq('user_id', user.id)
        .eq('status', 'published')
        .order('published_at', { ascending: false })
        .limit(100);
      setPosts(data ?? []);
      setLoading(false);
    };
    load();
  }, [user]);

  const handleCopy = async (content: string, id: string) => {
    await navigator.clipboard.writeText(content);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const filtered = posts.filter((p) => {
    const matchSearch = !search || (p.title ?? p.content ?? '').toLowerCase().includes(search.toLowerCase());
    const matchPlatform = filterPlatform === 'all' || p.platform === filterPlatform;
    return matchSearch && matchPlatform;
  });

  return (
    <div className="p-6 lg:p-8 max-w-5xl animate-fade-in space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
            <CheckCircle className="w-5 h-5 text-green-600" /> Published Posts
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">{posts.length} post{posts.length !== 1 ? 's' : ''} published</p>
        </div>
        <Button variant="outline" size="sm" className="h-9 border-gray-200">
          <RefreshCw className="w-4 h-4 mr-1.5" />Sync
        </Button>
      </div>

      <div className="flex gap-3">
        <div className="relative flex-1 max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-300" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search published posts…" className="pl-9 h-9 border-gray-200 text-sm" />
        </div>
        <Select value={filterPlatform} onValueChange={setFilterPlatform}>
          <SelectTrigger className="h-9 w-40 border-gray-200 text-sm"><SelectValue placeholder="All platforms" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All platforms</SelectItem>
            {Object.entries(PLATFORM_PUBLISH_CONFIG).map(([p, m]) => <SelectItem key={p} value={p}>{m.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <CheckCircle className="w-12 h-12 text-gray-200 mb-3" />
          <p className="text-sm text-gray-400">No published posts yet</p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((post) => {
            const pc = PLATFORM_PUBLISH_CONFIG[post.platform];
            return (
              <div key={post.id} className="flex items-center gap-3 p-4 bg-white border border-gray-100 rounded-xl hover:shadow-sm transition-all group">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center font-bold text-white text-sm flex-shrink-0"
                  style={{ backgroundColor: pc?.color ?? '#6b7280' }}>
                  {post.platform[0].toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{post.title || post.content?.slice(0, 70)}</p>
                  <p className="text-xs text-gray-400">
                    {pc?.label} ·{' '}
                    {post.published_at ? new Date(post.published_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'}
                  </p>
                </div>
                <Badge className="text-[10px] bg-green-50 text-green-700 border-green-100 flex items-center gap-1 flex-shrink-0">
                  <CheckCircle className="w-3 h-3" />Published
                </Badge>
                <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button onClick={() => handleCopy(post.content ?? '', post.id)}
                    className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-md">
                    {copiedId === post.id ? <CheckCircle className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                  {post.external_permalink && (
                    <a href={post.external_permalink} target="_blank" rel="noopener noreferrer"
                      className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-md">
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
