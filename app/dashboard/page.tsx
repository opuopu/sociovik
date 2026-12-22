'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase, PLAN_CONFIG } from '@/lib/supabase';
import { listPostsToReview, listWorkspaceAccounts } from '@/lib/team-access';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import {
  Zap, Calendar, Globe, ArrowUpRight, Plus, Clock,
  BarChart3, PenLine, ChevronRight, Send, RefreshCw, CheckSquare,
  CheckCircle, FolderOpen, Building, AlertCircle, type LucideIcon,
} from 'lucide-react';
import { PageContainer } from '@/components/ux/page-container';
import { PlatformIcon } from '@/components/marketing/platforms';
import { PageHeader } from '@/components/ux/page-header';
import { SectionHeading } from '@/components/ux/section-heading';
import { StatCard } from '@/components/ux/stat-card';
import { StatGrid } from '@/components/ux/stat-grid';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { Skeleton, SkeletonList } from '@/components/ux/skeleton';
import { CountUp } from '@/components/ux/count-up';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { DashboardFigures, FigurePart, FiguresScope } from '@/components/dashboard/dashboard-figures';
import { SummaryPart, TrendsPart, PublishingTablePart } from '@/components/dashboard/dashboard-publishing';
import { ChecklistPart, InboxPart } from '@/components/dashboard/dashboard-extras';
import { DashboardPartsMenu, useDashboardParts } from '@/components/dashboard/dashboard-parts';
import { ALL_PART_KEYS, FIGURE_PARTS, type DashboardPart } from '@/lib/dashboard-stats';

const ALL_PARTS = ALL_PART_KEYS;

interface DashboardStats {
  totalGenerations: number;
  scheduledPosts: number;
  socialAccounts: number;
  tokensUsedThisMonth: number;
}

const PLATFORM_BADGE: Record<string, { label: string; bg: string; text: string }> = {
  twitter:   { label: 'X',   bg: 'bg-muted',   text: 'text-foreground' },
  instagram: { label: 'IG',  bg: 'bg-pink-50',     text: 'text-pink-700' },
  linkedin:  { label: 'LI',  bg: 'bg-info-soft',     text: 'text-info' },
  facebook:  { label: 'FB',  bg: 'bg-info-soft',     text: 'text-info' },
  youtube:   { label: 'YT',  bg: 'bg-red-50',      text: 'text-red-600' },
  tiktok:    { label: 'TT',  bg: 'bg-muted',    text: 'text-foreground' },
  general:   { label: '',    bg: 'bg-accent',      text: 'text-accent-foreground' },
};

// ── Shared pieces ─────────────────────────────────────────────────────────────

const ATTENTION_TONES = {
  warning: { box: 'border-warning/25 bg-warning-soft', icon: 'text-warning' },
  info: { box: 'border-info/25 bg-info-soft', icon: 'text-info' },
  destructive: { box: 'border-destructive/25 bg-destructive-soft', icon: 'text-destructive' },
} as const;

