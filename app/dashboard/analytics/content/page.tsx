'use client';

import { useMemo, useState } from 'react';
import { contentTypeMix, extractHashtags, hashtagFrequency, postEventDate, type PostRow } from '@/lib/real-analytics';
import { useRealAnalytics } from '@/lib/use-real-analytics';
import {
  AnalyticsFilters, AXIS_TICK, ChartTip, CURSOR_STYLE, EmptyState, GRID_STROKE, EngagementCard, PostMetricsLine, ErrorState, AnalyticsSkeleton, NotAvailableCard, useChartMotion,
  platformColor, platformLabel,
} from '@/components/analytics/analytics-shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { StatCard } from '@/components/ux/stat-card';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { SlidingIndicator } from '@/components/ux/sliding-indicator';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { ExternalLink } from 'lucide-react';

const STATUS_STYLE: Record<string, string> = {
  published: 'bg-success-soft text-success',
  scheduled: 'bg-warning-soft text-warning',
  publishing: 'bg-info-soft text-info',
  failed: 'bg-destructive-soft text-destructive',
  draft: 'bg-secondary text-muted-foreground',
};

function postTitle(p: PostRow): string {
  const t = (p.title ?? '').trim() || (p.content ?? '').trim();
  return t ? t.slice(0, 140) : 'Untitled post';
}

