'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { loadActiveMembers, notifyMember, MemberOption } from '@/lib/collaboration';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  CheckSquare, Plus, Search, RefreshCw, ChevronDown, Clock,
  ArrowRight, MessageSquare, Send, ThumbsUp, ThumbsDown, AlertCircle, Eye, AlertTriangle, Link as LinkIcon
} from 'lucide-react';

import { useToast } from '@/hooks/use-toast';

type ApprovalStatus = 'draft' | 'pending_review' | 'needs_changes' | 'approved' | 'rejected' | 'scheduled' | 'published' | 'failed';

interface ApprovalItem {
  id: string;
  workspace_id: string;
  title: string;
  content: string | null;
  platform: string | null;
  status: ApprovalStatus;
  created_by: string | null;
  assigned_to: string | null;
  client_id: string | null;
  scheduled_at: string | null;
  notes: string | null;
  rejection_reason: string | null;
  created_at: string;
  updated_at: string;
  client?: { company_name: string } | null;
}

interface ClientOption { id: string; company_name: string; }

const STATUS_CONFIG: Record<ApprovalStatus, { bg: string; text: string; border: string; label: string }> = {
  draft:          { bg: 'bg-gray-50',    text: 'text-gray-600',   border: 'border-gray-200',   label: 'Draft' },
  pending_review: { bg: 'bg-yellow-50',  text: 'text-yellow-700', border: 'border-yellow-200', label: 'Pending Review' },
  needs_changes:  { bg: 'bg-orange-50',  text: 'text-orange-700', border: 'border-orange-200', label: 'Needs Changes' },
  approved:       { bg: 'bg-green-50',   text: 'text-green-700',  border: 'border-green-200',  label: 'Approved' },
  rejected:       { bg: 'bg-red-50',     text: 'text-red-700',    border: 'border-red-200',    label: 'Rejected' },
  scheduled:      { bg: 'bg-blue-50',    text: 'text-blue-700',   border: 'border-blue-200',   label: 'Scheduled' },
  published:      { bg: 'bg-teal-50',    text: 'text-teal-700',   border: 'border-teal-200',   label: 'Published' },
  failed:         { bg: 'bg-red-50',     text: 'text-red-700',    border: 'border-red-200',    label: 'Failed' },
};

// approval_logs.action accepts only these three values; to_status keeps the detail.
const LOG_ACTIONS: Partial<Record<ApprovalStatus, 'submit' | 'approve' | 'reject'>> = {
  pending_review: 'submit',
  approved: 'approve',
  needs_changes: 'reject',
  rejected: 'reject',
};

// Roles the database lets approve or reject.
const REVIEWER_ROLES = ['admin', 'manager', 'client'];

const PLATFORMS = ['instagram','facebook','linkedin','twitter','tiktok','youtube','pinterest','threads','general'];

