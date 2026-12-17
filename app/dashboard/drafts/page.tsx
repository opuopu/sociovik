'use client';

import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { PLATFORM_PUBLISH_CONFIG } from '@/lib/publish';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { FileText, Trash2, Edit3, Check, X, Copy, Loader2, Send, Clock, RefreshCw, Search, CheckCircle } from 'lucide-react';
import Link from 'next/link';

interface Draft {
  id: string;
  title: string;
  content: string;
  platform: string;
  content_type: string;
  status: string;
  generation_id?: string | null;
  created_at: string;
  updated_at: string;
  workspace_id?: string;
  user_id?: string;
}

export default function DraftsPage() {
  const { user } = useAuth();
  const { workspace, loading: workspaceLoading } = useWorkspace();
  const { toast } = useToast();

  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [search, setSearch] = useState('');
  const [filterPlatform, setFilterPlatform] = useState('all');
  const [saving, setSaving] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const autoSaveRef = useRef<NodeJS.Timeout | null>(null);

  const fetchDrafts = async () => {
    if (!user || workspaceLoading) return;
    if (!workspace) { setDrafts([]); setLoading(false); return; }
    // Drafts saved before workspaces existed have no workspace_id, so their owner still sees them
    const { data, error } = await supabase.from('ai_drafts').select('*')
      .or(`workspace_id.eq.${workspace.id},and(workspace_id.is.null,user_id.eq.${user.id})`)
      .order('updated_at', { ascending: false });
    setLoadError(error?.message ?? '');
    setDrafts(data ?? []);
    setLoading(false);
  };

  useEffect(() => { fetchDrafts(); }, [user, workspace, workspaceLoading]);

  const showError = (title: string, message: string) => toast({ title, description: message, variant: 'destructive' });

  // Auto-save when editing
  useEffect(() => {
    const original = drafts.find((d) => d.id === editingId);
    if (!editingId || !original || (saveState === 'idle' && editContent === original.content && editTitle === (original.title ?? ''))) return;
    if (autoSaveRef.current) clearTimeout(autoSaveRef.current);
    autoSaveRef.current = setTimeout(async () => {
      setSaveState('saving');
      const { error } = await supabase.from('ai_drafts').update({ content: editContent, title: editTitle, updated_at: new Date().toISOString() }).eq('id', editingId);
      setSaveState(error ? 'error' : 'saved');
    }, 1500);
    return () => { if (autoSaveRef.current) clearTimeout(autoSaveRef.current); };
  }, [editContent, editTitle, editingId]);

  const startEdit = (draft: Draft) => {
    setEditingId(draft.id);
    setEditContent(draft.content);
    setEditTitle(draft.title ?? '');
    setSaveState('idle');
  };

  // Auto-save may already have stored the edit, so the original text is written back
  const discardEdit = async (draft: Draft) => {
    if (autoSaveRef.current) clearTimeout(autoSaveRef.current);
    if (saveState !== 'idle') {
      const { error } = await supabase.from('ai_drafts').update({ content: draft.content, title: draft.title, updated_at: draft.updated_at }).eq('id', draft.id);
      if (error) { showError('Could not discard your changes', error.message); return; }
    }
    setEditingId(null);
  };

  const saveEdit = async (id: string) => {
    if (autoSaveRef.current) clearTimeout(autoSaveRef.current);
    setSaving(true);
    const { error } = await supabase.from('ai_drafts').update({
      content: editContent,
      title: editTitle,
      status: 'ready',
      updated_at: new Date().toISOString(),
    }).eq('id', id);
    setSaving(false);
    if (error) { toast({ title: 'Error saving', description: error.message, variant: 'destructive' }); return; }
    setDrafts((prev) => prev.map((d) => d.id === id ? { ...d, content: editContent, title: editTitle, status: 'ready' } : d));
    setEditingId(null);
    toast({ title: 'Draft saved' });
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Delete this draft?')) return;
    const { error } = await supabase.from('ai_drafts').delete().eq('id', id);
    if (error) { showError('Could not delete the draft', error.message); return; }
    setDrafts((prev) => prev.filter((d) => d.id !== id));
    toast({ title: 'Draft deleted' });
  };

  const handleDuplicate = async (draft: Draft) => {
    const { error } = await supabase.from('ai_drafts').insert({
      user_id: user!.id,
      workspace_id: workspace?.id,
      title: `${draft.title} (Copy)`,
      content: draft.content,
      platform: draft.platform,
      content_type: draft.content_type,
      status: 'draft',
    });
    if (error) { showError('Could not duplicate the draft', error.message); return; }
    fetchDrafts();
    toast({ title: 'Draft duplicated' });
  };

  const handleCopy = async (content: string, id: string) => {
    await navigator.clipboard.writeText(content);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
    toast({ title: 'Copied to clipboard' });
  };

  const handleMoveToPublish = async (draft: Draft) => {
    if (!user || busyId) return;
    if (!PLATFORM_PUBLISH_CONFIG[draft.platform]) {
      showError('This draft has no publishing platform', 'Copy the text and choose an account in the composer.');
      return;
    }
    setBusyId(draft.id);
    const { data: existing, error: checkError } = await supabase.from('publishing_posts').select('id').eq('draft_id', draft.id).limit(1);
    if (checkError || existing?.length) {
      setBusyId(null);
      if (checkError) showError('Could not send the draft', checkError.message);
      else toast({ title: 'This draft is already in Publish' });
      return;
    }
    const { error } = await supabase.from('publishing_posts').insert({
      user_id: user.id,
      workspace_id: workspace?.id,
      draft_id: draft.id,
      generation_id: draft.generation_id ?? null,
      title: draft.title,
      content: draft.content,
      platform: draft.platform,
      status: 'draft',
    });
    setBusyId(null);
    if (error) { showError('Could not send the draft', error.message); return; }
    toast({ title: 'Added to Publish as a draft post', description: 'It is not scheduled yet. Choose an account and time in Publish.' });
  };

  const handleRequestApproval = async (draft: Draft) => {
    if (!workspace || !user || busyId) return;
    setBusyId(draft.id);
    const { error } = await supabase.from('approval_workflows').insert({
      workspace_id: workspace.id,
      title: draft.title || 'Untitled draft',
      content: draft.content,
      platform: draft.platform,
      status: 'pending_review',
      created_by: user.id,
    });
    setBusyId(null);
    if (error) { showError('Could not request approval', error.message); return; }
    toast({ title: 'Approval requested', description: 'Follow it on the Approvals page.' });
  };

  const handleBulkDelete = async () => {
    if (!window.confirm(`Delete ${selected.size} draft(s)?`)) return;
    const { error } = await supabase.from('ai_drafts').delete().in('id', Array.from(selected));
    if (error) { showError('Could not delete the drafts', error.message); return; }
    setDrafts((prev) => prev.filter((d) => !selected.has(d.id)));
    setSelected(new Set());
    toast({ title: `${selected.size} drafts deleted` });
  };

  const toggleSelect = (id: string) => {
    setSelected((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  };

  const filtered = drafts.filter((d) => {
    const matchSearch = !search || d.title?.toLowerCase().includes(search.toLowerCase()) || d.content?.toLowerCase().includes(search.toLowerCase());
    const matchPlatform = filterPlatform === 'all' || d.platform === filterPlatform;
    return matchSearch && matchPlatform;
  });

  return (
    <div className="p-6 lg:p-8 max-w-5xl animate-fade-in space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
            <FileText className="w-5 h-5 text-blue-600" /> Drafts
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">{drafts.length} draft{drafts.length !== 1 ? 's' : ''} · Auto-saves while editing</p>
        </div>
        <div className="flex gap-2">
          {selected.size > 0 && (
            <Button variant="outline" size="sm" className="h-9 border-red-200 text-red-600 text-xs" onClick={handleBulkDelete}>
              <Trash2 className="w-3.5 h-3.5 mr-1" />Delete {selected.size}
            </Button>
          )}
          <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white" asChild>
            <Link href="/dashboard/publish/compose"><Edit3 className="w-4 h-4 mr-1.5" />New Draft</Link>
          </Button>
        </div>
      </div>

      <div className="flex gap-3">
        <div className="relative flex-1 max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-300" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search drafts…" className="pl-9 h-9 border-gray-200 text-sm" />
        </div>
        <Select value={filterPlatform} onValueChange={setFilterPlatform}>
          <SelectTrigger className="h-9 w-40 border-gray-200 text-sm"><SelectValue placeholder="All platforms" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All platforms</SelectItem>
            {Object.entries(PLATFORM_PUBLISH_CONFIG).map(([p, m]) => <SelectItem key={p} value={p}>{m.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
      ) : loadError ? (
        <div role="alert" className="text-center py-12 bg-red-50 rounded-2xl border border-red-100 px-6">
          <p className="text-sm font-medium text-red-700">Could not load your drafts</p>
          <p className="text-xs text-red-600 mt-1">{loadError}</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <FileText className="w-12 h-12 text-gray-200 mb-3" />
          <p className="text-sm font-semibold text-gray-700 mb-1">No drafts yet</p>
          <p className="text-xs text-gray-400 mb-4">Start composing to auto-save your work as drafts.</p>
          <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" asChild>
            <Link href="/dashboard/publish/compose"><Edit3 className="w-4 h-4 mr-1.5" />Start Composing</Link>
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((draft) => {
            const pc = PLATFORM_PUBLISH_CONFIG[draft.platform];
            const isEditing = editingId === draft.id;

            return (
              <div key={draft.id} className={`bg-white border rounded-xl transition-all ${isEditing ? 'border-blue-200 shadow-sm' : 'border-gray-100 hover:shadow-sm'}`}>
                {isEditing ? (
                  /* Edit mode */
                  <div className="p-4 space-y-3">
                    <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)}
                      placeholder="Draft title…" className="h-9 border-gray-200 text-sm font-medium" />
                    <textarea value={editContent} onChange={(e) => setEditContent(e.target.value)}
                      className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-[120px]" />
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-gray-400 flex items-center gap-1">
                        {saveState === 'saving' ? <><RefreshCw className="w-3 h-3 animate-spin opacity-60" />Saving…</>
                          : saveState === 'saved' ? <><Check className="w-3 h-3" />Saved</>
                          : saveState === 'error' ? <span className="text-red-600">Auto-save failed. Use Save to try again.</span>
                          : 'Changes save automatically'}
                      </span>
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" className="h-8 border-gray-200 text-xs" onClick={() => discardEdit(draft)} disabled={saveState === 'saving'}>
                          <X className="w-3.5 h-3.5 mr-1" />Discard
                        </Button>
                        <Button size="sm" className="h-8 bg-blue-600 hover:bg-blue-700 text-white text-xs" onClick={() => saveEdit(draft.id)} disabled={saving}>
                          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <><Check className="w-3.5 h-3.5 mr-1" />Save</>}
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : (
                  /* View mode */
                  <div className="flex items-start gap-3 p-4 group">
                    <input type="checkbox" checked={selected.has(draft.id)} onChange={() => toggleSelect(draft.id)}
                      className="w-4 h-4 mt-0.5 rounded border-gray-300 text-blue-600 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0" />
                    <div className="w-8 h-8 rounded-lg flex items-center justify-center font-bold text-white text-xs flex-shrink-0"
                      style={{ backgroundColor: pc?.color ?? '#6b7280' }}>
                      {(draft.platform ?? 'g')[0].toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <p className="text-sm font-semibold text-gray-900 truncate">{draft.title || 'Untitled draft'}</p>
                      </div>
                      <p className="text-xs text-gray-500 line-clamp-2">{draft.content}</p>
                      <div className="flex items-center gap-3 mt-2">
                        {pc && <span className="text-[10px] text-gray-400">{pc.label}</span>}
                        <span className="text-[10px] text-gray-400 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {new Date(draft.updated_at ?? draft.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <Badge className="text-[10px] bg-gray-100 text-gray-500 border-0 capitalize">{draft.content_type}</Badge>
                      </div>
                    </div>
                    <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0">
                      <button onClick={() => startEdit(draft)} title="Edit"
                        className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-md"><Edit3 className="w-3.5 h-3.5" /></button>
                      <button onClick={() => handleCopy(draft.content, draft.id)} title="Copy"
                        className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-md">
                        {copiedId === draft.id ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                      <Link href={`/dashboard/publish/compose?draft=${encodeURIComponent(draft.id)}`} title="Use in post"
                        className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-md"><Edit3 className="w-3.5 h-3.5" /></Link>
                      <button onClick={() => handleMoveToPublish(draft)} disabled={busyId === draft.id} title="Send to Publish"
                        className="p-1.5 text-gray-400 hover:text-green-600 hover:bg-green-50 rounded-md"><Send className="w-3.5 h-3.5" /></button>
                      <button onClick={() => handleRequestApproval(draft)} disabled={busyId === draft.id} title="Request Approval"
                        className="p-1.5 text-gray-400 hover:text-purple-600 hover:bg-purple-50 rounded-md"><CheckCircle className="w-3.5 h-3.5" /></button>
                      <button onClick={() => handleDuplicate(draft)} title="Duplicate"
                        className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-md"><Copy className="w-3.5 h-3.5" /></button>
                      <button onClick={() => handleDelete(draft.id)} title="Delete"
                        className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-md"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
