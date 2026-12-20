'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { APPROVAL_COLUMNS } from '@/lib/collaboration';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState } from '@/components/ux/states';
import { SkeletonList } from '@/components/ux/skeleton';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { MotionList } from '@/components/ux/motion-list';
import { ApprovalsTabs } from '@/components/approvals/approvals-tabs';
import { useToast } from '@/hooks/use-toast';
import {
  Plus, Check, X, Clock, Link as LinkIcon, MessageSquare, AlertCircle, Eye, FileText, PenLine, Megaphone, Image as ImageIcon, type LucideIcon,
} from 'lucide-react';

const STATUS_CONFIG: Record<string, { label: string; color: string; variant: BadgeProps['variant']; icon: LucideIcon }> = {
  pending:           { label: 'Pending review',    color: 'text-warning',     variant: 'warning',     icon: Clock },
  approved:          { label: 'Approved',          color: 'text-success',     variant: 'success',     icon: Check },
  rejected:          { label: 'Rejected',          color: 'text-destructive', variant: 'destructive', icon: X },
  changes_requested: { label: 'Changes requested', color: 'text-info',        variant: 'info',        icon: MessageSquare },
};

const ENTITY_ICONS: Record<string, LucideIcon> = { post: FileText, draft: PenLine, campaign: Megaphone, asset: ImageIcon };

const LABEL = 'mb-1.5 block text-sm font-medium text-foreground';
const DANGER_OUTLINE = 'border-destructive/40 text-destructive hover:border-destructive hover:bg-destructive-soft hover:text-destructive';

