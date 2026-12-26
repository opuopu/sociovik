'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { listAllWorkspaceAccounts, submitPostsForApproval } from '@/lib/team-access';
import { PLATFORM_PUBLISH_CONFIG, type PublishingPost } from '@/lib/publish';
import { approvalLabel, canSendForApproval } from '@/lib/compose-plan';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { ErrorState } from '@/components/ux/states';
import { Spinner } from '@/components/ux/spinner';
import { PostRow } from '@/components/publish/post-row';
import { useNeedsApproval } from '@/components/publish/use-approval';
import { useLocalisation } from '@/lib/use-localisation';
import { formatStamp } from '@/lib/localisation';

const PAGE = 25;

/** Posts saved with "Save draft" in the composer. They are rows of publishing_posts, not AI drafts. */
export function PostDrafts() {
  const loc = useLocalisation();
  const { user } = useAuth();
  const { workspace, loading: workspaceLoading } = useWorkspace();
  const { toast } = useToast();
  const approval = useNeedsApproval();

  const [posts, setPosts] = useState<PublishingPost[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<PublishingPost | null>(null);

  const read = useCallback(async (offset: number) => {
    if (!user || !workspace) return;
    const { data, error: err } = await supabase.from('publishing_posts').select('*')
      .eq('user_id', user.id).eq('status', 'draft')
      .or(`workspace_id.eq.${workspace.id},workspace_id.is.null`)
      .order('created_at', { ascending: false }).order('id', { ascending: true })
      .range(offset, offset + PAGE - 1);
    if (err) { setError(err.message); return; }
    setError(null);
    const rows = (data ?? []) as PublishingPost[];
    setPosts((prev) => (offset === 0 ? rows : [...prev, ...rows]));
    setHasMore(rows.length === PAGE);
  }, [user, workspace]);

  const reload = useCallback(async () => {
    setLoading(true);
    await read(0);
    setLoading(false);
  }, [read]);

  useEffect(() => {
    if (workspaceLoading) return;
    if (!workspace) { setLoading(false); return; }
    reload();
  }, [workspace, workspaceLoading, reload]);

  // Account names come from the same function the composer uses. Without them the platform is shown.
  useEffect(() => {
    if (!workspace) return;
    listAllWorkspaceAccounts(workspace.id).then((res) => {
      if (res.error) return;
      setNames(Object.fromEntries(res.accounts.map((a) => [a.id, a.name || a.username || ''])));
    });
  }, [workspace]);

  const loadMore = async () => {
    setLoadingMore(true);
    await read(posts.length);
    setLoadingMore(false);
  };

  const sendForApproval = async (post: PublishingPost) => {
    if (busyId) return;
    setBusyId(post.id);
    const err = await submitPostsForApproval([post.id]);
    setBusyId(null);
    if (err) { toast({ title: 'Could not send for approval', description: `${err} The draft is kept.`, variant: 'destructive' }); return; }
    toast({ title: 'Sent for approval', description: 'Your post goes out after approval.', variant: 'success' });
    reload();
  };

  const remove = async (post: PublishingPost) => {
    if (busyId || !user) return;
    setBusyId(post.id);
    const { data, error: err } = await supabase.from('publishing_posts').delete()
      .eq('id', post.id).eq('user_id', user.id).eq('status', 'draft').select('id');
    setBusyId(null);
    if (err || !data?.length) {
      toast({ title: 'Could not delete the draft', description: err?.message ?? 'It was already changed. Refresh the list.', variant: 'destructive' });
      return;
    }
    setPosts((prev) => prev.filter((p) => p.id !== post.id));
    setToDelete(null);
    toast({ title: 'Draft deleted' });
  };

  return (
    <section aria-labelledby="post-drafts-title" className="mb-10">
      <h2 id="post-drafts-title" className="mb-1 text-lg font-semibold text-foreground">Post drafts</h2>
      <p className="mb-4 text-sm text-muted-foreground">Posts you saved in the composer. Edit one to choose accounts and a time.</p>

      {loading ? (
        <div className="flex justify-center py-8"><Spinner label="Loading post drafts" className="h-6 w-6" /></div>
      ) : error ? (
        <ErrorState title="Could not load your post drafts" message={error} onRetry={reload} />
      ) : posts.length === 0 ? (
        <p className="rounded-xl bg-secondary/60 p-4 text-sm text-muted-foreground">No post drafts. Use Save draft in the composer and the post appears here.</p>
      ) : (
        <div className="space-y-2">
          {posts.map((post) => {
            const state = approvalLabel(post);
            const when = post.scheduled_at
              ? formatStamp(post.scheduled_at, loc)
              : 'No time set';
            const account = (post.social_account_id && names[post.social_account_id]) || 'Account';
            return (
              <PostRow
                key={post.id}
                platform={post.platform}
                title={post.content || post.title || 'Empty post'}
                meta={`${account} · ${PLATFORM_PUBLISH_CONFIG[post.platform]?.label ?? post.platform} · Time wanted: ${when}`}
                actions={
                  <>
                    <Button asChild variant="outline" size="sm" className="h-10">
                      <Link href={`/dashboard/publish/compose?post=${encodeURIComponent(post.id)}`}>Edit</Link>
                    </Button>
                    {approval.needs && canSendForApproval(post) && (
                      <Button size="sm" className="h-10" onClick={() => sendForApproval(post)} disabled={busyId === post.id}>Send for approval</Button>
                    )}
                    <Button variant="outline" size="sm" className="h-10 border-destructive/40 text-destructive hover:bg-destructive-soft hover:text-destructive"
                      onClick={() => setToDelete(post)} disabled={busyId === post.id}>Delete</Button>
                  </>
                }
              >
                {/* Always present, so on phones the buttons move below the text. */}
                <div className={state ? 'mt-1.5' : undefined}>
                  {state && <Badge variant={state.tone} className="max-w-full whitespace-normal break-words text-left">{state.text}</Badge>}
                </div>
              </PostRow>
            );
          })}
          {hasMore && (
            <div className="pt-2">
              <Button variant="outline" onClick={loadMore} pending={loadingMore}>Load more</Button>
            </div>
          )}
        </div>
      )}

      <AlertDialog open={!!toDelete} onOpenChange={(o) => { if (!o && !busyId) setToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this post draft?</AlertDialogTitle>
            <AlertDialogDescription>The draft is removed. This cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={!!busyId}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); if (toDelete) remove(toDelete); }}
              disabled={!!busyId}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {busyId ? 'Deleting' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
