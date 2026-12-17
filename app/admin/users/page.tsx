'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  Users2, Search, RefreshCw, ShieldCheck, UserX, Clock,
  Zap, MoreHorizontal, CheckCircle2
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

const PLAN_BADGE: Record<string, string> = {
  free: 'bg-gray-100 text-gray-600',
  essential: 'bg-blue-50 text-blue-700',
  premium: 'bg-blue-600 text-white',
  ultimate: 'bg-gray-900 text-white',
};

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
    <div className="p-6 lg:p-8 max-w-6xl animate-fade-in">
      <div className="flex items-start justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Users2 className="w-6 h-6 text-amber-600" /> Platform Users
          </h1>
          <p className="text-gray-500 mt-1 text-sm">{users.length} registered users.</p>
        </div>
        <Button variant="outline" size="sm" onClick={loadUsers} className="h-9 border-gray-200">
          <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Refresh
        </Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
        {[
          { label: 'Total Users', count: stats.total, bg: 'bg-blue-50', text: 'text-blue-700' },
          { label: 'Admins', count: stats.admins, bg: 'bg-amber-50', text: 'text-amber-700' },
          { label: 'Paid Plans', count: stats.paid, bg: 'bg-green-50', text: 'text-green-700' },
          { label: 'Free Plan', count: stats.free, bg: 'bg-gray-50', text: 'text-gray-600' },
        ].map((s) => (
          <Card key={s.label} className="border-gray-100 shadow-none">
            <CardContent className={`p-4 ${s.bg} rounded-xl`}>
              <p className={`text-2xl font-bold ${s.text}`}>{s.count}</p>
              <p className={`text-xs ${s.text} opacity-80`}>{s.label}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex items-center gap-3 mb-5">
        <div className="relative flex-1 max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input placeholder="Search users..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9 h-9 border-gray-200 text-sm" />
        </div>
        <Select value={planFilter} onValueChange={setPlanFilter}>
          <SelectTrigger className="h-9 border-gray-200 w-36 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Plans</SelectItem>
            <SelectItem value="free">Free</SelectItem>
            <SelectItem value="essential">Essential</SelectItem>
            <SelectItem value="premium">Premium</SelectItem>
            <SelectItem value="ultimate">Ultimate</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card className="border-gray-100 shadow-none">
        <CardContent className="p-0">
          {loading ? (
            <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <Users2 className="w-10 h-10 text-gray-200 mb-3" />
              <p className="text-sm text-gray-500">No users found.</p>
            </div>
          ) : (
            <div className="divide-y divide-gray-50">
              {filtered.map((u) => {
                const initials = u.full_name ? u.full_name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2) : (u.email?.[0] ?? 'U').toUpperCase();
                const isOpen = actionId === u.id;
                return (
                  <div key={u.id} className="flex items-center gap-4 px-5 py-3.5 hover:bg-gray-50 transition-colors">
                    <Avatar className="w-9 h-9 flex-shrink-0">
                      <AvatarFallback className="bg-blue-100 text-blue-700 text-xs font-semibold">{initials}</AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-900 truncate flex items-center gap-1.5">
                        {u.full_name ?? 'Unknown User'}
                        {u.is_admin && <ShieldCheck className="w-3.5 h-3.5 text-amber-500" />}
                      </p>
                      <p className="text-xs text-gray-400 truncate">{u.email}</p>
                    </div>

                    {/* Token bank */}
                    <div className="hidden sm:block text-right">
                      <p className="text-xs font-semibold text-gray-900">{(u.token_bank ?? 0).toLocaleString('en-IN')}</p>
                      <p className="text-[10px] text-gray-400">Token Bank</p>
                    </div>

                    <Badge className={`text-[10px] capitalize ${PLAN_BADGE[u.plan] ?? PLAN_BADGE.free}`}>{u.plan}</Badge>

                    <span className="text-xs text-gray-400 hidden md:block">
                      {new Date(u.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>

                    <div className="relative">
                      <button
                        onClick={() => setActionId(isOpen ? null : u.id)}
                        className="p-1.5 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </button>
                      {isOpen && (
                        <div className="absolute right-0 top-full mt-1 bg-white border border-gray-100 rounded-xl shadow-lg z-20 py-1 w-44">
                          <button
                            onClick={() => { setActionId(null); setConfirmUser(u); }}
                            disabled={saving}
                            className="w-full text-left px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2"
                          >
                            {u.is_admin
                              ? <><UserX className="w-3.5 h-3.5" /> Remove Admin</>
                              : <><ShieldCheck className="w-3.5 h-3.5 text-amber-500" /> Make Admin</>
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
              className={confirmUser?.is_admin ? 'bg-red-600 hover:bg-red-700 text-white' : 'bg-blue-600 hover:bg-blue-700 text-white'}
            >
              {saving ? 'Saving...' : confirmUser?.is_admin ? 'Remove Admin' : 'Make Admin'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
