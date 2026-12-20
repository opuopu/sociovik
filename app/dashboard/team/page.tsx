'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace, useInvitations, updateMember, removeMember } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/hooks/use-toast';
import { RouteGuard } from '@/components/route-guard';
import { useEmailConnected } from '@/lib/email';
import { ROLE_LABELS, ROLE_COLORS, invitableRoles } from '@/lib/permissions';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  Users, Plus, Search, MoreHorizontal, Mail, UserX, RefreshCw, CheckCircle2, Copy,
} from 'lucide-react';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState } from '@/components/ux/states';
import { SkeletonList } from '@/components/ux/skeleton';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { MotionList } from '@/components/ux/motion-list';
import { StatCard } from '@/components/ux/stat-card';
import { StatGrid } from '@/components/ux/stat-grid';
import type { WorkspaceRole } from '@/lib/workspace-context';

const LABEL = 'mb-1.5 block text-sm font-medium text-foreground';

const STATUS_VARIANTS = {
  active: 'success',
  suspended: 'destructive',
  pending: 'warning',
} as const;

interface Member {
  id: string;
  workspace_id: string;
  user_id: string;
  role: WorkspaceRole;
  status: 'active' | 'suspended' | 'pending';
  invite_email: string | null;
  joined_at: string;
  profile?: {
    full_name: string | null;
    email: string | null;
    avatar_url: string | null;
  } | null;
}

