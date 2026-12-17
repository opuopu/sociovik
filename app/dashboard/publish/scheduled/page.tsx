'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { PLATFORM_PUBLISH_CONFIG, type PublishingPost } from '@/lib/publish';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  Clock, Calendar, Trash2, Edit3, Copy, RefreshCw,
  ChevronRight, Search, Filter, Send, CheckCircle, Sparkles,
} from 'lucide-react';
import Link from 'next/link';

export default function ScheduledPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [posts, setPosts] = useState<PublishingPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterPlatform, setFilterPlatform] = useState('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const load = async () => {
    if (!user) return;
    const { data, error } = await supabase
      .from('publishing_posts')
      .select('*')
      .eq('user_id', user.id)
      .eq('status', 'scheduled')
      .order('scheduled_at', { ascending: true });
    if (error) {
      toast({ title: 'Could not load scheduled posts', description: error.message, variant: 'destructive' });
    } else {
      setPosts(data ?? []);
    }
    setLoading(false);
  };

  useEffect(() => { load(); }, [user]);

  const handleDelete = async (id: string) => {
    const { data, error } = await supabase.from('publishing_posts').delete().eq('id', id).select('id');
    if (error || !data || data.length === 0) {
      toast({ title: 'Could not remove post', description: error?.message ?? 'No post was removed.', variant: 'destructive' });
      return;
    }
    setPosts((prev) => prev.filter((p) => p.id !== id));
    toast({ title: 'Post removed from schedule' });
  };

  const handleBulkDelete = async () => {
    if (selected.size === 0) return;
    const ids = Array.from(selected);
    const { data, error } = await supabase.from('publishing_posts').delete().in('id', ids).select('id');
    if (error || !data || data.length === 0) {
      toast({ title: 'Could not delete posts', description: error?.message ?? 'No posts were removed.', variant: 'destructive' });
      return;
    }
    const removed = new Set(data.map((r: { id: string }) => r.id));
    setPosts((prev) => prev.filter((p) => !removed.has(p.id)));
    setSelected(new Set(ids.filter((i) => !removed.has(i))));
    if (removed.size < ids.length) {
      toast({ title: `${removed.size} of ${ids.length} posts deleted`, variant: 'destructive' });
    } else {
      toast({ title: `${removed.size} posts deleted` });
    }
  };

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const n = new Set(prev);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  };

  const filtered = posts.filter((p) => {
    const matchSearch = !search || (p.title ?? p.content ?? '').toLowerCase().includes(search.toLowerCase());
    const matchPlatform = filterPlatform === 'all' || p.platform === filterPlatform;
    return matchSearch && matchPlatform;
  });

  // Group by date
  const grouped = filtered.reduce((acc, post) => {
    const date = post.scheduled_at ? new Date(post.scheduled_at).toDateString() : 'No date';
    if (!acc[date]) acc[date] = [];
    acc[date].push(post);
    return acc;
  }, {} as Record<string, PublishingPost[]>);

  return (
    <div className="p-6 lg:p-8 max-w-5xl animate-fade-in space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
            <Clock className="w-5 h-5 text-blue-600" /> Scheduled Posts
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">{posts.length} post{posts.length !== 1 ? 's' : ''} scheduled</p>
        </div>
        <div className="flex gap-2">
          {selected.size > 0 && (
            <Button variant="outline" size="sm" className="h-9 border-red-200 text-red-600 hover:bg-red-50 text-xs" onClick={handleBulkDelete}>
              <Trash2 className="w-3.5 h-3.5 mr-1" />Delete {selected.size}
            </Button>
          )}
          <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white" asChild>
            <Link href="/dashboard/publish/compose"><Send className="w-4 h-4 mr-1.5" />Schedule New</Link>
          </Button>
        </div>
      </div>

      <div className="flex gap-3">
        <div className="relative flex-1 max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-300" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search posts…" className="pl-9 h-9 border-gray-200 text-sm" />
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
          <Clock className="w-12 h-12 text-gray-200 mb-3" />
          <p className="text-sm text-gray-400 mb-3">No scheduled posts</p>
          <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" asChild>
            <Link href="/dashboard/publish/compose">Schedule a post</Link>
          </Button>
        </div>
      ) : (
        Object.entries(grouped).map(([dateStr, datePosts]) => (
          <div key={dateStr}>
            <div className="flex items-center gap-3 mb-2">
              <div className="text-xs font-semibold text-gray-500 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5" />
                {dateStr === new Date().toDateString() ? 'Today' :
                 dateStr === new Date(Date.now() + 86400000).toDateString() ? 'Tomorrow' : dateStr}
              </div>
              <div className="flex-1 h-px bg-gray-100" />
              <span className="text-xs text-gray-400">{datePosts.length} post{datePosts.length !== 1 ? 's' : ''}</span>
            </div>
            <div className="space-y-2">
              {datePosts.map((post) => {
                const pc = PLATFORM_PUBLISH_CONFIG[post.platform];
                return (
                  <div key={post.id} className="flex items-center gap-3 p-4 bg-white border border-gray-100 rounded-xl hover:shadow-sm transition-all group">
                    <input type="checkbox" checked={selected.has(post.id)} onChange={() => toggleSelect(post.id)}
                      className="w-4 h-4 rounded border-gray-300 text-blue-600 opacity-0 group-hover:opacity-100 transition-opacity" />
                    <div className="w-9 h-9 rounded-xl flex items-center justify-center font-bold text-white text-sm flex-shrink-0"
                      style={{ backgroundColor: pc?.color ?? '#6b7280' }}>
                      {post.platform[0].toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 truncate">{post.title || post.content?.slice(0, 70)}</p>
                      <p className="text-xs text-gray-400">{pc?.label}</p>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-blue-700 bg-blue-50 px-2 py-1 rounded-lg flex-shrink-0">
                      <Clock className="w-3 h-3" />
                      {post.scheduled_at ? new Date(post.scheduled_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—'}
                    </div>
                    <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button onClick={() => handleDelete(post.id)}
                        className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-md"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