export default function ClientReviewLinksPage() {
  const { user } = useAuth();
  const { workspace, canDo, role } = useWorkspace();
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
  const canApprove = canDo('approve_content');
  const canCopyLink = role === 'admin' || role === 'manager';

  const load = async () => {
    if (!workspace) return;
    const { data, error } = await supabase.from('collab_approvals').select(APPROVAL_COLUMNS).eq('workspace_id', workspace.id).order('created_at', { ascending: false });
    if (error) toast({ title: 'Failed to load client reviews', description: error.message, variant: 'destructive' });
    else setApprovals(data ?? []);
    setLoading(false);
  };

  useEffect(() => { load(); }, [workspace]);

  const handleCreate = async () => {
    if (!workspace || !form.entity_title.trim()) return;
    setSaving(true);
    const entityId = form.entity_id || crypto.randomUUID();
    const { error } = await supabase.from('collab_approvals').insert({
      workspace_id: workspace.id,
      entity_type: form.entity_type,
      entity_id: entityId,
      entity_title: form.entity_title,
      notes: form.notes || null,
      due_date: form.due_date ? new Date(form.due_date).toISOString() : null,
      status: 'pending',
    });
    if (error) {
      setSaving(false);
      toast({ title: 'Failed to create the review link', description: error.message, variant: 'destructive' });
      return;
    }
    const { error: activityError } = await supabase.from('collab_activity').insert({ workspace_id: workspace.id, user_id: user!.id, action: 'created', entity_type: 'approval', entity_id: entityId, entity_title: form.entity_title });
    setSaving(false);
    setCreateOpen(false);
    setForm({ entity_type: 'post', entity_id: '', entity_title: '', notes: '', due_date: '' });
    load();
    toast({ title: 'Review link created', variant: activityError ? 'default' : 'success', description: activityError ? `Activity was not recorded: ${activityError.message}` : canCopyLink ? 'Copy the link and send it to your client.' : 'An admin or manager can copy the link and send it to the client.' });
  };

  const handleReview = async (id: string, status: string) => {
    setSaving(true);
    const { data: updated, error } = await supabase.from('collab_approvals').update({
      status,
      reviewed_by: user!.id,
      reviewer_notes: reviewNotes || null,
      updated_at: new Date().toISOString(),
    }).eq('id', id).eq('status', 'pending').select('id');
    if (error) {
      setSaving(false);
      toast({ title: 'Failed to save the review', description: error.message, variant: 'destructive' });
      return;
    }
    // Row level security and an answer that came in through the link both update no rows without an error.
    if (!updated?.length) {
      setSaving(false);
      setDetailOpen(null);
      load();
      toast({ title: 'Review was not saved', description: 'This request was already answered, or you do not have access to change it.', variant: 'destructive' });
      return;
    }
    let activityError: string | null = null;
    if (workspace) {
      const { error: logError } = await supabase.from('collab_activity').insert({ workspace_id: workspace.id, user_id: user!.id, action: status, entity_type: 'approval', entity_id: id, entity_title: detailOpen?.entity_title });
      activityError = logError?.message ?? null;
    }
    setSaving(false);
    setDetailOpen(null);
    setReviewNotes('');
    load();
    toast({ title: `${status === 'approved' ? 'Approved' : status === 'rejected' ? 'Rejected' : 'Changes requested'}`, variant: activityError ? 'default' : 'success', description: activityError ? `Activity was not recorded: ${activityError}` : undefined });
  };

  const handleCopyLink = async (approval: any) => {
    const { data: token, error } = await supabase.rpc('get_approval_link_token', { p_approval_id: approval.id });
    if (error || !token) {
      toast({ title: 'Could not get the review link', description: error?.message ?? 'Create a new request to get one.', variant: 'destructive' });
      return;
    }
    const url = `${window.location.origin}/approve/${encodeURIComponent(token)}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      toast({ title: 'Could not copy the link', description: url, variant: 'destructive' });
      return;
    }
    setCopiedId(approval.id);
    setTimeout(() => setCopiedId(null), 2000);
    toast({ title: 'Review link copied', variant: 'success' });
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
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Client review links"
        description="Links that let clients review content without logging in"
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />New Review Link
          </Button>
        }
      >
        <ApprovalsTabs />
      </PageHeader>

      {/* Status summary, also used as filters */}
      <div className="stagger mb-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {(Object.entries(STATUS_CONFIG) as [string, any][]).map(([status, cfg]) => (
          <button key={status} type="button" aria-pressed={filterStatus === status} onClick={() => setFilterStatus(filterStatus === status ? 'all' : status)}
            className={`flex flex-col justify-between rounded-xl border bg-card p-4 text-left shadow-card transition-[border-color,box-shadow] hover:shadow-card-hover ${filterStatus === status ? 'border-primary ring-1 ring-primary' : 'border-border/70'}`}>
            <span className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <cfg.icon className={`h-4 w-4 shrink-0 ${cfg.color}`} aria-hidden="true" />{cfg.label}
            </span>
            <span className="mt-2 block text-3xl font-bold tabular-nums text-foreground">{statusCounts[status as keyof typeof statusCounts] ?? 0}</span>
          </button>
        ))}
      </div>

      <LoadingSwap loading={loading} skeleton={<Card role="status" aria-label="Loading client reviews"><SkeletonList /></Card>}>
      {filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={LinkIcon}
            title={approvals.length === 0 ? 'No client review links yet' : 'No results for this filter'}
            actionLabel={approvals.length === 0 ? 'New Review Link' : undefined}
            onAction={() => setCreateOpen(true)}
          />
        </Card>
      ) : (
        <MotionList as="ul" className="space-y-3">
          {filtered.map(a => {
            const sc = STATUS_CONFIG[a.status] ?? STATUS_CONFIG.pending;
            const StatusIcon = sc.icon;
            const EntityIcon = ENTITY_ICONS[a.entity_type] ?? FileText;
            const isOverdue = a.due_date && new Date(a.due_date) < new Date() && a.status === 'pending';
            return (
              <li key={a.id} className="flex flex-col gap-4 rounded-xl border border-border/70 bg-card p-4 shadow-card sm:flex-row sm:items-start sm:p-5">
                <div className="flex min-w-0 flex-1 items-start gap-4">
                  <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                    <EntityIcon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="mb-1.5 flex flex-wrap items-center gap-2">
                      <p className="min-w-0 break-words text-sm font-semibold text-foreground">{a.entity_title ?? a.entity_id}</p>
                      <Badge variant={sc.variant} className="gap-1">
                        <StatusIcon className="h-3 w-3" aria-hidden="true" />{sc.label}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span className="capitalize">{a.entity_type}</span>
                      <span>v{a.version}</span>
                      {a.due_date && <span className={`flex items-center gap-1 ${isOverdue ? 'font-semibold text-destructive' : ''}`}>{isOverdue ? <AlertCircle className="h-3.5 w-3.5" role="img" aria-label="Overdue" /> : <Clock className="h-3.5 w-3.5" aria-hidden="true" />}Due {new Date(a.due_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>}
                      <span>{timeAgo(a.created_at)}</span>
                    </div>
                    {a.notes && <p className="mt-2 break-words text-sm text-muted-foreground">&quot;{a.notes}&quot;</p>}
                    {a.reviewer_notes && a.status !== 'pending' && <p className="mt-2 break-words rounded-lg bg-muted px-3 py-2 text-sm text-foreground">Reviewer: &quot;{a.reviewer_notes}&quot;</p>}
                  </div>
                </div>
                <div className="flex flex-shrink-0 items-center gap-2 empty:hidden">
                  {canApprove && a.status === 'pending' && (
                    <Button className="flex-1 sm:flex-none" onClick={() => { setDetailOpen(a); setReviewNotes(''); }}>
                      <Eye className="mr-2 h-4 w-4" />Review
                    </Button>
                  )}
                  {canCopyLink && <Button variant="outline" size="icon" onClick={() => handleCopyLink(a)} title="Copy review link" aria-label="Copy review link">
                    {copiedId === a.id ? <Check className="h-4 w-4 animate-pop text-success" /> : <LinkIcon className="h-4 w-4" />}
                  </Button>}
                </div>
              </li>
            );
          })}
        </MotionList>
      )}
      </LoadingSwap>

      {/* Create Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader><DialogTitle>New review link</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div><label htmlFor="link-type" className={LABEL}>Content type</label>
                <Select value={form.entity_type} onValueChange={v => setForm({ ...form, entity_type: v })}>
                  <SelectTrigger id="link-type" className="capitalize"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {['post','draft','campaign','asset'].map(t => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div><label htmlFor="link-due" className={LABEL}>Due date</label>
                <Input id="link-due" type="date" value={form.due_date} onChange={e => setForm({ ...form, due_date: e.target.value })} /></div>
            </div>
            <div><label htmlFor="link-title" className={LABEL}>Title *</label>
              <Input id="link-title" value={form.entity_title} onChange={e => setForm({ ...form, entity_title: e.target.value })} placeholder="Content title or description" /></div>
            <div><label htmlFor="link-notes" className={LABEL}>Notes for reviewer</label>
              <Textarea id="link-notes" value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="Any context or instructions for the reviewer…" className="resize-none" /></div>
            <div className="rounded-xl bg-accent p-4 text-sm leading-relaxed text-accent-foreground">
              <p className="mb-1 font-semibold">Share link</p>
              <p>An admin or manager can copy the link after it is created. Clients can approve, reject, or request changes without logging in.</p>
            </div>
            <div className="flex gap-3">
              <Button variant="outline" className="flex-1" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="flex-1" pending={saving} onClick={handleCreate} disabled={saving || !form.entity_title.trim()}>
                Create Link
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Review Dialog */}
      <Dialog open={!!detailOpen} onOpenChange={() => { setDetailOpen(null); setReviewNotes(''); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader><DialogTitle className="break-words pr-6 text-left">Review: {detailOpen?.entity_title}</DialogTitle></DialogHeader>
          {detailOpen && (
            <div className="space-y-4">
              <div className="rounded-xl bg-muted p-4">
                <p className="text-sm font-semibold capitalize text-foreground">{detailOpen.entity_type}</p>
                {detailOpen.notes && <p className="mt-1 break-words text-sm text-muted-foreground">&quot;{detailOpen.notes}&quot;</p>}
              </div>
              <div>
                <label htmlFor="link-review-notes" className={LABEL}>Review Notes (optional)</label>
                <Textarea id="link-review-notes" value={reviewNotes} onChange={e => setReviewNotes(e.target.value)} placeholder="Add feedback or reason for decision…" className="resize-none" />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <Button variant="success" onClick={() => handleReview(detailOpen.id, 'approved')} disabled={saving}>
                  <Check className="mr-2 h-4 w-4" />Approve
                </Button>
                <Button variant="outline" onClick={() => handleReview(detailOpen.id, 'changes_requested')} disabled={saving}>
                  <MessageSquare className="mr-2 h-4 w-4" />Changes
                </Button>
                <Button variant="outline" className={DANGER_OUTLINE} onClick={() => handleReview(detailOpen.id, 'rejected')} disabled={saving}>
                  <X className="mr-2 h-4 w-4" />Reject
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
