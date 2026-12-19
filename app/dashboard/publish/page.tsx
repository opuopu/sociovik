'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { type PublishingPost } from '@/lib/publish';
import { Button } from '@/components/ui/button';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { SectionHeading } from '@/components/ux/section-heading';
import { StatCard } from '@/components/ux/stat-card';
import { StatGrid } from '@/components/ux/stat-grid';
import { EmptyState } from '@/components/ux/states';
import { PostRow, PostListLoading } from '@/components/publish/post-row';
import Link from 'next/link';
import { Clock, Plus, AlertTriangle, Zap } from 'lucide-react';

export default function PublishPlannerPage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const [posts, setPosts] = useState<PublishingPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [queueCount, setQueueCount] = useState(0);

  useEffect(() => {
    const load = async () => {
      if (!user) return;
      const { data } = await supabase
        .from('publishing_posts')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(200);
      setPosts(data ?? []);
      if (workspace) {
        const { count } = await supabase
          .from('post_queue_items')
          .select('id', { count: 'exact', head: true })
          .eq('workspace_id', workspace.id)
          .eq('status', 'queued');
        setQueueCount(count ?? 0);
      }
      setLoading(false);
    };
    load();
  }, [user, workspace]);

  const counts = {
    draft:     posts.filter((p) => p.status === 'draft').length,
    scheduled: posts.filter((p) => p.status === 'scheduled').length,
    queued:    queueCount,
    published: posts.filter((p) => p.status === 'published').length,
    failed:    posts.filter((p) => p.status === 'failed').length,
  };

  const today = new Date().toISOString().split('T')[0];
  const todayPosts = posts.filter((p) => p.scheduled_at?.startsWith(today));
  const upcoming   = posts.filter((p) => p.status === 'scheduled' && p.scheduled_at && p.scheduled_at > new Date().toISOString()).slice(0, 5);

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Publish Hub"
        description={`${workspace?.name ?? ''} · Content publishing workspace`}
        actions={
          <Button asChild>
            <Link href="/dashboard/publish/compose"><Plus className="mr-1.5 h-4 w-4" />New Post</Link>
          </Button>
        }
      />

      <div className="space-y-6">
        {/* Failed posts alert */}
        {counts.failed > 0 && (
          <div className="flex flex-col gap-3 rounded-xl bg-destructive-soft p-4 sm:flex-row sm:items-center">
            <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
            <div className="flex-1">
              <p className="text-sm font-semibold text-foreground">{counts.failed} post{counts.failed !== 1 ? 's' : ''} failed to publish</p>
              <p className="text-sm text-muted-foreground">Review and retry these posts to complete your schedule.</p>
            </div>
            <Button variant="outline" size="sm" asChild>
              <Link href="/dashboard/publish/failed">Review Failed</Link>
            </Button>
          </div>
        )}

        {/* Stats row */}
        <StatGrid columns={5}>
          <StatCard label="Drafts" value={counts.draft} href="/dashboard/drafts" loading={loading} />
          <StatCard label="Scheduled" value={counts.scheduled} href="/dashboard/publish/scheduled" tone="info" loading={loading} />
          <StatCard label="Queued" value={counts.queued} href="/dashboard/publish/queue" tone="warning" loading={loading} />
          <StatCard label="Published" value={counts.published} href="/dashboard/publish/published" tone="success" loading={loading} />
          <StatCard label="Failed" value={counts.failed} href="/dashboard/publish/failed" tone={counts.failed > 0 ? 'destructive' : 'default'} loading={loading} />
        </StatGrid>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Today's posts */}
          <section>
            <SectionHeading
              title={<><Zap className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" /> Today&apos;s Posts</>}
              action={<span className="rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-accent-foreground">{todayPosts.length}</span>}
            />
            {loading ? (
              <PostListLoading count={2} />
            ) : todayPosts.length === 0 ? (
              <EmptyState
                icon={Zap}
                title="No posts scheduled for today"
                actionLabel="Schedule a post"
                actionHref="/dashboard/publish/compose"
                className="rounded-xl bg-secondary/60 py-10"
              />
            ) : (
              <div className="space-y-2">
                {todayPosts.slice(0, 5).map((post) => (
                  <PostRow
                    key={post.id}
                    platform={post.platform}
                    title={post.title || post.content?.slice(0, 50)}
                    meta={post.scheduled_at ? new Date(post.scheduled_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : 'No time set'}
                    status={post.status}
                  />
                ))}
              </div>
            )}
          </section>

          {/* Upcoming scheduled */}
          <section>
            <SectionHeading
              title={<><Clock className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" /> Upcoming Scheduled</>}
              action={
                <Button variant="link" className="px-0" asChild>
                  <Link href="/dashboard/publish/scheduled">View all</Link>
                </Button>
              }
            />
            {loading ? (
              <PostListLoading count={2} />
            ) : upcoming.length === 0 ? (
              <EmptyState
                icon={Clock}
                title="No upcoming scheduled posts"
                className="rounded-xl bg-secondary/60 py-10"
              />
            ) : (
              <div className="space-y-2">
                {upcoming.map((post) => (
                  <PostRow
                    key={post.id}
                    platform={post.platform}
                    title={post.title || post.content?.slice(0, 50)}
                    meta={post.scheduled_at ? new Date(post.scheduled_at).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </PageContainer>
  );
}