export default function ContentAnalyticsPage() {
  const a = useRealAnalytics();
  const motion = useChartMotion(!a.loading && !a.error);
  const [typeFilter, setTypeFilter] = useState('all');
  const [order, setOrder] = useState<'newest' | 'oldest'>('newest');

  const mix = useMemo(() => contentTypeMix(a.filtered), [a.filtered]);
  const tags = useMemo(() => hashtagFrequency(a.filtered, 10), [a.filtered]);

  const posts = useMemo(() => {
    const rows = typeFilter === 'all'
      ? a.filtered
      : a.filtered.filter((p) => ((p.content_type ?? '').trim().toLowerCase() || 'unspecified') === typeFilter);
    const t = (p: PostRow) => postEventDate(p)?.getTime() ?? 0;
    return [...rows].sort((x, y) => (order === 'newest' ? t(y) - t(x) : t(x) - t(y))).slice(0, 30);
  }, [a.filtered, typeFilter, order]);

  const published = a.filtered.filter((p) => p.status === 'published').length;
  const withHashtags = a.filtered.filter((p) => extractHashtags(p).length > 0).length;

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader title="Content Analytics" description="What you have posted, by type, platform and hashtag">
        <AnalyticsFilters
          platforms={a.platforms} platform={a.platform} onPlatform={a.setPlatform}
          range={a.range} onRange={a.setRange}
          customStart={a.customStart} customEnd={a.customEnd}
          onCustomStart={a.setCustomStart} onCustomEnd={a.setCustomEnd}
        />
      </PageHeader>
      <LoadingSwap loading={a.loading} skeleton={<AnalyticsSkeleton stats={4} />}>
      {() => a.error ? <ErrorState message={a.error} onRetry={a.reload} /> : a.filtered.length === 0 ? (
        <EmptyState title="No posts in this range" text="Change the date range or platform, or publish a post to see it here." />
      ) : (
        <div className="space-y-6">
          <div className="stagger grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Posts" value={String(a.filtered.length)} tone="primary" />
            <StatCard label="Published" value={String(published)} tone="success" />
            <StatCard label="Content types used" value={String(mix.length)} tone="warning" />
            <StatCard label="Posts with hashtags" value={String(withHashtags)} tone="info" />
          </div>

          <EngagementCard posts={a.filtered} metrics={a.metrics} failed={a.metricsFailed} platform={a.platform} />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Card>
              <CardHeader className="pb-2"><CardTitle>Posts by content type</CardTitle></CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={mix} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                    <XAxis dataKey="type" tick={AXIS_TICK} axisLine={false} tickLine={false} />
                    <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} />
                    <Tooltip content={<ChartTip />} cursor={CURSOR_STYLE} />
                    <Bar dataKey="count" fill="hsl(var(--chart-1))" radius={[4, 4, 0, 0]} barSize={28} name="Posts" {...motion} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2"><CardTitle>Hashtags used</CardTitle></CardHeader>
              <CardContent>
                {tags.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No hashtags used in this range.</p>
                ) : (
                  <div className="space-y-3">
                    {tags.map((h, i) => (
                      <div key={h.tag} className="flex items-center gap-3">
                        <span className="text-sm font-bold text-muted-foreground w-4">{i + 1}</span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-sm font-semibold text-foreground truncate">{h.tag}</span>
                            <span className="text-sm text-muted-foreground ml-2">{h.count} {h.count === 1 ? 'post' : 'posts'}</span>
                          </div>
                          <div className="w-full h-1.5 bg-secondary rounded-full">
                            <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round((h.count / tags[0].count) * 100)}%` }} />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <CardTitle>Posts</CardTitle>
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="group/slide relative isolate flex overflow-hidden rounded-lg border border-border">
                    {(['newest', 'oldest'] as const).map((o) => (
                      <button key={o} onClick={() => setOrder(o)} aria-pressed={order === o}
                        className={`min-h-[40px] px-4 text-sm font-medium capitalize transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${order === o ? 'bg-primary text-primary-foreground group-data-[slide=ready]/slide:bg-transparent group-data-[slide=ready]/slide:text-primary-foreground' : 'text-muted-foreground hover:bg-secondary'}`}>
                        {o}
                      </button>
                    ))}
                    <SlidingIndicator className="bg-primary" />
                  </div>
                  <div className="flex gap-1 flex-wrap">
                    {['all', ...mix.map((m) => m.type)].map((t) => (
                      <button key={t} onClick={() => setTypeFilter(t)} aria-pressed={typeFilter === t}
                        className={`min-h-[40px] rounded-lg px-3 text-sm font-medium capitalize transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${typeFilter === t ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground hover:bg-accent'}`}>
                        {t === 'all' ? 'All' : t}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {posts.length === 0 ? (
                <p className="text-sm text-muted-foreground px-5 py-8 text-center">No posts of this type.</p>
              ) : (
                <div className="divide-y divide-border">
                  {posts.map((post) => {
                    const d = postEventDate(post);
                    return (
                      <div key={post.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-5 py-4 transition-colors hover:bg-secondary/60 sm:flex-nowrap">
                        <div className="w-10 h-10 rounded-lg flex-shrink-0 flex items-center justify-center font-bold text-sm text-white"
                          style={{ backgroundColor: platformColor(post.platform) }}>
                          {platformLabel(post.platform)[0].toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-foreground truncate">{postTitle(post)}</p>
                          <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                            <span className="text-xs text-muted-foreground">{platformLabel(post.platform)}</span>
                            <Badge className={`border-0 capitalize ${STATUS_STYLE[post.status] ?? STATUS_STYLE.draft}`}>{post.status}</Badge>
                            {extractHashtags(post).slice(0, 4).map((t) => (
                              <span key={t} className="text-xs text-primary">{t}</span>
                            ))}
                          </div>
                          {!a.metricsFailed && <PostMetricsLine post={post} metrics={a.metrics.get(post.id)} />}
                        </div>
                        <div className="w-full flex-shrink-0 pl-14 sm:w-auto sm:pl-0 sm:text-right">
                          <Badge className="mb-1 border-0 bg-secondary capitalize text-muted-foreground">{post.content_type || 'unspecified'}</Badge>
                          <p className="text-xs text-muted-foreground">{d ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''}</p>
                          {post.external_permalink && (
                            <a href={post.external_permalink} target="_blank" rel="noopener noreferrer"
                              className="mt-0.5 inline-flex items-center gap-1 text-xs text-primary hover:underline">
                              View <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          <NotAvailableCard title="Reach, post ranking and AI scores: not available yet" />
        </div>
      )}
      </LoadingSwap>
    </PageContainer>
  );
}
