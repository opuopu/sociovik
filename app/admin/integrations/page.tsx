'use client';

import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { n8nHealthCheck, n8nBackup, n8nReports } from '@/lib/n8n-service';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import {
  Activity, CheckCircle, XCircle, RefreshCw, Loader2, Zap,
  Database, Send, Clock, BarChart3, Users, AlertTriangle,
  Globe, Shield, Wifi, WifiOff, ArrowRight, Play
} from 'lucide-react';

interface WebhookStat {
  endpoint: string;
  total: number;
  success: number;
  failed: number;
  last_run: string | null;
  avg_latency: number | null;
}

interface DashboardData {
  n8nStatus: { reachable: boolean; latencyMs: number; error?: string } | null;
  webhookStats: WebhookStat[];
  connectedAccounts: number;
  lastPublish: string | null;
  lastBackup: string | null;
  lastReport: string | null;
  failedExecutions: number;
  emailsSent: number;
  pendingApprovals: number;
}

const WEBHOOKS = [
  { endpoint: 'social-connect', label: 'Social Connect', icon: Users },
  { endpoint: 'social-disconnect', label: 'Social Disconnect', icon: Users },
  { endpoint: 'publish', label: 'Publish', icon: Send },
  { endpoint: 'schedule', label: 'Schedule', icon: Clock },
  { endpoint: 'approval', label: 'Approval', icon: Shield },
  { endpoint: 'send-email', label: 'Email Notifications', icon: Send },
  { endpoint: 'media-process', label: 'Media Processing', icon: Database },
  { endpoint: 'backup', label: 'Backup', icon: Database },
  { endpoint: 'reports', label: 'Reports', icon: BarChart3 },
];

