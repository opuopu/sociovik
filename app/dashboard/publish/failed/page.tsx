'use client';

import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { editResetsApproval, RESET_NOTICE } from '@/lib/compose-plan';
import { PLATFORM_PUBLISH_CONFIG, textLimitProblem, textWarning, type PublishingPost } from '@/lib/publish';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { SuccessState, ErrorState } from '@/components/ux/states';
import { MotionList } from '@/components/ux/motion-list';
import { PostRow, PostListLoading, RowIconButton } from '@/components/publish/post-row';
import { RefreshCw, Trash2, AlertTriangle, Pencil, RotateCcw } from 'lucide-react';
import { useWorkspace } from '@/lib/workspace-context';
import { authorLabel, canChangePost, listWorkspacePosts, type WorkspacePost } from '@/lib/workspace-posts';
import { useLocalisation } from '@/lib/use-localisation';
import { formatDate } from '@/lib/localisation';

export default function FailedPage() {
  const loc = useLocalisation();
  const { user } = useAuth();
  const { workspace, loading: workspaceLoading } = useWorkspace();
  const { toast } = useToast();
  const [posts, setPosts] = useState<WorkspacePost[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState<string[]>([]);
  const [editing, setEditing] = useState<WorkspacePost | null>(null);
  const [editText, setEditText] = useState('');
  const [saving, setSaving] = useState(false);

  // Only the newest reload may fill the list. An older one waits for it.
  const latestLoad = useRef<Promise<void> | null>(null);
  const load = () => {
    const run: Promise<void> = readPosts(() => latestLoad.current === run).then((used) => {
      if (!used && latestLoad.current) return latestLoad.current;
    });
    latestLoad.current = run;
    return run;
  };

  const readPosts = async (isNewest: () => boolean): Promise<boolean> => {
    if (!user || workspaceLoading) return true;
    // Posts of the workspace: the database decides which posts of teammates this person sees.
    const { posts: data, error } = await listWorkspacePosts({ workspaceId: workspace?.id, userId: user.id, statuses: ['failed'], sort: 'newest' });
    if (!isNewest()) return false;
    if (error) {
      setLoadError(error);
      toast({ title: 'Could not load failed posts', description: error, variant: 'destructive' });
    } else {
      setLoadError(null);
    }
    setPosts(data);
    setLoading(false);
    return true;
  };

  useEffect(() => { load(); }, [user, workspace?.id, workspaceLoading]);

  // ADR-001: retry = back to 'scheduled' with scheduled_at = now; the backend re-enqueues it.
  // Retry, edit and delete are for the author only: the same rule as the database.
  const handleRetry = async (post: WorkspacePost) => {
    if (!user || !canChangePost(post)) return;
    const problem = textLimitProblem(post.platform, post.content ?? '', (post.media_urls?.length ?? 0) > 0);
    if (problem) {
      toast({ title: 'Text too long', description: `${problem} Edit the post, then retry.`, variant: 'destructive' });
      return;
    }
    setRetrying((prev) => [...prev, post.id]);
    try {
      const { data, error } = await supabase.from('publishing_posts').update({
        status: 'scheduled',
        scheduled_at: new Date().toISOString(),
        error_message: '',
        retry_count: (post.retry_count ?? 0) + 1,
        last_retry_at: new Date().toISOString(),
      }).eq('id', post.id).eq('user_id', user.id).eq('status', 'failed').select('id');
      if (error || !data?.length) {
        toast({ title: 'Retry failed', description: error?.message ?? 'This post is no longer in the failed list.', variant: 'destructive' });
        if (!error) await load();
        return;
      }
      toast({ title: 'Retry queued', variant: 'success', description: textWarning(post.platform, post.content ?? '') ?? 'The post will be published within a minute.' });
      // The row stays busy until the list no longer shows its old state.
      await load();
    } finally {
      setRetrying((prev) => prev.filter((id) => id !== post.id));
    }
  };

  const hasMedia = (editing?.media_urls?.length ?? 0) > 0;
  const editProblem = editing ? textLimitProblem(editing.platform, editText, hasMedia) : null;

  const openEdit = (post: WorkspacePost) => { if (!canChangePost(post)) return; setEditText(post.content ?? ''); setEditing(post); };

  // Saves the text only. The post stays failed until it is retried.
  const handleSaveEdit = async () => {
    if (!user || !editing || !editText.trim() || editProblem) return;
    setSaving(true);
    const { data, error } = await supabase.from('publishing_posts')
      .update({ content: editText, title: editText.slice(0, 80) })
      .eq('id', editing.id).eq('user_id', user.id).eq('status', 'failed').select('id');
    setSaving(false);
    if (error || !data?.length) {
      toast({ title: 'Could not save the post', description: error?.message ?? 'This post is no longer in the failed list.', variant: 'destructive' });
      if (!error) { setEditing(null); load(); }
      return;
    }
    setEditing(null);
    toast({ title: 'Post updated', description: 'Select Retry to publish it.', variant: 'success' });
    await load();
  };

  const handleDelete = async (id: string) => {
    if (!user || !window.confirm('Delete this failed post?')) return;
    const { data, error } = await supabase.from('publishing_posts').delete().eq('id', id).eq('user_id', user.id).select('id');
    if (error || !data?.length) {
      toast({ title: 'Could not delete post', description: error?.message ?? 'No post was deleted.', variant: 'destructive' });
      return;
    }
    setPosts((prev) => prev.filter((p) => p.id !== id));
    toast({ title: 'Post deleted' });
  };

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Failed posts"
        description={`${posts.length} post${posts.length !== 1 ? 's' : ''} need attention`}
        actions={
          <Button variant="outline" onClick={load}>
            <RefreshCw className="mr-1.5 h-4 w-4" />Refresh
          </Button>
        }
      />

      {posts.length > 0 && (
        <div className="mb-6 flex items-start gap-3 rounded-xl bg-destructive-soft p-4">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
          <p className="text-sm text-foreground">
            These posts failed to publish. Check your account connections and retry, or edit and reschedule.{posts.some((p) => !p.is_mine) && ' A post of a teammate can be retried only by its author.'}
          </p>
        </div>
      )}

      {loading ? (
        <PostListLoading />
      ) : loadError ? (
        <ErrorState title="Could not load failed posts" message={loadError} onRetry={load} />
      ) : posts.length === 0 ? (
        <SuccessState
          title="No failed posts"
          message="Posts that cannot be published will show here."
        />
      ) : (
        <MotionList className="space-y-2">
          {posts.map((post) => {
            const pc = PLATFORM_PUBLISH_CONFIG[post.platform];
            return (
              <PostRow
                key={post.id}
                tone="danger"
                platform={post.platform}
                title={post.title || post.content}
                meta={<>{pc?.label} · {formatDate(post.created_at, loc)}{!post.is_mine && ` · ${authorLabel(post)}`}</>}
                status="failed"
                actions={canChangePost(post) && (
                  <>
                    <Button size="sm" variant="outline" onClick={() => handleRetry(post)} pending={retrying.includes(post.id)} className="h-10">
                      <RotateCcw className="mr-1.5 h-4 w-4" />Retry
                    </Button>
                    <RowIconButton label="Edit failed post" onClick={() => openEdit(post)} disabled={retrying.includes(post.id)}>
                      <Pencil className="h-4 w-4" />
                    </RowIconButton>
                    <RowIconButton label="Delete failed post" danger onClick={() => handleDelete(post.id)}>
                      <Trash2 className="h-4 w-4" />
                    </RowIconButton>
                  </>
                )}
              >
                {post.error_message && (
                  <p className="mt-2 rounded-lg bg-destructive-soft px-3 py-2 text-xs text-foreground">
                    <span className="font-semibold text-destructive">Error:</span> {post.error_message}
                  </p>
                )}
                {(post.retry_count ?? 0) > 0 && (
                  <p className="mt-1 text-xs text-muted-foreground">Retried {post.retry_count} time{post.retry_count !== 1 ? 's' : ''}</p>
                )}
              </PostRow>
            );
          })}
        </MotionList>
      )}

      <Dialog open={!!editing} onOpenChange={(open) => { if (!open && !saving) setEditing(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit post</DialogTitle>
            <DialogDescription>Change the text, save it, then select Retry.{editing && editResetsApproval(editing) ? ` ${RESET_NOTICE}` : ''}</DialogDescription>
          </DialogHeader>
          <div>
            <Textarea value={editText} onChange={(e) => setEditText(e.target.value)} rows={8} aria-label="Post text"
              aria-invalid={!!editProblem} aria-describedby={editProblem ? 'edit-problem' : undefined} />
            {editProblem && <p id="edit-problem" role="alert" className="mt-2 text-sm text-destructive">{editProblem}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)} disabled={saving}>Cancel</Button>
            <Button onClick={handleSaveEdit} pending={saving} disabled={saving || !editText.trim() || !!editProblem}>Save changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
