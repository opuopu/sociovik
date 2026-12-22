'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace, useInvitations, updateMember, removeMember } from '@/lib/workspace-context';
import { useToast } from '@/hooks/use-toast';
import { RouteGuard } from '@/components/route-guard';
import { useEmailConnected } from '@/lib/email';
import { ROLE_COLORS, roleLabel } from '@/lib/permissions';
import { PERMISSION_LABELS, type MemberPermission } from '@/lib/team-access';
import {
  listWorkspaceUsers, nextSort, ariaSort, type SortState, type UserSort, type WorkspaceUser,
} from '@/lib/org-users';
import { pageCount, rangeLabel } from '@/lib/account-list';
import { InviteDialog } from '@/components/team/invite-dialog';
import { EditUserDialog, type TeamMemberRef } from '@/components/team/member-dialogs';
import { roleNeedsAccounts } from '@/components/team/role-picker';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  Users, Plus, Search, MoreHorizontal, UserX, RefreshCw, CheckCircle2, UserCog, ChevronDown, ChevronLeft, ChevronRight,
  ArrowDown, ArrowUp, ArrowUpDown,
} from 'lucide-react';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { SkeletonList } from '@/components/ux/skeleton';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { MotionList } from '@/components/ux/motion-list';
import { StatCard } from '@/components/ux/stat-card';
import { StatGrid } from '@/components/ux/stat-grid';
import type { WorkspaceRole } from '@/lib/workspace-context';

const PAGE = 50;
const ALL = 'all';
const STATUS_VARIANTS = { active: 'success', suspended: 'destructive', pending: 'warning' } as const;
const STATUS_TEXT = { active: 'Active', suspended: 'Suspended', pending: 'Pending' } as const;
const ROLE_FILTERS: { value: string; label: string; roles: string[] }[] = [
  { value: 'team', label: 'All team members', roles: ['owner', 'admin', 'manager', 'content_creator'] },
  { value: 'owner', label: 'Admin with billing', roles: ['owner'] },
  { value: 'admin', label: 'Admins', roles: ['admin'] },
  { value: 'manager', label: 'Managers', roles: ['manager'] },
  { value: 'content_creator', label: 'Content schedulers', roles: ['content_creator'] },
  { value: 'client', label: 'Clients', roles: ['client'] },
];
const STAT_ROLES: { role: WorkspaceRole; label: string }[] = [
  { role: 'admin', label: 'Admins' }, { role: 'manager', label: 'Managers' },
  { role: 'content_creator', label: 'Content schedulers' }, { role: 'client', label: 'Clients' },
];
const DESC_FIRST: UserSort[] = ['accounts', 'joined'];

const displayName = (u: WorkspaceUser) => u.name ?? u.email ?? (u.status === 'pending' ? 'Pending user' : 'Team member');
const initials = (u: WorkspaceUser) => {
  const n = u.name ?? u.email ?? '?';
  return n.split(/[\s@.]+/).filter(Boolean).map((w) => w[0]).join('').toUpperCase().slice(0, 2) || '?';
};
const dateText = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

function RoleBadge({ user }: { user: WorkspaceUser }) {
  const role = (user.is_owner ? 'admin' : user.role) as WorkspaceRole;
  const c = ROLE_COLORS[role];
  return <Badge variant="outline" className={`${c.bg} ${c.text} ${c.border}`}>{roleLabel(role, user.is_owner)}</Badge>;
}

