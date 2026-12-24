'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { loadActiveMembers, notifyMember, MemberOption } from '@/lib/collaboration';
import { Card, CardContent } from '@/components/ui/card';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  CheckSquare, Plus, Search, RefreshCw, Clock, Send, ThumbsUp, ThumbsDown, AlertCircle, Eye,
} from 'lucide-react';

import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState } from '@/components/ux/states';
import { SkeletonList } from '@/components/ux/skeleton';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { MotionList } from '@/components/ux/motion-list';
import { StatCard } from '@/components/ux/stat-card';
import { StatGrid } from '@/components/ux/stat-grid';
import { ApprovalsTabs } from '@/components/approvals/approvals-tabs';
import { PostsToReview } from '@/components/approvals/posts-to-review';
import { Segmented, segmentItem } from '@/components/ux/segmented';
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

const STATUS_CONFIG: Record<ApprovalStatus, { variant: BadgeProps['variant']; label: string }> = {
  draft:          { variant: 'neutral', label: 'Draft' },
  pending_review: { variant: 'warning', label: 'Pending review' },
  needs_changes:  { variant: 'info', label: 'Needs changes' },
  approved:       { variant: 'success', label: 'Approved' },
  rejected:       { variant: 'destructive', label: 'Rejected' },
  scheduled:      { variant: 'default', label: 'Scheduled' },
  published:      { variant: 'success', label: 'Published' },
  failed:         { variant: 'destructive', label: 'Failed' },
};

const LABEL = 'mb-1.5 block text-sm font-medium text-foreground';
const DANGER_OUTLINE = 'border-destructive/40 text-destructive hover:border-destructive hover:bg-destructive-soft hover:text-destructive';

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

