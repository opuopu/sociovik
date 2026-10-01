'use client';

import { useState, useMemo } from 'react';
import { useWorkspace } from '@/lib/workspace-context';
import {
  generatePostMetrics, formatMetric, PLATFORMS, PLATFORM_META,
  type Platform, type DateRange,
} from '@/lib/analytics';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, RadarChart, Radar, PolarGrid, PolarAngleAxis,
} from 'recharts';
import {
  TrendingUp, TrendingDown, Heart, MessageCircle, Share2, Eye,
  Bookmark, Play, Sparkles, Filter, ChevronDown, Star, ArrowUpRight, ArrowDownRight,
} from 'lucide-react';

const POST_TYPES = ['all', 'post', 'reel', 'story', 'carousel', 'video', 'image', 'thread'] as const;
type PostTypeFilter = typeof POST_TYPES[number];

const ChartTip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white border border-gray-100 rounded-xl px-3 py-2 shadow-lg text-xs">
      {label && <p className="text-gray-500 mb-1">{label}</p>}
      {payload.map((e: any, i: number) => (
        <p key={i} className="font-semibold" style={{ color: e.color ?? '#2563eb' }}>
          {formatMetric(e.value)} <span className="font-normal text-gray-400">{e.name}</span>
        </p>
      ))}
    </div>
  );
};

function AIScoreBar({ score }: { score: number }) {
  const color = score >= 8 ? 'bg-green-500' : score >= 6 ? 'bg-blue-500' : score >= 4 ? 'bg-yellow-500' : 'bg-red-400';
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-1.5 bg-gray-100 rounded-full">
        <div className={`h-full rounded-full ${color} transition-all`} style={{ width: `${score * 10}%` }} />
      </div>
      <span className="text-xs font-bold text-gray-700 w-7">{score}</span>
    </div>
  );
}

