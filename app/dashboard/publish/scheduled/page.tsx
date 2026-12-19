'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { PLATFORM_PUBLISH_CONFIG, type PublishingPost } from '@/lib/publish';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { MotionList } from '@/components/ux/motion-list';
import { PostRow, PostListLoading, RowIconButton } from '@/components/publish/post-row';
import { Clock, Calendar, Trash2, Search, Send } from 'lucide-react';
import Link from 'next/link';

export default function ScheduledPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [posts, setPosts] = useState<PublishingPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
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
      setLoadError(error.message);
      toast({ title: 'Could not load scheduled posts', description: error.message, variant: 'destructive' });
    } else {
      setLoadError(null);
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
    <PageContainer className="animate-fade-up max-w-5xl">
      <PageHeader
        title="Scheduled Posts"
        icon={Clock}
        description={`${posts.length} post${posts.length !== 1 ? 's' : ''} scheduled`}
        actions={
          <>
            {selected.size > 0 && (
              <Button variant="destructive" onClick={handleBulkDelete}>
                <Trash2 className="mr-1.5 h-4 w-4" />Delete {selected.size}
              </Button>
            )}
            <Button asChild>
              <Link href="/dashboard/publish/compose"><Send className="mr-1.5 h-4 w-4" />Schedule New</Link>
            </Button>
          </>
        }
      />

      <div className="mb-6 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search posts…" aria-label="Search posts" className="h-10 pl-9" />
        </div>
        <Select value={filterPlatform} onValueChange={setFilterPlatform}>
          <SelectTrigger className="h-10 w-full sm:w-48"><SelectValue placeholder="All platforms" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All platforms</SelectItem>
            {Object.entries(PLATFORM_PUBLISH_CONFIG).map(([p, m]) => <SelectItem key={p} value={p}>{m.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <PostListLoading />
      ) : loadError ? (
        <ErrorState title="Could not load scheduled posts" message={loadError} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Clock}
          title="No scheduled posts"
          description="Posts you schedule will wait here until their time."
          actionLabel="Schedule a post"
          actionHref="/dashboard/publish/compose"
        />
      ) : (
        <div className="space-y-6">
          {Object.entries(grouped).map(([dateStr, datePosts]) => (
            <section key={dateStr}>
              <div className="mb-2 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Calendar className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  {dateStr === new Date().toDateString() ? 'Today' :
                   dateStr === new Date(Date.now() + 86400000).toDateString() ? 'Tomorrow' : dateStr}
                </h2>
                <span className="text-xs text-muted-foreground">{datePosts.length} post{datePosts.length !== 1 ? 's' : ''}</span>
              </div>
              <MotionList className="space-y-2">
                {datePosts.map((post) => {
                  const pc = PLATFORM_PUBLISH_CONFIG[post.platform];
                  return (
                    <PostRow
                      key={post.id}
                      platform={post.platform}
                      title={post.title || post.content?.slice(0, 70)}
                      meta={
                        <>
                          {pc?.label} · {post.scheduled_at ? new Date(post.scheduled_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—'}
                        </>
                      }
                      leading={
                        <label className="-m-1.5 flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center">
                          <span className="sr-only">Select post</span>
                          <input type="checkbox" checked={selected.has(post.id)} onChange={() => toggleSelect(post.id)}
                            className="h-5 w-5 rounded border-input accent-primary" />
                        </label>
                      }
                      actions={
                        <RowIconButton label="Remove from schedule" danger onClick={() => handleDelete(post.id)}>
                          <Trash2 className="h-4 w-4" />
                        </RowIconButton>
                      }
                    />
                  );
                })}
              </MotionList>
            </section>
          ))}
        </div>
      )}
    </PageContainer>
  );
}
