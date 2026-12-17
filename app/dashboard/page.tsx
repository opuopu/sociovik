'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase, PLAN_CONFIG } from '@/lib/supabase';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import Link from 'next/link';
import {
  Zap, TrendingUp, Calendar, Globe, ArrowUpRight, Plus, Clock,
  BarChart3, Sparkles, ChevronRight, Send, RefreshCw, CheckSquare,
  Users, FolderOpen, Building, AlertCircle
} from 'lucide-react';
import { SkeletonStatsRow, SkeletonList } from '@/components/ux/skeleton';

interface DashboardStats {
  totalGenerations: number;
  scheduledPosts: number;
  socialAccounts: number;
  tokensUsedThisMonth: number;
}

const PLATFORM_BADGE: Record<string, { label: string; bg: string; text: string }> = {
  twitter:   { label: 'X',   bg: 'bg-gray-100',   text: 'text-gray-800' },
  instagram: { label: 'IG',  bg: 'bg-pink-50',     text: 'text-pink-700' },
  linkedin:  { label: 'LI',  bg: 'bg-blue-50',     text: 'text-blue-700' },
  facebook:  { label: 'FB',  bg: 'bg-blue-50',     text: 'text-blue-600' },
  youtube:   { label: 'YT',  bg: 'bg-red-50',      text: 'text-red-600' },
  tiktok:    { label: 'TT',  bg: 'bg-gray-100',    text: 'text-gray-700' },
  general:   { label: '✦',   bg: 'bg-gray-100',    text: 'text-gray-500' },
};

// ── Client Dashboard ──────────────────────────────────────────────────────────

