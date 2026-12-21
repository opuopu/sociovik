'use client';

import { useCallback, useEffect, useState } from 'react';
import { useWorkspace } from '@/lib/workspace-context';
import { listPostsToReview, reviewPost, type ReviewPost } from '@/lib/team-access';
import { PLATFORM_PUBLISH_CONFIG } from '@/lib/publish';
import { approvalLabel, approvedMessage, reviewDetails, wantedTimePassed, PAST_TIME_NOTICE } from '@/lib/compose-plan';
import { isVideoUrl } from '@/lib/media-checks';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { SkeletonList } from '@/components/ux/skeleton';
import { useToast } from '@/hooks/use-toast';
import { CheckSquare, ThumbsDown, ThumbsUp } from 'lucide-react';

const PAGE = 20;
const DANGER_OUTLINE = 'border-destructive/40 text-destructive hover:border-destructive hover:bg-destructive-soft hover:text-destructive';

const formatWhen = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'No time set';

/** Posts that wait for a decision, and the user's own posts that wait or were rejected. */
export function PostsToReview() {
  const { workspace } = useWorkspace();
  const { toast } = useToast();
  const [posts, setPosts] = useState<ReviewPost[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [result, setResult] = useState<string | null>(null);

  const load = useCallback(async (offset: number) => {
    if (!workspace) return;
    const res = await listPostsToReview(workspace.id, PAGE, offset);
    if (res.error) { setError(res.error); return; }
    setError(null);
    setTotal(res.total);
    setPosts((prev) => (offset === 0 ? res.posts : [...prev, ...res.posts]));
  }, [workspace]);

  const reload = useCallback(async () => {
    setLoading(true);
    await load(0);
    setLoading(false);
  }, [load]);

  useEffect(() => { reload(); }, [reload]);

  const loadMore = async () => {
    setLoadingMore(true);
    await load(posts.length);
    setLoadingMore(false);
  };

  const approve = async (post: ReviewPost) => {
    if (busyId) return;
    setBusyId(post.id);
    const res = await reviewPost(post.id, post.approval_requested_at, 'approved', '');
    setBusyId(null);
    if (res.error) { toast({ title: 'Could not approve the post', description: res.error, variant: 'destructive' }); reload(); return; }
    const text = approvedMessage(res.status, post.scheduled_at);
    setResult(text);
    toast({ title: 'Post approved', description: text, variant: 'success' });
    reload();
  };

  const reject = async (post: ReviewPost) => {
    if (busyId || !note.trim()) return;
    setBusyId(post.id);
    const res = await reviewPost(post.id, post.approval_requested_at, 'rejected', note);
    setBusyId(null);
    if (res.error) { toast({ title: 'Could not reject the post', description: res.error, variant: 'destructive' }); reload(); return; }
    setResult(`Rejected. The author can see your note.`);
    setRejecting(null);
    setNote('');
    reload();
  };

  if (loading) return <div role="status" aria-label="Loading posts to review"><SkeletonList /></div>;
  if (error) return <ErrorState title="Could not load posts to review" message={error} onRetry={reload} />;

  return (
    <div className="space-y-4">
      {result && <p role="status" className="rounded-lg bg-info-soft p-3 text-sm text-info">{result}</p>}
      <Card>
        <CardContent className="p-0">
          {posts.length === 0 ? (
            <EmptyState icon={CheckSquare} title="No posts are waiting for review." />
          ) : (
            <ul className="divide-y divide-border/70">
              {posts.map((post) => {
                const platform = PLATFORM_PUBLISH_CONFIG[post.platform]?.label ?? post.platform;
                const state = post.can_review ? null : approvalLabel(post);
                const media = (post.media_urls ?? []).slice(0, 4);
                const details = reviewDetails(post);
                return (
                  <li key={post.id} className="space-y-3 px-4 py-4 sm:px-6">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">{post.account_name ?? 'Account'}</span>
                      <span>{platform}</span>
                      <span>By {post.is_mine ? 'you' : (post.author_name ?? 'a former member')}</span>
                      <span>Time wanted: {formatWhen(post.scheduled_at)}</span>
                      {state && <Badge variant={state.tone} className="max-w-full whitespace-normal break-words">{state.text}</Badge>}
                    </div>
                    <p className="max-w-[70ch] whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">{post.content || post.title}</p>
                    {details.length > 0 && <p className="break-words text-sm text-muted-foreground">{details.join(' · ')}</p>}
                    {media.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {media.map((url, i) => (
                          <div key={`${url}#${i}`} className="h-20 w-20 overflow-hidden rounded-lg bg-muted">
                            {isVideoUrl(url)
                              ? <video src={url} muted preload="metadata" className="h-full w-full object-cover" aria-label="Attached video" />
                              : <img src={url} alt="Attached media" loading="lazy" className="h-full w-full object-cover" />}
                          </div>
                        ))}
                        {(post.media_urls?.length ?? 0) > media.length && (
                          <span className="flex h-20 items-center text-sm text-muted-foreground">+{(post.media_urls?.length ?? 0) - media.length}</span>
                        )}
                      </div>
                    )}
                    {post.link_url && (
                      <a href={post.link_url} target="_blank" rel="noopener noreferrer" className="block break-all text-sm text-primary underline underline-offset-2">{post.link_url}</a>
                    )}

                    {post.can_review && (
                      <>
                        {wantedTimePassed(post.scheduled_at) && post.scheduled_at && (
                          <p className="text-sm text-muted-foreground">The wanted time has passed. {PAST_TIME_NOTICE}</p>
                        )}
                        {rejecting === post.id ? (
                          <div className="space-y-2">
                            <label htmlFor={`reject-note-${post.id}`} className="block text-sm font-medium text-foreground">Why is it rejected? *</label>
                            <Textarea id={`reject-note-${post.id}`} value={note} onChange={(e) => setNote(e.target.value)} rows={3}
                              placeholder="The author sees this note" className="resize-none" />
                            <div className="flex flex-col gap-2 sm:flex-row">
                              <Button variant="outline" className={DANGER_OUTLINE} pending={busyId === post.id} disabled={!note.trim() || !!busyId} onClick={() => reject(post)}>
                                <ThumbsDown className="mr-2 h-4 w-4" aria-hidden="true" />Reject post
                              </Button>
                              <Button variant="ghost" disabled={!!busyId} onClick={() => { setRejecting(null); setNote(''); }}>Cancel</Button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-col gap-2 sm:flex-row">
                            <Button variant="success" pending={busyId === post.id} disabled={!!busyId} onClick={() => approve(post)}>
                              <ThumbsUp className="mr-2 h-4 w-4" aria-hidden="true" />Approve
                            </Button>
                            <Button variant="outline" className={DANGER_OUTLINE} disabled={!!busyId} onClick={() => { setRejecting(post.id); setNote(''); }}>
                              <ThumbsDown className="mr-2 h-4 w-4" aria-hidden="true" />Reject
                            </Button>
                          </div>
                        )}
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
      {posts.length < total && (
        <Button variant="outline" onClick={loadMore} pending={loadingMore}>Load more ({total - posts.length} left)</Button>
      )}
    </div>
  );
}