export default function ApprovalsPage() {
  const { user, profile } = useAuth();
  const { workspace, role, canDo } = useWorkspace();
  const { toast } = useToast();
  const [items, setItems] = useState<ApprovalItem[]>([]);
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<ApprovalItem | null>(null);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);

  const canApprove = canDo('approve_content');
  const canCreate = canDo('create_content');
  const canSubmit = canDo('submit_approval');

  const [form, setForm] = useState({ title: '', content: '', platform: 'general', client_id: 'none', assigned_to: 'none', notes: '' });

  const loadData = async () => {
    if (!workspace) return;
    const query = supabase.from('approval_workflows').select('*, client:clients(company_name)').eq('workspace_id', workspace.id);
    const [itemsRes, clientsRes, membersRes] = await Promise.all([
      query.order('created_at', { ascending: false }),
      supabase.from('clients').select('id, company_name').eq('workspace_id', workspace.id).eq('status', 'active'),
      loadActiveMembers(workspace.id),
    ]);
    const loadError = itemsRes.error?.message ?? clientsRes.error?.message ?? membersRes.error;
    if (loadError) toast({ title: 'Failed to load approvals', description: loadError, variant: 'destructive' });
    if (!itemsRes.error) setItems(itemsRes.data ?? []);
    if (!clientsRes.error) setClients(clientsRes.data ?? []);
    setMembers(membersRes.members);
    setLoading(false);
  };

  useEffect(() => { loadData(); }, [workspace]);

  const handleCreate = async () => {
    if (!workspace || !form.title.trim()) return;
    setSaving(true);
    const { error } = await supabase.from('approval_workflows').insert({
      workspace_id: workspace.id,
      title: form.title,
      content: form.content || null,
      platform: form.platform,
      client_id: form.client_id === 'none' ? null : form.client_id,
      assigned_to: form.assigned_to === 'none' ? null : form.assigned_to,
      notes: form.notes || null,
      created_by: user!.id,
      status: 'draft',
    });
    setSaving(false);
    if (error) {
      toast({ title: 'Failed to create content', description: error.message, variant: 'destructive' });
      return;
    }
    setCreateOpen(false);
    setForm({ title: '', content: '', platform: 'general', client_id: 'none', assigned_to: 'none', notes: '' });
    loadData();
  };

  const handleStatusUpdate = async (item: ApprovalItem, newStatus: ApprovalStatus) => {
    setSaving(true);
    const { data: updated, error: updateError } = await supabase.from('approval_workflows').update({
      status: newStatus,
      rejection_reason: newStatus === 'rejected' ? (comment || null) : null,
      notes: comment || item.notes,
      updated_at: new Date().toISOString(),
    }).eq('id', item.id).eq('status', item.status).select('id');

    if (updateError) {
      setSaving(false);
      toast({ title: 'Failed to update status', description: updateError.message, variant: 'destructive' });
      return;
    }
    // Row level security and a status changed by someone else both update no rows without an error.
    if (!updated?.length) {
      setSaving(false);
      toast({ title: 'Status was not changed', description: 'Someone else may have updated this item, or you do not have access to change it.', variant: 'destructive' });
      loadData();
      return;
    }

    // Log the action
    const { error: logError } = await supabase.from('approval_logs').insert({
      action: LOG_ACTIONS[newStatus],
      workflow_id: item.id,
      workspace_id: workspace!.id,
      user_id: user!.id,
      actor_id: user!.id,
      actor_name: profile?.full_name ?? null,
      actor_role: role,
      from_status: item.status,
      to_status: newStatus,
      comment: comment || null,
    });

    let notifyError: string | null = null;
    if (newStatus === 'pending_review' && item.assigned_to && item.assigned_to !== user!.id) {
      notifyError = await notifyMember({
        userId: item.assigned_to,
        workspaceId: workspace!.id,
        type: 'approval_request',
        title: 'Approval requested',
        message: `"${item.title}" is waiting for your review in ${workspace!.name}.`,
        actionUrl: '/dashboard/approvals',
      });
    }

    const problems = [
      logError && `History was not recorded: ${logError.message}`,
      notifyError && `The reviewer was not notified: ${notifyError}`,
    ].filter(Boolean).join(' ');
    toast({
      title: `Status changed to ${STATUS_CONFIG[newStatus].label}`,
      description: problems || undefined,
      variant: problems ? 'destructive' : 'default',
    });

    setSaving(false);
    setSelectedItem(null);
    setComment('');
    loadData();
  };

  const filtered = items.filter((item) => {
    const matchSearch = item.title.toLowerCase().includes(search.toLowerCase()) ||
      (item.client?.company_name ?? '').toLowerCase().includes(search.toLowerCase());
    const matchStatus = filterStatus === 'all' || item.status === filterStatus;
    return matchSearch && matchStatus;
  });

  const reviewers = members.filter((m) => REVIEWER_ROLES.includes(m.role));
  const memberName = (id: string) => members.find((m) => m.user_id === id)?.name ?? 'Former member';

  const statusCounts = {
    pending_review: items.filter((i) => i.status === 'pending_review').length,
    approved: items.filter((i) => i.status === 'approved').length,
    needs_changes: items.filter((i) => i.status === 'needs_changes').length,
  };

  return (
    <div className="p-6 lg:p-8 max-w-6xl animate-fade-in">
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <CheckSquare className="w-6 h-6 text-blue-600" /> Approval Workflow
          </h1>
          <p className="text-gray-500 mt-1 text-sm">Review and approve content before it goes live.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" className="h-9 border-gray-200" asChild>
            <Link href="/dashboard/collaboration/approvals"><LinkIcon className="w-4 h-4 mr-1.5" /> Client review links</Link>
          </Button>
          {canCreate && (
            <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4 mr-1.5" /> New Content
            </Button>
          )}
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-3 gap-4 mb-6">
        {[
          { label: 'Pending Review', count: statusCounts.pending_review, bg: 'bg-yellow-50', text: 'text-yellow-700', icon: Clock },
          { label: 'Needs Changes', count: statusCounts.needs_changes, bg: 'bg-orange-50', text: 'text-orange-700', icon: AlertCircle },
          { label: 'Approved', count: statusCounts.approved, bg: 'bg-green-50', text: 'text-green-700', icon: ThumbsUp },
        ].map((s) => (
          <Card key={s.label} className="border-gray-100 shadow-none">
            <CardContent className={`p-4 ${s.bg} rounded-xl`}>
              <div className="flex items-center gap-2">
                <s.icon className={`w-4 h-4 ${s.text}`} />
                <div>
                  <p className={`text-xl font-bold ${s.text}`}>{s.count}</p>
                  <p className={`text-xs ${s.text} opacity-80`}>{s.label}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Filters */}
      <div className="flex items-center gap-3 mb-5">
        <div className="relative flex-1 max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input placeholder="Search content..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9 h-9 border-gray-200 text-sm" />
        </div>
        <Select value={filterStatus} onValueChange={setFilterStatus}>
          <SelectTrigger className="h-9 border-gray-200 w-44 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            {(Object.keys(STATUS_CONFIG) as ApprovalStatus[]).map((s) => (
              <SelectItem key={s} value={s}>{STATUS_CONFIG[s].label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="outline" size="sm" onClick={loadData} className="h-9 border-gray-200">
          <RefreshCw className="w-3.5 h-3.5" />
        </Button>
      </div>

      {/* List */}
      <Card className="border-gray-100 shadow-none">
        <CardContent className="p-0">
          {loading ? (
            <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <CheckSquare className="w-10 h-10 text-gray-200 mb-3" />
              <p className="text-sm text-gray-500">No content in the approval queue.</p>
            </div>
          ) : (
            <div className="divide-y divide-gray-50">
              {filtered.map((item) => {
                const sc = STATUS_CONFIG[item.status];
                return (
                  <div key={item.id} className="px-5 py-4 hover:bg-gray-50 transition-colors">
                    <div className="flex items-start gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <p className="text-sm font-semibold text-gray-900 truncate">{item.title}</p>
                          {item.client?.company_name && (
                            <span className="text-xs text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded flex-shrink-0">{item.client.company_name}</span>
                          )}
                        </div>
                        {item.content && (
                          <p className="text-xs text-gray-500 line-clamp-2 mb-2">{item.content}</p>
                        )}
                        <div className="flex items-center gap-3">
                          <Badge className={`text-[10px] border ${sc.bg} ${sc.text} ${sc.border}`}>{sc.label}</Badge>
                          {item.platform && <span className="text-xs text-gray-400 capitalize">{item.platform}</span>}
                          {item.assigned_to && <span className="text-xs text-gray-400">Reviewer: {memberName(item.assigned_to)}</span>}
                          <span className="text-xs text-gray-400 flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {new Date(item.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <Button variant="outline" size="sm" className="h-8 border-gray-200 text-xs" onClick={() => { setSelectedItem(item); setComment(''); }}>
                          <Eye className="w-3.5 h-3.5 mr-1" /> Review
                        </Button>
                        {canSubmit && item.status === 'draft' && (
                          <Button size="sm" className="h-8 bg-blue-600 hover:bg-blue-700 text-white text-xs" onClick={() => handleStatusUpdate(item, 'pending_review')} disabled={saving}>
                            <Send className="w-3.5 h-3.5 mr-1" /> Submit
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Create Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>New Content for Approval</DialogTitle></DialogHeader>
          <div className="space-y-4 mt-2">
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Title *</label>
              <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Instagram post for July campaign" className="h-10 border-gray-200" />
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Content</label>
              <Textarea value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} rows={4} placeholder="Write or paste your content here..." className="border-gray-200 resize-none text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Platform</label>
                <Select value={form.platform} onValueChange={(v) => setForm({ ...form, platform: v })}>
                  <SelectTrigger className="h-10 border-gray-200"><SelectValue /></SelectTrigger>
                  <SelectContent>{PLATFORMS.map((p) => <SelectItem key={p} value={p} className="capitalize">{p}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Client</label>
                <Select value={form.client_id} onValueChange={(v) => setForm({ ...form, client_id: v })}>
                  <SelectTrigger className="h-10 border-gray-200"><SelectValue placeholder="None" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {clients.map((c) => <SelectItem key={c.id} value={c.id}>{c.company_name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Reviewer</label>
              <Select value={form.assigned_to} onValueChange={(v) => setForm({ ...form, assigned_to: v })}>
                <SelectTrigger className="h-10 border-gray-200"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Any approver</SelectItem>
                  {reviewers.map((m) => <SelectItem key={m.user_id} value={m.user_id}>{m.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-xs text-gray-400 mt-1">A chosen reviewer is notified when you submit the draft.</p>
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleCreate} disabled={!form.title.trim() || saving}>
                {saving ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : 'Save Draft'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Review Dialog */}
      {selectedItem && (
        <Dialog open={!!selectedItem} onOpenChange={() => { setSelectedItem(null); setComment(''); }}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {selectedItem.title}
                <Badge className={`text-[10px] border ml-1 ${STATUS_CONFIG[selectedItem.status].bg} ${STATUS_CONFIG[selectedItem.status].text} ${STATUS_CONFIG[selectedItem.status].border}`}>
                  {STATUS_CONFIG[selectedItem.status].label}
                </Badge>
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4 mt-2">
              {selectedItem.content && (
                <div className="p-3 bg-gray-50 rounded-xl">
                  <p className="text-sm text-gray-700 whitespace-pre-wrap">{selectedItem.content}</p>
                </div>
              )}
              {selectedItem.platform && (
                <p className="text-xs text-gray-500 capitalize">Platform: <strong>{selectedItem.platform}</strong></p>
              )}
              <div>
                <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Comment / Feedback</label>
                <Textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={3} placeholder="Add a note or feedback..." className="border-gray-200 resize-none text-sm" />
              </div>

              {/* Action buttons based on role */}
              <div className="flex flex-wrap gap-2 pt-1">
                {canSubmit && selectedItem.status === 'draft' && (
                  <Button size="sm" className="h-9 bg-blue-600 hover:bg-blue-700 text-white flex-1" onClick={() => handleStatusUpdate(selectedItem, 'pending_review')} disabled={saving}>
                    <Send className="w-3.5 h-3.5 mr-1" /> Submit for Review
                  </Button>
                )}
                {canApprove && selectedItem.status === 'pending_review' && (
                  <>
                    <Button size="sm" className="h-9 bg-green-600 hover:bg-green-700 text-white flex-1" onClick={() => handleStatusUpdate(selectedItem, 'approved')} disabled={saving}>
                      <ThumbsUp className="w-3.5 h-3.5 mr-1" /> Approve
                    </Button>
                    <Button size="sm" className="h-9 bg-orange-500 hover:bg-orange-600 text-white flex-1" onClick={() => handleStatusUpdate(selectedItem, 'needs_changes')} disabled={saving}>
                      <AlertCircle className="w-3.5 h-3.5 mr-1" /> Needs Changes
                    </Button>
                    <Button size="sm" variant="outline" className="h-9 border-red-200 text-red-600 hover:bg-red-50 flex-1" onClick={() => handleStatusUpdate(selectedItem, 'rejected')} disabled={saving}>
                      <ThumbsDown className="w-3.5 h-3.5 mr-1" /> Reject
                    </Button>
                  </>
                )}
                {canApprove && selectedItem.status === 'needs_changes' && (
                  <>
                    <Button size="sm" className="h-9 bg-green-600 hover:bg-green-700 text-white flex-1" onClick={() => handleStatusUpdate(selectedItem, 'approved')} disabled={saving}>
                      <ThumbsUp className="w-3.5 h-3.5 mr-1" /> Approve Anyway
                    </Button>
                  </>
                )}
                <Button variant="outline" size="sm" className="h-9 border-gray-200" onClick={() => { setSelectedItem(null); setComment(''); }}>Close</Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
