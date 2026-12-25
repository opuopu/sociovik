'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '@/lib/auth-context';
import { PLATFORM_PUBLISH_CONFIG } from '@/lib/publish';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { MotionList } from '@/components/ux/motion-list';
import { PostRow, PostListLoading, RowIconButton } from '@/components/publish/post-row';
import { CheckCircle, ExternalLink, Copy, Search, RefreshCw } from 'lucide-react';
import { useWorkspace } from '@/lib/workspace-context';
import { authorLabel, listWorkspacePosts, type WorkspacePost } from '@/lib/workspace-posts';
import { useLocalisation } from '@/lib/use-localisation';
import { formatStamp } from '@/lib/localisation';

export default function PublishedPage() {
  const loc = useLocalisation();
  const { user } = useAuth();
  const { workspace, loading: workspaceLoading } = useWorkspace();
  const workspaceId = workspace?.id;
  const latestLoad = useRef(0);
  const [posts, setPosts] = useState<WorkspacePost[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filterPlatform, setFilterPlatform] = useState('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user || workspaceLoading) return;
    const loadId = ++latestLoad.current;
    setRefreshing(true);
    // Posts of the workspace: the database decides which posts of teammates this person sees.
    const { posts: data, error } = await listWorkspacePosts({ workspaceId, userId: user.id, statuses: ['published'], sort: 'newest', max: 100 });
    if (loadId !== latestLoad.current) return;
    setLoadError(error);
    if (!error) setPosts(data);
    setRefreshing(false);
    setLoading(false);
  }, [user, workspaceId, workspaceLoading]);

  useEffect(() => { load(); }, [load]);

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
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Published posts"
        description={loading ? 'Loading posts…' : loadError ? undefined : `${posts.length} post${posts.length !== 1 ? 's' : ''} published`}
        actions={
          <Button variant="outline" onClick={load} pending={refreshing}>
            <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />Refresh
          </Button>
        }
      />

      <div className="mb-6 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search published posts…" aria-label="Search published posts" className="h-10 pl-9" />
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
        <div role="alert"><ErrorState title="Could not load published posts" message={loadError} onRetry={load} /></div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={CheckCircle}
          title={posts.length === 0 ? 'No published posts yet' : 'No posts match your search'}
          description="Posts that go live will be listed here."
          actionLabel="Create a post"
          actionHref="/dashboard/publish/compose"
        />
      ) : (
        <MotionList className="space-y-2">
          {filtered.map((post) => {
            const pc = PLATFORM_PUBLISH_CONFIG[post.platform];
            return (
              <PostRow
                key={post.id}
                platform={post.platform}
                title={post.title || post.content}
                meta={
                  <>
                    {pc?.label} ·{' '}
                    {post.published_at ? formatStamp(post.published_at, loc) : '—'}
                    {!post.is_mine && ` · ${authorLabel(post)}`}
                  </>
                }
                status="published"
                actions={
                  <>
                    <RowIconButton label={copiedId === post.id ? 'Copied' : 'Copy post text'} onClick={() => handleCopy(post.content ?? '', post.id)}>
                      {copiedId === post.id ? <CheckCircle className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
                    </RowIconButton>
                    {post.external_permalink && (
                      <Button variant="ghost" size="icon" asChild className="text-muted-foreground">
                        <a href={post.external_permalink} target="_blank" rel="noopener noreferrer" aria-label="Open published post" title="Open published post">
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      </Button>
                    )}
                  </>
                }
              />
            );
          })}
        </MotionList>
      )}
    </PageContainer>
  );
}
