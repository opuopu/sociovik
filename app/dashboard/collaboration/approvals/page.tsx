'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { APPROVAL_COLUMNS } from '@/lib/collaboration';
import { listPostsToReview, type ReviewPost } from '@/lib/team-access';
import {
  createPostApprovalLink, renewPostApprovalLink, revokePostApprovalLink, loadLinkDetails, linkUrl, type LinkPostRow,
} from '@/lib/approval-links';
import { PLATFORM_PUBLISH_CONFIG } from '@/lib/publish';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState } from '@/components/ux/states';
import { SkeletonList } from '@/components/ux/skeleton';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { MotionList } from '@/components/ux/motion-list';
import { ApprovalsTabs } from '@/components/approvals/approvals-tabs';
import { useToast } from '@/hooks/use-toast';
import {
  Plus, Check, X, Clock, Link as LinkIcon, MessageSquare, AlertCircle, Copy, FileText, PenLine, Megaphone, Image as ImageIcon, RefreshCw, Ban, type LucideIcon,
} from 'lucide-react';

const STATUS_CONFIG: Record<string, { label: string; color: string; variant: BadgeProps['variant']; icon: LucideIcon }> = {
  pending:           { label: 'Pending review',    color: 'text-warning',     variant: 'warning',     icon: Clock },
  approved:          { label: 'Approved',          color: 'text-success',     variant: 'success',     icon: Check },
  rejected:          { label: 'Rejected',          color: 'text-destructive', variant: 'destructive', icon: X },
  changes_requested: { label: 'Changes requested', color: 'text-info',        variant: 'info',        icon: MessageSquare },
};

const ENTITY_ICONS: Record<string, LucideIcon> = { posts: LinkIcon, post: FileText, draft: PenLine, campaign: Megaphone, asset: ImageIcon };

const LABEL = 'mb-1.5 block text-sm font-medium text-foreground';
const EMPTY_FORM = { title: '', notes: '', due_date: '', expires_days: '14' };

const formatWhen = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'No time set';
const formatDay = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

