'use client';

import { useMemo, useState } from 'react';
import { contentTypeMix, extractHashtags, hashtagFrequency, postEventDate, type PostRow } from '@/lib/real-analytics';
import { useRealAnalytics } from '@/lib/use-real-analytics';
import {
  AnalyticsFilters, ChartTip, EmptyState, EngagementCard, PostMetricsLine, ErrorState, LoadingState, NotAvailableCard,
  platformColor, platformLabel,
} from '@/components/analytics/analytics-shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { ExternalLink } from 'lucide-react';

const STATUS_STYLE: Record<string, string> = {
  published: 'bg-green-50 text-green-700',
  scheduled: 'bg-amber-50 text-amber-700',
  publishing: 'bg-blue-50 text-blue-700',
  failed: 'bg-red-50 text-red-600',
  draft: 'bg-gray-100 text-gray-600',
};

function postTitle(p: PostRow): string {
  const t = (p.title ?? '').trim() || (p.content ?? '').trim();
  return t ? t.slice(0, 140) : 'Untitled post';
}

export default function ContentAnalyticsPage() {
  const a = useRealAnalytics();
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
    <div className="p-6 lg:p-8 max-w-7xl space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Content Analytics</h1>
          <p className="text-xs text-gray-500 mt-0.5">What you have posted, by type, platform and hashtag</p>
        </div>
        <AnalyticsFilters
          platforms={a.platforms} platform={a.platform} onPlatform={a.setPlatform}
          range={a.range} onRange={a.setRange}
          customStart={a.customStart} customEnd={a.customEnd}
          onCustomStart={a.setCustomStart} onCustomEnd={a.setCustomEnd}
        />
      </div>

      {a.loading ? <LoadingState /> : a.error ? <ErrorState message={a.error} onRetry={a.reload} /> : a.filtered.length === 0 ? (
        <EmptyState title="No posts in this range" text="Change the date range or platform, or publish a post to see it here." />
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Posts', value: String(a.filtered.length), bg: 'bg-blue-50', color: 'text-blue-600' },
              { label: 'Published', value: String(published), bg: 'bg-green-50', color: 'text-green-600' },
              { label: 'Content types used', value: String(mix.length), bg: 'bg-orange-50', color: 'text-orange-500' },
              { label: 'Posts with hashtags', value: String(withHashtags), bg: 'bg-teal-50', color: 'text-teal-600' },
            ].map((s) => (
              <div key={s.label} className={`${s.bg} rounded-xl p-4`}>
                <p className={`text-xl font-bold ${s.color}`}>{s.value}</p>
                <p className="text-xs text-gray-600 mt-0.5">{s.label}</p>
              </div>
            ))}
          </div>

          <EngagementCard posts={a.filtered} metrics={a.metrics} failed={a.metricsFailed} platform={a.platform} />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Card className="border-gray-100 shadow-none">
              <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Posts by content type</CardTitle></CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={mix} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                    <XAxis dataKey="type" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} allowDecimals={false} />
                    <Tooltip content={<ChartTip />} cursor={{ fill: '#f8fafc' }} />
                    <Bar dataKey="count" fill="#2563eb" radius={[4, 4, 0, 0]} barSize={28} name="Posts" />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card className="border-gray-100 shadow-none">
              <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Hashtags used</CardTitle></CardHeader>
              <CardContent>
                {tags.length === 0 ? (
                  <p className="text-xs text-gray-400">No hashtags used in this range.</p>
                ) : (
                  <div className="space-y-3">
                    {tags.map((h, i) => (
                      <div key={h.tag} className="flex items-center gap-3">
                        <span className="text-xs font-bold text-gray-300 w-4">{i + 1}</span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-xs font-semibold text-gray-700 truncate">{h.tag}</span>
                            <span className="text-xs text-gray-400 ml-2">{h.count} {h.count === 1 ? 'post' : 'posts'}</span>
                          </div>
                          <div className="w-full h-1 bg-gray-100 rounded-full">
                            <div className="h-full rounded-full bg-blue-500" style={{ width: `${Math.round((h.count / tags[0].count) * 100)}%` }} />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <Card className="border-gray-100 shadow-none">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <CardTitle className="text-sm font-semibold text-gray-900">Posts</CardTitle>
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="flex rounded-lg border border-gray-200 overflow-hidden">
                    {(['newest', 'oldest'] as const).map((o) => (
                      <button key={o} onClick={() => setOrder(o)}
                        className={`px-3 py-1.5 text-xs font-medium capitalize transition-colors ${order === o ? 'bg-blue-600 text-white' : 'text-gray-600 hover:bg-gray-50'}`}>
                        {o}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-1 flex-wrap">
                    {['all', ...mix.map((m) => m.type)].map((t) => (
                      <button key={t} onClick={() => setTypeFilter(t)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors capitalize ${typeFilter === t ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                        {t === 'all' ? 'All' : t}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {posts.length === 0 ? (
                <p className="text-xs text-gray-400 px-5 py-8 text-center">No posts of this type.</p>
              ) : (
                <div className="divide-y divide-gray-50">
                  {posts.map((post) => {
                    const d = postEventDate(post);
                    return (
                      <div key={post.id} className="flex items-start gap-4 px-5 py-4 hover:bg-gray-50 transition-colors">
                        <div className="w-10 h-10 rounded-lg flex-shrink-0 flex items-center justify-center font-bold text-xs text-white"
                          style={{ backgroundColor: platformColor(post.platform) }}>
                          {platformLabel(post.platform)[0].toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-gray-900 truncate">{postTitle(post)}</p>
                          <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                            <span className="text-xs text-gray-400">{platformLabel(post.platform)}</span>
                            <Badge className={`text-[10px] border-0 capitalize ${STATUS_STYLE[post.status] ?? STATUS_STYLE.draft}`}>{post.status}</Badge>
                            {extractHashtags(post).slice(0, 4).map((t) => (
                              <span key={t} className="text-[10px] text-blue-600">{t}</span>
                            ))}
                          </div>
                          {!a.metricsFailed && <PostMetricsLine post={post} metrics={a.metrics.get(post.id)} />}
                        </div>
                        <div className="flex-shrink-0 text-right hidden sm:block">
                          <Badge className="text-[10px] bg-gray-100 text-gray-600 border-0 capitalize mb-1">{post.content_type || 'unspecified'}</Badge>
                          <p className="text-xs text-gray-400">{d ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''}</p>
                          {post.external_permalink && (
                            <a href={post.external_permalink} target="_blank" rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[10px] text-blue-600 hover:underline mt-0.5">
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
        </>
      )}
    </div>
  );
}