export default function AdminIntegrationsPage() {
  const { toast } = useToast();
  const [data, setData] = useState<DashboardData>({
    n8nStatus: null,
    webhookStats: [],
    connectedAccounts: 0,
    lastPublish: null,
    lastBackup: null,
    lastReport: null,
    failedExecutions: 0,
    emailsSent: 0,
    pendingApprovals: 0,
  });
  const [loading, setLoading] = useState(true);
  const [testingConnection, setTestingConnection] = useState(false);
  const [runningBackup, setRunningBackup] = useState(false);
  const [runningReport, setRunningReport] = useState(false);

  const fetchDashboardData = useCallback(async () => {
    setLoading(true);
    try {
      const [accountsRes, webhookLogsRes, emailLogsRes, approvalRes, publishRes] = await Promise.all([
        supabase.from('social_accounts').select('id', { count: 'exact', head: true }).eq('is_active', true),
        supabase.from('n8n_webhook_logs').select('webhook_endpoint, status, latency_ms, created_at').order('created_at', { ascending: false }).limit(500),
        supabase.from('email_logs').select('id', { count: 'exact', head: true }).eq('status', 'sent'),
        supabase.from('approval_logs').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('publishing_posts').select('published_at').eq('status', 'published').order('published_at', { ascending: false }).limit(1),
      ]);

      // Aggregate webhook stats per endpoint
      const logs = webhookLogsRes.data ?? [];
      const statsMap = new Map<string, WebhookStat>();
      for (const log of logs) {
        const ep = log.webhook_endpoint;
        if (!statsMap.has(ep)) {
          statsMap.set(ep, { endpoint: ep, total: 0, success: 0, failed: 0, last_run: null, avg_latency: null });
        }
        const s = statsMap.get(ep)!;
        s.total++;
        if (log.status === 'success') s.success++;
        if (log.status === 'failed' || log.status === 'timeout') s.failed++;
        if (!s.last_run || log.created_at > s.last_run) s.last_run = log.created_at;
        if (log.latency_ms) s.avg_latency = s.avg_latency ? Math.round((s.avg_latency + log.latency_ms) / 2) : log.latency_ms;
      }

      const failedTotal = logs.filter((l) => l.status === 'failed' || l.status === 'timeout').length;
      const backupLogs = logs.filter((l) => l.webhook_endpoint === 'backup' && l.status === 'success');
      const reportLogs = logs.filter((l) => l.webhook_endpoint === 'reports' && l.status === 'success');

      setData({
        n8nStatus: null,
        webhookStats: Array.from(statsMap.values()),
        connectedAccounts: accountsRes.count ?? 0,
        lastPublish: publishRes.data?.[0]?.published_at ?? null,
        lastBackup: backupLogs[0]?.created_at ?? null,
        lastReport: reportLogs[0]?.created_at ?? null,
        failedExecutions: failedTotal,
        emailsSent: emailLogsRes.count ?? 0,
        pendingApprovals: approvalRes.count ?? 0,
      });
    } catch (err) {
      console.error('[Integrations] Fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchDashboardData(); }, [fetchDashboardData]);

  // Realtime for webhook logs
  useEffect(() => {
    const channel = supabase
      .channel('admin-integrations-realtime')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'n8n_webhook_logs' }, () => fetchDashboardData())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'email_logs' }, () => fetchDashboardData())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [fetchDashboardData]);

  const handleTestConnection = async () => {
    setTestingConnection(true);
    try {
      const result = await n8nHealthCheck();
      setData((prev) => ({ ...prev, n8nStatus: result }));
      if (result.reachable) {
        toast({ title: `n8n reachable — ${result.latencyMs}ms latency` });
      } else {
        toast({ title: 'n8n unreachable', description: result.error, variant: 'destructive' });
      }
    } catch (err: unknown) {
      toast({ title: 'Connection test failed', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally {
      setTestingConnection(false);
    }
  };

  const handleRunBackup = async () => {
    setRunningBackup(true);
    try {
      const result = await n8nBackup({ scope: 'full' });
      if (result.success) {
        toast({ title: 'Backup triggered successfully' });
        setData((prev) => ({ ...prev, lastBackup: new Date().toISOString() }));
      } else {
        toast({ title: 'Backup failed', description: result.error, variant: 'destructive' });
      }
    } finally {
      setRunningBackup(false);
    }
  };

  const handleGenerateReport = async () => {
    setRunningReport(true);
    try {
      const result = await n8nReports({ report_type: 'weekly' });
      if (result.success) {
        toast({ title: 'Report generation triggered' });
        setData((prev) => ({ ...prev, lastReport: new Date().toISOString() }));
      } else {
        toast({ title: 'Report generation failed', description: result.error, variant: 'destructive' });
      }
    } finally {
      setRunningReport(false);
    }
  };

  const formatTime = (iso: string | null) => {
    if (!iso) return 'Never';
    return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  };

  const getStatForEndpoint = (endpoint: string): WebhookStat | undefined =>
    data.webhookStats.find((s) => s.endpoint === endpoint);

  const totalCalls = data.webhookStats.reduce((s, w) => s + w.total, 0);
  const totalSuccess = data.webhookStats.reduce((s, w) => s + w.success, 0);
  const successRate = totalCalls > 0 ? Math.round((totalSuccess / totalCalls) * 100) : 0;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">n8n Integrations</h1>
          <p className="text-sm text-gray-500 mt-0.5">Monitor webhooks, automation health, and workflow executions</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={fetchDashboardData} className="gap-1.5 h-9" disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button size="sm" onClick={handleTestConnection} disabled={testingConnection} className="gap-1.5 h-9 bg-blue-600 hover:bg-blue-700 text-white">
            {testingConnection ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wifi className="w-3.5 h-3.5" />}
            Test Connection
          </Button>
        </div>
      </div>

      {/* n8n Status Banner */}
      <div className={`rounded-xl border p-4 mb-6 flex items-center gap-4 ${
        data.n8nStatus === null ? 'bg-gray-50 border-gray-200' :
        data.n8nStatus.reachable ? 'bg-green-50 border-green-200' : 'bg-red-50 border-red-200'
      }`}>
        {data.n8nStatus === null ? (
          <WifiOff className="w-5 h-5 text-gray-400 flex-shrink-0" />
        ) : data.n8nStatus.reachable ? (
          <CheckCircle className="w-5 h-5 text-green-600 flex-shrink-0" />
        ) : (
          <XCircle className="w-5 h-5 text-red-500 flex-shrink-0" />
        )}
        <div className="flex-1">
          <p className="text-sm font-semibold text-gray-900">
            {data.n8nStatus === null ? 'n8n Connection — Not tested yet' :
             data.n8nStatus.reachable ? `n8n Connected — ${data.n8nStatus.latencyMs}ms` : 'n8n Unreachable'}
          </p>
          <p className="text-xs text-gray-500">
            {data.n8nStatus?.error ?? 'Click "Test Connection" to verify live status'}
          </p>
        </div>
        {data.n8nStatus?.reachable && (
          <Badge className="bg-green-100 text-green-700 border-green-200 text-xs">Online</Badge>
        )}
        {data.n8nStatus && !data.n8nStatus.reachable && (
          <Badge className="bg-red-100 text-red-700 border-red-200 text-xs">Offline</Badge>
        )}
      </div>

      {/* Overview cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {[
          { label: 'Connected Accounts', value: data.connectedAccounts, icon: Users, color: 'blue' },
          { label: 'Total Webhook Calls', value: totalCalls, icon: Zap, color: 'blue' },
          { label: 'Success Rate', value: `${successRate}%`, icon: Activity, color: successRate >= 90 ? 'green' : successRate >= 70 ? 'yellow' : 'red' },
          { label: 'Failed Executions', value: data.failedExecutions, icon: AlertTriangle, color: data.failedExecutions > 0 ? 'red' : 'green' },
        ].map((s) => (
          <Card key={s.label} className="border-gray-100 shadow-none">
            <CardContent className="p-4">
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center mb-2 ${
                s.color === 'blue' ? 'bg-blue-50' : s.color === 'green' ? 'bg-green-50' : s.color === 'yellow' ? 'bg-yellow-50' : 'bg-red-50'
              }`}>
                <s.icon className={`w-4 h-4 ${
                  s.color === 'blue' ? 'text-blue-600' : s.color === 'green' ? 'text-green-600' : s.color === 'yellow' ? 'text-yellow-600' : 'text-red-500'
                }`} />
              </div>
              <p className="text-xl font-bold text-gray-900">{s.value}</p>
              <p className="text-xs text-gray-500">{s.label}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Webhook Health Table */}
        <div className="lg:col-span-2">
          <Card className="border-gray-100 shadow-none">
            <CardHeader className="pb-3 pt-4 px-4">
              <CardTitle className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                <Activity className="w-4 h-4" />
                Webhook Health
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-4">
              {loading ? (
                <div className="flex justify-center py-10">
                  <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
                </div>
              ) : (
                <div className="space-y-2">
                  {WEBHOOKS.map(({ endpoint, label, icon: Icon }) => {
                    const stat = getStatForEndpoint(endpoint);
                    const rate = stat && stat.total > 0 ? Math.round((stat.success / stat.total) * 100) : null;
                    return (
                      <div key={endpoint} className="flex items-center gap-3 py-2.5 border-b border-gray-50 last:border-0">
                        <div className="w-7 h-7 rounded-lg bg-gray-100 flex items-center justify-center flex-shrink-0">
                          <Icon className="w-3.5 h-3.5 text-gray-500" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-gray-800">{label}</p>
                          <p className="text-xs text-gray-400">/webhook/{endpoint}</p>
                        </div>
                        <div className="text-right flex-shrink-0">
                          {stat ? (
                            <>
                              <div className="flex items-center gap-1.5 justify-end">
                                <span className={`w-1.5 h-1.5 rounded-full ${rate !== null && rate >= 90 ? 'bg-green-500' : rate !== null && rate >= 70 ? 'bg-yellow-500' : 'bg-red-500'}`} />
                                <span className="text-xs font-semibold text-gray-700">{rate}%</span>
                              </div>
                              <p className="text-xs text-gray-400">{stat.total} calls · last {formatTime(stat.last_run)}</p>
                            </>
                          ) : (
                            <span className="text-xs text-gray-300">No calls yet</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right panel: Status + Actions */}
        <div className="space-y-4">
          {/* Status cards */}
          <Card className="border-gray-100 shadow-none">
            <CardHeader className="pb-2 pt-4 px-4">
              <CardTitle className="text-sm font-semibold text-gray-700">System Status</CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-4 space-y-3">
              {[
                { label: 'Last Publish', value: formatTime(data.lastPublish), icon: Send },
                { label: 'Last Backup', value: formatTime(data.lastBackup), icon: Database },
                { label: 'Last Report', value: formatTime(data.lastReport), icon: BarChart3 },
                { label: 'Emails Sent', value: data.emailsSent.toString(), icon: Send },
                { label: 'Pending Approvals', value: data.pendingApprovals.toString(), icon: Shield },
              ].map((item) => (
                <div key={item.label} className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-gray-50 border border-gray-100 flex items-center justify-center flex-shrink-0">
                    <item.icon className="w-3.5 h-3.5 text-gray-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-gray-500">{item.label}</p>
                    <p className="text-xs font-semibold text-gray-800">{item.value}</p>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Actions */}
          <Card className="border-gray-100 shadow-none">
            <CardHeader className="pb-2 pt-4 px-4">
              <CardTitle className="text-sm font-semibold text-gray-700">Actions</CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-4 space-y-2">
              <Button
                variant="outline"
                size="sm"
                className="w-full justify-between h-9 text-sm"
                onClick={handleTestConnection}
                disabled={testingConnection}
              >
                <span className="flex items-center gap-2">
                  {testingConnection ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wifi className="w-3.5 h-3.5 text-blue-500" />}
                  Test n8n Connection
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-gray-300" />
              </Button>

              <Button
                variant="outline"
                size="sm"
                className="w-full justify-between h-9 text-sm"
                onClick={handleRunBackup}
                disabled={runningBackup}
              >
                <span className="flex items-center gap-2">
                  {runningBackup ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Database className="w-3.5 h-3.5 text-green-500" />}
                  Run Backup
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-gray-300" />
              </Button>

              <Button
                variant="outline"
                size="sm"
                className="w-full justify-between h-9 text-sm"
                onClick={handleGenerateReport}
                disabled={runningReport}
              >
                <span className="flex items-center gap-2">
                  {runningReport ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BarChart3 className="w-3.5 h-3.5 text-orange-500" />}
                  Generate Report
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-gray-300" />
              </Button>

              <Button
                variant="outline"
                size="sm"
                className="w-full justify-between h-9 text-sm"
                onClick={fetchDashboardData}
                disabled={loading}
              >
                <span className="flex items-center gap-2">
                  <RefreshCw className={`w-3.5 h-3.5 text-gray-400 ${loading ? 'animate-spin' : ''}`} />
                  Refresh Status
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-gray-300" />
              </Button>
            </CardContent>
          </Card>

          {/* API endpoints reference */}
          <Card className="border-gray-100 shadow-none">
            <CardHeader className="pb-2 pt-4 px-4">
              <CardTitle className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                <Globe className="w-3.5 h-3.5" />
                API Config
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-4">
              <p className="text-xs text-gray-400 mb-2">Base URL</p>
              <p className="text-xs font-mono text-gray-600 bg-gray-50 rounded p-2 break-all">
                {process.env.NEXT_PUBLIC_N8N_BASE_URL ?? 'Not configured'}
              </p>
              <p className="text-xs text-gray-400 mt-3 mb-1">Auth</p>
              <p className="text-xs font-mono text-gray-600 bg-gray-50 rounded p-2">Bearer ••••••••</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