// The typed-text "Content workflow" never reached a real post, so it is hidden. Its rows stay in approval_workflows;
// set this to true to show them again.
const SHOW_TEXT_WORKFLOW = false;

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
  const [tab, setTab] = useState<'posts' | 'content'>('posts');

  const canApprove = canDo('approve_content');
  const canCreate = canDo('create_content');
  const canSubmit = canDo('submit_approval');

  const [form, setForm] = useState({ title: '', content: '', platform: 'general', client_id: 'none', assigned_to: 'none', notes: '' });

  const loadData = async () => {
    if (!workspace || !SHOW_TEXT_WORKFLOW) return;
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
      variant: problems ? 'destructive' : 'success',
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
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Post approvals"
        description="Review and approve posts before they go live."
        actions={tab === 'content' && canCreate && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="mr-2 h-4 w-4" /> New Content
          </Button>
        )}
      >
        <ApprovalsTabs />
      </PageHeader>

      {SHOW_TEXT_WORKFLOW && <Segmented label="Approval type" className="mb-6 w-full sm:w-fit">
        <button type="button" aria-pressed={tab === 'posts'} onClick={() => setTab('posts')} className={segmentItem(tab === 'posts', 'flex-1 sm:flex-none')}>Posts to review</button>
        <button type="button" aria-pressed={tab === 'content'} onClick={() => setTab('content')} className={segmentItem(tab === 'content', 'flex-1 sm:flex-none')}>Content workflow</button>
      </Segmented>}

      {tab === 'posts' && <PostsToReview />}

      {tab === 'content' && (<>
      {/* Summary cards */}
      <StatGrid columns={3} className="mb-6">
        <StatCard label="Pending review" value={statusCounts.pending_review} tone="warning" loading={loading} />
        <StatCard label="Needs changes" value={statusCounts.needs_changes} tone="info" loading={loading} />
        <StatCard label="Approved" value={statusCounts.approved} tone="success" loading={loading} />
      </StatGrid>

      {/* Filters */}
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:max-w-sm sm:flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input placeholder="Search content..." aria-label="Search content" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <Select value={filterStatus} onValueChange={setFilterStatus}>
          <SelectTrigger className="flex-1 sm:w-48 sm:flex-none" aria-label="Filter by status"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All status</SelectItem>
            {(Object.keys(STATUS_CONFIG) as ApprovalStatus[]).map((s) => (
              <SelectItem key={s} value={s}>{STATUS_CONFIG[s].label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="outline" size="icon" onClick={loadData} aria-label="Refresh" title="Refresh">
          <RefreshCw className="h-4 w-4" />
        </Button>
      </div>

      {/* List */}
      <Card>
        <CardContent className="p-0">
          <LoadingSwap loading={loading} skeleton={<div role="status" aria-label="Loading approvals"><SkeletonList /></div>}>
          {filtered.length === 0 ? (
            <EmptyState
              icon={CheckSquare}
              title="No content in the approval queue."
              description={items.length > 0 ? 'Try a different search or status.' : undefined}
            />
          ) : (
            <MotionList as="ul" className="divide-y divide-border/70">
              {filtered.map((item) => {
                const sc = STATUS_CONFIG[item.status];
                return (
                  <li key={item.id} className="flex flex-col gap-4 px-4 py-4 transition-colors hover:bg-muted/50 sm:flex-row sm:items-center sm:px-6">
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex flex-wrap items-center gap-2">
                        <p className="min-w-0 break-words text-sm font-semibold text-foreground">{item.title}</p>
                        <Badge variant={sc.variant}>{sc.label}</Badge>
                      </div>
                      {item.content && (
                        <p className="mb-2 line-clamp-2 max-w-[70ch] text-sm text-muted-foreground">{item.content}</p>
                      )}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        {item.client?.company_name && <span className="font-medium text-foreground">{item.client.company_name}</span>}
                        {item.platform && <span className="capitalize">{item.platform}</span>}
                        {item.assigned_to && <span>Reviewer: {memberName(item.assigned_to)}</span>}
                        <span className="flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          {new Date(item.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-shrink-0 items-center gap-2">
                      <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => { setSelectedItem(item); setComment(''); }}>
                        <Eye className="mr-2 h-4 w-4" /> Review
                      </Button>
                      {canSubmit && item.status === 'draft' && (
                        <Button className="flex-1 sm:flex-none" onClick={() => handleStatusUpdate(item, 'pending_review')} disabled={saving}>
                          <Send className="mr-2 h-4 w-4" /> Submit
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </MotionList>
          )}
          </LoadingSwap>
        </CardContent>
      </Card>
      </>)}

      {/* Create Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader><DialogTitle>New content for approval</DialogTitle></DialogHeader>
          <div className="mt-2 space-y-4">
            <div>
              <label htmlFor="approval-title" className={LABEL}>Title *</label>
              <Input id="approval-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Instagram post for July campaign" />
            </div>
            <div>
              <label htmlFor="approval-content" className={LABEL}>Content</label>
              <Textarea id="approval-content" value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} rows={4} placeholder="Write or paste your content here..." className="resize-none" />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="approval-platform" className={LABEL}>Platform</label>
                <Select value={form.platform} onValueChange={(v) => setForm({ ...form, platform: v })}>
                  <SelectTrigger id="approval-platform" className="capitalize"><SelectValue /></SelectTrigger>
                  <SelectContent>{PLATFORMS.map((p) => <SelectItem key={p} value={p} className="capitalize">{p}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <label htmlFor="approval-client" className={LABEL}>Client</label>
                <Select value={form.client_id} onValueChange={(v) => setForm({ ...form, client_id: v })}>
                  <SelectTrigger id="approval-client"><SelectValue placeholder="None" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {clients.map((c) => <SelectItem key={c.id} value={c.id}>{c.company_name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <label htmlFor="approval-reviewer" className={LABEL}>Reviewer</label>
              <Select value={form.assigned_to} onValueChange={(v) => setForm({ ...form, assigned_to: v })}>
                <SelectTrigger id="approval-reviewer"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Any approver</SelectItem>
                  {reviewers.map((m) => <SelectItem key={m.user_id} value={m.user_id}>{m.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="mt-1.5 text-xs text-muted-foreground">A chosen reviewer is notified when you submit the draft.</p>
            </div>
            <div className="flex gap-3 pt-1">
              <Button variant="outline" className="flex-1" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="flex-1" pending={saving} onClick={handleCreate} disabled={!form.title.trim() || saving}>
                Save Draft
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Review Dialog */}
      {selectedItem && (
        <Dialog open={!!selectedItem} onOpenChange={() => { setSelectedItem(null); setComment(''); }}>
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
            <DialogHeader>
              <DialogTitle className="flex flex-wrap items-center gap-2 pr-6 text-left">
                <span className="min-w-0 break-words">{selectedItem.title}</span>
                <Badge variant={STATUS_CONFIG[selectedItem.status].variant}>
                  {STATUS_CONFIG[selectedItem.status].label}
                </Badge>
              </DialogTitle>
            </DialogHeader>
            <div className="mt-2 space-y-4">
              {selectedItem.content && (
                <div className="rounded-xl bg-muted p-4">
                  <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">{selectedItem.content}</p>
                </div>
              )}
              {selectedItem.platform && (
                <p className="text-sm capitalize text-muted-foreground">Platform: <strong className="text-foreground">{selectedItem.platform}</strong></p>
              )}
              <div>
                <label htmlFor="approval-comment" className={LABEL}>Comment / Feedback</label>
                <Textarea id="approval-comment" value={comment} onChange={(e) => setComment(e.target.value)} rows={3} placeholder="Add a note or feedback..." className="resize-none" />
              </div>

              {/* Action buttons based on role */}
              <div className="flex flex-wrap gap-2 pt-1">
                {canSubmit && selectedItem.status === 'draft' && (
                  <Button className="flex-1" pending={saving} onClick={() => handleStatusUpdate(selectedItem, 'pending_review')} disabled={saving}>
                    <Send className="mr-2 h-4 w-4" /> Submit for Review
                  </Button>
                )}
                {canApprove && selectedItem.status === 'pending_review' && (
                  <>
                    <Button variant="success" className="flex-1" onClick={() => handleStatusUpdate(selectedItem, 'approved')} disabled={saving}>
                      <ThumbsUp className="mr-2 h-4 w-4" /> Approve
                    </Button>
                    <Button variant="outline" className="flex-1" onClick={() => handleStatusUpdate(selectedItem, 'needs_changes')} disabled={saving}>
                      <AlertCircle className="mr-2 h-4 w-4" /> Needs Changes
                    </Button>
                    <Button variant="outline" className={`flex-1 ${DANGER_OUTLINE}`} onClick={() => handleStatusUpdate(selectedItem, 'rejected')} disabled={saving}>
                      <ThumbsDown className="mr-2 h-4 w-4" /> Reject
                    </Button>
                  </>
                )}
                {canApprove && selectedItem.status === 'needs_changes' && (
                  <>
                    <Button variant="success" className="flex-1" pending={saving} onClick={() => handleStatusUpdate(selectedItem, 'approved')} disabled={saving}>
                      <ThumbsUp className="mr-2 h-4 w-4" /> Approve Anyway
                    </Button>
                  </>
                )}
                <Button variant="ghost" onClick={() => { setSelectedItem(null); setComment(''); }}>Close</Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </PageContainer>
  );
}
