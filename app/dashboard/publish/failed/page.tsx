'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { PLATFORM_PUBLISH_CONFIG, type PublishingPost } from '@/lib/publish';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { XCircle, RefreshCw, Trash2, AlertTriangle, CheckCircle, RotateCcw } from 'lucide-react';
import Link from 'next/link';

export default function FailedPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [posts, setPosts] = useState<PublishingPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState<string | null>(null);

  const load = async () => {
    if (!user) return;
    const { data, error } = await supabase
      .from('publishing_posts')
      .select('*')
      .eq('user_id', user.id)
      .eq('status', 'failed')
      .order('created_at', { ascending: false });
    if (error) toast({ title: 'Could not load failed posts', description: error.message, variant: 'destructive' });
    setPosts(data ?? []);
    setLoading(false);
  };

  useEffect(() => { load(); }, [user]);

  // ADR-001: retry = back to 'scheduled' with scheduled_at = now; the backend re-enqueues it.
  const handleRetry = async (post: PublishingPost) => {
    setRetrying(post.id);
    try {
      const { error } = await supabase.from('publishing_posts').update({
        status: 'scheduled',
        scheduled_at: new Date().toISOString(),
        error_message: '',
        retry_count: (post.retry_count ?? 0) + 1,
        last_retry_at: new Date().toISOString(),
      }).eq('id', post.id);
      if (error) {
        toast({ title: 'Retry failed', description: error.message, variant: 'destructive' });
        return;
      }
      toast({ title: 'Retry queued', description: 'The post will be published within a minute.' });
      load();
    } finally {
      setRetrying(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Delete this failed post?')) return;
    const { error } = await supabase.from('publishing_posts').delete().eq('id', id);
    if (error) {
      toast({ title: 'Could not delete post', description: error.message, variant: 'destructive' });
      return;
    }
    setPosts((prev) => prev.filter((p) => p.id !== id));
    toast({ title: 'Post deleted' });
  };

  return (
    <div className="p-6 lg:p-8 max-w-5xl animate-fade-in space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
            <XCircle className="w-5 h-5 text-red-500" /> Failed Posts
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">{posts.length} post{posts.length !== 1 ? 's' : ''} need attention</p>
        </div>
        <Button variant="outline" size="sm" className="h-9 border-gray-200" onClick={load}>
          <RefreshCw className="w-4 h-4 mr-1.5" />Refresh
        </Button>
      </div>

      {posts.length > 0 && (
        <div className="flex items-center gap-3 p-4 bg-red-50 border border-red-100 rounded-xl">
          <AlertTriangle className="w-5 h-5 text-red-500 flex-shrink-0" />
          <p className="text-sm text-red-800">
            These posts failed to publish. Check your account connections and retry, or edit and reschedule.
          </p>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
      ) : posts.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <CheckCircle className="w-12 h-12 text-green-300 mb-3" />
          <p className="text-sm font-semibold text-gray-700 mb-1">All good!</p>
          <p className="text-xs text-gray-400">No failed posts. Everything is publishing correctly.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {posts.map((post) => {
            const pc = PLATFORM_PUBLISH_CONFIG[post.platform];
            return (
              <div key={post.id} className="p-4 bg-white border border-red-100 rounded-xl hover:shadow-sm transition-all">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl flex items-center justify-center font-bold text-white text-sm flex-shrink-0"
                    style={{ backgroundColor: pc?.color ?? '#6b7280' }}>
                    {post.platform[0].toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 mb-0.5">{post.title || post.content?.slice(0, 80)}</p>
                    <p className="text-xs text-gray-400">{pc?.label} · {new Date(post.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</p>
                    {post.error_message && (
                      <div className="mt-2 p-2 bg-red-50 rounded-lg">
                        <p className="text-xs text-red-700"><span className="font-semibold">Error:</span> {post.error_message}</p>
                      </div>
                    )}
                    {(post.retry_count ?? 0) > 0 && (
                      <p className="text-xs text-gray-400 mt-1">Retried {post.retry_count} time{post.retry_count !== 1 ? 's' : ''}</p>
                    )}
                  </div>
                  <div className="flex gap-2 flex-shrink-0">
                    <Button size="sm" variant="outline" className="h-8 border-blue-200 text-blue-700 hover:bg-blue-50 text-xs"
                      onClick={() => handleRetry(post)} disabled={retrying === post.id}>
                      {retrying === post.id
                        ? <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        : <><RotateCcw className="w-3.5 h-3.5 mr-1" />Retry</>}
                    </Button>
                    <Button size="sm" variant="outline" className="h-8 border-red-200 text-red-500 hover:bg-red-50 text-xs" onClick={() => handleDelete(post.id)}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