function TeamPageInner() {
  const { user, profile } = useAuth();
  const { workspace, role, canDo } = useWorkspace();
  const { toast } = useToast();
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>('content_creator');
  const [inviting, setInviting] = useState(false);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [inviteEmailError, setInviteEmailError] = useState<string | null>(null);
  const emailConnected = useEmailConnected();
  const [actionMemberId, setActionMemberId] = useState<string | null>(null);
  const [confirmMember, setConfirmMember] = useState<Member | null>(null);
  const [removing, setRemoving] = useState(false);

  const canManage = canDo('manage_members');
  const invitations = useInvitations(workspace?.id, canManage);

  const loadMembers = async () => {
    if (!workspace) return;
    const { data, error } = await supabase
      .from('workspace_members')
      .select('*')
      .eq('workspace_id', workspace.id)
      .order('joined_at', { ascending: false });

    if (error || !data) {
      showError('Could not load members', error?.message ?? 'Unknown error');
      setMembers([]);
      setLoading(false);
      return;
    }

    // Fetch profiles for each member
    const userIds = data.map((m: any) => m.user_id).filter(Boolean);
    const { data: profiles } = await supabase
      .rpc('get_teammate_profiles', { p_user_ids: userIds });

    const profileMap = Object.fromEntries((profiles ?? []).map((p: any) => [p.id, p]));

    setMembers(
      data.map((m: any) => ({
        ...m,
        profile: profileMap[m.user_id] ?? null,
      }))
    );
    setLoading(false);
  };

  useEffect(() => { loadMembers(); }, [workspace]);

  const showError = (title: string, description: string) =>
    toast({ title, description, variant: 'destructive' });

  const closeInvite = (open: boolean) => {
    setInviteOpen(open);
    if (!open) { setInviteLink(null); setInviteEmail(''); }
  };

  const handleInvite = async () => {
    if (!workspace || !inviteEmail.trim()) return;
    setInviting(true);
    const { link, error, emailError } = await invitations.invite(inviteEmail, inviteRole);
    setInviting(false);
    if (error) { showError('Could not create the invitation', error); return; }
    setInviteEmailError(emailError);
    setInviteLink(link);
    setInviteOpen(true);
  };

  const handleCopyLink = async () => {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
      toast({ title: 'Link copied', variant: 'success' });
    } catch {
      showError('Could not copy', 'Select the link and copy it by hand.');
    }
  };

  const handleCancelInvite = async (id: string) => {
    const error = await invitations.cancel(id);
    if (error) showError('Could not cancel the invitation', error);
    else toast({ title: 'Invitation cancelled', variant: 'success' });
  };

  const handleSuspend = async (memberId: string, current: string) => {
    const error = await updateMember(memberId, { status: current === 'active' ? 'suspended' : 'active' });
    if (error) showError('Could not change the member status', error);
    setActionMemberId(null);
    loadMembers();
  };

  const handleRemove = async (memberId: string) => {
    const error = await removeMember(memberId);
    if (error) showError('Could not remove the member', error);
    setActionMemberId(null);
    loadMembers();
  };

  const confirmRemove = async () => {
    if (!confirmMember || removing) return;
    setRemoving(true);
    try {
      await handleRemove(confirmMember.id);
    } finally {
      setRemoving(false);
      setConfirmMember(null);
    }
  };

  const handleRoleChange = async (memberId: string, newRole: WorkspaceRole) => {
    const error = await updateMember(memberId, { role: newRole });
    if (error) showError('Could not change the role', error);
    loadMembers();
  };

  const filtered = members.filter((m) => {
    const name = m.profile?.full_name ?? m.invite_email ?? '';
    return name.toLowerCase().includes(search.toLowerCase());
  });

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Team"
        description="Manage your workspace members, roles and permissions."
        actions={canManage && (
          <Button onClick={() => setInviteOpen(true)}>
            <Plus className="mr-2 h-4 w-4" /> Invite Member
          </Button>
        )}
      />

      {/* Stats */}
      <StatGrid columns={4} className="mb-6">
        {(['admin','manager','content_creator','client'] as WorkspaceRole[]).map((r) => {
          const count = members.filter((m) => m.role === r && m.status === 'active').length;
          return <StatCard key={r} label={ROLE_LABELS[r]} value={count} loading={loading} />;
        })}
      </StatGrid>

      {/* Search */}
      <div className="mb-6 flex items-center gap-3">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            placeholder="Search members..."
            aria-label="Search members"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Button variant="outline" size="icon" aria-label="Refresh" title="Refresh" onClick={() => { loadMembers(); invitations.reload(); }}>
          <RefreshCw className="h-4 w-4" />
        </Button>
      </div>

      {/* Members table */}
      <Card>
        <CardContent className="p-0">
          <LoadingSwap loading={loading} skeleton={<div role="status" aria-label="Loading members"><SkeletonList /></div>}>
          {filtered.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No team members found."
              actionLabel={canManage ? 'Invite first member' : undefined}
              onAction={() => setInviteOpen(true)}
            />
          ) : (
            <MotionList as="ul" className="divide-y divide-border/70">
              {filtered.map((member) => {
                const initials = member.profile?.full_name
                  ? member.profile.full_name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)
                  : (member.invite_email?.[0] ?? '?').toUpperCase();
                const rColors = ROLE_COLORS[member.role];
                const isCurrentUser = member.user_id === user?.id;
                const isOwnerRow = member.user_id === workspace?.owner_id;
                const isOpen = actionMemberId === member.id;

                return (
                  <li key={member.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4 transition-colors hover:bg-muted/50 sm:px-6">
                    <div className="flex min-w-0 flex-1 basis-60 items-center gap-3">
                      <Avatar className="h-10 w-10 flex-shrink-0">
                        <AvatarFallback className="bg-accent text-sm font-semibold text-accent-foreground">{initials}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {member.profile?.full_name ?? member.invite_email ?? (member.status === 'pending' ? 'Pending User' : 'Team member')}
                          {isCurrentUser && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span>}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">{member.profile?.email ?? member.invite_email ?? '—'}</p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap sm:gap-3">
                      <div className="sm:w-40">
                      {canManage && !isCurrentUser && !isOwnerRow ? (
                        <Select value={member.role} onValueChange={(v) => handleRoleChange(member.id, v as WorkspaceRole)}>
                          <SelectTrigger aria-label="Role" className={`w-40 text-xs font-semibold ${rColors.bg} ${rColors.text} ${rColors.border}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {(['admin','manager','content_creator','client'] as WorkspaceRole[]).map((r) => (
                              <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <Badge variant="outline" className={`${rColors.bg} ${rColors.text} ${rColors.border}`}>
                          {isOwnerRow ? 'Owner' : ROLE_LABELS[member.role]}
                        </Badge>
                      )}
                      </div>

                      <div className="sm:w-24">
                        <Badge variant={STATUS_VARIANTS[member.status]} className="capitalize">{member.status}</Badge>
                      </div>

                      <span className="hidden w-24 text-right text-xs text-muted-foreground sm:block">
                        {new Date(member.joined_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                      </span>

                      {canManage && (isCurrentUser || isOwnerRow) && <span className="hidden w-10 sm:block" aria-hidden="true" />}
                      {canManage && !isCurrentUser && !isOwnerRow && (
                        <div className="relative">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Member actions"
                            aria-expanded={isOpen}
                            onClick={() => setActionMemberId(isOpen ? null : member.id)}
                          >
                            <MoreHorizontal className="h-5 w-5" />
                          </Button>
                          {isOpen && (
                            <div className="absolute right-0 top-full z-20 mt-1 w-44 rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-float animate-scale-in">
                              <button
                                onClick={() => handleSuspend(member.id, member.status)}
                                className="flex h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-sm transition-colors hover:bg-accent"
                              >
                                {member.status === 'active' ? <UserX className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
                                {member.status === 'active' ? 'Suspend' : 'Reinstate'}
                              </button>
                              <button
                                onClick={() => { setActionMemberId(null); setConfirmMember(member); }}
                                className="flex h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-sm text-destructive transition-colors hover:bg-destructive-soft"
                              >
                                <UserX className="h-4 w-4" /> Remove
                              </button>
                            </div>
                          )}
                        </div>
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

      {/* Pending invitations */}
      {canManage && (invitations.error || invitations.invitations.length > 0) && (
        <Card className="mt-6">
          <CardHeader className="border-b border-border/70 px-4 py-4 sm:px-6">
            <CardTitle>Pending invitations</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {invitations.error ? (
              <p role="alert" className="px-4 py-4 text-sm text-destructive sm:px-6">Could not load invitations: {invitations.error}</p>
            ) : (
              <MotionList as="ul" className="divide-y divide-border/70">
                {invitations.invitations.map((inv) => {
                  const expired = new Date(inv.expires_at) < new Date();
                  const colors = ROLE_COLORS[inv.role];
                  return (
                    <li key={inv.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4 sm:px-6">
                      <div className="min-w-0 flex-1 basis-52">
                        <p className="truncate text-sm font-semibold text-foreground">{inv.invite_email}</p>
                        <p className={`text-xs ${expired ? 'text-destructive' : 'text-muted-foreground'}`}>
                          {expired ? 'Expired' : 'Expires'} {new Date(inv.expires_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </p>
                      </div>
                      <Badge variant="outline" className={`${colors.bg} ${colors.text} ${colors.border}`}>
                        {ROLE_LABELS[inv.role]}
                      </Badge>
                      <Button variant="outline" onClick={() => handleCancelInvite(inv.id)}>
                        Cancel
                      </Button>
                    </li>
                  );
                })}
              </MotionList>
            )}
          </CardContent>
        </Card>
      )}

      <AlertDialog open={confirmMember !== null} onOpenChange={(open) => { if (!open && !removing) setConfirmMember(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this member?</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              {confirmMember?.profile?.full_name ?? confirmMember?.profile?.email ?? confirmMember?.invite_email ?? 'This person'} will lose access to this workspace.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); confirmRemove(); }}
              disabled={removing}
              className="bg-destructive text-destructive-foreground hover:bg-destructive-hover"
            >
              {removing ? 'Removing...' : 'Remove member'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Invite Dialog */}
      <Dialog open={inviteOpen} onOpenChange={closeInvite}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Invite team member</DialogTitle>
          </DialogHeader>
          {inviteLink ? (
            <div className="mt-2 space-y-4">
              <p className="break-words text-sm leading-relaxed text-muted-foreground">
                {inviteEmailError ? (
                  <>Send this link to <strong className="text-foreground">{inviteEmail.trim()}</strong> yourself. {inviteEmailError}</>
                ) : (
                  <>We emailed this link to <strong className="text-foreground">{inviteEmail.trim()}</strong>. You can also copy it here.</>
                )}
              </p>
              <div className="flex gap-2">
                <Input readOnly value={inviteLink} onFocus={(e) => e.target.select()} aria-label="Invitation link"
                  className="font-mono text-xs" />
                <Button onClick={handleCopyLink}>
                  <Copy className="mr-2 h-4 w-4" /> Copy
                </Button>
              </div>
              <p className="rounded-xl bg-accent p-4 text-sm leading-relaxed text-accent-foreground">
                This link is shown only once and works only for that email address. If you lose it, invite the person again to get a new link.
              </p>
              <Button variant="outline" className="w-full" onClick={() => closeInvite(false)}>Done</Button>
            </div>
          ) : (
            <div className="mt-2 space-y-4">
              <div>
                <label htmlFor="invite-email" className={LABEL}>Email address</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input
                    id="invite-email"
                    type="email"
                    placeholder="teammate@company.com"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    className="pl-9"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="invite-role" className={LABEL}>Role</label>
                <Select value={inviteRole} onValueChange={(v) => setInviteRole(v as WorkspaceRole)}>
                  <SelectTrigger id="invite-role">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {invitableRoles(role).map((r) => (
                      <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <p className="rounded-xl bg-accent p-4 text-sm leading-relaxed text-accent-foreground">
                <strong>{ROLE_LABELS[inviteRole]}</strong> permissions will apply once the person accepts. {emailConnected ? 'We email the invitation, and you also get a link to share.' : 'You get a link to share; no email is sent yet.'}
              </p>
              <div className="flex gap-3 pt-1">
                <Button variant="outline" className="flex-1" onClick={() => closeInvite(false)}>Cancel</Button>
                <Button
                  className="flex-1"
                  pending={inviting}
                  onClick={handleInvite}
                  disabled={!inviteEmail.trim() || inviting}
                >
                  Create Invite Link
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}

export default function TeamPage() {
  return (
    <RouteGuard require="manage_members">
      <TeamPageInner />
    </RouteGuard>
  );
}
