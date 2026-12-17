'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { PLATFORM_PUBLISH_CONFIG, STATUS_CONFIG, type PostCollection, type PublishingPost, type PostStatus } from '@/lib/publish';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { FolderOpen, Plus, Trash2, Edit3, Copy, Search, RefreshCw, Image as ImageIcon, X } from 'lucide-react';

export default function CollectionsPage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const { toast } = useToast();

  const [collections, setCollections] = useState<PostCollection[]>([]);
  const [allPosts, setAllPosts] = useState<PublishingPost[]>([]);
  const [loading, setLoading] = useState(true);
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
      toast({ title: 'Could not load collections', description: (colRes.error ?? postRes.error)!.message, variant: 'destructive' });
    } else {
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
    toast({ title: 'Collection duplicated' });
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
    <div className="p-6 lg:p-8 max-w-7xl animate-fade-in">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Collections</h1>
          <p className="text-xs text-gray-500 mt-0.5">Organise posts into named collections</p>
        </div>
        <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white" onClick={() => setCreateOpen(true)}>
          <Plus className="w-4 h-4 mr-1.5" />New Collection
        </Button>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
      ) : collections.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <div className="w-16 h-16 bg-orange-50 rounded-2xl flex items-center justify-center mb-4">
            <FolderOpen className="w-8 h-8 text-orange-300" />
          </div>
          <h3 className="text-sm font-semibold text-gray-900 mb-2">No collections yet</h3>
          <p className="text-xs text-gray-400 mb-4 max-w-xs">Group your posts into collections for campaigns, themes, or clients.</p>
          <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4 mr-1.5" />Create First Collection
          </Button>
        </div>
      ) : (
        <div className="flex gap-5">
          {/* Collection list */}
          <div className="w-56 flex-shrink-0 space-y-2">
            {collections.map((col) => (
              <button key={col.id} onClick={() => setActiveCollection(col)}
                className={`w-full text-left rounded-xl border transition-all overflow-hidden ${activeCollection?.id === col.id ? 'border-blue-200 bg-blue-50' : 'border-gray-100 bg-white hover:border-gray-200'}`}>
                {col.cover_image ? (
                  <div className="h-20 overflow-hidden">
                    <img src={col.cover_image} alt="" className="w-full h-full object-cover" onError={(e) => { (e.currentTarget as any).style.display = 'none'; }} />
                  </div>
                ) : (
                  <div className="h-12 bg-gradient-to-br from-orange-100 to-amber-50 flex items-center justify-center">
                    <FolderOpen className="w-5 h-5 text-orange-300" />
                  </div>
                )}
                <div className="p-3">
                  <p className="text-sm font-semibold text-gray-900 truncate">{col.name}</p>
                  <p className="text-xs text-gray-400">{col.post_ids.length} post{col.post_ids.length !== 1 ? 's' : ''}</p>
                </div>
              </button>
            ))}
          </div>

          {/* Collection detail */}
          {activeCollection && (
            <div className="flex-1 min-w-0 space-y-4">
              <div className="flex items-center justify-between bg-white border border-gray-100 rounded-xl p-4">
                <div>
                  <h2 className="text-base font-bold text-gray-900">{activeCollection.name}</h2>
                  {activeCollection.description && <p className="text-xs text-gray-400">{activeCollection.description}</p>}
                  <p className="text-xs text-gray-400 mt-0.5">{activeCollection.post_ids.length} posts</p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" className="h-8 bg-blue-600 hover:bg-blue-700 text-white text-xs" onClick={() => setAddPostOpen(true)}>
                    <Plus className="w-3.5 h-3.5 mr-1" />Add Post
                  </Button>
                  <Button variant="outline" size="sm" className="h-8 border-gray-200 text-xs" onClick={() => handleDuplicate(activeCollection)}>
                    <Copy className="w-3.5 h-3.5" />
                  </Button>
                  <Button variant="outline" size="sm" className="h-8 border-red-200 text-red-500 hover:bg-red-50 text-xs" onClick={() => handleDeleteCollection(activeCollection.id)}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>

              {collectionPosts.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 border-2 border-dashed border-gray-200 rounded-xl text-center">
                  <FolderOpen className="w-10 h-10 text-gray-200 mb-3" />
                  <p className="text-sm text-gray-400 mb-2">No posts in this collection</p>
                  <Button size="sm" className="bg-blue-600 hover:bg-blue-700 text-white h-8 text-xs" onClick={() => setAddPostOpen(true)}>
                    <Plus className="w-3.5 h-3.5 mr-1" />Add Posts
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  {collectionPosts.map((post) => {
                    const pc = PLATFORM_PUBLISH_CONFIG[post.platform];
                    const sc = STATUS_CONFIG[post.status as PostStatus] ?? STATUS_CONFIG.draft;
                    return (
                      <div key={post.id} className="flex items-center gap-3 p-4 bg-white border border-gray-100 rounded-xl hover:shadow-sm transition-all group">
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 font-bold text-white text-xs"
                          style={{ backgroundColor: pc?.color ?? '#6b7280' }}>
                          {post.platform[0].toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-gray-900 truncate">{post.title || post.content?.slice(0, 60)}</p>
                          <p className="text-xs text-gray-400">{pc?.label}</p>
                        </div>
                        <Badge className={`text-[10px] border ${sc.bg} ${sc.text} ${sc.border} flex-shrink-0`}>{sc.label}</Badge>
                        <button onClick={() => handleRemovePost(post.id)}
                          className="p-1.5 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-md transition-colors opacity-0 group-hover:opacity-100">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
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
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Name *</label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Campaign Q3 2026" className="h-10 border-gray-200" />
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Description</label>
              <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Optional description" className="h-10 border-gray-200" />
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Cover Image URL</label>
              <Input value={form.cover_image} onChange={(e) => setForm({ ...form, cover_image: e.target.value })} placeholder="https://…" className="h-10 border-gray-200" />
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleCreate} disabled={saving || !form.name.trim()}>
                {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Create'}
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
            placeholder="Search posts…" className="h-9 border-gray-200 mb-3" />
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {filteredPosts.slice(0, 20).map((post) => {
              const pc = PLATFORM_PUBLISH_CONFIG[post.platform];
              const inCollection = activeCollection?.post_ids.includes(post.id);
              return (
                <div key={post.id} className="flex items-center gap-3 p-3 border border-gray-100 rounded-xl hover:bg-gray-50">
                  <div className="w-7 h-7 rounded-lg flex items-center justify-center font-bold text-white text-xs flex-shrink-0"
                    style={{ backgroundColor: pc?.color ?? '#6b7280' }}>
                    {post.platform[0].toUpperCase()}
                  </div>
                  <p className="text-xs text-gray-800 flex-1 truncate">{post.title || post.content?.slice(0, 60)}</p>
                  <Button size="sm" variant={inCollection ? 'outline' : 'default'}
                    className={`h-7 text-xs flex-shrink-0 ${inCollection ? 'border-gray-200 text-gray-400' : 'bg-blue-600 hover:bg-blue-700 text-white'}`}
                    disabled={inCollection} onClick={() => handleAddPost(post.id)}>
                    {inCollection ? 'Added' : 'Add'}
                  </Button>
                </div>
              );
            })}
          </div>
          <Button variant="outline" className="w-full h-10 border-gray-200 mt-2" onClick={() => setAddPostOpen(false)}>Done</Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
