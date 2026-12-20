'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/lib/auth-context';
import { supabase, PLAN_CONFIG } from '@/lib/supabase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import Link from 'next/link';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { StatCard, type StatCardTone } from '@/components/ux/stat-card';
import { StatGrid } from '@/components/ux/stat-grid';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { SkeletonCard, SkeletonStatsRow } from '@/components/ux/skeleton';
import { PlanBadge } from '@/components/ux/plan-badge';
import {
  Users, Zap, Activity, AlertCircle, CheckCircle, Settings,
  BarChart3, RefreshCw,
  CreditCard, ArrowUpRight, Globe, Calendar
} from 'lucide-react';

const healthColors: Record<string, string> = {
  healthy: 'bg-success-soft text-success',
  degraded: 'bg-warning-soft text-warning',
  down: 'bg-destructive-soft text-destructive',
  unknown: 'bg-secondary text-muted-foreground',
};

type Section = 'stats' | 'providers' | 'logs' | 'users' | 'jobs';

const PLANS = ['free', 'essential', 'premium', 'ultimate'] as const;

export default function AdminDashboardPage() {
  const { user } = useAuth();
  const [adminStats, setAdminStats] = useState<any>(null);
  const [planCounts, setPlanCounts] = useState<Record<string, number | null>>({});
  const [providers, setProviders] = useState<any[]>([]);
  const [recentLogs, setRecentLogs] = useState<any[]>([]);
  const [recentUsers, setRecentUsers] = useState<any[]>([]);
  const [schedulerJobs, setSchedulerJobs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadErrors, setLoadErrors] = useState<Partial<Record<Section, string>>>({});
  const [logFilter, setLogFilter] = useState('all');

  const loadData = useCallback(async () => {
    setLoading(true);
    console.log('[Admin] Loading dashboard data');

    const [statsRes, provRes, logRes, usersRes, jobsRes, planRes] = await Promise.all([
      supabase.rpc('get_admin_stats'),
      supabase.from('ai_providers').select('*').order('total_requests', { ascending: false }),
      supabase.from('ai_provider_logs').select('*').order('created_at', { ascending: false }).limit(20),
      supabase.from('users_profile')
        .select('id, email, full_name, plan, token_bank, is_admin, created_at')
        .order('created_at', { ascending: false })
        .limit(10),
      supabase.from('scheduler_jobs').select('*').order('created_at', { ascending: false }).limit(5),
      Promise.all(PLANS.map((plan) =>
        supabase.from('users_profile').select('id', { count: 'exact', head: true }).eq('plan', plan))),
    ]);

    if (statsRes.error) console.error('[Admin] Stats error:', statsRes.error.message);
    if (provRes.error) console.error('[Admin] Providers error:', provRes.error.message);
    if (logRes.error) console.error('[Admin] Logs error:', logRes.error.message);
    if (usersRes.error) console.error('[Admin] Users error:', usersRes.error.message);

    if (jobsRes.error) console.error('[Admin] Scheduler jobs error:', jobsRes.error.message);
    setLoadErrors({
      stats: statsRes.error?.message,
      providers: provRes.error?.message,
      logs: logRes.error?.message,
      users: usersRes.error?.message,
      jobs: jobsRes.error?.message,
    });

    planRes.forEach((res, i) => {
      if (res.error) console.error(`[Admin] ${PLANS[i]} plan count error:`, res.error.message);
    });

    setAdminStats(statsRes.data ?? {});
    // null means the count could not be read; it must not look like zero.
    setPlanCounts(Object.fromEntries(PLANS.map((plan, i) => [plan, planRes[i].error ? null : planRes[i].count])));
    setProviders(provRes.data ?? []);
    setRecentLogs(logRes.data ?? []);
    setRecentUsers(usersRes.data ?? []);
    setSchedulerJobs(jobsRes.data ?? []);
    setLoading(false);
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  const filteredLogs = logFilter === 'all' ? recentLogs : recentLogs.filter((l) => l.status === logFilter);

  const stats = adminStats ?? {};

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Admin Dashboard"
        description="SocioVik platform management"
        actions={
          <>
            <Button onClick={loadData} pending={loading} variant="outline" className="gap-2">
              <RefreshCw className="h-4 w-4" aria-hidden="true" />Refresh
            </Button>
            <Button asChild className="gap-2">
              <Link href="/admin/ai-settings">
                <Settings className="h-4 w-4" aria-hidden="true" />AI Settings
              </Link>
            </Button>
          </>
        }
      />

      <LoadingSwap
        loading={loading}
        skeleton={
          <div role="status" aria-label="Loading" className="space-y-6">
            <SkeletonStatsRow />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2"><SkeletonCard /><SkeletonCard /></div>
          </div>
        }
      >
      <div className="space-y-6">

        {/* Platform stats */}
        {loadErrors.stats ? (
          <Card role="alert">
            <ErrorState className="py-8" title="Could not load platform totals" message={loadErrors.stats} onRetry={loadData} />
          </Card>
        ) : (
        <StatGrid columns={6}>
          {([
            { label: 'Total Users', value: stats.total_users ?? 0, sub: `${stats.paid_users ?? 0} paid`, icon: Users, tone: 'primary' },
            { label: 'Generations', value: stats.total_generations ?? 0, sub: 'All time', icon: Activity, tone: 'success' },
            { label: 'Tokens Used', value: Number(stats.total_tokens_used ?? 0).toLocaleString('en-IN'), sub: 'All time', icon: Zap, tone: 'info' },
            { label: 'Published Posts', value: stats.total_published_posts ?? 0, sub: `${stats.total_failed_posts ?? 0} failed`, icon: Globe, tone: 'warning' },
            { label: 'Active Providers', value: stats.active_providers ?? 0, sub: loadErrors.providers ? 'Total not loaded' : `${providers.length} total`, icon: CheckCircle, tone: 'primary' },
            { label: 'Errors Today', value: stats.provider_errors_today ?? 0, sub: 'Last 24h', icon: AlertCircle, tone: (stats.provider_errors_today ?? 0) > 0 ? 'destructive' : 'default' },
          ] as { label: string; value: React.ReactNode; sub: string; icon: typeof Users; tone: StatCardTone }[]).map((s) => (
            <StatCard key={s.label} label={s.label} value={String(s.value)} hint={s.sub} icon={s.icon} tone={s.tone} />
          ))}
        </StatGrid>
        )}

        {/* User plan breakdown */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
          {PLANS.map((plan) => (
            <Card key={plan}>
              <CardContent className="flex items-center justify-between p-4">
                <div>
                  <p className="mb-1 text-sm text-muted-foreground">{PLAN_CONFIG[plan].name}</p>
                  <p className="text-2xl font-bold text-foreground">
                    {planCounts[plan] ?? '—'}
                  </p>
                  <p className={`text-xs ${planCounts[plan] == null ? 'text-destructive' : 'text-muted-foreground'}`}>{planCounts[plan] == null ? 'Could not load' : 'users'}</p>
                </div>
                {/* Repeats the name, so it goes where there is no room */}
                <span className="hidden shrink-0 lg:inline-flex"><PlanBadge plan={plan} /></span>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Quick nav */}
        <div className="stagger grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
          {[
            { label: 'AI Settings', href: '/admin/ai-settings', icon: Zap },
            { label: 'User Dashboard', href: '/dashboard', icon: BarChart3 },
            { label: 'Billing', href: '/billing', icon: CreditCard },
            { label: 'Settings', href: '/settings', icon: Settings },
          ].map((nav) => (
            <Link
              key={nav.href}
              href={nav.href}
              className="flex min-h-12 items-center gap-2.5 rounded-xl border border-border/70 bg-card p-3 text-sm font-medium text-foreground shadow-card lift"
            >
              <nav.icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              {nav.label}
              <ArrowUpRight className="ml-auto h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Provider Health */}
          <Card>
            <CardHeader className="flex min-h-[76px] flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle>Provider Health</CardTitle>
              <Button asChild variant="ghost" className="-mr-3 gap-1 px-3 text-primary">
                <Link href="/admin/ai-settings">Manage <ArrowUpRight className="h-4 w-4" aria-hidden="true" /></Link>
              </Button>
            </CardHeader>
            <CardContent className="divide-y divide-border/70">
              {loadErrors.providers ? (
                <div role="alert"><ErrorState className="py-8" title="Could not load providers" message={loadErrors.providers} onRetry={loadData} /></div>
              ) : providers.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">No providers configured</p>
              ) : providers.map((provider) => (
                <div key={provider.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div className="flex items-center gap-2.5">
                    <Zap className="h-4 w-4 text-primary" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-medium text-foreground">{provider.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {(provider.total_requests ?? 0).toLocaleString('en-IN')} req · {provider.avg_latency_ms ?? 0}ms avg
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {provider.is_default && <Badge>Default</Badge>}
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${healthColors[provider.health_status] ?? healthColors.unknown}`}>
                      {provider.health_status}
                    </span>
                    <div role="img" aria-label={provider.is_enabled ? 'Enabled' : 'Disabled'} className={`w-2 h-2 rounded-full ${provider.is_enabled ? 'bg-success' : 'bg-muted-foreground/40'}`} />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Recent Generation Logs */}
          <Card>
            <CardHeader className="flex min-h-[76px] flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle>Generation Logs</CardTitle>
              <Select value={logFilter} onValueChange={setLogFilter}>
                <SelectTrigger aria-label="Filter logs" className="h-10 w-32 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="success">Success</SelectItem>
                  <SelectItem value="error">Errors</SelectItem>
                </SelectContent>
              </Select>
            </CardHeader>
            <CardContent>
              {loadErrors.logs ? (
                <div role="alert"><ErrorState className="py-8" title="Could not load generation logs" message={loadErrors.logs} onRetry={loadData} /></div>
              ) : filteredLogs.length === 0 ? (
                <EmptyState icon={Activity} title="No logs yet" className="py-8" />
              ) : (
                <div tabIndex={0} role="region" aria-label="Generation logs" className="-mr-3 max-h-96 divide-y divide-border/70 overflow-y-auto pr-3 scrollbar-thin">
                  {filteredLogs.map((log) => (
                    <div key={log.id} className="py-2.5 flex items-start gap-3">
                      <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 mt-1.5 ${
                        log.status === 'success' ? 'bg-success' : log.status === 'error' ? 'bg-destructive' : 'bg-warning'
                      }`} />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-foreground">
                          {log.provider_slug} · {log.content_type} · {log.platform}
                        </p>
                        {log.error_message && (
                          <p className="mt-0.5 truncate text-xs text-destructive">{log.error_message}</p>
                        )}
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className="text-xs text-muted-foreground">{log.latency_ms}ms</p>
                        <p className="text-xs text-muted-foreground">
                          {new Date(log.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Recent Users */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle>Recent Signups</CardTitle>
            </CardHeader>
            <CardContent>
              {loadErrors.users ? (
                <div role="alert"><ErrorState className="py-8" title="Could not load recent signups" message={loadErrors.users} onRetry={loadData} /></div>
              ) : recentUsers.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">No users yet</p>
              ) : (
                <div className="divide-y divide-border/70">
                  {recentUsers.map((u) => (
                    <div key={u.id} className="py-2.5 flex items-center gap-3">
                      <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-accent text-xs font-bold text-accent-foreground">
                        {(u.full_name || u.email)?.[0]?.toUpperCase() ?? 'U'}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{u.full_name || 'No name'}</p>
                        <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <PlanBadge plan={u.plan} />
                        {u.is_admin && <Badge variant="destructive">Admin</Badge>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Scheduler Jobs */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle>Scheduler Jobs</CardTitle>
            </CardHeader>
            <CardContent>
              {loadErrors.jobs ? (
                <div role="alert"><ErrorState className="py-8" title="Could not load scheduler jobs" message={loadErrors.jobs} onRetry={loadData} /></div>
              ) : schedulerJobs.length === 0 ? (
                <EmptyState icon={Calendar} title="No scheduler jobs yet" description="Jobs run automatically via the native scheduler" className="py-8" />
              ) : (
                <div className="divide-y divide-border/70">
                  {schedulerJobs.map((job) => (
                    <div key={job.id} className="py-2.5 flex items-center gap-3">
                      <div className={`w-2 h-2 rounded-full flex-shrink-0 ${
                        job.status === 'completed' ? 'bg-success' : job.status === 'failed' ? 'bg-destructive' : 'bg-warning'
                      }`} />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-foreground">{job.job_type}</p>
                        <p className="text-xs text-muted-foreground">
                          {job.posts_published ?? 0} published · {job.posts_failed ?? 0} failed
                        </p>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <Badge variant={job.status === 'completed' ? 'success' : job.status === 'failed' ? 'destructive' : 'warning'}>
                          {job.status}
                        </Badge>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {new Date(job.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

      </div>
      </LoadingSwap>
    </PageContainer>
  );
}
