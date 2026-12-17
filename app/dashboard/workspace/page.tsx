'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace, useInvitations, updateMember, removeMember } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/hooks/use-toast';
import { useEmailConnected } from '@/lib/email';
import { ROLE_LABELS, ROLE_COLORS } from '@/lib/permissions';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  Settings, Save, Globe, Building, Clock, Users, MapPin,
  Zap, Shield, AlertTriangle, Palette, Trash2, RefreshCw,
  CreditCard, Key, Puzzle, Mail, Search, UserPlus,
  UserX, CheckCircle2, MoreHorizontal, ChevronRight, Copy,
} from 'lucide-react';
import type { WorkspaceRole } from '@/lib/workspace-context';

const TIMEZONES = [
  'UTC', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
  'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Asia/Kolkata', 'Asia/Singapore',
  'Asia/Tokyo', 'Australia/Sydney',
];

const INDUSTRIES = [
  'Technology', 'Marketing & Advertising', 'Healthcare', 'Finance', 'E-commerce',
  'Education', 'Real Estate', 'Hospitality', 'Media & Entertainment', 'Fashion',
  'Food & Beverage', 'Non-profit', 'Other',
];

const COUNTRIES = [
  'India', 'United States', 'United Kingdom', 'Canada', 'Australia',
  'Germany', 'France', 'Singapore', 'UAE', 'Other',
];

const BRAND_COLORS = [
  '#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6',
  '#06B6D4', '#EC4899', '#6366F1', '#14B8A6', '#F97316',
];

type Tab = 'profile' | 'branding' | 'members' | 'billing' | 'danger';

interface Member {
  id: string;
  user_id: string;
  role: WorkspaceRole;
  status: 'active' | 'suspended' | 'pending';
  invite_email: string | null;
  joined_at: string;
  profile?: { full_name: string | null; email: string | null } | null;
}

