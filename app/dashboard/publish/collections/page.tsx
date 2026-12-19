'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { PLATFORM_PUBLISH_CONFIG, type PostCollection, type PublishingPost } from '@/lib/publish';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { MotionList } from '@/components/ux/motion-list';
import { PostRow, PostListLoading, PlatformTile, RowIconButton } from '@/components/publish/post-row';
import { FolderOpen, Plus, Trash2, Copy, X } from 'lucide-react';

export default function CollectionsPage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const { toast } = useToast();

  const [collections, setCollections] = useState<PostCollection[]>([]);
  const [allPosts, setAllPosts] = useState<PublishingPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeCollection, setActiveCollection] = useState<PostCollection | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [addPostOpen, setAddPostOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', cover_image: '' });
  const [postSearch, setPostSearch] = useState('');

  const loadData = async () => {
    if (!workspace || !user) return;
    const [colRes, postRes] = await Promise.all([
      supabase.from('post_collections').select('*').eq('workspace_id', workspace.id).order('created_at', { ascending: false }),
      supabase.from('publishing_posts').select('id, title, content, platform, status, published_at').eq('user_id', user.id).order('created_at', { ascending: false }).limit(100),
    ]);
    if (colRes.error || postRes.error) {
      setLoadError((colRes.error ?? postRes.error)!.message);
      toast({ title: 'Could not load collections', description: (colRes.error ?? postRes.error)!.message, variant: 'destructive' });
    } else {
      setLoadError(null);
      setCollections((colRes.data ?? []) as PostCollection[]);
      setAllPosts((postRes.data ?? []) as PublishingPost[]);
    }
    setLoading(false);
  };

  useEffect(() => { loadData(); }, [workspace, user]);

  const handleCreate = async () => {
    if (!workspace || !form.name.trim()) return;
    setSaving(true);
    const { data, error } = await supabase.from('post_collections').insert({
      workspace_id: workspace.id,
      name: form.name,
      description: form.description || null,
      cover_image: form.cover_image || null,
      post_ids: [],
    }).select().single();
    setSaving(false);
    if (error || !data) {
      toast({ title: 'Could not create collection', description: error?.message ?? 'The collection was not created.', variant: 'destructive' });
      return;
    }
    if (data) {
      setCreateOpen(false);
      setForm({ name: '', description: '', cover_image: '' });
      await loadData();
      setActiveCollection(data as PostCollection);
    }
  };

  const handleDeleteCollection = async (id: string) => {
    const { data, error } = await supabase.from('post_collections').delete().eq('id', id).select('id');
    if (error || !data || data.length === 0) {
      toast({ title: 'Could not delete collection', description: error?.message ?? 'No collection was deleted.', variant: 'destructive' });
      return;
    }
    if (activeCollection?.id === id) setActiveCollection(null);
    loadData();
    toast({ title: 'Collection deleted' });
  };

  const handleDuplicate = async (col: PostCollection) => {
    if (!workspace) return;
    const { error } = await supabase.from('post_collections').insert({
      workspace_id: workspace.id,
      name: `${col.name} (Copy)`,
      description: col.description,
      post_ids: col.post_ids,
      cover_image: col.cover_image,
    });
    if (error) {
      toast({ title: 'Could not duplicate collection', description: error.message, variant: 'destructive' });
      return;
    }
    loadData();
    toast({ title: 'Collection duplicated', variant: 'success' });
  };

  const handleAddPost = async (postId: string) => {
    if (!activeCollection) return;
    if (activeCollection.post_ids.includes(postId)) {
      toast({ title: 'Post already in collection', variant: 'destructive' });
      return;
    }
    const newIds = [...activeCollection.post_ids, postId];
    const { data, error } = await supabase.from('post_collections').update({ post_ids: newIds }).eq('id', activeCollection.id).select('id');
    if (error || !data || data.length === 0) {
      toast({ title: 'Could not add post', description: error?.message ?? 'The collection was not updated.', variant: 'destructive' });
      return;
    }
    setActiveCollection({ ...activeCollection, post_ids: newIds });
    loadData();
  };

  const handleRemovePost = async (postId: string) => {
    if (!activeCollection) return;
    const newIds = activeCollection.post_ids.filter((id) => id !== postId);
    const { data, error } = await supabase.from('post_collections').update({ post_ids: newIds }).eq('id', activeCollection.id).select('id');
    if (error || !data || data.length === 0) {
      toast({ title: 'Could not remove post', description: error?.message ?? 'The collection was not updated.', variant: 'destructive' });
      return;
    }
    setActiveCollection({ ...activeCollection, post_ids: newIds });
    loadData();
  };

  const collectionPosts = activeCollection
    ? allPosts.filter((p) => activeCollection.post_ids.includes(p.id))
    : [];

  const filteredPosts = allPosts.filter((p) =>
    !postSearch || (p.title ?? p.content ?? '').toLowerCase().includes(postSearch.toLowerCase())
  );

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Collections"
        description="Organise posts into named collections"
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" />New Collection
          </Button>
        }
      />

      {loading ? (
        <PostListLoading />
      ) : loadError ? (
        <ErrorState title="Could not load collections" message={loadError} onRetry={loadData} />
      ) : collections.length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          title="No collections yet"
          description="Group your posts into collections for campaigns, themes, or clients."
          actionLabel="Create First Collection"
          onAction={() => setCreateOpen(true)}
        />
      ) : (
        <div className="flex flex-col gap-6 lg:flex-row">
          {/* Collection list */}
          <MotionList className="grid grid-cols-1 gap-2 min-[480px]:grid-cols-2 lg:w-60 lg:shrink-0 lg:grid-cols-1">
            {collections.map((col) => (
              <button key={col.id} onClick={() => setActiveCollection(col)} aria-pressed={activeCollection?.id === col.id}
                className={`w-full overflow-hidden rounded-xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${activeCollection?.id === col.id ? 'border-primary/40 bg-accent' : 'border-border/70 bg-card hover:bg-secondary'}`}>
                {col.cover_image ? (
                  <div className="h-20 overflow-hidden">
                    <img src={col.cover_image} alt="" className="h-full w-full object-cover" onError={(e) => { (e.currentTarget as any).style.display = 'none'; }} />
                  </div>
                ) : (
                  <div className="flex h-12 items-center justify-center bg-secondary">
                    <FolderOpen className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  </div>
                )}
                <div className="p-3">
                  <p className="truncate text-sm font-semibold text-foreground">{col.name}</p>
                  <p className="text-xs text-muted-foreground">{col.post_ids.length} post{col.post_ids.length !== 1 ? 's' : ''}</p>
                </div>
              </button>
            ))}
          </MotionList>

          {/* Collection detail */}
          {activeCollection && (
            <div className="min-w-0 flex-1 space-y-4">
              <div className="flex flex-col gap-4 rounded-xl border border-border/70 bg-card p-4 shadow-card sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold text-foreground">{activeCollection.name}</h2>
                  {activeCollection.description && <p className="text-sm text-muted-foreground">{activeCollection.description}</p>}
                  <p className="mt-0.5 text-xs text-muted-foreground">{activeCollection.post_ids.length} posts</p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button size="sm" className="h-10" onClick={() => setAddPostOpen(true)}>
                    <Plus className="mr-1.5 h-4 w-4" />Add Post
                  </Button>
                  <RowIconButton label="Duplicate collection" onClick={() => handleDuplicate(activeCollection)}>
                    <Copy className="h-4 w-4" />
                  </RowIconButton>
                  <RowIconButton label="Delete collection" danger onClick={() => handleDeleteCollection(activeCollection.id)}>
                    <Trash2 className="h-4 w-4" />
                  </RowIconButton>
                </div>
              </div>

              {collectionPosts.length === 0 ? (
                <EmptyState
                  icon={FolderOpen}
                  title="No posts in this collection"
                  actionLabel="Add Posts"
                  onAction={() => setAddPostOpen(true)}
                  className="rounded-xl bg-secondary/60"
                />
              ) : (
                <MotionList className="space-y-2">
                  {collectionPosts.map((post) => {
                    const pc = PLATFORM_PUBLISH_CONFIG[post.platform];
                    return (
                      <PostRow
                        key={post.id}
                        platform={post.platform}
                        title={post.title || post.content?.slice(0, 60)}
                        meta={pc?.label}
                        status={post.status}
                        actions={
                          <RowIconButton label="Remove from collection" danger onClick={() => handleRemovePost(post.id)}>
                            <X className="h-4 w-4" />
                          </RowIconButton>
                        }
                      />
                    );
                  })}
                </MotionList>
              )}
            </div>
          )}
        </div>
      )}

      {/* Create dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>New Collection</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-semibold text-foreground mb-1.5 block">Name *</label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Campaign Q3 2026" className="h-10" />
            </div>
            <div>
              <label className="text-sm font-semibold text-foreground mb-1.5 block">Description</label>
              <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Optional description" className="h-10" />
            </div>
            <div>
              <label className="text-sm font-semibold text-foreground mb-1.5 block">Cover Image URL</label>
              <Input value={form.cover_image} onChange={(e) => setForm({ ...form, cover_image: e.target.value })} placeholder="https://…" className="h-10" />
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="h-10 flex-1" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="h-10 flex-1" onClick={handleCreate} pending={saving} disabled={!form.name.trim()}>
                Create
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Add post dialog */}
      <Dialog open={addPostOpen} onOpenChange={setAddPostOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>Add Post to Collection</DialogTitle></DialogHeader>
          <Input value={postSearch} onChange={(e) => setPostSearch(e.target.value)}
            placeholder="Search posts…" aria-label="Search posts" className="mb-3 h-10" />
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {filteredPosts.slice(0, 20).map((post) => {
              const inCollection = activeCollection?.post_ids.includes(post.id);
              return (
                <div key={post.id} className="flex items-center gap-3 rounded-xl border border-border/70 p-3 hover:bg-secondary">
                  <PlatformTile platform={post.platform} className="h-9 w-9" />
                  <p className="min-w-0 flex-1 truncate text-sm text-foreground">{post.title || post.content?.slice(0, 60)}</p>
                  <Button size="sm" variant={inCollection ? 'outline' : 'default'}
                    className="h-10 shrink-0"
                    disabled={inCollection} onClick={() => handleAddPost(post.id)}>
                    {inCollection ? 'Added' : 'Add'}
                  </Button>
                </div>
              );
            })}
          </div>
          <Button variant="outline" className="mt-2 h-10 w-full" onClick={() => setAddPostOpen(false)}>Done</Button>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
