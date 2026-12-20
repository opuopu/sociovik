'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { StatCard } from '@/components/ux/stat-card';
import { StatGrid } from '@/components/ux/stat-grid';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { EmptyState } from '@/components/ux/states';
import { SkeletonList } from '@/components/ux/skeleton';
import { PlanBadge } from '@/components/ux/plan-badge';
import { useToast } from '@/hooks/use-toast';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  Users2, Search, RefreshCw, ShieldCheck, UserX,
  Zap, MoreHorizontal
} from 'lucide-react';

interface UserProfile {
  id: string;
  full_name: string | null;
  email: string | null;
  plan: string;
  is_admin: boolean;
  token_bank: number;
  tokens_used_this_month: number;
  created_at: string;
}

export default function AdminUsersPage() {
  const { toast } = useToast();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [planFilter, setPlanFilter] = useState('all');
  const [actionId, setActionId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmUser, setConfirmUser] = useState<UserProfile | null>(null);

  const loadUsers = async () => {
    const { data, error } = await supabase
      .from('users_profile')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) {
      toast({ title: 'Could not load users', description: error.message, variant: 'destructive' });
    } else {
      setUsers(data ?? []);
    }
    setLoading(false);
  };

  useEffect(() => { loadUsers(); }, []);

  const handleToggleAdmin = async (target: UserProfile) => {
    setSaving(true);
    const makeAdmin = !target.is_admin;
    const { error } = await supabase.rpc('admin_set_user_admin', { p_user_id: target.id, p_is_admin: makeAdmin });
    setSaving(false);
    setConfirmUser(null);
    if (error) {
      toast({ title: 'Could not change admin access', description: error.message, variant: 'destructive' });
      return;
    }
    toast({
      title: makeAdmin ? 'Admin access given' : 'Admin access removed',
      variant: 'success',
      description: target.email ?? target.full_name ?? undefined,
    });
    loadUsers();
  };

  const filtered = users.filter((u) => {
    const matchSearch =
      (u.full_name ?? '').toLowerCase().includes(search.toLowerCase()) ||
      (u.email ?? '').toLowerCase().includes(search.toLowerCase());
    const matchPlan = planFilter === 'all' || u.plan === planFilter;
    return matchSearch && matchPlan;
  });

  const stats = {
    total: users.length,
    admins: users.filter((u) => u.is_admin).length,
    paid: users.filter((u) => u.plan !== 'free').length,
    free: users.filter((u) => u.plan === 'free').length,
  };

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Platform Users"
        description={`${users.length} registered users.`}
        actions={
          <Button variant="outline" onClick={loadUsers}>
            <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" /> Refresh
          </Button>
        }
      />

      <StatGrid columns={4} className="mb-6">
        <StatCard label="Total Users" value={stats.total} tone="primary" icon={Users2} loading={loading} />
        <StatCard label="Admins" value={stats.admins} tone="warning" icon={ShieldCheck} loading={loading} />
        <StatCard label="Paid Plans" value={stats.paid} tone="success" icon={Zap} loading={loading} />
        <StatCard label="Free Plan" value={stats.free} icon={UserX} loading={loading} />
      </StatGrid>

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 basis-56 sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input placeholder="Search users..." aria-label="Search users" value={search} onChange={(e) => setSearch(e.target.value)} className="h-10 pl-9 text-sm" />
        </div>
        <Select value={planFilter} onValueChange={setPlanFilter}>
          <SelectTrigger aria-label="Filter by plan" className="h-10 w-40 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Plans</SelectItem>
            <SelectItem value="free">Free</SelectItem>
            <SelectItem value="essential">Essential</SelectItem>
            <SelectItem value="premium">Premium</SelectItem>
            <SelectItem value="ultimate">Ultimate</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardContent className="p-0">
          <LoadingSwap loading={loading} skeleton={<div role="status" aria-label="Loading"><SkeletonList /></div>}>
          {filtered.length === 0 ? (
            <EmptyState icon={Users2} title="No users found." />
          ) : (
            <div className="divide-y divide-border/70">
              {filtered.map((u) => {
                const initials = u.full_name ? u.full_name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2) : (u.email?.[0] ?? 'U').toUpperCase();
                const isOpen = actionId === u.id;
                return (
                  <div key={u.id} className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-muted sm:gap-4 sm:px-5">
                    <Avatar className="h-10 w-10 flex-shrink-0">
                      <AvatarFallback className="bg-accent text-xs font-semibold text-accent-foreground">{initials}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-foreground">
                        {u.full_name ?? 'Unknown User'}
                        {u.is_admin && <ShieldCheck className="h-4 w-4 shrink-0 text-warning" aria-label="Admin" />}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground sm:hidden">
                        {(u.token_bank ?? 0).toLocaleString('en-IN')} tokens
                      </p>
                    </div>

                    {/* Token bank */}
                    <div className="hidden text-right sm:block">
                      <p className="text-sm font-semibold text-foreground">{(u.token_bank ?? 0).toLocaleString('en-IN')}</p>
                      <p className="text-xs text-muted-foreground">Token Bank</p>
                    </div>

                    <div className="sm:w-24"><PlanBadge plan={u.plan} /></div>

                    <span className="hidden w-24 text-right text-xs text-muted-foreground md:block">
                      {new Date(u.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>

                    <div className="relative">
                      <button
                        onClick={() => setActionId(isOpen ? null : u.id)}
                        aria-label="User actions"
                        className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                      >
                        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                      </button>
                      {isOpen && (
                        <div className="absolute right-0 top-full z-20 mt-1 w-48 rounded-xl border border-border bg-card py-1 shadow-float animate-scale-in">
                          <button
                            onClick={() => { setActionId(null); setConfirmUser(u); }}
                            disabled={saving}
                            className="flex min-h-10 w-full items-center gap-2 px-3 py-2 text-left text-sm text-foreground hover:bg-muted"
                          >
                            {u.is_admin
                              ? <><UserX className="h-4 w-4" aria-hidden="true" /> Remove Admin</>
                              : <><ShieldCheck className="h-4 w-4 text-warning" aria-hidden="true" /> Make Admin</>
                            }
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          </LoadingSwap>
        </CardContent>
      </Card>

      <AlertDialog open={confirmUser !== null} onOpenChange={(open) => { if (!open && !saving) setConfirmUser(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmUser?.is_admin ? 'Remove admin access?' : 'Give admin access?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmUser?.email ?? confirmUser?.full_name ?? 'This user'}{' '}
              {confirmUser?.is_admin
                ? 'will no longer be able to open the admin area.'
                : 'will be able to see all users and change platform settings.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); if (confirmUser) handleToggleAdmin(confirmUser); }}
              disabled={saving}
              className={confirmUser?.is_admin ? 'bg-destructive text-destructive-foreground hover:bg-destructive-hover' : 'bg-primary text-primary-foreground hover:bg-primary-hover'}
            >
              {saving ? 'Saving...' : confirmUser?.is_admin ? 'Remove Admin' : 'Make Admin'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageContainer>
  );
}
