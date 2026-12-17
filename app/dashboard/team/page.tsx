'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace, useInvitations, updateMember, removeMember } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/hooks/use-toast';
import { RouteGuard } from '@/components/route-guard';
import { useEmailConnected } from '@/lib/email';
import { ROLE_LABELS, ROLE_COLORS } from '@/lib/permissions';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  Users, Plus, Search, MoreHorizontal, Mail, Shield,
  UserX, RefreshCw, Activity, Clock, CheckCircle2, Copy
} from 'lucide-react';
import type { WorkspaceRole } from '@/lib/workspace-context';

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
      toast({ title: 'Link copied' });
    } catch {
      showError('Could not copy', 'Select the link and copy it by hand.');
    }
  };

  const handleCancelInvite = async (id: string) => {
    const error = await invitations.cancel(id);
    if (error) showError('Could not cancel the invitation', error);
    else toast({ title: 'Invitation cancelled' });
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

  const handleRoleChange = async (memberId: string, newRole: WorkspaceRole) => {
    const error = await updateMember(memberId, { role: newRole });
    if (error) showError('Could not change the role', error);
    loadMembers();
  };

  const filtered = members.filter((m) => {
    const name = m.profile?.full_name ?? m.invite_email ?? '';
    return name.toLowerCase().includes(search.toLowerCase());
  });

  const statusColors = {
    active: 'bg-green-50 text-green-700 border-green-200',
    suspended: 'bg-red-50 text-red-700 border-red-200',
    pending: 'bg-yellow-50 text-yellow-700 border-yellow-200',
  };

  return (
    <div className="p-6 lg:p-8 max-w-6xl animate-fade-in">
      {/* Header */}
      <div className="flex items-start justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Users className="w-6 h-6 text-blue-600" /> Team
          </h1>
          <p className="text-gray-500 mt-1 text-sm">Manage your workspace members, roles and permissions.</p>
        </div>
        {canManage && (
          <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" onClick={() => setInviteOpen(true)}>
            <Plus className="w-4 h-4 mr-1.5" /> Invite Member
          </Button>
        )}
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
        {(['admin','manager','content_creator','client'] as WorkspaceRole[]).map((r) => {
          const count = members.filter((m) => m.role === r && m.status === 'active').length;
          const colors = ROLE_COLORS[r];
          return (
            <Card key={r} className="border-gray-100 shadow-none">
              <CardContent className="p-4">
                <p className="text-xl font-bold text-gray-900">{count}</p>
                <Badge className={`text-[10px] mt-1 border ${colors.bg} ${colors.text} ${colors.border}`}>
                  {ROLE_LABELS[r]}
                </Badge>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Search */}
      <div className="flex items-center gap-3 mb-4">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search members..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-9 border-gray-200 text-sm"
          />
        </div>
        <Button variant="outline" size="sm" onClick={() => { loadMembers(); invitations.reload(); }} className="h-9 border-gray-200">
          <RefreshCw className="w-3.5 h-3.5" />
        </Button>
      </div>

      {/* Members table */}
      <Card className="border-gray-100 shadow-none">
        <CardContent className="p-0">
          {loading ? (
            <div className="flex justify-center py-16">
              <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <Users className="w-10 h-10 text-gray-200 mb-3" />
              <p className="text-sm text-gray-500">No team members found.</p>
              {canManage && (
                <Button size="sm" className="mt-3 bg-blue-600 hover:bg-blue-700 text-white h-8" onClick={() => setInviteOpen(true)}>
                  <Plus className="w-3.5 h-3.5 mr-1" /> Invite first member
                </Button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-gray-50">
              {filtered.map((member) => {
                const initials = member.profile?.full_name
                  ? member.profile.full_name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)
                  : (member.invite_email?.[0] ?? '?').toUpperCase();
                const rColors = ROLE_COLORS[member.role];
                const isCurrentUser = member.user_id === user?.id;
                const isOwnerRow = member.user_id === workspace?.owner_id;
                const isOpen = actionMemberId === member.id;

                return (
                  <div key={member.id} className="flex items-center gap-4 px-5 py-3.5 hover:bg-gray-50 transition-colors">
                    <Avatar className="w-9 h-9 flex-shrink-0">
                      <AvatarFallback className="bg-blue-100 text-blue-700 text-xs font-semibold">{initials}</AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-900 truncate">
                        {member.profile?.full_name ?? member.invite_email ?? (member.status === 'pending' ? 'Pending User' : 'Team member')}
                        {isCurrentUser && <span className="ml-1.5 text-[10px] text-gray-400">(you)</span>}
                      </p>
                      <p className="text-xs text-gray-400 truncate">{member.profile?.email ?? member.invite_email ?? '—'}</p>
                    </div>

                    {/* Role */}
                    {canManage && !isCurrentUser && !isOwnerRow ? (
                      <Select value={member.role} onValueChange={(v) => handleRoleChange(member.id, v as WorkspaceRole)}>
                        <SelectTrigger className={`h-7 text-[11px] font-semibold border rounded-lg px-2 w-36 ${rColors.bg} ${rColors.text} ${rColors.border}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(['admin','manager','content_creator','client'] as WorkspaceRole[]).map((r) => (
                            <SelectItem key={r} value={r} className="text-xs">{ROLE_LABELS[r]}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <Badge className={`text-[10px] border ${rColors.bg} ${rColors.text} ${rColors.border}`}>
                        {isOwnerRow ? 'Owner' : ROLE_LABELS[member.role]}
                      </Badge>
                    )}

                    <Badge className={`text-[10px] border ${statusColors[member.status]}`}>
                      {member.status}
                    </Badge>

                    <span className="text-xs text-gray-400 hidden sm:block">
                      {new Date(member.joined_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>

                    {canManage && !isCurrentUser && !isOwnerRow && (
                      <div className="relative">
                        <button
                          onClick={() => setActionMemberId(isOpen ? null : member.id)}
                          className="p-1.5 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>
                        {isOpen && (
                          <div className="absolute right-0 top-full mt-1 bg-white border border-gray-100 rounded-xl shadow-lg z-20 py-1 w-36">
                            <button
                              onClick={() => handleSuspend(member.id, member.status)}
                              className="w-full text-left px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2"
                            >
                              {member.status === 'active' ? <UserX className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                              {member.status === 'active' ? 'Suspend' : 'Reinstate'}
                            </button>
                            <button
                              onClick={() => handleRemove(member.id)}
                              className="w-full text-left px-3 py-1.5 text-xs text-red-600 hover:bg-red-50 flex items-center gap-2"
                            >
                              <UserX className="w-3.5 h-3.5" /> Remove
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Pending invitations */}
      {canManage && (invitations.error || invitations.invitations.length > 0) && (
        <Card className="border-gray-100 shadow-none mt-6">
          <CardHeader className="px-5 py-4 border-b border-gray-50">
            <CardTitle className="text-sm font-semibold text-gray-900">Pending Invitations</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {invitations.error ? (
              <p className="px-5 py-3.5 text-xs text-red-600">Could not load invitations: {invitations.error}</p>
            ) : (
              <div className="divide-y divide-gray-50">
                {invitations.invitations.map((inv) => {
                  const expired = new Date(inv.expires_at) < new Date();
                  const colors = ROLE_COLORS[inv.role];
                  return (
                    <div key={inv.id} className="flex items-center gap-4 px-5 py-3.5">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-gray-900 truncate">{inv.invite_email}</p>
                        <p className={`text-xs ${expired ? 'text-red-600' : 'text-gray-400'}`}>
                          {expired ? 'Expired' : 'Expires'} {new Date(inv.expires_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </p>
                      </div>
                      <Badge className={`text-[10px] border ${colors.bg} ${colors.text} ${colors.border}`}>
                        {ROLE_LABELS[inv.role]}
                      </Badge>
                      <Button variant="outline" size="sm" className="h-7 border-gray-200 text-xs" onClick={() => handleCancelInvite(inv.id)}>
                        Cancel
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Invite Dialog */}
      <Dialog open={inviteOpen} onOpenChange={closeInvite}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Invite Team Member</DialogTitle>
          </DialogHeader>
          {inviteLink ? (
            <div className="space-y-4 mt-2">
              <p className="text-sm text-gray-600">
                {inviteEmailError ? (
                  <>Send this link to <strong>{inviteEmail.trim()}</strong> yourself. {inviteEmailError}</>
                ) : (
                  <>We emailed this link to <strong>{inviteEmail.trim()}</strong>. You can also copy it here.</>
                )}
              </p>
              <div className="flex gap-2">
                <Input readOnly value={inviteLink} onFocus={(e) => e.target.select()} aria-label="Invitation link"
                  className="h-10 border-gray-200 text-xs font-mono" />
                <Button className="h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleCopyLink}>
                  <Copy className="w-3.5 h-3.5 mr-1.5" /> Copy
                </Button>
              </div>
              <div className="p-3 bg-blue-50 rounded-lg">
                <p className="text-xs text-blue-700">
                  This link is shown only once and works only for that email address. If you lose it, invite the person again to get a new link.
                </p>
              </div>
              <Button variant="outline" className="w-full h-10 border-gray-200" onClick={() => closeInvite(false)}>Done</Button>
            </div>
          ) : (
          <div className="space-y-4 mt-2">
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Email Address</label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  type="email"
                  placeholder="teammate@company.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  className="pl-9 h-10 border-gray-200"
                />
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Role</label>
              <Select value={inviteRole} onValueChange={(v) => setInviteRole(v as WorkspaceRole)}>
                <SelectTrigger className="h-10 border-gray-200">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(['manager','content_creator','client'] as WorkspaceRole[]).map((r) => (
                    <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="p-3 bg-blue-50 rounded-lg">
              <p className="text-xs text-blue-700">
                <strong>{ROLE_LABELS[inviteRole]}</strong> permissions will apply once the person accepts. {emailConnected ? 'We email the invitation, and you also get a link to share.' : 'You get a link to share; no email is sent yet.'}
              </p>
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => closeInvite(false)}>Cancel</Button>
              <Button
                className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white"
                onClick={handleInvite}
                disabled={!inviteEmail.trim() || inviting}
              >
                {inviting ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : 'Create Invite Link'}
              </Button>
            </div>
          </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function TeamPage() {
  return (
    <RouteGuard require="manage_members">
      <TeamPageInner />
    </RouteGuard>
  );
}
