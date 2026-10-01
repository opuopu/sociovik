'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import {
  CheckSquare, Plus, Check, X, Clock, Copy, Link as LinkIcon,
  RefreshCw, MessageSquare, History, AlertCircle, Eye,
} from 'lucide-react';

const STATUS_CONFIG: Record<string, { label: string; color: string; bg: string; border: string; icon: any }> = {
  pending:           { label: 'Pending Review',     color: 'text-amber-700',  bg: 'bg-amber-50',  border: 'border-amber-200', icon: Clock },
  approved:          { label: 'Approved',            color: 'text-green-700',  bg: 'bg-green-50',  border: 'border-green-200', icon: Check },
  rejected:          { label: 'Rejected',            color: 'text-red-700',    bg: 'bg-red-50',    border: 'border-red-200',   icon: X },
  changes_requested: { label: 'Changes Requested',   color: 'text-purple-700', bg: 'bg-purple-50', border: 'border-purple-200', icon: MessageSquare },
};

const ENTITY_ICONS: Record<string, string> = { post: '📄', draft: '✏️', campaign: '📢', asset: '🖼️' };

export default function ApprovalsPage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const { toast } = useToast();
  const [approvals, setApprovals] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ entity_type: 'post', entity_id: '', entity_title: '', notes: '', due_date: '' });
  const [reviewNotes, setReviewNotes] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const load = async () => {
    if (!workspace) return;
    const { data } = await supabase.from('collab_approvals').select('*').eq('workspace_id', workspace.id).order('created_at', { ascending: false });
    setApprovals(data ?? []);
    setLoading(false);
  };

  useEffect(() => { load(); }, [workspace]);

  const handleCreate = async () => {
    if (!workspace || !form.entity_title.trim()) return;
    setSaving(true);
    await supabase.from('collab_approvals').insert({
      workspace_id: workspace.id,
      entity_type: form.entity_type,
      entity_id: form.entity_id || `manual_${Date.now()}`,
      entity_title: form.entity_title,
      notes: form.notes || null,
      due_date: form.due_date ? new Date(form.due_date).toISOString() : null,
      requested_by: user!.id,
      status: 'pending',
    });
    await supabase.from('collab_activity').insert({ workspace_id: workspace.id, user_id: user!.id, action: 'created', entity_type: 'approval', entity_title: form.entity_title });
    setSaving(false);
    setCreateOpen(false);
    setForm({ entity_type: 'post', entity_id: '', entity_title: '', notes: '', due_date: '' });
    load();
    toast({ title: 'Approval requested' });
  };

  const handleReview = async (id: string, status: string) => {
    await supabase.from('collab_approvals').update({
      status,
      reviewed_by: user!.id,
      reviewer_notes: reviewNotes || null,
      updated_at: new Date().toISOString(),
    }).eq('id', id);
    if (workspace) {
      await supabase.from('collab_activity').insert({ workspace_id: workspace.id, user_id: user!.id, action: status, entity_type: 'approval', entity_id: id, entity_title: detailOpen?.entity_title });
    }
    setDetailOpen(null);
    setReviewNotes('');
    load();
    toast({ title: `${status === 'approved' ? 'Approved' : status === 'rejected' ? 'Rejected' : 'Changes requested'}` });
  };

  const handleCopyLink = async (approval: any) => {
    const url = `${window.location.origin}/approve/${approval.share_token}`;
    await navigator.clipboard.writeText(url);
    setCopiedId(approval.id);
    setTimeout(() => setCopiedId(null), 2000);
    toast({ title: 'Approval link copied' });
  };

  const filtered = approvals.filter(a => filterStatus === 'all' || a.status === filterStatus);

  const statusCounts = {
    pending:           approvals.filter(a => a.status === 'pending').length,
    approved:          approvals.filter(a => a.status === 'approved').length,
    rejected:          approvals.filter(a => a.status === 'rejected').length,
    changes_requested: approvals.filter(a => a.status === 'changes_requested').length,
  };

  const timeAgo = (dt: string) => {
    const diff = Date.now() - new Date(dt).getTime();
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
    return new Date(dt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  };

  return (
    <div className="p-6 lg:p-8 max-w-5xl space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Approvals</h1>
          <p className="text-xs text-gray-500 mt-0.5">Content approval workflow and history</p>
        </div>
        <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white" onClick={() => setCreateOpen(true)}>
          <Plus className="w-4 h-4 mr-1.5" />Request Approval
        </Button>
      </div>

      {/* Status summary */}
      <div className="grid grid-cols-4 gap-3">
        {(Object.entries(STATUS_CONFIG) as [string, any][]).map(([status, cfg]) => (
          <button key={status} onClick={() => setFilterStatus(filterStatus === status ? 'all' : status)}
            className={`p-3 rounded-xl border text-left transition-all ${filterStatus === status ? `${cfg.bg} ${cfg.border}` : 'bg-white border-gray-100 hover:border-gray-200'}`}>
            <p className={`text-xl font-bold ${cfg.color}`}>{statusCounts[status as keyof typeof statusCounts] ?? 0}</p>
            <p className="text-xs text-gray-500">{cfg.label}</p>
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <CheckSquare className="w-12 h-12 text-gray-200 mb-3" />
          <p className="text-sm text-gray-400 mb-3">{approvals.length === 0 ? 'No approval requests yet' : 'No results for this filter'}</p>
          {approvals.length === 0 && <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" onClick={() => setCreateOpen(true)}><Plus className="w-4 h-4 mr-1.5" />Request Approval</Button>}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map(a => {
            const sc = STATUS_CONFIG[a.status] ?? STATUS_CONFIG.pending;
            const StatusIcon = sc.icon;
            const isOverdue = a.due_date && new Date(a.due_date) < new Date() && a.status === 'pending';
            return (
              <div key={a.id} className="bg-white border border-gray-100 rounded-xl p-4 hover:shadow-sm transition-all">
                <div className="flex items-start gap-3">
                  <div className="text-2xl flex-shrink-0 mt-0.5">{ENTITY_ICONS[a.entity_type] ?? '📄'}</div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <p className="text-sm font-semibold text-gray-900 truncate">{a.entity_title ?? a.entity_id}</p>
                      {isOverdue && <AlertCircle className="w-3.5 h-3.5 text-red-500 flex-shrink-0" />}
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge className={`text-[10px] border ${sc.bg} ${sc.color} ${sc.border} flex items-center gap-1`}>
                        <StatusIcon className="w-3 h-3" />{sc.label}
                      </Badge>
                      <span className="text-xs text-gray-400 capitalize">{a.entity_type}</span>
                      <span className="text-xs text-gray-400">v{a.version}</span>
                      {a.due_date && <span className={`text-xs flex items-center gap-1 ${isOverdue ? 'text-red-500' : 'text-gray-400'}`}><Clock className="w-3 h-3" />Due {new Date(a.due_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>}
                    </div>
                    {a.notes && <p className="text-xs text-gray-500 mt-1.5 italic">"{a.notes}"</p>}
                    {a.reviewer_notes && a.status !== 'pending' && <p className="text-xs text-gray-600 mt-1 bg-gray-50 rounded-lg px-2 py-1">Reviewer: "{a.reviewer_notes}"</p>}
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className="text-xs text-gray-400">{timeAgo(a.created_at)}</span>
                    {a.status === 'pending' && (
                      <Button size="sm" className="h-8 bg-blue-600 hover:bg-blue-700 text-white text-xs" onClick={() => { setDetailOpen(a); setReviewNotes(''); }}>
                        <Eye className="w-3.5 h-3.5 mr-1" />Review
                      </Button>
                    )}
                    <button onClick={() => handleCopyLink(a)} className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-md" title="Copy approval link">
                      {copiedId === a.id ? <Check className="w-3.5 h-3.5 text-green-500" /> : <LinkIcon className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Request Approval</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Content Type</label>
                <Select value={form.entity_type} onValueChange={v => setForm({ ...form, entity_type: v })}>
                  <SelectTrigger className="h-10 border-gray-200 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {['post','draft','campaign','asset'].map(t => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Due Date</label>
                <input type="date" value={form.due_date} onChange={e => setForm({ ...form, due_date: e.target.value })} className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" /></div>
            </div>
            <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Title *</label>
              <Input value={form.entity_title} onChange={e => setForm({ ...form, entity_title: e.target.value })} placeholder="Content title or description" className="h-10 border-gray-200" /></div>
            <div><label className="text-xs font-semibold text-gray-700 mb-1.5 block">Notes for Reviewer</label>
              <textarea value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="Any context or instructions for the reviewer…" className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-[72px]" /></div>
            <div className="p-3 bg-blue-50 rounded-xl text-xs text-blue-700">
              <p className="font-semibold mb-1">Share Link</p>
              <p>After creating, you'll get a shareable link. Clients can approve, reject, or request changes without logging in.</p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleCreate} disabled={saving || !form.entity_title.trim()}>
                {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Request Approval'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Review Dialog */}
      <Dialog open={!!detailOpen} onOpenChange={() => { setDetailOpen(null); setReviewNotes(''); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Review: {detailOpen?.entity_title}</DialogTitle></DialogHeader>
          {detailOpen && (
            <div className="space-y-4">
              <div className="p-3 bg-gray-50 rounded-xl">
                <p className="text-xs text-gray-500 mb-1 capitalize">{detailOpen.entity_type}</p>
                <p className="text-sm font-semibold text-gray-900">{detailOpen.entity_title}</p>
                {detailOpen.notes && <p className="text-xs text-gray-500 mt-1 italic">"{detailOpen.notes}"</p>}
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Review Notes (optional)</label>
                <textarea value={reviewNotes} onChange={e => setReviewNotes(e.target.value)} placeholder="Add feedback or reason for decision…" className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-[72px]" />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Button className="h-10 bg-green-600 hover:bg-green-700 text-white text-xs" onClick={() => handleReview(detailOpen.id, 'approved')}>
                  <Check className="w-3.5 h-3.5 mr-1" />Approve
                </Button>
                <Button variant="outline" className="h-10 border-purple-200 text-purple-700 hover:bg-purple-50 text-xs" onClick={() => handleReview(detailOpen.id, 'changes_requested')}>
                  <MessageSquare className="w-3.5 h-3.5 mr-1" />Changes
                </Button>
                <Button variant="outline" className="h-10 border-red-200 text-red-600 hover:bg-red-50 text-xs" onClick={() => handleReview(detailOpen.id, 'rejected')}>
                  <X className="w-3.5 h-3.5 mr-1" />Reject
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
