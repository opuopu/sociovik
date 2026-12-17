'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/lib/auth-context';
import { supabase, PLAN_CONFIG } from '@/lib/supabase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import Link from 'next/link';
import {
  Users, Zap, Activity, AlertCircle, CheckCircle, Settings,
  TrendingUp, BarChart3, RefreshCw, Loader2, ShieldCheck,
  CreditCard, Clock, ArrowUpRight, Globe, Calendar
} from 'lucide-react';

const healthColors: Record<string, string> = {
  healthy: 'text-green-600 bg-green-50 border-green-100',
  degraded: 'text-yellow-600 bg-yellow-50 border-yellow-100',
  down: 'text-red-600 bg-red-50 border-red-100',
  unknown: 'text-gray-500 bg-gray-50 border-gray-100',
};

const PROVIDER_ICONS: Record<string, string> = {
  fal: '🎨',
  openai: '🤖', gemini: '✨', openrouter: '🔀',
  flux: '🖼️', sagemind: '🧠', nanobanana: '🍌',
};

const planBadge: Record<string, string> = {
  free: 'bg-gray-100 text-gray-600 border-gray-200',
  essential: 'bg-blue-50 text-blue-700 border-blue-100',
  premium: 'bg-blue-600 text-white border-blue-600',
  ultimate: 'bg-gray-900 text-white border-gray-900',
};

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

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  const stats = adminStats ?? {};

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b border-gray-100 px-6 py-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center">
              <ShieldCheck className="w-4 h-4 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-gray-900">Admin Dashboard</h1>
              <p className="text-xs text-gray-500">SocioVik platform management</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button onClick={loadData} variant="outline" size="sm" className="gap-2">
              <RefreshCw className="w-3.5 h-3.5" />Refresh
            </Button>
            <Button asChild size="sm" className="bg-blue-600 hover:bg-blue-700 text-white gap-2">
              <Link href="/admin/ai-settings">
                <Settings className="w-3.5 h-3.5" />AI Settings
              </Link>
            </Button>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">

        {/* Quick nav */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: 'AI Settings', href: '/admin/ai-settings', icon: Zap, color: 'bg-blue-50 text-blue-700 border-blue-100' },
            { label: 'User Dashboard', href: '/dashboard', icon: BarChart3, color: 'bg-green-50 text-green-700 border-green-100' },
            { label: 'Billing', href: '/billing', icon: CreditCard, color: 'bg-orange-50 text-orange-700 border-orange-100' },
            { label: 'Settings', href: '/settings', icon: Settings, color: 'bg-gray-50 text-gray-700 border-gray-100' },
          ].map((nav) => (
            <Link
              key={nav.href}
              href={nav.href}
              className={`flex items-center gap-2.5 p-3 rounded-xl border text-sm font-medium transition-all hover:shadow-sm ${nav.color}`}
            >
              <nav.icon className="w-4 h-4" />
              {nav.label}
              <ArrowUpRight className="w-3 h-3 ml-auto" />
            </Link>
          ))}
        </div>

        {/* Platform stats */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          {[
            { label: 'Total Users', value: stats.total_users ?? 0, sub: `${stats.paid_users ?? 0} paid`, icon: Users, color: 'text-blue-600 bg-blue-50' },
            { label: 'Generations', value: stats.total_generations ?? 0, sub: 'All time', icon: Activity, color: 'text-green-600 bg-green-50' },
            { label: 'Tokens Used', value: Number(stats.total_tokens_used ?? 0).toLocaleString('en-IN'), sub: 'All time', icon: Zap, color: 'text-teal-600 bg-teal-50' },
            { label: 'Published Posts', value: stats.total_published_posts ?? 0, sub: `${stats.total_failed_posts ?? 0} failed`, icon: Globe, color: 'text-orange-500 bg-orange-50' },
            { label: 'Active Providers', value: stats.active_providers ?? 0, sub: `${providers.length} total`, icon: CheckCircle, color: 'text-blue-600 bg-blue-50' },
            { label: 'Errors Today', value: stats.provider_errors_today ?? 0, sub: 'Last 24h', icon: AlertCircle, color: (stats.provider_errors_today ?? 0) > 0 ? 'text-red-500 bg-red-50' : 'text-gray-400 bg-gray-50' },
          ].map((s) => (
            <Card key={s.label} className="border-gray-100 shadow-none">
              <CardContent className="p-4">
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center mb-2 ${s.color}`}>
                  <s.icon className="w-4 h-4" />
                </div>
                <p className="text-xl font-bold text-gray-900">{String(s.value)}</p>
                <p className="text-xs font-medium text-gray-600">{s.label}</p>
                <p className="text-xs text-gray-400">{s.sub}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* User plan breakdown */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {PLANS.map((plan) => (
            <Card key={plan} className="border-gray-100 shadow-none">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-gray-500 mb-1">{PLAN_CONFIG[plan].name}</p>
                  <p className="text-xl font-bold text-gray-900">
                    {planCounts[plan] ?? '—'}
                  </p>
                  <p className="text-xs text-gray-400">users</p>
                </div>
                <Badge className={`text-xs border ${planBadge[plan]}`}>{PLAN_CONFIG[plan].name}</Badge>
              </CardContent>
            </Card>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Provider Health */}
          <Card className="border-gray-100 shadow-none">
            <CardHeader className="pb-3 flex flex-row items-center justify-between">
              <CardTitle className="text-base font-semibold text-gray-900">Provider Health</CardTitle>
              <Button asChild variant="ghost" size="sm" className="text-blue-600 text-xs gap-1">
                <Link href="/admin/ai-settings">Manage <ArrowUpRight className="w-3 h-3" /></Link>
              </Button>
            </CardHeader>
            <CardContent className="space-y-2">
              {providers.length === 0 ? (
                <p className="text-sm text-gray-400 text-center py-6">No providers configured</p>
              ) : providers.map((provider) => (
                <div key={provider.id} className="flex items-center justify-between p-3 rounded-lg border border-gray-100 bg-white">
                  <div className="flex items-center gap-2.5">
                    <span className="text-base">{PROVIDER_ICONS[provider.slug] ?? '🤖'}</span>
                    <div>
                      <p className="text-sm font-medium text-gray-900">{provider.name}</p>
                      <p className="text-xs text-gray-400">
                        {(provider.total_requests ?? 0).toLocaleString('en-IN')} req · {provider.avg_latency_ms ?? 0}ms avg
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {provider.is_default && <Badge className="text-xs bg-blue-600 text-white">Default</Badge>}
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-full border ${healthColors[provider.health_status] ?? healthColors.unknown}`}>
                      {provider.health_status}
                    </span>
                    <div className={`w-2 h-2 rounded-full ${provider.is_enabled ? 'bg-green-400' : 'bg-gray-300'}`} />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Recent Generation Logs */}
          <Card className="border-gray-100 shadow-none">
            <CardHeader className="pb-3 flex flex-row items-center justify-between">
              <CardTitle className="text-base font-semibold text-gray-900">Generation Logs</CardTitle>
              <Select value={logFilter} onValueChange={setLogFilter}>
                <SelectTrigger className="h-7 w-28 text-xs">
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
              {filteredLogs.length === 0 ? (
                <div className="text-center py-8">
                  <Activity className="w-8 h-8 text-gray-200 mx-auto mb-2" />
                  <p className="text-sm text-gray-400">No logs yet</p>
                </div>
              ) : (
                <div className="divide-y divide-gray-50">
                  {filteredLogs.map((log) => (
                    <div key={log.id} className="py-2.5 flex items-start gap-3">
                      <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 mt-1.5 ${
                        log.status === 'success' ? 'bg-green-500' : log.status === 'error' ? 'bg-red-500' : 'bg-yellow-500'
                      }`} />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-gray-800">
                          {PROVIDER_ICONS[log.provider_slug] ?? '🤖'} {log.provider_slug} · {log.content_type} · {log.platform}
                        </p>
                        {log.error_message && (
                          <p className="text-xs text-red-500 truncate mt-0.5">{log.error_message}</p>
                        )}
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className="text-xs text-gray-400">{log.latency_ms}ms</p>
                        <p className="text-xs text-gray-300">
                          {new Date(log.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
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
          <Card className="border-gray-100 shadow-none">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold text-gray-900">Recent Signups</CardTitle>
            </CardHeader>
            <CardContent>
              {recentUsers.length === 0 ? (
                <p className="text-sm text-gray-400 text-center py-6">No users yet</p>
              ) : (
                <div className="divide-y divide-gray-50">
                  {recentUsers.map((u) => (
                    <div key={u.id} className="py-2.5 flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center text-xs font-bold text-blue-700 flex-shrink-0">
                        {(u.full_name || u.email)?.[0]?.toUpperCase() ?? 'U'}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-gray-900 truncate">{u.full_name || 'No name'}</p>
                        <p className="text-xs text-gray-500 truncate">{u.email}</p>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <Badge className={`text-xs border ${planBadge[u.plan] ?? planBadge.free}`}>{u.plan}</Badge>
                        {u.is_admin && <Badge className="text-xs bg-red-50 text-red-600 border-red-100">Admin</Badge>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Scheduler Jobs */}
          <Card className="border-gray-100 shadow-none">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold text-gray-900">Scheduler Jobs</CardTitle>
            </CardHeader>
            <CardContent>
              {schedulerJobs.length === 0 ? (
                <div className="text-center py-8">
                  <Calendar className="w-8 h-8 text-gray-200 mx-auto mb-2" />
                  <p className="text-sm text-gray-400">No scheduler jobs yet</p>
                  <p className="text-xs text-gray-300 mt-1">Jobs run automatically via the native scheduler</p>
                </div>
              ) : (
                <div className="divide-y divide-gray-50">
                  {schedulerJobs.map((job) => (
                    <div key={job.id} className="py-2.5 flex items-center gap-3">
                      <div className={`w-2 h-2 rounded-full flex-shrink-0 ${
                        job.status === 'completed' ? 'bg-green-500' : job.status === 'failed' ? 'bg-red-500' : 'bg-yellow-400'
                      }`} />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-gray-800">{job.job_type}</p>
                        <p className="text-xs text-gray-500">
                          {job.posts_published ?? 0} published · {job.posts_failed ?? 0} failed
                        </p>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <Badge className={`text-xs ${job.status === 'completed' ? 'bg-green-50 text-green-700 border-green-100' : job.status === 'failed' ? 'bg-red-50 text-red-700 border-red-100' : 'bg-yellow-50 text-yellow-700 border-yellow-100'}`}>
                          {job.status}
                        </Badge>
                        <p className="text-xs text-gray-300 mt-0.5">
                          {new Date(job.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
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
    </div>
  );
}
