'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { STATUS_CONFIG, PLATFORM_PUBLISH_CONFIG, type PublishingPost, type PostStatus } from '@/lib/publish';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import {
  Edit3, Clock, CheckCircle, XCircle, AlignLeft, Calendar,
  Image, FolderOpen, Layers, FileText, Sparkles, TrendingUp,
  Plus, RefreshCw, AlertTriangle, Zap,
} from 'lucide-react';

export default function PublishPlannerPage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const [posts, setPosts] = useState<PublishingPost[]>([]);
  const [loading, setLoading] = useState(true);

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
      setLoading(false);
    };
    load();
  }, [user]);

  const counts = {
    draft:     posts.filter((p) => p.status === 'draft').length,
    scheduled: posts.filter((p) => p.status === 'scheduled').length,
    queued:    posts.filter((p) => p.status === 'queued').length,
    published: posts.filter((p) => p.status === 'published').length,
    failed:    posts.filter((p) => p.status === 'failed').length,
    pending:   posts.filter((p) => p.status === 'pending_approval').length,
  };

  const today = new Date().toISOString().split('T')[0];
  const todayPosts = posts.filter((p) => p.scheduled_at?.startsWith(today));
  const upcoming   = posts.filter((p) => p.status === 'scheduled' && p.scheduled_at && p.scheduled_at > new Date().toISOString()).slice(0, 5);

  const HUB_CARDS = [
    { href: '/dashboard/publish/compose',   label: 'Compose',     desc: 'Create a new post',          icon: Edit3,        color: 'bg-blue-600',   count: null },
    { href: '/dashboard/schedule',          label: 'Calendar',    desc: 'View & manage schedule',     icon: Calendar,     color: 'bg-indigo-500', count: counts.scheduled },
    { href: '/dashboard/drafts',            label: 'Drafts',      desc: 'Saved drafts',               icon: FileText,     color: 'bg-gray-500',   count: counts.draft },
    { href: '/dashboard/publish/queue',     label: 'Queue',       desc: 'Auto-posting queues',        icon: AlignLeft,    color: 'bg-amber-500',  count: counts.queued },
    { href: '/dashboard/publish/scheduled', label: 'Scheduled',   desc: 'Upcoming scheduled posts',   icon: Clock,        color: 'bg-cyan-500',   count: counts.scheduled },
    { href: '/dashboard/publish/published', label: 'Published',   desc: 'All published posts',        icon: CheckCircle,  color: 'bg-green-500',  count: counts.published },
    { href: '/dashboard/publish/failed',    label: 'Failed',      desc: 'Posts that need attention',  icon: XCircle,      color: 'bg-red-500',    count: counts.failed },
    { href: '/dashboard/media',             label: 'Assets',      desc: 'Media library',              icon: Image,        color: 'bg-purple-500', count: null },
    { href: '/dashboard/publish/collections', label: 'Collections', desc: 'Post collections',        icon: FolderOpen,   color: 'bg-orange-500', count: null },
    { href: '/dashboard/publish/templates', label: 'Templates',   desc: 'Reusable templates',         icon: Layers,       color: 'bg-teal-500',   count: null },
  ];

  return (
    <div className="p-6 lg:p-8 max-w-7xl space-y-7 animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Publish Hub</h1>
          <p className="text-xs text-gray-500 mt-0.5">{workspace?.name} · Content publishing workspace</p>
        </div>
        <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white" asChild>
          <Link href="/dashboard/publish/compose"><Plus className="w-4 h-4 mr-1.5" />New Post</Link>
        </Button>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
        {[
          { label: 'Drafts',    value: counts.draft,     color: 'text-gray-700',  bg: 'bg-gray-50' },
          { label: 'Scheduled', value: counts.scheduled, color: 'text-blue-700',  bg: 'bg-blue-50' },
          { label: 'Queued',    value: counts.queued,    color: 'text-amber-700', bg: 'bg-amber-50' },
          { label: 'Published', value: counts.published, color: 'text-green-700', bg: 'bg-green-50' },
          { label: 'Failed',    value: counts.failed,    color: 'text-red-700',   bg: 'bg-red-50' },
          { label: 'Approval',  value: counts.pending,   color: 'text-purple-700', bg: 'bg-purple-50' },
        ].map((s) => (
          <div key={s.label} className={`${s.bg} rounded-xl p-3 text-center`}>
            <p className={`text-2xl font-bold ${s.color}`}>{s.value}</p>
            <p className="text-xs text-gray-500">{s.label}</p>
          </div>
        ))}
      </div>

      {/* Hub navigation grid */}
      <div>
        <h2 className="text-sm font-semibold text-gray-700 mb-3">Quick Access</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {HUB_CARDS.map((card) => (
            <Link key={card.href} href={card.href}
              className="group bg-white border border-gray-100 rounded-xl p-4 hover:shadow-md hover:border-blue-100 transition-all flex flex-col gap-3">
              <div className={`w-10 h-10 ${card.color} rounded-xl flex items-center justify-center group-hover:scale-105 transition-transform`}>
                <card.icon className="w-5 h-5 text-white" />
              </div>
              <div className="flex items-end justify-between">
                <div>
                  <p className="text-sm font-semibold text-gray-900">{card.label}</p>
                  <p className="text-[10px] text-gray-400">{card.desc}</p>
                </div>
                {card.count !== null && card.count > 0 && (
                  <span className="text-xs font-bold text-gray-500">{card.count}</span>
                )}
              </div>
            </Link>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Today's posts */}
        <Card className="border-gray-100 shadow-none">
          <div className="flex items-center justify-between p-4 border-b border-gray-50">
            <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
              <Zap className="w-4 h-4 text-blue-600" /> Today's Posts
            </h3>
            <Badge className="text-xs bg-blue-50 text-blue-700 border-0">{todayPosts.length}</Badge>
          </div>
          <CardContent className="p-0">
            {loading ? (
              <div className="flex justify-center py-8"><div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
            ) : todayPosts.length === 0 ? (
              <div className="text-center py-8">
                <p className="text-sm text-gray-400">No posts scheduled for today</p>
                <Button variant="link" size="sm" className="text-blue-600 mt-1" asChild>
                  <Link href="/dashboard/publish/compose">Schedule a post</Link>
                </Button>
              </div>
            ) : (
              <div className="divide-y divide-gray-50">
                {todayPosts.slice(0, 5).map((post) => {
                  const sc = STATUS_CONFIG[post.status as PostStatus] ?? STATUS_CONFIG.draft;
                  const pc = PLATFORM_PUBLISH_CONFIG[post.platform];
                  return (
                    <div key={post.id} className="flex items-center gap-3 px-4 py-3">
                      <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
                        style={{ backgroundColor: pc?.bg ?? '#f3f4f6' }}>
                        <span className="text-xs font-bold" style={{ color: pc?.color ?? '#6b7280' }}>
                          {post.platform[0].toUpperCase()}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-gray-900 truncate">{post.title || post.content?.slice(0, 50)}</p>
                        <p className="text-[10px] text-gray-400">
                          {post.scheduled_at ? new Date(post.scheduled_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : 'No time set'}
                        </p>
                      </div>
                      <Badge className={`text-[10px] border ${sc.bg} ${sc.text} ${sc.border}`}>{sc.label}</Badge>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Upcoming scheduled */}
        <Card className="border-gray-100 shadow-none">
          <div className="flex items-center justify-between p-4 border-b border-gray-50">
            <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
              <Clock className="w-4 h-4 text-indigo-600" /> Upcoming Scheduled
            </h3>
            <Button variant="link" size="sm" className="text-xs text-blue-600 p-0" asChild>
              <Link href="/dashboard/publish/scheduled">View all</Link>
            </Button>
          </div>
          <CardContent className="p-0">
            {upcoming.length === 0 ? (
              <div className="text-center py-8">
                <p className="text-sm text-gray-400">No upcoming scheduled posts</p>
              </div>
            ) : (
              <div className="divide-y divide-gray-50">
                {upcoming.map((post) => {
                  const pc = PLATFORM_PUBLISH_CONFIG[post.platform];
                  return (
                    <div key={post.id} className="flex items-center gap-3 px-4 py-3">
                      <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
                        style={{ backgroundColor: pc?.bg ?? '#f3f4f6' }}>
                        <span className="text-xs font-bold" style={{ color: pc?.color ?? '#6b7280' }}>
                          {post.platform[0].toUpperCase()}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-gray-900 truncate">{post.title || post.content?.slice(0, 50)}</p>
                        <p className="text-[10px] text-gray-400">
                          {post.scheduled_at ? new Date(post.scheduled_at).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Failed posts alert */}
      {counts.failed > 0 && (
        <div className="flex items-center gap-3 p-4 bg-red-50 border border-red-100 rounded-xl">
          <AlertTriangle className="w-5 h-5 text-red-500 flex-shrink-0" />
          <div className="flex-1">
            <p className="text-sm font-semibold text-red-800">{counts.failed} post{counts.failed !== 1 ? 's' : ''} failed to publish</p>
            <p className="text-xs text-red-600">Review and retry these posts to complete your schedule.</p>
          </div>
          <Button variant="outline" size="sm" className="border-red-200 text-red-700 hover:bg-red-100" asChild>
            <Link href="/dashboard/publish/failed">Review Failed</Link>
          </Button>
        </div>
      )}

      {/* Approval pending alert */}
      {counts.pending > 0 && (
        <div className="flex items-center gap-3 p-4 bg-purple-50 border border-purple-100 rounded-xl">
          <TrendingUp className="w-5 h-5 text-purple-500 flex-shrink-0" />
          <div className="flex-1">
            <p className="text-sm font-semibold text-purple-800">{counts.pending} post{counts.pending !== 1 ? 's' : ''} awaiting approval</p>
            <p className="text-xs text-purple-600">Review and approve these posts before they can be published.</p>
          </div>
          <Button variant="outline" size="sm" className="border-purple-200 text-purple-700 hover:bg-purple-100" asChild>
            <Link href="/dashboard/approvals">Review</Link>
          </Button>
        </div>
      )}
    </div>
  );
}
