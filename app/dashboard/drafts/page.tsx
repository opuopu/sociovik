'use client';

import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { PLATFORM_PUBLISH_CONFIG, STATUS_CONFIG } from '@/lib/publish';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  FileText, Trash2, Edit3, Check, X, Copy, Loader2, Send,
  Clock, RefreshCw, Search, AlignLeft, Calendar, RotateCcw,
  ChevronDown, History, CheckCircle, AlertCircle,
} from 'lucide-react';
import Link from 'next/link';

interface Draft {
  id: string;
  title: string;
  content: string;
  platform: string;
  content_type: string;
  status: string;
  approval_status?: string;
  created_at: string;
  updated_at: string;
  workspace_id?: string;
  user_id?: string;
}

const APPROVAL_CONFIG: Record<string, { label: string; color: string; bg: string; border: string; icon: any }> = {
  pending:   { label: 'Pending Review',  color: 'text-amber-700',  bg: 'bg-amber-50',  border: 'border-amber-100', icon: Clock },
  approved:  { label: 'Approved',        color: 'text-green-700',  bg: 'bg-green-50',  border: 'border-green-100', icon: CheckCircle },
  rejected:  { label: 'Rejected',        color: 'text-red-700',    bg: 'bg-red-50',    border: 'border-red-100',   icon: AlertCircle },
  none:      { label: 'No Review',       color: 'text-gray-500',   bg: 'bg-gray-50',   border: 'border-gray-100',  icon: FileText },
};

export default function DraftsPage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const { toast } = useToast();

  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(true);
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
    if (!user || !workspace) return;
    let query = supabase.from('ai_drafts').select('*').order('updated_at', { ascending: false });
    const { data: wsData } = await supabase.from('ai_drafts').select('id').eq('workspace_id', workspace.id).limit(1);
    if ((wsData ?? []).length > 0) {
      query = query.eq('workspace_id', workspace.id);
    } else {
      query = query.eq('user_id', user.id);
    }
    const { data } = await query;
    setDrafts(data ?? []);
    setLoading(false);
  };

  useEffect(() => { fetchDrafts(); }, [user, workspace]);

  // Auto-save when editing
  useEffect(() => {
    if (!editingId) return;
    if (autoSaveRef.current) clearTimeout(autoSaveRef.current);
    autoSaveRef.current = setTimeout(async () => {
      await supabase.from('ai_drafts').update({ content: editContent, title: editTitle, updated_at: new Date().toISOString() }).eq('id', editingId);
    }, 1500);
    return () => { if (autoSaveRef.current) clearTimeout(autoSaveRef.current); };
  }, [editContent, editTitle, editingId]);

  const startEdit = (draft: Draft) => {
    setEditingId(draft.id);
    setEditContent(draft.content);
    setEditTitle(draft.title);
  };

  const saveEdit = async (id: string) => {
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
    await supabase.from('ai_drafts').delete().eq('id', id);
    setDrafts((prev) => prev.filter((d) => d.id !== id));
    toast({ title: 'Draft deleted' });
  };

  const handleDuplicate = async (draft: Draft) => {
    await supabase.from('ai_drafts').insert({
      user_id: user!.id,
      workspace_id: workspace?.id,
      title: `${draft.title} (Copy)`,
      content: draft.content,
      platform: draft.platform,
      content_type: draft.content_type,
      status: 'draft',
    });
    fetchDrafts();
    toast({ title: 'Draft duplicated' });
  };

  const handleCopy = async (content: string, id: string) => {
    await navigator.clipboard.writeText(content);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
    toast({ title: 'Copied to clipboard' });
  };

  const handleMoveToSchedule = async (draft: Draft) => {
    await supabase.from('publishing_posts').insert({
      user_id: user!.id,
      workspace_id: workspace?.id,
      title: draft.title,
      content: draft.content,
      platform: draft.platform,
      status: 'draft',
    });
    await supabase.from('ai_drafts').update({ status: 'scheduled' }).eq('id', draft.id);
    fetchDrafts();
    toast({ title: 'Moved to publish queue' });
  };

  const handleRequestApproval = async (draft: Draft) => {
    if (!workspace) return;
    await supabase.from('post_approvals').insert({
      post_id: draft.id,
      workspace_id: workspace.id,
      status: 'pending',
    });
    await supabase.from('ai_drafts').update({ approval_status: 'pending' }).eq('id', draft.id);
    fetchDrafts();
    toast({ title: 'Approval requested' });
  };

  const handleBulkDelete = async () => {
    await supabase.from('ai_drafts').delete().in('id', Array.from(selected));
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
            const approvalKey = draft.approval_status ?? 'none';
            const approvalCfg = APPROVAL_CONFIG[approvalKey] ?? APPROVAL_CONFIG.none;
            const ApprovalIcon = approvalCfg.icon;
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
                        <RefreshCw className="w-3 h-3 animate-spin opacity-60" />Auto-saving…
                      </span>
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" className="h-8 border-gray-200 text-xs" onClick={() => setEditingId(null)}>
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
                        <Badge className={`text-[10px] border ${approvalCfg.bg} ${approvalCfg.color} ${approvalCfg.border} flex items-center gap-1 flex-shrink-0`}>
                          <ApprovalIcon className="w-3 h-3" />{approvalCfg.label}
                        </Badge>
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
                      <button onClick={() => handleMoveToSchedule(draft)} title="Send to Publish"
                        className="p-1.5 text-gray-400 hover:text-green-600 hover:bg-green-50 rounded-md"><Send className="w-3.5 h-3.5" /></button>
                      <button onClick={() => handleRequestApproval(draft)} title="Request Approval"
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