function TeamPageInner() {
  const { user } = useAuth();
  const { workspace, canDo } = useWorkspace();
  const { toast } = useToast();
  const emailConnected = useEmailConnected();
  const canManage = canDo('manage_members');
  const invitations = useInvitations(workspace?.id, canManage);

  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState(ALL);
  const [sort, setSort] = useState<SortState<UserSort>>({ key: 'role', desc: false });
  const [page, setPage] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);

  const [users, setUsers] = useState<WorkspaceUser[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<Record<string, number> | null>(null);

  const [inviteKind, setInviteKind] = useState<'team' | 'client' | null>(null);
  const [editUser, setEditUser] = useState<TeamMemberRef | null>(null);
  const [confirmUser, setConfirmUser] = useState<WorkspaceUser | null>(null);
  const [removing, setRemoving] = useState(false);
  const requestId = useRef(0);

  // Debounce the search box.
  useEffect(() => {
    const t = setTimeout(() => setSearch((prev) => { if (prev !== searchText) setPage(0); return searchText; }), 300);
    return () => clearTimeout(t);
  }, [searchText]);

  const roles = useMemo(() => ROLE_FILTERS.find((f) => f.value === roleFilter)?.roles ?? [], [roleFilter]);

  useEffect(() => {
    if (!workspace) return;
    const id = ++requestId.current;
    setLoading(true);
    listWorkspaceUsers(workspace.id, { search, roles }, sort, PAGE, page * PAGE)
      .then((res) => {
        if (id !== requestId.current) return;
        setError(res.error);
        if (!res.error) { setUsers(res.users); setTotal(res.total); }
      })
      .catch((e: any) => { if (id === requestId.current) setError(e?.message ?? 'Request failed'); })
      .finally(() => { if (id === requestId.current) setLoading(false); });
  }, [workspace, search, roles, sort, page, reloadKey]);

  // Number of people per role, counted in the database.
  useEffect(() => {
    if (!workspace) return;
    let live = true;
    Promise.all(STAT_ROLES.map((s) => listWorkspaceUsers(workspace.id, { roles: s.role === 'admin' ? ['owner', 'admin'] : [s.role] }, { key: 'name', desc: false }, 1, 0)))
      .then((res) => {
        if (!live || res.some((r) => r.error)) return;
        setStats(Object.fromEntries(STAT_ROLES.map((s, i) => [s.role, res[i].total])));
      }).catch(() => {});
    return () => { live = false; };
  }, [workspace, reloadKey]);

  const reload = () => { setReloadKey((k) => k + 1); invitations.reload(); };
  const sortBy = (key: UserSort) => { setPage(0); setSort((cur) => nextSort(cur, key, DESC_FIRST)); };

  const showError = (title: string, description: string) => toast({ title, description, variant: 'destructive' });

  const handleSuspend = async (u: WorkspaceUser) => {
    if (!u.member_id) return;
    const err = await updateMember(u.member_id, { status: u.status === 'active' ? 'suspended' : 'active' });
    if (err) showError('Could not change the status', err);
    else toast({ title: u.status === 'active' ? 'User suspended' : 'User reinstated', variant: 'success' });
    reload();
  };

  const confirmRemove = async () => {
    if (!confirmUser?.member_id || removing) return;
    setRemoving(true);
    const err = await removeMember(confirmUser.member_id);
    setRemoving(false);
    setConfirmUser(null);
    if (err) showError('Could not remove the user', err);
    else toast({ title: 'User removed', variant: 'success' });
    reload();
  };

  const handleCancelInvite = async (id: string) => {
    const err = await invitations.cancel(id);
    if (err) showError('Could not cancel the invitation', err);
    else toast({ title: 'Invitation cancelled', variant: 'success' });
  };

  const refUser = (u: WorkspaceUser): TeamMemberRef => ({
    user_id: u.user_id as string, role: u.role as WorkspaceRole, permissions: u.permissions ?? [], name: displayName(u),
  });

  const canAct = (u: WorkspaceUser) => canManage && !u.is_owner && u.user_id !== user?.id && !!u.member_id;
  const pages = pageCount(total, PAGE);

  const options = (u: WorkspaceUser) => (
    !u.is_owner && roleNeedsAccounts(u.role as WorkspaceRole) && (u.permissions ?? []).length > 0 ? (
      <p className="mt-1 max-w-[16rem] truncate text-xs text-muted-foreground">
        {(u.permissions ?? []).map((p) => PERMISSION_LABELS[p as MemberPermission]?.split(':')[0] ?? p).join(', ')}
      </p>
    ) : null
  );

  const identity = (u: WorkspaceUser) => (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar className="h-10 w-10 shrink-0">
        <AvatarImage src={u.avatar_url || undefined} alt="" referrerPolicy="no-referrer" className="object-cover" />
        <AvatarFallback className="bg-accent text-sm font-semibold text-accent-foreground">{initials(u)}</AvatarFallback>
      </Avatar>
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-foreground">
          {displayName(u)}
          {u.user_id === user?.id && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span>}
        </p>
        {u.name && u.email && <p className="truncate text-xs text-muted-foreground">{u.email}</p>}
      </div>
    </div>
  );

  // The own row and the billing owner can be opened, but their role stays locked.
  const canOpenLocked = (u: WorkspaceUser) => canManage && !canAct(u) && u.status !== 'pending' && !!u.user_id && (u.is_owner || u.user_id === user?.id);

  const actions = (u: WorkspaceUser) => canOpenLocked(u) ? (
    <Button variant="ghost" size="sm" aria-label={`Edit ${displayName(u)}`}
      onClick={() => setEditUser({ ...refUser(u), role: 'admin', lockRole: true })}>
      <UserCog className="mr-1.5 h-4 w-4" aria-hidden="true" />Edit
    </Button>
  ) : canAct(u) ? (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Actions for ${displayName(u)}`}><MoreHorizontal className="h-5 w-5" /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {u.status !== 'pending' && (
          <DropdownMenuItem onSelect={() => setEditUser(refUser(u))}><UserCog className="mr-2 h-4 w-4" />Edit user</DropdownMenuItem>
        )}
        {u.status !== 'pending' && (
          <DropdownMenuItem onSelect={() => handleSuspend(u)}>
            {u.status === 'active' ? <><UserX className="mr-2 h-4 w-4" />Suspend</> : <><CheckCircle2 className="mr-2 h-4 w-4" />Reinstate</>}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setConfirmUser(u)}>
          <UserX className="mr-2 h-4 w-4" />Remove
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ) : <span className="inline-block w-10" aria-hidden="true" />;

  const sortHead = (key: UserSort, label: string, className?: string) => (
    <TableHead className={className} aria-sort={ariaSort(sort, key)}>
      <button type="button" onClick={() => sortBy(key)} className="-ml-1 inline-flex min-h-8 items-center gap-1 rounded px-1 font-medium hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {label}
        {sort.key !== key ? <ArrowUpDown className="h-3.5 w-3.5 opacity-50" aria-hidden="true" />
          : sort.desc ? <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /> : <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />}
      </button>
    </TableHead>
  );

  const accountsText = (u: WorkspaceUser) => (u.role === 'owner' || u.role === 'admin' ? `All (${u.account_count.toLocaleString('en-IN')})` : u.account_count.toLocaleString('en-IN'));

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Users"
        description="Team members and clients of this workspace, their roles and accounts."
        actions={canManage && (
          <div className="flex">
            <Button className="rounded-r-none" onClick={() => setInviteKind('team')}>
              <Plus className="mr-2 h-4 w-4" aria-hidden="true" />Invite user
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button className="rounded-l-none border-l border-primary-foreground/30 px-2.5" aria-label="Choose who to invite">
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem onSelect={() => setInviteKind('team')}>
                  <span><span className="block font-medium">Team member</span><span className="block text-xs text-muted-foreground">Admin, manager or content scheduler</span></span>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setInviteKind('client')}>
                  <span><span className="block font-medium">Client</span><span className="block text-xs text-muted-foreground">Sees and approves their posts</span></span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      />

      <StatGrid columns={4} className="mb-6">
        {STAT_ROLES.map((s) => <StatCard key={s.role} label={s.label} value={stats?.[s.role] ?? 0} loading={!stats} />)}
      </StatGrid>

      {/* Search, filter, sort */}
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative w-full sm:max-w-sm sm:flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input placeholder="Search by name or email" aria-label="Search users" value={searchText}
            onChange={(e) => setSearchText(e.target.value)} className="h-10 pl-9" />
        </div>
        <Select value={roleFilter} onValueChange={(v) => { setRoleFilter(v); setPage(0); }}>
          <SelectTrigger aria-label="Filter by role" className="h-10 w-full sm:w-52"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All roles</SelectItem>
            {ROLE_FILTERS.map((f) => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={`${sort.key}:${sort.desc ? 'desc' : 'asc'}`} onValueChange={(v) => { const [k, d] = v.split(':'); setPage(0); setSort({ key: k as UserSort, desc: d === 'desc' }); }}>
          <SelectTrigger aria-label="Sort users" className="h-10 w-full sm:w-48 md:hidden"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="role:asc">Role</SelectItem>
            <SelectItem value="name:asc">Name, A to Z</SelectItem>
            <SelectItem value="name:desc">Name, Z to A</SelectItem>
            <SelectItem value="accounts:desc">Most accounts</SelectItem>
            <SelectItem value="joined:desc">Newest</SelectItem>
            <SelectItem value="joined:asc">Oldest</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="outline" size="icon" aria-label="Refresh" title="Refresh" onClick={reload}>
          <RefreshCw className="h-4 w-4" />
        </Button>
      </div>

      {error && users.length === 0 ? (
        <ErrorState title="Users could not be loaded" message={error} onRetry={reload} />
      ) : (
        <Card>
          <CardContent className="p-0">
            <LoadingSwap loading={loading && users.length === 0} skeleton={<div role="status" aria-label="Loading users"><SkeletonList /></div>}>
              {users.length === 0 ? (
                <EmptyState icon={Users} title={search || roleFilter !== ALL ? 'Nobody matches.' : 'No users yet.'}
                  actionLabel={canManage && !search && roleFilter === ALL ? 'Invite user' : undefined}
                  onAction={() => setInviteKind('team')} />
              ) : (
                <div className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'} aria-busy={loading}>
                  {/* Desktop table */}
                  <div className="hidden overflow-x-auto md:block">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          {sortHead('name', 'User')}
                          {sortHead('role', 'Role')}
                          {sortHead('accounts', 'Accounts')}
                          {sortHead('status', 'Status')}
                          {sortHead('joined', 'Joined')}
                          <TableHead><span className="sr-only">Actions</span></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {users.map((u) => (
                          <TableRow key={u.member_id ?? u.user_id ?? u.email}>
                            <TableCell className="max-w-[20rem]">{identity(u)}</TableCell>
                            <TableCell><RoleBadge user={u} />{options(u)}</TableCell>
                            <TableCell className="tabular-nums">{accountsText(u)}</TableCell>
                            <TableCell><Badge variant={STATUS_VARIANTS[u.status]}>{STATUS_TEXT[u.status]}</Badge></TableCell>
                            <TableCell className="text-sm text-muted-foreground">{dateText(u.joined_at)}</TableCell>
                            <TableCell className="text-right">{actions(u)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  {/* Phone cards */}
                  <MotionList as="ul" className="divide-y divide-border/70 md:hidden">
                    {users.map((u) => (
                      <li key={u.member_id ?? u.user_id ?? u.email} className="flex items-start gap-3 px-4 py-4">
                        <div className="min-w-0 flex-1">
                          {identity(u)}
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                            <RoleBadge user={u} />
                            <Badge variant={STATUS_VARIANTS[u.status]}>{STATUS_TEXT[u.status]}</Badge>
                            <span>{accountsText(u)} accounts</span>
                          </div>
                          {options(u)}
                        </div>
                        {actions(u)}
                      </li>
                    ))}
                  </MotionList>
                </div>
              )}
            </LoadingSwap>
          </CardContent>
        </Card>
      )}

      {/* Paging */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
        <span className="text-muted-foreground" aria-live="polite">{rangeLabel(page * PAGE, users.length, total).replace('accounts', 'users')}</span>
        {total > PAGE && (
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground">Page {page + 1} of {pages}</span>
            <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></Button>
            <Button variant="outline" size="sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></Button>
          </div>
        )}
      </div>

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
                          {expired ? 'Expired' : 'Expires'} {dateText(inv.expires_at)}
                        </p>
                      </div>
                      <Badge variant="outline" className={`${colors.bg} ${colors.text} ${colors.border}`}>{roleLabel(inv.role)}</Badge>
                      <Button variant="outline" onClick={() => handleCancelInvite(inv.id)}>Cancel</Button>
                    </li>
                  );
                })}
              </MotionList>
            )}
          </CardContent>
        </Card>
      )}

      <AlertDialog open={confirmUser !== null} onOpenChange={(open) => { if (!open && !removing) setConfirmUser(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {confirmUser ? displayName(confirmUser) : 'this user'}?</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              They lose access to this workspace and its accounts at once. Their posts stay. You can invite them again later.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); confirmRemove(); }} disabled={removing}
              className="bg-destructive text-destructive-foreground hover:bg-destructive-hover">
              {removing ? 'Removing...' : 'Remove user'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {workspace && (
        <>
          <InviteDialog open={inviteKind !== null} onOpenChange={(o) => { if (!o) { setInviteKind(null); reload(); } }}
            kind={inviteKind ?? 'team'} workspaceId={workspace.id} emailConnected={emailConnected} invite={invitations.invite} />
          <EditUserDialog member={editUser} workspaceId={workspace.id} onClose={() => setEditUser(null)} onSaved={reload} />
        </>
      )}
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