export default function ClientReviewLinksPage() {
  const { user } = useAuth();
  const { workspace, role } = useWorkspace();
  const { toast } = useToast();
  const [approvals, setApprovals] = useState<any[]>([]);
  const [expires, setExpires] = useState<Map<string, string | null>>(new Map());
  const [linkPosts, setLinkPosts] = useState<Map<string, LinkPostRow[]>>(new Map());
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [waiting, setWaiting] = useState<ReviewPost[] | null>(null);
  const [waitingError, setWaitingError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // The address is shown once: only its hash is stored.
  const [shown, setShown] = useState<{ url: string; expiresAt: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const canMake = role === 'master_admin' || role === 'admin' || role === 'manager';

  const load = useCallback(async () => {
    if (!workspace) return;
    const [list, details] = await Promise.all([
      supabase.from('collab_approvals').select(APPROVAL_COLUMNS).eq('workspace_id', workspace.id).order('created_at', { ascending: false }),
      loadLinkDetails(workspace.id),
    ]);
    if (list.error) toast({ title: 'Failed to load client reviews', description: list.error.message, variant: 'destructive' });
    else setApprovals(list.data ?? []);
    setExpires(details.expires);
    setLinkPosts(details.posts);
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace]);

  useEffect(() => { load(); }, [load]);

  const openCreate = async () => {
    if (!workspace) return;
    setForm(EMPTY_FORM);
    setPicked(new Set());
    setWaiting(null);
    setWaitingError(null);
    setCreateOpen(true);
    const res = await listPostsToReview(workspace.id, 200, 0);
    if (res.error) setWaitingError(res.error);
    setWaiting(res.posts.filter((p) => p.can_review && p.approval_status === 'pending'));
  };

  const togglePick = (id: string) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else if (next.size < 50) next.add(id);
    return next;
  });

  const showLink = (token: string, expiresAt: string) => {
    setCopied(false);
    setShown({ url: linkUrl(window.location.origin, token), expiresAt });
  };

  const handleCreate = async () => {
    if (!workspace || picked.size === 0 || saving) return;
    setSaving(true);
    const res = await createPostApprovalLink({
      workspaceId: workspace.id, postIds: Array.from(picked), title: form.title, notes: form.notes,
      dueDate: form.due_date, expiresDays: Number(form.expires_days),
    });
    setSaving(false);
    if (res.error || !res.link) {
      toast({ title: 'Failed to create the review link', description: res.error ?? undefined, variant: 'destructive' });
      return;
    }
    setCreateOpen(false);
    showLink(res.link.token, res.link.expires_at);
    load();
  };

  const handleRenew = async (approval: any) => {
    if (busyId) return;
    setBusyId(approval.id);
    const res = await renewPostApprovalLink(approval.id, 14);
    setBusyId(null);
    if (res.error || !res.link) {
      toast({ title: 'Could not make a new link', description: res.error ?? undefined, variant: 'destructive' });
      return;
    }
    showLink(res.link.token, res.link.expires_at);
    load();
  };

  const handleRevoke = async (approval: any) => {
    if (busyId) return;
    setBusyId(approval.id);
    const error = await revokePostApprovalLink(approval.id);
    setBusyId(null);
    if (error) { toast({ title: 'Could not turn the link off', description: error, variant: 'destructive' }); return; }
    toast({ title: 'Link turned off', description: 'The address no longer opens.', variant: 'success' });
    load();
  };

  const copyShown = async () => {
    if (!shown) return;
    try {
      await navigator.clipboard.writeText(shown.url);
      setCopied(true);
    } catch {
      toast({ title: 'Could not copy the link', description: 'Select the address and copy it by hand.', variant: 'destructive' });
    }
  };

  // Old typed-text links keep their stored address.
  const handleCopyOld = async (approval: any) => {
    const { data: token, error } = await supabase.rpc('get_approval_link_token', { p_approval_id: approval.id });
    if (error || !token) {
      toast({ title: 'Could not get the review link', description: error?.message ?? 'This link has no address.', variant: 'destructive' });
      return;
    }
    const url = linkUrl(window.location.origin, token);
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
    return formatDay(dt);
  };

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Client review links"
        description="Send posts that wait for approval to a client. They approve, reject or ask for changes without logging in."
        actions={canMake && (
          <Button onClick={openCreate}>
            <Plus className="mr-2 h-4 w-4" />New Review Link
          </Button>
        )}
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
            description={approvals.length === 0 && !canMake ? 'An admin or manager can make a link.' : undefined}
            actionLabel={approvals.length === 0 && canMake ? 'New Review Link' : undefined}
            onAction={openCreate}
          />
        </Card>
      ) : (
        <MotionList as="ul" className="space-y-3">
          {filtered.map(a => {
            const sc = STATUS_CONFIG[a.status] ?? STATUS_CONFIG.pending;
            const StatusIcon = sc.icon;
            const isPostLink = a.entity_type === 'posts';
            const EntityIcon = ENTITY_ICONS[a.entity_type] ?? FileText;
            const isOverdue = a.due_date && new Date(a.due_date) < new Date() && a.status === 'pending';
            const rows = linkPosts.get(a.id) ?? [];
            const answered = rows.filter((r) => r.decision);
            const expiresAt = expires.get(a.id) ?? null;
            const isOff = isPostLink && (!expiresAt || new Date(expiresAt) <= new Date());
            const notes = answered.filter((r) => r.note);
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
                      {!isPostLink && <Badge variant="neutral">Text only, no post</Badge>}
                      {isOff && <Badge variant="neutral">Link closed</Badge>}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      {isPostLink
                        ? <span>{rows.length} {rows.length === 1 ? 'post' : 'posts'}, {answered.length} answered</span>
                        : <span className="capitalize">{a.entity_type}</span>}
                      {isPostLink && !isOff && expiresAt && <span>Open until {formatDay(expiresAt)}</span>}
                      {a.due_date && <span className={`flex items-center gap-1 ${isOverdue ? 'font-semibold text-destructive' : ''}`}>{isOverdue ? <AlertCircle className="h-3.5 w-3.5" role="img" aria-label="Overdue" /> : <Clock className="h-3.5 w-3.5" aria-hidden="true" />}Due {formatDay(a.due_date)}</span>}
                      <span>{timeAgo(a.created_at)}</span>
                    </div>
                    {a.notes && <p className="mt-2 break-words text-sm text-muted-foreground">&quot;{a.notes}&quot;</p>}
                    {a.reviewer_notes && a.status !== 'pending' && <p className="mt-2 break-words rounded-lg bg-muted px-3 py-2 text-sm text-foreground">Reviewer: &quot;{a.reviewer_notes}&quot;</p>}
                    {notes.length > 0 && (
                      <ul className="mt-2 space-y-1">
                        {notes.map((r) => (
                          <li key={r.post_id} className="break-words rounded-lg bg-muted px-3 py-2 text-sm text-foreground">
                            {STATUS_CONFIG[r.decision!]?.label}: &quot;{r.note}&quot;
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
                <div className="flex flex-shrink-0 flex-wrap items-center gap-2 empty:hidden">
                  {isPostLink && a.requested_by === user?.id && canMake && (
                    <Button variant="outline" className="flex-1 sm:flex-none" pending={busyId === a.id} disabled={!!busyId} onClick={() => handleRenew(a)}
                      title="Makes a new address. The old one stops working.">
                      <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />New link
                    </Button>
                  )}
                  {isPostLink && !isOff && (a.requested_by === user?.id || role === 'master_admin' || role === 'admin') && (
                    <Button variant="outline" size="icon" disabled={!!busyId} onClick={() => handleRevoke(a)} title="Turn the link off" aria-label="Turn the link off">
                      <Ban className="h-4 w-4" />
                    </Button>
                  )}
                  {!isPostLink && canMake && (
                    <Button variant="outline" size="icon" onClick={() => handleCopyOld(a)} title="Copy review link" aria-label="Copy review link">
                      {copiedId === a.id ? <Check className="h-4 w-4 animate-pop text-success" /> : <LinkIcon className="h-4 w-4" />}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </MotionList>
      )}
      </LoadingSwap>

      {/* Create Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>New review link</DialogTitle>
            <DialogDescription>Choose the posts the client should see. Their answer is applied to the post: approved posts are scheduled, the others go back to the author with the note.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <fieldset>
              <legend className={LABEL}>Posts waiting for approval * <span className="font-normal text-muted-foreground">({picked.size} chosen)</span></legend>
              {waiting === null ? (
                <div role="status" aria-label="Loading posts"><SkeletonList /></div>
              ) : waitingError ? (
                <p role="alert" className="rounded-lg bg-destructive-soft px-3 py-2 text-sm text-destructive">Could not load the posts: {waitingError}</p>
              ) : waiting.length === 0 ? (
                <p className="rounded-lg bg-muted px-3 py-3 text-sm text-muted-foreground">No post is waiting for your approval. A link can be made once a teammate sends a post for approval.</p>
              ) : (
                <ul className="max-h-72 divide-y divide-border/70 overflow-y-auto rounded-lg border border-border/70">
                  {waiting.map((p) => (
                    <li key={p.id}>
                      <label htmlFor={`pick-${p.id}`} className="flex cursor-pointer items-start gap-3 px-3 py-3 hover:bg-muted/50">
                        <Checkbox id={`pick-${p.id}`} className="mt-0.5" checked={picked.has(p.id)} onCheckedChange={() => togglePick(p.id)} />
                        {p.media_urls?.[0] && !/\.(mp4|mov|m4v|webm)(\?|$)/i.test(p.media_urls[0]) && (
                          <img src={p.media_urls[0]} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-md object-cover" />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-2 break-words text-sm text-foreground">{p.content || p.title || 'No caption'}</span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            {[PLATFORM_PUBLISH_CONFIG[p.platform]?.label ?? p.platform, p.account_name, formatWhen(p.scheduled_at), p.author_name && `by ${p.author_name}`].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </fieldset>
            <div><label htmlFor="link-title" className={LABEL}>Title</label>
              <Input id="link-title" value={form.title} maxLength={200} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="June posts for review" /></div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div><label htmlFor="link-due" className={LABEL}>Answer wanted by</label>
                <Input id="link-due" type="date" value={form.due_date} onChange={e => setForm({ ...form, due_date: e.target.value })} /></div>
              <div><label htmlFor="link-expiry" className={LABEL}>Link stays open for</label>
                <Select value={form.expires_days} onValueChange={v => setForm({ ...form, expires_days: v })}>
                  <SelectTrigger id="link-expiry"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {[['3', '3 days'], ['7', '7 days'], ['14', '14 days'], ['30', '30 days'], ['90', '90 days']].map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div><label htmlFor="link-notes" className={LABEL}>Notes for the client</label>
              <Textarea id="link-notes" value={form.notes} maxLength={2000} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="Any context or instructions for the reviewer…" className="resize-none" /></div>
            <p className="rounded-xl bg-accent p-4 text-sm leading-relaxed text-accent-foreground">
              Anyone with the link can read these posts and answer them with your rights, so send it only to the client. The address is shown once.
            </p>
            <div className="flex gap-3">
              <Button variant="outline" className="flex-1" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="flex-1" pending={saving} onClick={handleCreate} disabled={saving || picked.size === 0}>
                Create Link
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* The address, shown once */}
      <Dialog open={!!shown} onOpenChange={(open) => { if (!open) setShown(null); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Your review link</DialogTitle>
            <DialogDescription>Copy it now. It is not shown again; if it is lost, make a new link for the same posts.</DialogDescription>
          </DialogHeader>
          {shown && (
            <div className="space-y-4">
              <Input readOnly value={shown.url} aria-label="Review link" onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
              <p className="text-sm text-muted-foreground">Open until {new Date(shown.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}.</p>
              <div className="flex gap-3">
                <Button className="flex-1" onClick={copyShown}>
                  {copied ? <Check className="mr-2 h-4 w-4" aria-hidden="true" /> : <Copy className="mr-2 h-4 w-4" aria-hidden="true" />}{copied ? 'Copied' : 'Copy link'}
                </Button>
                <Button variant="outline" className="flex-1" onClick={() => setShown(null)}>Done</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