function AttentionItem({ icon: Icon, tone, title, children, action }: {
  icon: LucideIcon;
  tone: keyof typeof ATTENTION_TONES;
  title: React.ReactNode;
  children?: React.ReactNode;
  action: React.ReactNode;
}) {
  const styles = ATTENTION_TONES[tone];
  return (
    <div className={`flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center ${styles.box}`}>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${styles.icon}`} aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">{title}</p>
          {children && <p className="mt-0.5 break-words text-sm text-foreground/80">{children}</p>}
        </div>
      </div>
      <div className="shrink-0 pl-8 sm:pl-0">{action}</div>
    </div>
  );
}

function ViewAll({ href }: { href: string }) {
  return (
    <Button variant="ghost" className="-mr-3 px-3 text-primary" asChild>
      <Link href={href}>View all <ArrowUpRight className="ml-1 h-4 w-4" aria-hidden="true" /></Link>
    </Button>
  );
}

// ── Client Dashboard ──────────────────────────────────────────────────────────

function ClientDashboard() {
  const { user, profile } = useAuth();
  const { workspace, canDo } = useWorkspace();
  const parts = useDashboardParts(FIGURE_PARTS);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [accountTotal, setAccountTotal] = useState(0);
  const [pendingApprovals, setPendingApprovals] = useState<any[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [approvedCount, setApprovedCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!workspace || !user) return;
    setLoading(true);
    setError(null);
    const [acctRes, reviewRes, apprRes, pendRes, okRes] = await Promise.all([
      listWorkspaceAccounts(workspace.id, {}, 10, 0),
      listPostsToReview(workspace.id, 200),
      supabase.from('approval_workflows').select('*').eq('workspace_id', workspace.id).eq('status', 'pending_review').order('created_at', { ascending: false }).limit(5),
      supabase.from('approval_workflows').select('id', { count: 'exact', head: true }).eq('workspace_id', workspace.id).eq('status', 'pending_review'),
      supabase.from('approval_workflows').select('id', { count: 'exact', head: true }).eq('workspace_id', workspace.id).eq('status', 'approved'),
    ]);
    const err = acctRes.error ?? reviewRes.error ?? (apprRes.error ?? pendRes.error ?? okRes.error)?.message;
    if (err) {
      setError(err);
      setLoading(false);
      return;
    }
    const review = reviewRes.posts.filter((p) => p.can_review)
      .map((p) => ({ id: p.id, title: p.content || p.title || 'Post', platform: p.platform, status: 'pending_review' }));
    setAccounts(acctRes.accounts);
    setAccountTotal(acctRes.total);
    setPendingApprovals([...review, ...(apprRes.data ?? [])].slice(0, 5));
    setPendingCount(review.length + (pendRes.count ?? 0));
    setApprovedCount(okRes.count ?? 0);
    setLoading(false);
  }, [workspace, user]);

  useEffect(() => { load(); }, [load]);

  if (loading) {
    return (
      <PageContainer>
        <Skeleton className="mb-3 h-8 w-48" />
        <Skeleton className="mb-8 h-4 w-64" />
        <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <Skeleton className="col-span-2 h-40 rounded-xl" />
          <Skeleton className="h-40 rounded-xl" />
          <Skeleton className="h-40 rounded-xl" />
        </div>
        <Card><SkeletonList count={4} /></Card>
      </PageContainer>
    );
  }

  if (error) {
    return (
      <PageContainer>
        <Card>
          <ErrorState title="Could not load your dashboard" message={error} onRetry={load} />
        </Card>
      </PageContainer>
    );
  }

  const hasAccounts = accounts.length > 0;
  const mayConnect = canDo('connect_accounts');

  if (!hasAccounts) {
    return (
      <PageContainer className="animate-fade-up">
        <Card className="grid overflow-hidden md:grid-cols-5">
          <div className="p-6 sm:p-10 md:col-span-3">
            <h1 className="text-2xl font-bold text-foreground">{mayConnect ? 'Connect your first social account' : 'No accounts are assigned to you yet'}</h1>
            <p className="mb-6 mt-3 max-w-lg text-base leading-relaxed text-muted-foreground">
              {mayConnect
                ? 'Your scheduled content, approved posts and analytics will show here once an account is connected.'
                : 'Ask an admin of this workspace to assign accounts to you. Their posts will show here.'}
            </p>
            {mayConnect && <Button size="lg" asChild>
              <Link href="/dashboard/accounts">
                <Plus className="mr-2 h-5 w-5" aria-hidden="true" /> Connect Account
              </Link>
            </Button>}
          </div>
          <div className="flex flex-col items-center justify-center gap-4 bg-accent p-10 text-accent-foreground md:col-span-2">
            <div className="flex h-20 w-20 items-center justify-center rounded-full bg-card shadow-card">
              <Globe className="h-9 w-9" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium">No accounts yet</p>
          </div>
        </Card>
      </PageContainer>
    );
  }

  // Connected — show client widgets
  const statusColors: Record<string, string> = {
    pending_review: 'bg-warning-soft text-warning',
    needs_changes:  'bg-info-soft text-info',
    approved:       'bg-success-soft text-success',
    rejected:       'bg-destructive-soft text-destructive',
    published:      'bg-accent text-accent-foreground',
  };

  return (
    <PageContainer className="animate-fade-in">
      <PageHeader
        title="Dashboard"
        description="Posts waiting for you and the accounts they go to"
        actions={canDo('view_analytics') && <DashboardPartsMenu {...parts} />}
      />

      {/* The review task comes first, the numbers around it second */}
      <div className="stagger mb-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {pendingCount > 0 ? (
          <Card className="flex flex-col justify-between gap-5 border-warning/25 col-span-2 bg-warning-soft p-5 sm:flex-row sm:items-end sm:p-6">
            <div className="min-w-0">
              <p className="text-5xl font-bold leading-none tabular-nums text-foreground"><CountUp id="pending-review" value={pendingCount} /></p>
              <p className="mt-3 text-base font-semibold text-foreground">{pendingCount === 1 ? 'item is' : 'items are'} waiting for review</p>
            </div>
            <Button size="lg" className="shrink-0" asChild><Link href="/dashboard/approvals">Review content</Link></Button>
          </Card>
        ) : (
          <Card className="flex col-span-2 items-center gap-4 p-5 sm:p-6">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-success-soft text-success">
              <CheckCircle className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="text-lg font-semibold text-foreground">No items are waiting for review</p>
          </Card>
        )}
        <StatCard label="Approved posts" value={approvedCount} tone="success" />
        <StatCard label="Connected accounts" value={accountTotal} tone="primary" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Approval queue */}
        <section className="min-w-0 lg:col-span-2">
          <SectionHeading title="Content awaiting your review" action={<ViewAll href="/dashboard/approvals" />} />
          <Card className="overflow-hidden">
            {pendingApprovals.length === 0 ? (
              <EmptyState icon={CheckSquare} title="No content pending review" />
            ) : (
              <ul className="divide-y divide-border/70">
                {pendingApprovals.map((item) => (
                  <li key={item.id} className="flex items-center gap-4 px-5 py-4">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-foreground">{item.title}</p>
                      <p className="mt-0.5 text-xs capitalize text-muted-foreground">{item.platform || 'General'}</p>
                    </div>
                    <Badge variant="neutral" className={`shrink-0 capitalize ${statusColors[item.status] ?? ''}`}>
                      {item.status.replace('_', ' ')}
                    </Badge>
                  </li>
                ))}
                {pendingCount > pendingApprovals.length && (
                  <li className="px-5 py-3 text-sm text-muted-foreground">Showing the newest {pendingApprovals.length} of {pendingCount}</li>
                )}
              </ul>
            )}
          </Card>
        </section>

        {/* Connected accounts */}
        <section className="min-w-0">
          <SectionHeading title="Connected accounts" />
          <Card className="overflow-hidden">
            <ul className="divide-y divide-border/70">
              {accounts.map((acct: any) => (
                <li key={acct.id} className="flex items-center gap-3 px-5 py-4">
                  <PlatformIcon platform={acct.platform ?? ''} className="h-5 w-5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-foreground">{acct.name || acct.username || 'Account'}</p>
                    <p className="text-xs capitalize text-muted-foreground">{acct.platform}</p>
                  </div>
                  {acct.connection_status !== 'connected' && <span className="shrink-0 text-xs font-semibold text-destructive">Not connected</span>}
                </li>
              ))}
              {accountTotal > accounts.length && (
                <li className="px-5 py-3 text-sm"><Link href="/dashboard/accounts" className="font-semibold text-primary underline-offset-2 hover:underline">View all {accountTotal.toLocaleString('en-IN')} accounts</Link></li>
              )}
            </ul>
          </Card>
        </section>
      </div>

      {canDo('view_analytics') && <DashboardFigures shows={parts.shows} order={parts.parts.map((p) => p.key)} className="mt-8" />}
    </PageContainer>
  );
}

// ── Main Dashboard ────────────────────────────────────────────────────────────

export default function DashboardPage() {
  const { user, profile } = useAuth();
  const { role, workspace, canDo } = useWorkspace();
  const parts = useDashboardParts(ALL_PARTS);
  const [refreshKey, setRefreshKey] = useState(0);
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
    // An earlier error stays on screen until a load succeeds, so a retry never shows empty data.
    const [genRes, schedRes, acctRes] = await Promise.all([
      supabase.from('ai_generations').select('id, platform, generation_type, content_type, created_at', { count: 'exact' }).eq('user_id', user.id).order('created_at', { ascending: false }).limit(6),
      workspace
        ? supabase.from('publishing_posts').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('workspace_id', workspace.id).eq('status', 'scheduled')
        : Promise.resolve({ count: 0, error: null }),
      workspace ? listWorkspaceAccounts(workspace.id, {}, 1, 0) : Promise.resolve({ total: 0, error: null }),
    ]);
    const firstErr = genRes.error?.message ?? schedRes.error?.message ?? acctRes.error;
    if (firstErr) {
      setLoadError(firstErr);
      setLoadingStats(false);
      return;
    }
    setStats({
      totalGenerations: genRes.count ?? 0,
      scheduledPosts: schedRes.count ?? 0,
      socialAccounts: acctRes.total,
      tokensUsedThisMonth: profile?.tokens_used_this_month ?? 0,
    });
    setRecentGenerations(genRes.data ?? []);

    if (workspace) {
      const [clientsRes, projectsRes, approvalsRes, reviewRes] = await Promise.all([
        supabase.from('clients').select('id', { count: 'exact', head: true }).eq('workspace_id', workspace.id),
        supabase.from('projects').select('id', { count: 'exact', head: true }).eq('workspace_id', workspace.id).eq('status', 'active'),
        supabase.from('approval_workflows').select('id', { count: 'exact', head: true }).eq('workspace_id', workspace.id).eq('status', 'pending_review'),
        listPostsToReview(workspace.id, 200),
      ]);
      const wsErr = (clientsRes.error ?? projectsRes.error ?? approvalsRes.error)?.message ?? reviewRes.error;
      if (wsErr) {
        setLoadError(wsErr);
        setLoadingStats(false);
        return;
      }
      setWorkspaceStats({
        clients: clientsRes.count ?? 0,
        projects: projectsRes.count ?? 0,
        pendingApprovals: (approvalsRes.count ?? 0) + reviewRes.posts.filter((p) => p.can_review).length,
      });
    }

    setLoadError(null);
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
    setRefreshKey((n) => n + 1);
    await loadStats();
    setRefreshing(false);
  };

  const noStats = loadingStats || !!loadError;
  const plan = profile?.plan ?? 'free';
  const planConfig = PLAN_CONFIG[plan] ?? PLAN_CONFIG.free;
  const tokenBank = profile?.token_bank ?? 0;
  const tokenPercent = planConfig && planConfig.tokenBank > 0 ? Math.round((tokenBank / planConfig.tokenBank) * 100) : 0;

  const statCards = [
    {
      label: 'Token bank',
      value: tokenBank.toLocaleString('en-IN'),
      sub: `${tokenPercent}% of ${planConfig.name} allowance`,
      tone: 'primary' as const,
    },
    {
      label: 'Total generations',
      value: noStats ? '—' : stats.totalGenerations.toLocaleString('en-IN'),
      sub: 'AI content pieces created',
      tone: 'default' as const,
      loading: loadingStats,
    },
    {
      label: 'My scheduled posts',
      value: noStats ? '—' : stats.scheduledPosts.toLocaleString('en-IN'),
      sub: 'Written by you, not sent yet',
      tone: 'default' as const,
      loading: loadingStats,
    },
    {
      label: 'Connected accounts',
      value: noStats ? '—' : stats.socialAccounts.toLocaleString('en-IN'),
      sub: 'Accounts you can use',
      tone: 'default' as const,
      loading: loadingStats,
    },
  ];

  const showAgencyStats = role !== 'content_creator';

  const quickActions = role === 'content_creator' ? [
    { href: '/dashboard/generate', label: 'Generate AI content', icon: PenLine, variant: 'primary' as const },
    { href: '/dashboard/drafts', label: 'My drafts', icon: FolderOpen, variant: 'outline' as const },
    { href: '/dashboard/approvals', label: 'Submit for approval', icon: CheckSquare, variant: 'outline' as const },
    { href: '/dashboard/schedule', label: 'View calendar', icon: Calendar, variant: 'outline' as const },
  ] : [
    { href: '/dashboard/generate', label: 'Generate AI content', icon: PenLine, variant: 'primary' as const },
    { href: '/dashboard/publish', label: 'Publish to social', icon: Send, variant: 'outline' as const },
    { href: '/dashboard/schedule', label: 'Schedule a post', icon: Calendar, variant: 'outline' as const },
    { href: '/dashboard/accounts', label: 'Connect account', icon: Globe, variant: 'outline' as const },
    { href: '/dashboard/analytics', label: 'View analytics', icon: BarChart3, variant: 'outline' as const },
  ].filter((action) => {
    // Links to pages this member may not open are left out.
    if (action.href === '/dashboard/analytics') return canDo('view_analytics');
    if (action.href === '/dashboard/accounts') return canDo('connect_accounts');
    return canDo('create_content');
  });

  const primaryAction = quickActions.find((action) => action.variant === 'primary');
  const otherActions = quickActions.filter((action) => action.variant !== 'primary');

  const agencyStats = [
    { href: '/dashboard/clients', label: 'Clients', value: workspaceStats.clients, icon: Building },
    { href: '/dashboard/projects', label: 'Active projects', value: workspaceStats.projects, icon: FolderOpen },
    { href: '/dashboard/approvals', label: 'Pending approval', value: workspaceStats.pendingApprovals, icon: CheckSquare },
  ];

  const showApprovalsNotice = showAgencyStats && !noStats && workspaceStats.pendingApprovals > 0;
  const showConnectNotice = showAgencyStats && !noStats && stats.socialAccounts === 0;
  const showLowTokens = plan !== 'free' && tokenPercent < 15 && tokenBank > 0;

  const renderPart = (key: DashboardPart): React.ReactNode => {
    switch (key) {
      case 'checklist': return <ChecklistPart refreshKey={refreshKey} onDismiss={parts.dismissChecklist} />;
      case 'summary': return <SummaryPart refreshKey={refreshKey} />;
      case 'trends': return <TrendsPart refreshKey={refreshKey} />;
      case 'by_account': return <PublishingTablePart kind="account" refreshKey={refreshKey} />;
      case 'by_client': return <PublishingTablePart kind="client" refreshKey={refreshKey} />;
      case 'inbox': return <InboxPart refreshKey={refreshKey} />;
      case 'links': return (
      <nav aria-label="Quick actions" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {otherActions.map((action) => (
          <Button key={action.href} variant="outline" className="justify-start px-3 sm:px-4" asChild>
            <Link href={action.href}>
              <action.icon className="mr-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />{action.label}
            </Link>
          </Button>
        ))}
      </nav>
      );
      case 'tokens': return (
      <StatGrid columns={4}>
        {statCards.map((card) => (
          <StatCard
            key={card.label}
            label={card.label}
            value={card.value}
            tone={card.tone}
            loading={card.loading}
            hint={card.sub}
          />
        ))}
      </StatGrid>
      );
      case 'generations': return (
        <section className="min-w-0">
          <SectionHeading title="Recent generations" action={<ViewAll href="/dashboard/history" />} />
          <Card className="overflow-hidden">
            <LoadingSwap loading={loadingStats} skeleton={<SkeletonList count={4} />}>
              {() => loadError && recentGenerations.length === 0 ? (
                <ErrorState title="Could not load recent generations" message={loadError} onRetry={handleRefresh} />
              ) : recentGenerations.length === 0 ? (
                <EmptyState
                  icon={PenLine}
                  title="No generations yet"
                  description="Posts, captions and images you generate show up here."
                  actionLabel="Create your first post"
                  actionHref="/dashboard/generate"
                />
              ) : (
                <div className="divide-y divide-border/70">
                  {recentGenerations.map((gen) => {
                    const pb = PLATFORM_BADGE[gen.platform] ?? PLATFORM_BADGE.general;
                    return (
                      <Link
                        key={gen.id}
                        href="/dashboard/history"
                        className="group flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      >
                        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${pb.bg} ${pb.text}`} aria-hidden="true">
                          {pb.label || <PenLine className="h-4 w-4" />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold capitalize text-foreground">
                            {(gen.generation_type || gen.content_type)?.replace('_', ' ')}
                            <span className="mx-1.5 font-normal text-muted-foreground">·</span>
                            <span className="font-normal text-muted-foreground">{gen.platform}</span>
                          </p>
                          <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {new Date(gen.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                          </p>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                      </Link>
                    );
                  })}
                </div>
              )}
            </LoadingSwap>
          </Card>
        </section>
      );
      case 'workspace': return (
        <>
          <section className="min-w-0">
            <SectionHeading title="Workspace" />
            <Card className="divide-y divide-border/70 overflow-hidden">
              {agencyStats.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="group flex items-center gap-3 px-5 py-4 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <item.icon className="h-5 w-5 shrink-0 text-accent-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1 text-sm font-medium text-muted-foreground">{item.label}</span>
                  <span className="text-xl font-bold tabular-nums text-foreground">{noStats ? '—' : item.value}</span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </Link>
              ))}
            </Card>
          </section>
        </>
      );
      default: return FIGURE_PARTS.includes(key) ? <FigurePart part={key} /> : null;
    }
  };

  return (
    <PageContainer className="animate-fade-in">
      <PageHeader
        title="Dashboard"
        description={workspace?.name}
        actions={
          <>
            {primaryAction && (
              <Button asChild>
                <Link href={primaryAction.href}>
                  <primaryAction.icon className="mr-2 h-4 w-4" aria-hidden="true" />{primaryAction.label}
                </Link>
              </Button>
            )}
            <DashboardPartsMenu {...parts} />
            <Button variant="outline" size="icon" onClick={handleRefresh} pending={refreshing} aria-label="Refresh" title="Refresh">
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            </Button>
          </>
        }
      />

      {/* What needs attention */}
      {(loadError || showApprovalsNotice || showConnectNotice || showLowTokens) && (
        <section aria-label="Needs your attention" className="mb-6 space-y-3">
          {loadError && (
            <AttentionItem
              icon={AlertCircle}
              tone="destructive"
              title="Could not load some dashboard numbers"
              action={<Button variant="outline" onClick={handleRefresh} pending={refreshing}>Try again</Button>}
            >
              {loadError}
            </AttentionItem>
          )}
          {showApprovalsNotice && (
            <AttentionItem
              icon={CheckSquare}
              tone="warning"
              title={`${workspaceStats.pendingApprovals} ${workspaceStats.pendingApprovals === 1 ? 'item is' : 'items are'} waiting for approval`}
              action={<Button variant="outline" asChild><Link href="/dashboard/approvals">Review now</Link></Button>}
            />
          )}
          {showLowTokens && (
            <AttentionItem
              icon={Zap}
              tone="warning"
              title={`Your token bank is running low (${tokenBank.toLocaleString('en-IN')} remaining).`}
              action={<Button variant="outline" asChild><Link href="/billing">Top up now</Link></Button>}
            />
          )}
          {showConnectNotice && (
            <AttentionItem
              icon={Globe}
              tone="info"
              title="No social accounts connected"
              action={<Button variant="outline" asChild><Link href="/dashboard/accounts">Connect account</Link></Button>}
            >
              Connect one to start publishing and scheduling posts.
            </AttentionItem>
          )}
        </section>
      )}

      <FiguresScope shows={parts.shows} refreshKey={refreshKey}>
        <div className="space-y-6">
          {parts.parts.filter((part) => parts.shows(part.key)).map((part) => (
            <div key={part.key} className="min-w-0">{renderPart(part.key)}</div>
          ))}
        </div>
      </FiguresScope>

    </PageContainer>
  );
}