function ClientDashboard() {
  const { user, profile } = useAuth();
  const { workspace } = useWorkspace();
  const [accounts, setAccounts] = useState<any[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<any[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [approvedCount, setApprovedCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const firstName = profile?.full_name?.split(' ')[0] || user?.email?.split('@')[0] || 'there';

  const load = useCallback(async () => {
    if (!workspace || !user) return;
    setLoading(true);
    setError(null);
    const [acctRes, apprRes, pendRes, okRes] = await Promise.all([
      supabase.from('social_accounts').select('*').eq('user_id', user.id).eq('is_active', true),
      supabase.from('approval_workflows').select('*').eq('workspace_id', workspace.id).in('status', ['pending_review','needs_changes','approved']).order('created_at', { ascending: false }).limit(5),
      supabase.from('approval_workflows').select('id', { count: 'exact', head: true }).eq('workspace_id', workspace.id).eq('status', 'pending_review'),
      supabase.from('approval_workflows').select('id', { count: 'exact', head: true }).eq('workspace_id', workspace.id).eq('status', 'approved'),
    ]);
    const err = acctRes.error ?? apprRes.error ?? pendRes.error ?? okRes.error;
    if (err) {
      setError(err.message);
      setLoading(false);
      return;
    }
    setAccounts(acctRes.data ?? []);
    setPendingApprovals(apprRes.data ?? []);
    setPendingCount(pendRes.count ?? 0);
    setApprovedCount(okRes.count ?? 0);
    setLoading(false);
  }, [workspace, user]);

  useEffect(() => { load(); }, [load]);

  if (loading) {
    return (
      <div className="p-6 lg:p-8 max-w-7xl">
        <div className="h-8 w-48 bg-gray-200 rounded-lg animate-pulse mb-6" />
        <SkeletonStatsRow count={3} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 lg:p-8 max-w-3xl">
        <div className="flex items-start gap-3 p-4 bg-red-50 border border-red-100 rounded-xl">
          <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-sm font-semibold text-red-700">Could not load your dashboard</p>
            <p className="text-xs text-red-600 mt-0.5">{error}</p>
          </div>
          <Button variant="outline" size="sm" className="h-8 text-xs border-red-200" onClick={load}>Try again</Button>
        </div>
      </div>
    );
  }

  const hasAccounts = accounts.length > 0;

  if (!hasAccounts) {
    return (
      <div className="p-6 lg:p-8 max-w-3xl animate-fade-in">
        <div className="flex flex-col lg:flex-row items-center gap-8 py-12">
          <div className="flex-1">
            <h1 className="text-3xl font-bold text-gray-900 mb-3">
              Hey, <span className="text-blue-600">{firstName}</span>
            </h1>
            <p className="text-gray-600 text-base leading-relaxed mb-6">
              Welcome to SocioVik. This dashboard will display your scheduled content, approved posts and analytics.
              Connect your first social account to begin.
            </p>
            <Button className="bg-blue-600 hover:bg-blue-700 text-white h-10 px-5" asChild>
              <Link href="/dashboard/accounts">
                <Plus className="w-4 h-4 mr-2" /> Connect Account
              </Link>
            </Button>
          </div>
          <div className="flex-shrink-0">
            <div className="w-56 h-56 bg-gradient-to-br from-blue-50 to-blue-100 rounded-3xl flex items-center justify-center">
              <div className="text-center">
                <Globe className="w-20 h-20 text-blue-300 mx-auto mb-3" />
                <p className="text-xs text-blue-400 font-medium">No accounts yet</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Connected — show client widgets
  const statusColors: Record<string, string> = {
    pending_review: 'bg-yellow-50 text-yellow-700 border-yellow-200',
    needs_changes:  'bg-orange-50 text-orange-700 border-orange-200',
    approved:       'bg-green-50 text-green-700 border-green-200',
    rejected:       'bg-red-50 text-red-700 border-red-200',
    published:      'bg-blue-50 text-blue-700 border-blue-200',
  };

  return (
    <div className="p-6 lg:p-8 max-w-7xl animate-fade-in">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900">Hey, {firstName}</h1>
        <p className="text-gray-500 mt-1 text-sm">Here&apos;s your content overview.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
        <Card className="border-gray-100 shadow-none">
          <CardContent className="p-5">
            <div className="w-9 h-9 bg-blue-50 rounded-lg flex items-center justify-center mb-3">
              <Globe className="w-5 h-5 text-blue-600" />
            </div>
            <p className="text-2xl font-bold text-gray-900">{accounts.length}</p>
            <p className="text-sm text-gray-500 mt-0.5">Connected Accounts</p>
          </CardContent>
        </Card>
        <Card className="border-gray-100 shadow-none">
          <CardContent className="p-5">
            <div className="w-9 h-9 bg-yellow-50 rounded-lg flex items-center justify-center mb-3">
              <CheckSquare className="w-5 h-5 text-yellow-600" />
            </div>
            <p className="text-2xl font-bold text-gray-900">
              {pendingCount}
            </p>
            <p className="text-sm text-gray-500 mt-0.5">Pending Review</p>
          </CardContent>
        </Card>
        <Card className="border-gray-100 shadow-none">
          <CardContent className="p-5">
            <div className="w-9 h-9 bg-green-50 rounded-lg flex items-center justify-center mb-3">
              <TrendingUp className="w-5 h-5 text-green-600" />
            </div>
            <p className="text-2xl font-bold text-gray-900">
              {approvedCount}
            </p>
            <p className="text-sm text-gray-500 mt-0.5">Approved Posts</p>
          </CardContent>
        </Card>
      </div>

      {/* Approval queue */}
      <div className="mb-6">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-gray-900">Content Awaiting Your Review</h2>
          <Link href="/dashboard/approvals" className="text-sm text-blue-600 hover:text-blue-700 flex items-center gap-0.5">
            View all <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
        <Card className="border-gray-100 shadow-none">
          <CardContent className="p-0">
            {pendingApprovals.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-center px-6">
                <CheckSquare className="w-10 h-10 text-gray-200 mb-3" />
                <p className="text-sm text-gray-500">No content pending review</p>
              </div>
            ) : (
              <div className="divide-y divide-gray-50">
                {pendingApprovals.map((item) => (
                  <div key={item.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 truncate">{item.title}</p>
                      <p className="text-xs text-gray-400 mt-0.5 capitalize">{item.platform || 'General'}</p>
                    </div>
                    <Badge className={`text-[10px] border ${statusColors[item.status] ?? 'bg-gray-50 text-gray-600 border-gray-200'}`}>
                      {item.status.replace('_', ' ')}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Connected accounts */}
      <div>
        <h2 className="text-sm font-semibold text-gray-900 mb-3">Connected Accounts</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {accounts.map((acct: any) => (
            <div key={acct.id} className="bg-white border border-gray-100 rounded-xl p-4 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-blue-50 flex items-center justify-center flex-shrink-0">
                <Globe className="w-4 h-4 text-blue-600" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-gray-900 truncate">{acct.account_display_name || acct.account_username || 'Account'}</p>
                <p className="text-xs text-gray-400 capitalize">{acct.platform}</p>
              </div>
              <div className="w-2 h-2 rounded-full bg-green-400" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Main Dashboard ────────────────────────────────────────────────────────────

export default function DashboardPage() {
  const { user, profile } = useAuth();
  const { role, workspace } = useWorkspace();
  const [stats, setStats] = useState<DashboardStats>({
    totalGenerations: 0, scheduledPosts: 0, socialAccounts: 0, tokensUsedThisMonth: 0,
  });
  const [recentGenerations, setRecentGenerations] = useState<any[]>([]);
  const [workspaceStats, setWorkspaceStats] = useState({ clients: 0, projects: 0, pendingApprovals: 0 });
  const [loadingStats, setLoadingStats] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadStats = async () => {
    if (!user) return;
    setLoadError(null);
    const [genRes, schedRes, acctRes] = await Promise.all([
      supabase.from('ai_generations').select('id, platform, generation_type, content_type, created_at', { count: 'exact' }).eq('user_id', user.id).order('created_at', { ascending: false }).limit(6),
      supabase.from('publishing_posts').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('status', 'scheduled'),
      supabase.from('social_accounts').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('is_active', true),
    ]);
    const firstErr = genRes.error ?? schedRes.error ?? acctRes.error;
    if (firstErr) {
      setLoadError(firstErr.message);
      setLoadingStats(false);
      return;
    }
    setStats({
      totalGenerations: genRes.count ?? 0,
      scheduledPosts: schedRes.count ?? 0,
      socialAccounts: acctRes.count ?? 0,
      tokensUsedThisMonth: profile?.tokens_used_this_month ?? 0,
    });
    setRecentGenerations(genRes.data ?? []);

    if (workspace) {
      const [clientsRes, projectsRes, approvalsRes] = await Promise.all([
        supabase.from('clients').select('id', { count: 'exact', head: true }).eq('workspace_id', workspace.id),
        supabase.from('projects').select('id', { count: 'exact', head: true }).eq('workspace_id', workspace.id).eq('status', 'active'),
        supabase.from('approval_workflows').select('id', { count: 'exact', head: true }).eq('workspace_id', workspace.id).eq('status', 'pending_review'),
      ]);
      const wsErr = clientsRes.error ?? projectsRes.error ?? approvalsRes.error;
      if (wsErr) {
        setLoadError(wsErr.message);
        setLoadingStats(false);
        return;
      }
      setWorkspaceStats({
        clients: clientsRes.count ?? 0,
        projects: projectsRes.count ?? 0,
        pendingApprovals: approvalsRes.count ?? 0,
      });
    }

    setLoadingStats(false);
  };

  useEffect(() => {
    if (role === 'client') return;
    loadStats();
  }, [user, profile, workspace, role]);

  // Clients see a different dashboard. This stays below every hook above.
  if (role === 'client') return <ClientDashboard />;

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadStats();
    setRefreshing(false);
  };

  const noStats = loadingStats || !!loadError;
  const plan = profile?.plan ?? 'free';
  const planConfig = PLAN_CONFIG[plan] ?? PLAN_CONFIG.free;
  const tokenBank = profile?.token_bank ?? 0;
  const tokenPercent = planConfig && planConfig.tokenBank > 0 ? Math.round((tokenBank / planConfig.tokenBank) * 100) : 0;

  const greeting = () => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  };

  const firstName = profile?.full_name?.split(' ')[0] || user?.email?.split('@')[0] || 'there';

  const statCards = [
    {
      label: 'Token Bank',
      value: tokenBank.toLocaleString('en-IN'),
      sub: `${tokenPercent}% of ${planConfig.name} allowance`,
      icon: Zap,
      iconBg: 'bg-blue-50',
      iconColor: 'text-blue-600',
      badge: planConfig.name,
      bar: tokenPercent,
    },
    {
      label: 'Total Generations',
      value: noStats ? '—' : stats.totalGenerations.toLocaleString('en-IN'),
      sub: 'AI content pieces created',
      icon: Sparkles,
      iconBg: 'bg-green-50',
      iconColor: 'text-green-600',
    },
    {
      label: 'Scheduled Posts',
      value: noStats ? '—' : stats.scheduledPosts.toLocaleString('en-IN'),
      sub: 'Queued in publishing',
      icon: Calendar,
      iconBg: 'bg-orange-50',
      iconColor: 'text-orange-500',
    },
    {
      label: 'Connected Accounts',
      value: noStats ? '—' : stats.socialAccounts.toLocaleString('en-IN'),
      sub: 'Active social profiles',
      icon: Globe,
      iconBg: 'bg-teal-50',
      iconColor: 'text-teal-600',
    },
  ];

  const showAgencyStats = role !== 'content_creator';

  const quickActions = role === 'content_creator' ? [
    { href: '/dashboard/generate', label: 'Generate AI Content', sub: 'Create content with AI', icon: Sparkles, variant: 'primary' as const },
    { href: '/dashboard/drafts', label: 'My Drafts', sub: 'View saved drafts', icon: FolderOpen, variant: 'outline' as const },
    { href: '/dashboard/approvals', label: 'Submit for Approval', sub: 'Send content to manager', icon: CheckSquare, variant: 'outline' as const },
    { href: '/dashboard/schedule', label: 'View Calendar', sub: 'See publishing schedule', icon: Calendar, variant: 'outline' as const },
  ] : [
    { href: '/dashboard/generate', label: 'Generate AI Content', sub: 'Create content with AI', icon: Sparkles, variant: 'primary' as const },
    { href: '/dashboard/publish', label: 'Publish to Social', sub: 'Post across all accounts', icon: Send, variant: 'outline' as const },
    { href: '/dashboard/schedule', label: 'Schedule a Post', sub: 'Queue for later', icon: Calendar, variant: 'outline' as const },
    { href: '/dashboard/accounts', label: 'Connect Account', sub: 'Add social profiles', icon: Globe, variant: 'outline' as const },
    { href: '/dashboard/analytics', label: 'View Analytics', sub: 'Posts, platforms and followers', icon: BarChart3, variant: 'outline' as const },
  ];

  return (
    <div className="p-6 lg:p-8 max-w-7xl animate-fade-in">
      {/* Header */}
      <div className="flex items-start justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            {greeting()}, {firstName}
          </h1>
          <p className="text-gray-500 mt-1 text-sm">
            {workspace ? `${workspace.name} — ` : ''}Your social media command centre.
          </p>
        </div>
        <button
          onClick={handleRefresh}
          disabled={refreshing}
          className="flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-700 bg-white border border-gray-200 rounded-lg px-3 py-2 transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {loadError && (
        <div className="mb-5 flex items-start gap-3 p-4 bg-red-50 border border-red-100 rounded-xl">
          <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-sm font-semibold text-red-700">Could not load some dashboard numbers</p>
            <p className="text-xs text-red-600 mt-0.5">{loadError}</p>
          </div>
          <Button variant="outline" size="sm" className="h-8 text-xs border-red-200" onClick={handleRefresh} disabled={refreshing}>Try again</Button>
        </div>
      )}

      {/* Agency stats row — admin/manager only */}
      {showAgencyStats && (
        <div className="grid grid-cols-3 gap-3 mb-5">
          <Link href="/dashboard/clients" className="bg-white border border-gray-100 rounded-xl p-4 hover:shadow-sm hover:border-blue-100 transition-all flex items-center gap-3">
            <div className="w-9 h-9 bg-blue-50 rounded-lg flex items-center justify-center flex-shrink-0">
              <Building className="w-4 h-4 text-blue-600" />
            </div>
            <div>
              <p className="text-xl font-bold text-gray-900">{noStats ? '—' : workspaceStats.clients}</p>
              <p className="text-xs text-gray-500">Clients</p>
            </div>
          </Link>
          <Link href="/dashboard/projects" className="bg-white border border-gray-100 rounded-xl p-4 hover:shadow-sm hover:border-blue-100 transition-all flex items-center gap-3">
            <div className="w-9 h-9 bg-green-50 rounded-lg flex items-center justify-center flex-shrink-0">
              <FolderOpen className="w-4 h-4 text-green-600" />
            </div>
            <div>
              <p className="text-xl font-bold text-gray-900">{noStats ? '—' : workspaceStats.projects}</p>
              <p className="text-xs text-gray-500">Active Projects</p>
            </div>
          </Link>
          <Link href="/dashboard/approvals" className="bg-white border border-gray-100 rounded-xl p-4 hover:shadow-sm hover:border-orange-100 transition-all flex items-center gap-3">
            <div className="w-9 h-9 bg-orange-50 rounded-lg flex items-center justify-center flex-shrink-0">
              <CheckSquare className="w-4 h-4 text-orange-600" />
            </div>
            <div>
              <p className="text-xl font-bold text-gray-900">{noStats ? '—' : workspaceStats.pendingApprovals}</p>
              <p className="text-xs text-gray-500">Pending Approval</p>
            </div>
          </Link>
        </div>
      )}

      {/* Stats grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {statCards.map((card) => (
          <Card key={card.label} className="border-gray-100 shadow-none hover:shadow-sm hover:border-gray-200 transition-all">
            <CardContent className="p-5">
              <div className="flex items-center justify-between mb-3">
                <div className={`w-9 h-9 ${card.iconBg} rounded-lg flex items-center justify-center`}>
                  <card.icon className={`w-5 h-5 ${card.iconColor}`} />
                </div>
                {card.badge && (
                  <Badge variant="secondary" className="text-xs bg-blue-50 text-blue-700 border-blue-100">
                    {card.badge}
                  </Badge>
                )}
              </div>
              <p className="text-2xl font-bold text-gray-900">{card.value}</p>
              <p className="text-sm text-gray-500 mt-0.5">{card.label}</p>
              {card.bar !== undefined && (
                <Progress value={Math.max(2, card.bar)} className="h-1 mt-2" />
              )}
              <p className="text-xs text-gray-400 mt-1">{card.sub}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Quick actions */}
        <div>
          <h2 className="text-sm font-semibold text-gray-900 mb-3">Quick Actions</h2>
          <div className="space-y-2">
            {quickActions.map((action) => (
              <Link
                key={action.href}
                href={action.href}
                className={`flex items-center gap-3 p-3 rounded-xl border transition-all group ${
                  action.variant === 'primary'
                    ? 'bg-blue-600 border-blue-600 hover:bg-blue-700 hover:border-blue-700'
                    : 'bg-white border-gray-100 hover:border-blue-100 hover:shadow-sm'
                }`}
              >
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${
                  action.variant === 'primary' ? 'bg-blue-500' : 'bg-gray-50'
                }`}>
                  <action.icon className={`w-4 h-4 ${action.variant === 'primary' ? 'text-white' : 'text-gray-500'}`} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className={`text-sm font-semibold truncate ${action.variant === 'primary' ? 'text-white' : 'text-gray-900'}`}>
                    {action.label}
                  </p>
                  <p className={`text-xs truncate ${action.variant === 'primary' ? 'text-blue-100' : 'text-gray-400'}`}>
                    {action.sub}
                  </p>
                </div>
                <ChevronRight className={`w-4 h-4 flex-shrink-0 ${action.variant === 'primary' ? 'text-blue-200' : 'text-gray-300 group-hover:text-gray-500'}`} />
              </Link>
            ))}
          </div>
        </div>

        {/* Recent generations */}
        <div className="lg:col-span-2">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-gray-900">Recent Generations</h2>
            <Link href="/dashboard/history" className="text-sm text-blue-600 hover:text-blue-700 flex items-center gap-0.5">
              View all <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <Card className="border-gray-100 shadow-none">
            <CardContent className="p-0">
              {loadingStats ? (
                <SkeletonList count={4} />
              ) : recentGenerations.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center px-6">
                  <div className="w-12 h-12 bg-blue-50 rounded-xl flex items-center justify-center mb-3">
                    <Sparkles className="w-6 h-6 text-blue-400" />
                  </div>
                  <p className="text-sm font-medium text-gray-700 mb-1">No generations yet</p>
                  <p className="text-xs text-gray-400 mb-4">Start creating AI-powered content for your clients and campaigns.</p>
                  <Button size="sm" className="bg-blue-600 hover:bg-blue-700 text-white h-8 text-xs" asChild>
                    <Link href="/dashboard/generate">
                      <Sparkles className="w-3.5 h-3.5 mr-1.5" />Create your first post
                    </Link>
                  </Button>
                </div>
              ) : (
                <div className="divide-y divide-gray-50">
                  {recentGenerations.map((gen) => {
                    const pb = PLATFORM_BADGE[gen.platform] ?? PLATFORM_BADGE.general;
                    return (
                      <Link
                        key={gen.id}
                        href="/dashboard/history"
                        className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 transition-colors"
                      >
                        <div className={`w-8 h-8 rounded-lg ${pb.bg} flex items-center justify-center text-[10px] font-bold ${pb.text} flex-shrink-0`}>
                          {pb.label}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-gray-900 capitalize">
                            {(gen.generation_type || gen.content_type)?.replace('_', ' ')}
                            <span className="text-gray-400 mx-1 font-normal">·</span>
                            <span className="text-gray-500 font-normal capitalize">{gen.platform}</span>
                          </p>
                          <p className="text-xs text-gray-400 flex items-center gap-1 mt-0.5">
                            <Clock className="w-3 h-3" />
                            {new Date(gen.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                          </p>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {plan === 'free' && (
        <div className="mt-6 bg-gradient-to-r from-blue-600 to-blue-700 rounded-2xl p-6 text-white">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Zap className="w-4 h-4" />
                <p className="font-semibold">Unlock unlimited growth</p>
              </div>
              <p className="text-blue-100 text-sm">Upgrade to {PLAN_CONFIG.essential.name} for {PLAN_CONFIG.essential.monthlyTokens.toLocaleString('en-IN')} tokens/month and advanced AI features.</p>
            </div>
            <Button className="bg-white text-blue-600 hover:bg-blue-50 flex-shrink-0 font-semibold" asChild>
              <Link href="/billing">Upgrade plan <ArrowUpRight className="ml-1.5 w-4 h-4" /></Link>
            </Button>
          </div>
        </div>
      )}

      {plan !== 'free' && tokenPercent < 15 && tokenBank > 0 && (
        <div className="mt-4 flex items-center gap-3 p-4 bg-orange-50 rounded-xl border border-orange-100">
          <Zap className="w-4 h-4 text-orange-500 flex-shrink-0" />
          <p className="text-sm text-orange-700 flex-1">
            Your token bank is running low ({tokenBank.toLocaleString('en-IN')} remaining).{' '}
            <Link href="/billing" className="font-semibold underline">Top up now.</Link>
          </p>
        </div>
      )}
    </div>
  );
}
