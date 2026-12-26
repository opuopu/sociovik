'use client';

import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { PLATFORM_PUBLISH_CONFIG } from '@/lib/publish';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { FileText, Trash2, Edit3, Check, X, Copy, Send, Clock, RefreshCw, Search, CheckCircle, ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { MotionList } from '@/components/ux/motion-list';
import { Spinner } from '@/components/ux/spinner';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { ContentCard, ContentAction, actionClass } from '@/components/content/content-card';
import { PostDrafts } from '@/components/publish/post-drafts';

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
    toast({ title: 'Draft saved', variant: 'success' });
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
    toast({ title: 'Approval requested', variant: 'success', description: 'Follow it on the Approvals page.' });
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
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Drafts"
        description={<>{drafts.length} AI draft{drafts.length !== 1 ? 's' : ''} · Auto-saves while editing</>}
        actions={
          <>
            {selected.size > 0 && (
              <Button variant="outline" onClick={handleBulkDelete} className="border-destructive/40 text-destructive hover:bg-destructive-soft hover:text-destructive">
                <Trash2 className="mr-1.5 h-4 w-4" />Delete {selected.size}
              </Button>
            )}
            <Button asChild>
              <Link href="/dashboard/publish/compose"><Edit3 className="mr-1.5 h-4 w-4" />New draft</Link>
            </Button>
          </>
        }
      />

      <PostDrafts />

      <h2 className="mb-4 text-lg font-semibold text-foreground">AI drafts</h2>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search drafts…" aria-label="Search drafts" className="h-10 pl-9 text-sm" />
        </div>
        <Select value={filterPlatform} onValueChange={setFilterPlatform}>
          <SelectTrigger className="h-10 w-full text-sm sm:w-48"><SelectValue placeholder="All platforms" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All platforms</SelectItem>
            {Object.entries(PLATFORM_PUBLISH_CONFIG).map(([p, m]) => <SelectItem key={p} value={p}>{m.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Spinner label="Loading drafts" className="h-6 w-6" /></div>
      ) : loadError ? (
        <ErrorState title="Could not load your drafts" message={loadError} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={drafts.length === 0 ? 'No drafts yet' : 'No drafts match your search'}
          description={drafts.length === 0 ? 'Start composing to auto-save your work as drafts.' : 'Try a different search or platform.'}
          actionLabel={drafts.length === 0 ? 'Start Composing' : undefined}
          actionHref={drafts.length === 0 ? '/dashboard/publish/compose' : undefined}
        />
      ) : (
        <MotionList className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filtered.map((draft) => {
            const pc = PLATFORM_PUBLISH_CONFIG[draft.platform];
            const isEditing = editingId === draft.id;

            if (isEditing) {
              return (
                <ContentCard key={draft.id} highlighted className="lg:col-span-2">
                  <div className="space-y-3">
                    <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)}
                      placeholder="Draft title…" aria-label="Draft title" className="h-10 text-sm font-medium" />
                    <textarea value={editContent} onChange={(e) => setEditContent(e.target.value)} aria-label="Draft content"
                      className="min-h-[140px] w-full resize-none rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <span role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        {saveState === 'saving' ? <><RefreshCw className="h-3 w-3 animate-spin" />Saving…</>
                          : saveState === 'saved' ? <><Check className="h-3 w-3 text-success" />Saved</>
                          : saveState === 'error' ? <span className="text-destructive">Auto-save failed. Use Save to try again.</span>
                          : 'Changes save automatically'}
                      </span>
                      <div className="flex gap-2">
                        <Button variant="outline" onClick={() => discardEdit(draft)} disabled={saveState === 'saving'}>
                          <X className="mr-1.5 h-4 w-4" />Discard
                        </Button>
                        <Button onClick={() => saveEdit(draft.id)} pending={saving}>
                          <Check className="mr-1.5 h-4 w-4" />Save
                        </Button>
                      </div>
                    </div>
                  </div>
                </ContentCard>
              );
            }

            return (
              <ContentCard
                key={draft.id}
                leading={
                  <input type="checkbox" checked={selected.has(draft.id)} onChange={() => toggleSelect(draft.id)}
                    aria-label={`Select ${draft.title || 'Untitled draft'}`}
                    className="h-5 w-5 flex-shrink-0 rounded border-input accent-primary" />
                }
                badges={
                  <>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
                      <span className="flex h-4 w-4 items-center justify-center rounded text-xs font-bold leading-none text-white"
                        style={{ backgroundColor: pc?.color ?? '#6b7280' }} aria-hidden="true">
                        {(draft.platform ?? 'g')[0].toUpperCase()}
                      </span>
                      {pc?.label ?? draft.platform}
                    </span>
                    <Badge variant="neutral" className="capitalize">{draft.content_type}</Badge>
                  </>
                }
                title={draft.title || 'Untitled draft'}
                meta={
                  <span className="flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    {new Date(draft.updated_at ?? draft.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </span>
                }
                actions={
                  <>
                    <ContentAction label="Edit" icon={<Edit3 className="h-4 w-4" />} onClick={() => startEdit(draft)} />
                    <ContentAction label={copiedId === draft.id ? 'Copied' : 'Copy'}
                      icon={copiedId === draft.id ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
                      onClick={() => handleCopy(draft.content, draft.id)} />
                    <Link href={`/dashboard/publish/compose?draft=${encodeURIComponent(draft.id)}`} title="Use in post" aria-label="Use in post"
                      className={actionClass()}><ArrowUpRight className="h-4 w-4" /></Link>
                    <ContentAction label="Send to Publish" tone="success" icon={<Send className="h-4 w-4" />}
                      onClick={() => handleMoveToPublish(draft)} disabled={busyId === draft.id} />
                    <ContentAction label="Request approval" icon={<CheckCircle className="h-4 w-4" />}
                      onClick={() => handleRequestApproval(draft)} disabled={busyId === draft.id} />
                    <ContentAction label="Duplicate" icon={<Copy className="h-4 w-4" />} onClick={() => handleDuplicate(draft)} />
                    <ContentAction label="Delete" tone="destructive" icon={<Trash2 className="h-4 w-4" />} onClick={() => handleDelete(draft.id)} className="ml-auto" />
                  </>
                }
              >
                <p className="line-clamp-3 break-words text-sm leading-relaxed text-muted-foreground">{draft.content}</p>
              </ContentCard>
            );
          })}
        </MotionList>
      )}
    </PageContainer>
  );
}