export default function ContentAnalyticsPage() {
  const { workspace } = useWorkspace();
  const [platform, setPlatform] = useState<Platform>('instagram');
  const [postFilter, setPostFilter] = useState<PostTypeFilter>('all');
  const [platformOpen, setPlatformOpen] = useState(false);
  const [view, setView] = useState<'top' | 'worst'>('top');

  const wsId = workspace?.id ?? 'demo';
  const posts = useMemo(() => generatePostMetrics(wsId, platform, 24), [wsId, platform]);

  const filtered = postFilter === 'all' ? posts : posts.filter((p) => p.postType === postFilter);
  const topPosts   = [...filtered].sort((a, b) => b.engagement - a.engagement).slice(0, 8);
  const worstPosts = [...filtered].sort((a, b) => a.engagement - b.engagement).slice(0, 8);
  const displayPosts = view === 'top' ? topPosts : worstPosts;

  const byType = POST_TYPES.slice(1).map((type) => {
    const group = posts.filter((p) => p.postType === type);
    const avgEng = group.length ? Math.round(group.reduce((s, p) => s + p.engagement, 0) / group.length) : 0;
    const avgReach = group.length ? Math.round(group.reduce((s, p) => s + p.reach, 0) / group.length) : 0;
    return { type: type.charAt(0).toUpperCase() + type.slice(1), avgEng, avgReach, count: group.length };
  }).filter((t) => t.count > 0);

  const radarData = [
    { subject: 'Reach',     value: Math.round(posts.reduce((s, p) => s + p.reach, 0) / posts.length / 100) },
    { subject: 'Engagement', value: Math.round(posts.reduce((s, p) => s + p.engagement, 0) / posts.length / 10) },
    { subject: 'Saves',     value: Math.round(posts.reduce((s, p) => s + p.saves, 0) / posts.length / 5) },
    { subject: 'Shares',    value: Math.round(posts.reduce((s, p) => s + p.shares, 0) / posts.length / 5) },
    { subject: 'Video',     value: Math.round(posts.reduce((s, p) => s + p.videoViews, 0) / posts.length / 50) },
    { subject: 'Comments',  value: Math.round(posts.reduce((s, p) => s + p.comments, 0) / posts.length / 3) },
  ];

  const meta = PLATFORM_META[platform];
  const avgAIScore = parseFloat((posts.reduce((s, p) => s + p.aiScore, 0) / posts.length).toFixed(1));

  const aiRecommendations = [
    { title: 'Post more Reels',        desc: 'Reels get 3.2x more reach than static posts on this platform.',        impact: 'High' },
    { title: 'Optimal posting time',   desc: `Your audience is most active at ${posts[0]?.aiInsight?.includes('7-9') ? '7-9 PM' : '8-10 PM'}. Schedule posts then.`, impact: 'High' },
    { title: 'Use carousel format',    desc: 'Carousels generate 4x more swipe-throughs and save rates.',             impact: 'Medium' },
    { title: 'Add strong CTAs',        desc: 'Posts with clear calls-to-action get 2.5x more website clicks.',       impact: 'Medium' },
    { title: 'Hashtag optimisation',   desc: 'Using 8-12 niche hashtags outperforms broad hashtag strategies.',      impact: 'Low' },
  ];

  const impactColor = { High: 'bg-green-50 text-green-700 border-green-200', Medium: 'bg-blue-50 text-blue-700 border-blue-200', Low: 'bg-gray-50 text-gray-600 border-gray-200' };

  return (
    <div className="p-6 lg:p-8 max-w-7xl space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Content Analytics</h1>
          <p className="text-xs text-gray-500 mt-0.5">Post performance, AI scoring, and recommendations</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <button onClick={() => setPlatformOpen((o) => !o)}
              className="flex items-center gap-2 h-9 px-3 rounded-lg border border-gray-200 bg-white text-sm font-medium text-gray-700 hover:border-gray-300">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: meta.color }} />
              {meta.label} <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
            </button>
            {platformOpen && (
              <div className="absolute right-0 top-full mt-1 w-52 bg-white border border-gray-100 rounded-xl shadow-xl z-20 py-1.5">
                {PLATFORMS.map((p) => (
                  <button key={p} onClick={() => { setPlatform(p); setPlatformOpen(false); }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-gray-50 text-left ${platform === p ? 'text-blue-700 font-semibold' : 'text-gray-700'}`}>
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: PLATFORM_META[p].color }} />
                    {PLATFORM_META[p].label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Summary stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Total Posts Analysed', value: String(posts.length),                       bg: 'bg-blue-50',   color: 'text-blue-600' },
          { label: 'Avg. AI Score',         value: `${avgAIScore}/10`,                          bg: 'bg-green-50',  color: 'text-green-600' },
          { label: 'Avg. Engagement',       value: formatMetric(Math.round(posts.reduce((s,p)=>s+p.engagement,0)/posts.length)), bg: 'bg-orange-50', color: 'text-orange-500' },
          { label: 'Avg. Reach',            value: formatMetric(Math.round(posts.reduce((s,p)=>s+p.reach,0)/posts.length)),      bg: 'bg-teal-50',   color: 'text-teal-600' },
        ].map((s) => (
          <div key={s.label} className={`${s.bg} rounded-xl p-4`}>
            <p className={`text-xl font-bold ${s.color}`}>{s.value}</p>
            <p className="text-xs text-gray-600 mt-0.5">{s.label}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Performance by content type */}
        <Card className="border-gray-100 shadow-none">
          <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Avg. Engagement by Content Type</CardTitle></CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={byType} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis dataKey="type" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} tickFormatter={formatMetric} />
                <Tooltip content={<ChartTip />} cursor={{ fill: '#f8fafc' }} />
                <Bar dataKey="avgEng"   fill={meta.color} radius={[4,4,0,0]} barSize={18} name="Avg Engagement" />
                <Bar dataKey="avgReach" fill="#dbeafe"    radius={[4,4,0,0]} barSize={18} name="Avg Reach" />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Radar chart */}
        <Card className="border-gray-100 shadow-none">
          <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900">Content Performance Radar</CardTitle></CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={220}>
              <RadarChart data={radarData} cx="50%" cy="50%" outerRadius={80}>
                <PolarGrid stroke="#f1f5f9" />
                <PolarAngleAxis dataKey="subject" tick={{ fontSize: 11, fill: '#6b7280' }} />
                <Radar name="Performance" dataKey="value" stroke={meta.color} fill={meta.color} fillOpacity={0.2} />
              </RadarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Top / Worst posts */}
      <Card className="border-gray-100 shadow-none">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <CardTitle className="text-sm font-semibold text-gray-900">Post Performance</CardTitle>
            <div className="flex items-center gap-2">
              {/* View toggle */}
              <div className="flex rounded-lg border border-gray-200 overflow-hidden">
                <button onClick={() => setView('top')}
                  className={`px-3 py-1.5 text-xs font-medium transition-colors ${view === 'top' ? 'bg-blue-600 text-white' : 'text-gray-600 hover:bg-gray-50'}`}>
                  Top Posts
                </button>
                <button onClick={() => setView('worst')}
                  className={`px-3 py-1.5 text-xs font-medium transition-colors ${view === 'worst' ? 'bg-red-500 text-white' : 'text-gray-600 hover:bg-gray-50'}`}>
                  Worst Posts
                </button>
              </div>
              {/* Type filter */}
              <div className="flex gap-1 flex-wrap">
                {POST_TYPES.slice(0, 5).map((t) => (
                  <button key={t} onClick={() => setPostFilter(t)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors capitalize ${postFilter === t ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                    {t === 'all' ? 'All' : t}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="divide-y divide-gray-50">
            {displayPosts.map((post, i) => (
              <div key={post.id} className="flex items-start gap-4 px-5 py-4 hover:bg-gray-50 transition-colors">
                <span className={`text-sm font-bold w-5 flex-shrink-0 mt-1 ${view === 'top' ? 'text-blue-500' : 'text-red-400'}`}>
                  {i + 1}
                </span>
                <div className="w-10 h-10 rounded-lg flex-shrink-0 flex items-center justify-center font-bold text-xs text-white"
                  style={{ backgroundColor: meta.color }}>
                  {post.postType[0].toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{post.caption}</p>
                  <div className="flex items-center gap-3 mt-1.5">
                    <span className="flex items-center gap-1 text-xs text-gray-400"><Heart className="w-3 h-3" />{formatMetric(post.likes)}</span>
                    <span className="flex items-center gap-1 text-xs text-gray-400"><MessageCircle className="w-3 h-3" />{formatMetric(post.comments)}</span>
                    <span className="flex items-center gap-1 text-xs text-gray-400"><Share2 className="w-3 h-3" />{formatMetric(post.shares)}</span>
                    <span className="flex items-center gap-1 text-xs text-gray-400"><Eye className="w-3 h-3" />{formatMetric(post.reach)}</span>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <span className="text-[10px] text-gray-400">AI Score</span>
                    <div className="w-24"><AIScoreBar score={post.aiScore} /></div>
                  </div>
                </div>
                <div className="flex-shrink-0 text-right hidden sm:block">
                  <Badge className="text-[10px] bg-gray-100 text-gray-600 border-0 capitalize mb-1">{post.postType}</Badge>
                  <p className="text-xs text-gray-400">{new Date(post.publishedAt).toLocaleDateString('en-IN',{day:'numeric',month:'short'})}</p>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* AI Recommendations */}
      <Card className="border-gray-100 shadow-none">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold text-gray-900 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-blue-600" /> AI Recommendations
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {aiRecommendations.map((rec) => (
              <div key={rec.title} className="p-4 border border-gray-100 rounded-xl hover:border-blue-100 hover:shadow-sm transition-all">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <p className="text-sm font-semibold text-gray-900">{rec.title}</p>
                  <Badge className={`text-[10px] border flex-shrink-0 ${impactColor[rec.impact as keyof typeof impactColor]}`}>
                    {rec.impact}
                  </Badge>
                </div>
                <p className="text-xs text-gray-500 leading-relaxed">{rec.desc}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