export default function WorkspaceSettingsPage() {
  const { user } = useAuth();
  const { workspace, role, refreshWorkspace, canDo } = useWorkspace();
  const { toast } = useToast();
  const router = useRouter();

  const [tab, setTab] = useState<Tab>('profile');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [memberCount, setMemberCount] = useState(0);

  const isOwner = workspace?.owner_id === user?.id || role === 'admin' || role === 'master_admin';

  // Profile form
  const [profile, setProfile] = useState({
    name: '', website: '', industry: '', timezone: 'UTC', country: '', description: '',
  });

  // Branding form
  const [branding, setBranding] = useState({ logo_url: '', brand_color: '#3B82F6' });

  // Members state
  const [members, setMembers] = useState<Member[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>('content_creator');
  const [inviting, setInviting] = useState(false);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [inviteEmailError, setInviteEmailError] = useState<string | null>(null);
  const emailConnected = useEmailConnected();
  const [actionMemberId, setActionMemberId] = useState<string | null>(null);
  const canManage = canDo('manage_members');
  const invitations = useInvitations(workspace?.id, canManage && tab === 'members');

  // Danger zone
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [leaveConfirm, setLeaveConfirm] = useState('');
  const [dangerBusy, setDangerBusy] = useState(false);

  useEffect(() => { setDeleteConfirm(''); setLeaveConfirm(''); }, [workspace?.id]);

  useEffect(() => {
    if (!workspace) return;
    setProfile({
      name: workspace.name,
      website: workspace.website ?? '',
      industry: workspace.industry ?? '',
      timezone: workspace.timezone ?? 'UTC',
      country: (workspace as any).country ?? '',
      description: (workspace as any).description ?? '',
    });
    setBranding({
      logo_url: workspace.logo_url ?? '',
      brand_color: (workspace as any).brand_color ?? '#3B82F6',
    });
    supabase.from('workspace_members').select('id', { count: 'exact' })
      .eq('workspace_id', workspace.id).eq('status', 'active')
      .then(({ count }) => setMemberCount(count ?? 0));
  }, [workspace]);

  useEffect(() => {
    if (tab === 'members') loadMembers();
  }, [tab, workspace]);

  const loadMembers = async () => {
    if (!workspace) return;
    setMembersLoading(true);
    const { data, error } = await supabase
      .from('workspace_members')
      .select('*')
      .eq('workspace_id', workspace.id)
      .order('joined_at', { ascending: false });

    if (error || !data) {
      showError('Could not load members', error?.message ?? 'Unknown error');
      setMembers([]);
      setMembersLoading(false);
      return;
    }
    const userIds = data.map((m: any) => m.user_id).filter(Boolean);
    const { data: profiles } = await supabase
      .rpc('get_teammate_profiles', { p_user_ids: userIds });
    const profileMap = Object.fromEntries((profiles ?? []).map((p: any) => [p.id, p]));
    setMembers(data.map((m: any) => ({ ...m, profile: profileMap[m.user_id] ?? null })));
    setMembersLoading(false);
  };

  const handleSaveProfile = async () => {
    if (!workspace || !profile.name.trim()) return;
    setSaving(true);
    const { error } = await supabase.from('workspaces').update({
      name: profile.name,
      website: profile.website || null,
      industry: profile.industry || null,
      timezone: profile.timezone,
      country: profile.country || null,
      description: profile.description || null,
      updated_at: new Date().toISOString(),
    }).eq('id', workspace.id);
    setSaving(false);
    if (!error) {
      setSaved(true);
      await refreshWorkspace();
      setTimeout(() => setSaved(false), 2500);
    } else {
      showError('Could not save changes', error.message);
    }
  };

  const handleSaveBranding = async () => {
    if (!workspace) return;
    setSaving(true);
    const { error } = await supabase.from('workspaces').update({
      logo_url: branding.logo_url || null,
      brand_color: branding.brand_color,
      updated_at: new Date().toISOString(),
    }).eq('id', workspace.id);
    setSaving(false);
    if (!error) {
      setSaved(true);
      await refreshWorkspace();
      setTimeout(() => setSaved(false), 2500);
    } else {
      showError('Could not save changes', error.message);
    }
  };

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

  const isConfirmed = (typed: string) => typed.trim() !== '' && typed.trim() === workspace?.name.trim();

  const handleLeave = async () => {
    if (!workspace || !user || workspace.owner_id === user.id || !isConfirmed(leaveConfirm)) return;
    setDangerBusy(true);
    const { data, error } = await supabase.from('workspace_members').delete()
      .eq('workspace_id', workspace.id).eq('user_id', user.id).select('id');
    if (error || !data?.length) {
      setDangerBusy(false);
      showError('Could not leave the workspace', error?.message ?? 'You are not a member of this workspace.');
      return;
    }
    toast({ title: `You left ${workspace.name}` });
    await refreshWorkspace();
    setDangerBusy(false);
    router.push('/dashboard');
  };

  const handleDelete = async () => {
    if (!workspace || !user || workspace.owner_id !== user.id || !isConfirmed(deleteConfirm)) return;
    setDangerBusy(true);
    const { data, error } = await supabase.from('workspaces').delete().eq('id', workspace.id).select('id');
    if (error || !data?.length) {
      setDangerBusy(false);
      showError('Could not delete the workspace', error?.message ?? 'You do not have permission to delete this workspace.');
      return;
    }
    toast({ title: `${workspace.name} was deleted` });
    await refreshWorkspace();
    setDangerBusy(false);
    router.push('/dashboard');
  };

  if (!workspace) {
    return (
      <div className="p-8 flex justify-center">
        <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const filteredMembers = members.filter((m) => {
    const name = m.profile?.full_name ?? m.invite_email ?? '';
    return name.toLowerCase().includes(memberSearch.toLowerCase());
  });

  const statusColors: Record<string, string> = {
    active: 'bg-green-50 text-green-700 border-green-200',
    suspended: 'bg-red-50 text-red-700 border-red-200',
    pending: 'bg-yellow-50 text-yellow-700 border-yellow-200',
  };

  const tabs: { id: Tab; label: string; icon: React.ElementType }[] = [
    { id: 'profile',  label: 'Workspace Profile', icon: Building },
    { id: 'branding', label: 'Branding',           icon: Palette },
    { id: 'members',  label: 'Members',            icon: Users },
    { id: 'billing',  label: 'Billing',            icon: CreditCard },
    { id: 'danger',   label: 'Danger Zone',        icon: AlertTriangle },
  ];

  const SaveBtn = ({ onClick }: { onClick: () => void }) =>
    isOwner ? (
      <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white min-w-28" onClick={onClick} disabled={saving}>
        {saving
          ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
          : saved ? '✓ Saved'
          : <><Save className="w-3.5 h-3.5 mr-1.5" />Save Changes</>
        }
      </Button>
    ) : null;

  return (
    <div className="p-6 lg:p-8 max-w-5xl animate-fade-in">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
          <Settings className="w-6 h-6 text-blue-600" /> Workspace Settings
        </h1>
        <p className="text-gray-500 mt-1 text-sm">{workspace.name} — manage your workspace configuration.</p>
      </div>

      <div className="flex gap-6">
        {/* Sidebar tabs */}
        <aside className="w-48 flex-shrink-0">
          <nav className="space-y-0.5">
            {tabs.map((t) => {
              const active = tab === t.id;
              const isDanger = t.id === 'danger';
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors text-left ${
                    active
                      ? isDanger ? 'bg-red-50 text-red-700' : 'bg-blue-50 text-blue-700'
                      : isDanger ? 'text-red-500 hover:bg-red-50' : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                  }`}
                >
                  <t.icon className={`w-4 h-4 flex-shrink-0 ${active ? (isDanger ? 'text-red-600' : 'text-blue-600') : isDanger ? 'text-red-400' : 'text-gray-400'}`} />
                  {t.label}
                  {t.id === 'members' && memberCount > 0 && (
                    <span className="ml-auto text-[10px] font-semibold bg-gray-100 text-gray-500 rounded-full px-1.5 py-0.5">{memberCount}</span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Tab content */}
        <div className="flex-1 min-w-0">

          {/* ── Profile ─────────────────────────────────────────── */}
          {tab === 'profile' && (
            <div className="space-y-5">
              <Card className="border-gray-100 shadow-none">
                <CardHeader className="px-5 py-4 border-b border-gray-50">
                  <CardTitle className="text-sm font-semibold text-gray-900">Workspace Profile</CardTitle>
                </CardHeader>
                <CardContent className="p-5 space-y-4">
                  <div>
                    <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Workspace Name *</label>
                    <Input value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                      placeholder="My Agency" className="h-10 border-gray-200" disabled={!isOwner} />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Description</label>
                    <Textarea value={profile.description} onChange={(e) => setProfile({ ...profile, description: e.target.value })}
                      placeholder="Brief description of your workspace..." className="border-gray-200 resize-none text-sm" rows={2} disabled={!isOwner} />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-semibold text-gray-700 mb-1.5 block"><Globe className="w-3.5 h-3.5 inline mr-1" />Website</label>
                      <Input value={profile.website} onChange={(e) => setProfile({ ...profile, website: e.target.value })}
                        placeholder="https://myagency.com" className="h-10 border-gray-200 text-sm" disabled={!isOwner} />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-gray-700 mb-1.5 block"><Building className="w-3.5 h-3.5 inline mr-1" />Industry</label>
                      <Select value={profile.industry} onValueChange={(v) => setProfile({ ...profile, industry: v })} disabled={!isOwner}>
                        <SelectTrigger className="h-10 border-gray-200 text-sm"><SelectValue placeholder="Select..." /></SelectTrigger>
                        <SelectContent>{INDUSTRIES.map((i) => <SelectItem key={i} value={i}>{i}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-semibold text-gray-700 mb-1.5 block"><MapPin className="w-3.5 h-3.5 inline mr-1" />Country</label>
                      <Select value={profile.country} onValueChange={(v) => setProfile({ ...profile, country: v })} disabled={!isOwner}>
                        <SelectTrigger className="h-10 border-gray-200 text-sm"><SelectValue placeholder="Select..." /></SelectTrigger>
                        <SelectContent>{COUNTRIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-gray-700 mb-1.5 block"><Clock className="w-3.5 h-3.5 inline mr-1" />Timezone</label>
                      <Select value={profile.timezone} onValueChange={(v) => setProfile({ ...profile, timezone: v })} disabled={!isOwner}>
                        <SelectTrigger className="h-10 border-gray-200 text-sm"><SelectValue /></SelectTrigger>
                        <SelectContent>{TIMEZONES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Read-only details */}
              <Card className="border-gray-100 shadow-none">
                <CardHeader className="px-5 py-4 border-b border-gray-50">
                  <CardTitle className="text-sm font-semibold text-gray-900">Workspace Details</CardTitle>
                </CardHeader>
                <CardContent className="p-5 space-y-2">
                  {[
                    { label: 'Workspace ID', value: workspace.id, mono: true },
                    { label: 'Plan', value: workspace.plan ?? 'free' },
                    { label: 'Owner', value: workspace.owner_id === user?.id ? 'You' : workspace.owner_id },
                    { label: 'Created', value: new Date(workspace.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) },
                  ].map((item) => (
                    <div key={item.label} className="flex items-center justify-between py-1.5 border-b border-gray-50 last:border-0">
                      <span className="text-xs text-gray-500">{item.label}</span>
                      <span className={`text-xs text-gray-900 ${item.mono ? 'font-mono bg-gray-50 px-2 py-0.5 rounded' : 'font-medium'}`}>{item.value}</span>
                    </div>
                  ))}
                </CardContent>
              </Card>

              <div className="flex justify-end"><SaveBtn onClick={handleSaveProfile} /></div>
            </div>
          )}

          {/* ── Branding ────────────────────────────────────────── */}
          {tab === 'branding' && (
            <div className="space-y-5">
              <Card className="border-gray-100 shadow-none">
                <CardHeader className="px-5 py-4 border-b border-gray-50">
                  <CardTitle className="text-sm font-semibold text-gray-900">Branding</CardTitle>
                </CardHeader>
                <CardContent className="p-5 space-y-5">
                  {/* Live preview */}
                  <div className="flex items-center gap-4 p-4 bg-gray-50 rounded-xl border border-gray-100">
                    <div
                      className="w-12 h-12 rounded-xl flex items-center justify-center text-white font-bold text-lg flex-shrink-0 overflow-hidden"
                      style={{ backgroundColor: branding.brand_color }}
                    >
                      {branding.logo_url
                        ? <img src={branding.logo_url} alt="" className="w-full h-full object-cover rounded-xl" />
                        : workspace.name.slice(0, 2).toUpperCase()
                      }
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-900">{workspace.name}</p>
                      <p className="text-xs text-gray-400">{profile.industry || 'No industry'}</p>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Logo URL</label>
                    <Input value={branding.logo_url} onChange={(e) => setBranding({ ...branding, logo_url: e.target.value })}
                      placeholder="https://yourcompany.com/logo.png" className="h-10 border-gray-200 text-sm" disabled={!isOwner} />
                    <p className="text-xs text-gray-400 mt-1">Paste a direct URL to your logo image (PNG, SVG recommended).</p>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-gray-700 mb-2 block">Brand Color</label>
                    <div className="flex items-center gap-2 flex-wrap">
                      {BRAND_COLORS.map((c) => (
                        <button key={c} onClick={() => isOwner && setBranding({ ...branding, brand_color: c })}
                          className={`w-7 h-7 rounded-lg transition-transform hover:scale-110 ${branding.brand_color === c ? 'ring-2 ring-offset-2 ring-gray-400 scale-110' : ''} ${!isOwner ? 'opacity-50 cursor-not-allowed' : ''}`}
                          style={{ backgroundColor: c }} disabled={!isOwner} />
                      ))}
                      <div className="flex items-center gap-1.5 ml-1">
                        <input type="color" value={branding.brand_color} disabled={!isOwner}
                          onChange={(e) => setBranding({ ...branding, brand_color: e.target.value })}
                          className="w-7 h-7 rounded-lg border border-gray-200 cursor-pointer disabled:opacity-50" />
                        <span className="text-xs text-gray-400">Custom</span>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
              <div className="flex justify-end"><SaveBtn onClick={handleSaveBranding} /></div>
            </div>
          )}

          {/* ── Members ─────────────────────────────────────────── */}
          {tab === 'members' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="relative flex-1 max-w-xs">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <Input placeholder="Search members..." value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    className="pl-9 h-9 border-gray-200 text-sm" />
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => { loadMembers(); invitations.reload(); }} className="h-9 border-gray-200">
                    <RefreshCw className="w-3.5 h-3.5" />
                  </Button>
                  {canManage && (
                    <Button size="sm" className="h-9 bg-blue-600 hover:bg-blue-700 text-white" onClick={() => setInviteOpen(true)}>
                      <UserPlus className="w-3.5 h-3.5 mr-1.5" /> Invite
                    </Button>
                  )}
                </div>
              </div>

              <Card className="border-gray-100 shadow-none">
                <CardContent className="p-0">
                  {membersLoading ? (
                    <div className="flex justify-center py-12">
                      <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                    </div>
                  ) : filteredMembers.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-12 text-center">
                      <Users className="w-10 h-10 text-gray-200 mb-3" />
                      <p className="text-sm text-gray-500">No members found.</p>
                    </div>
                  ) : (
                    <div className="divide-y divide-gray-50">
                      {filteredMembers.map((member) => {
                        const initials = member.profile?.full_name
                          ? member.profile.full_name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)
                          : (member.invite_email?.[0] ?? '?').toUpperCase();
                        const rColors = ROLE_COLORS[member.role];
                        const isCurrentUser = member.user_id === user?.id;
                        const isOwnerRow = member.user_id === workspace.owner_id;
                        const isOpen = actionMemberId === member.id;
                        return (
                          <div key={member.id} className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50">
                            <Avatar className="w-8 h-8 flex-shrink-0">
                              <AvatarFallback className="bg-blue-100 text-blue-700 text-xs font-semibold">{initials}</AvatarFallback>
                            </Avatar>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-semibold text-gray-900 truncate">
                                {member.profile?.full_name ?? member.invite_email ?? (member.status === 'pending' ? 'Pending User' : 'Team member')}
                                {isCurrentUser && <span className="ml-1.5 text-[10px] text-gray-400">(you)</span>}
                              </p>
                              <p className="text-xs text-gray-400 truncate">{member.profile?.email ?? member.invite_email ?? '—'}</p>
                            </div>
                            {canManage && !isCurrentUser && !isOwnerRow ? (
                              <Select value={member.role} onValueChange={(v) => handleRoleChange(member.id, v as WorkspaceRole)}>
                                <SelectTrigger className={`h-7 text-[11px] font-semibold border rounded-lg px-2 w-36 ${rColors.bg} ${rColors.text} ${rColors.border}`}>
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {(['admin', 'manager', 'content_creator', 'client'] as WorkspaceRole[]).map((r) => (
                                    <SelectItem key={r} value={r} className="text-xs">{ROLE_LABELS[r]}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            ) : (
                              <Badge className={`text-[10px] border ${rColors.bg} ${rColors.text} ${rColors.border}`}>
                                {isOwnerRow ? 'Owner' : ROLE_LABELS[member.role]}
                              </Badge>
                            )}
                            <Badge className={`text-[10px] border ${statusColors[member.status]}`}>{member.status}</Badge>
                            {canManage && !isCurrentUser && !isOwnerRow && (
                              <div className="relative">
                                <button onClick={() => setActionMemberId(isOpen ? null : member.id)}
                                  className="p-1.5 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100">
                                  <MoreHorizontal className="w-4 h-4" />
                                </button>
                                {isOpen && (
                                  <div className="absolute right-0 top-full mt-1 bg-white border border-gray-100 rounded-xl shadow-lg z-20 py-1 w-36">
                                    <button onClick={() => handleSuspend(member.id, member.status)}
                                      className="w-full text-left px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2">
                                      {member.status === 'active' ? <UserX className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                                      {member.status === 'active' ? 'Deactivate' : 'Reinstate'}
                                    </button>
                                    <button onClick={() => handleRemove(member.id)}
                                      className="w-full text-left px-3 py-1.5 text-xs text-red-600 hover:bg-red-50 flex items-center gap-2">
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
                <Card className="border-gray-100 shadow-none">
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
            </div>
          )}

          {/* ── Billing ─────────────────────────────────────────── */}
          {tab === 'billing' && (
            <div className="space-y-4">
              <Card className="border-gray-100 shadow-none">
                <CardHeader className="px-5 py-4 border-b border-gray-50">
                  <CardTitle className="text-sm font-semibold text-gray-900">Billing & Plan</CardTitle>
                </CardHeader>
                <CardContent className="p-5 space-y-4">
                  <div className="flex items-center justify-between p-4 bg-blue-50 rounded-xl border border-blue-100">
                    <div>
                      <p className="text-sm font-semibold text-blue-900 capitalize">{workspace.plan ?? 'free'} Plan</p>
                      <p className="text-xs text-blue-600 mt-0.5">Active workspace subscription</p>
                    </div>
                    <Button size="sm" className="bg-blue-600 hover:bg-blue-700 text-white h-8 text-xs" asChild>
                      <a href="/billing">Manage Billing <ChevronRight className="w-3.5 h-3.5 ml-1" /></a>
                    </Button>
                  </div>
                  <p className="text-xs text-gray-500">
                    Billing is managed at the account level. Visit the Billing page to upgrade your plan, view invoices, or manage your subscription.
                  </p>
                </CardContent>
              </Card>
            </div>
          )}

          {/* ── Danger Zone ─────────────────────────────────────── */}
          {tab === 'danger' && (
            <div className="space-y-4">
              <Card className="border-red-100 shadow-none">
                <CardHeader className="px-5 py-4 border-b border-red-50">
                  <CardTitle className="text-sm font-semibold text-red-700 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4" /> Danger Zone
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-5 space-y-5">
                  <div className="p-4 border border-red-100 rounded-xl">
                    <p className="text-sm font-semibold text-gray-900">Leave Workspace</p>
                    {workspace.owner_id === user?.id ? (
                      <p className="text-xs text-gray-500 mt-0.5">You own this workspace, so you cannot leave it. You can delete it below.</p>
                    ) : (
                      <>
                        <p className="text-xs text-gray-500 mt-0.5 mb-3">
                          Remove yourself from this workspace. You will lose access to all workspace data.
                          Type <strong>{workspace.name}</strong> to confirm.
                        </p>
                        <Input
                          value={leaveConfirm}
                          onChange={(e) => setLeaveConfirm(e.target.value)}
                          placeholder={workspace.name}
                          aria-label="Type the workspace name to leave"
                          className="h-9 border-red-200 bg-white text-sm mb-3"
                        />
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 border-red-200 text-red-600 hover:bg-red-50 text-xs"
                          onClick={handleLeave}
                          disabled={!isConfirmed(leaveConfirm) || dangerBusy}
                        >
                          {dangerBusy ? 'Leaving...' : 'Leave'}
                        </Button>
                      </>
                    )}
                  </div>

                  {workspace.owner_id === user?.id && (
                    <div className="p-4 border border-red-200 rounded-xl bg-red-50">
                      <p className="text-sm font-semibold text-red-800 mb-1">Delete Workspace</p>
                      <p className="text-xs text-red-600 mb-3">
                        Permanently delete this workspace with its members, clients, projects and reports. This action cannot be undone.
                        Type <strong>{workspace.name}</strong> to confirm.
                      </p>
                      <Input
                        value={deleteConfirm}
                        onChange={(e) => setDeleteConfirm(e.target.value)}
                        placeholder={workspace.name}
                        className="h-9 border-red-200 bg-white text-sm mb-3"
                      />
                      <Button
                        variant="destructive"
                        size="sm"
                        className="h-8 text-xs"
                        onClick={handleDelete}
                        disabled={!isConfirmed(deleteConfirm) || dangerBusy}
                      >
                        <Trash2 className="w-3.5 h-3.5 mr-1.5" /> {dangerBusy ? 'Deleting...' : 'Delete Workspace'}
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      </div>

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
                <Input type="email" placeholder="teammate@company.com" value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)} className="pl-9 h-10 border-gray-200" />
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Role</label>
              <Select value={inviteRole} onValueChange={(v) => setInviteRole(v as WorkspaceRole)}>
                <SelectTrigger className="h-10 border-gray-200"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(['admin', 'manager', 'content_creator', 'client'] as WorkspaceRole[]).map((r) => (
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
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white"
                onClick={handleInvite} disabled={!inviteEmail.trim() || inviting}>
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
