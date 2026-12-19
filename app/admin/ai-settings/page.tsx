'use client';

import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ServerKeysNotice } from '@/components/admin/server-keys-notice';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { SkeletonList } from '@/components/ux/skeleton';
import { CheckCircle, BarChart3, RefreshCw, Zap } from 'lucide-react';

interface Provider {
  id: string;
  name: string;
  slug: string;
  total_requests: number;
  total_tokens_consumed: number;
  success_count: number;
  avg_latency_ms: number | null;
  model_id: string | null;
}

interface ProviderLog {
  id: string;
  provider_slug: string;
  content_type: string;
  platform: string;
  total_tokens: number;
  latency_ms: number;
  status: string;
  error_message: string;
  is_fallback: boolean;
  attempt_number: number;
  created_at: string;
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function AdminAISettingsPage() {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [logs, setLogs] = useState<ProviderLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [providersError, setProvidersError] = useState<string | null>(null);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState('usage');
  useEffect(() => { loadData(); }, []);

  const loadData = async () => {
    setLoading(true);
    const [provRes, logRes] = await Promise.all([
      supabase.from('ai_providers').select('id,name,slug,total_requests,total_tokens_consumed,success_count,avg_latency_ms,model_id').order('name'),
      supabase.from('ai_provider_logs').select('*').order('created_at', { ascending: false }).limit(100),
    ]);
    if (provRes.error) console.error('[ai-settings] load error:', provRes.error.message);
    if (logRes.error) console.error('[ai-settings] log load error:', logRes.error.message);
    setProvidersError(provRes.error?.message ?? null);
    setLogsError(logRes.error?.message ?? null);
    setProviders(provRes.data ?? []);
    setLogs(logRes.data ?? []);
    setLoading(false);
  };

  const totalRequests = providers.reduce((s, p) => s + (p.total_requests ?? 0), 0);
  const errorLogs     = logs.filter((l) => l.status === 'error');

  const successRate = (provider: Provider) => {
    const reqs = provider.total_requests ?? 0;
    const suc  = provider.success_count ?? 0;
    if (reqs === 0) return null;
    return Math.round((suc / reqs) * 100);
  };

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="AI Engine Settings"
        description="Usage totals and error logs"
        actions={
          <Button onClick={loadData} pending={loading} variant="outline" size="sm" className="gap-2">
            <RefreshCw className="h-4 w-4" aria-hidden="true" />Refresh
          </Button>
        }
      />

      <div>
        <ServerKeysNotice />

        <LoadingSwap loading={loading} skeleton={<Card role="status" aria-label="Loading"><SkeletonList count={6} /></Card>}>
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="mb-6">
            <TabsTrigger value="usage">Usage Stats</TabsTrigger>
            <TabsTrigger value="logs">
              Error Logs
              {logsError && <span className="ml-1.5 text-xs font-medium text-destructive">not loaded</span>}
              {errorLogs.length > 0 && (
                <span className="ml-1.5 rounded-full bg-destructive-soft px-1.5 py-0.5 text-xs font-bold text-destructive">
                  {errorLogs.length}
                </span>
              )}
            </TabsTrigger>
          </TabsList>

          {/* ── USAGE tab ── */}
          <TabsContent value="usage">
            <p className="mb-4 text-sm text-muted-foreground">
              Totals from the earlier provider setup. New generations are not added to them.
            </p>
            <div className="space-y-4">
              {providersError ? (
                <Card role="alert">
                  <ErrorState title="Could not load usage data" message={providersError} onRetry={loadData} />
                </Card>
              ) : providers.filter((p) => (p.total_requests ?? 0) > 0).length === 0 ? (
                <Card>
                  <EmptyState icon={BarChart3} title="No earlier usage data." />
                </Card>
              ) : (
                providers.map((provider) => {
                  const pct = totalRequests > 0 ? Math.round(((provider.total_requests ?? 0) / totalRequests) * 100) : 0;
                  const rate = successRate(provider);
                  return (
                    <Card key={provider.id}>
                      <CardContent className="p-5">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <Zap className="h-4 w-4 text-primary" aria-hidden="true" />
                            <span className="font-semibold text-foreground">{provider.name}</span>
                            {provider.model_id && (
                              <span className="break-all font-mono text-xs text-muted-foreground">{provider.model_id}</span>
                            )}
                          </div>
                          <span className="text-sm text-muted-foreground">{pct}% of usage</span>
                        </div>
                        <div className="mb-4 h-2 w-full rounded-full bg-secondary">
                          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                        </div>
                        <div className="grid grid-cols-2 gap-4 text-xs text-muted-foreground sm:grid-cols-4">
                          <div>
                            <p className="text-lg font-bold tabular-nums text-foreground">{(provider.total_requests ?? 0).toLocaleString()}</p>
                            <p>Requests</p>
                          </div>
                          <div>
                            <p className="text-lg font-bold tabular-nums text-foreground">{(provider.total_tokens_consumed ?? 0).toLocaleString()}</p>
                            <p>Tokens</p>
                          </div>
                          <div>
                            <p className="text-lg font-bold tabular-nums text-foreground">{provider.avg_latency_ms ?? 0}ms</p>
                            <p>Avg latency</p>
                          </div>
                          <div>
                            <p className={`text-lg font-bold tabular-nums ${rate !== null ? (rate >= 90 ? 'text-success' : rate >= 70 ? 'text-warning' : 'text-destructive') : 'text-muted-foreground'}`}>
                              {rate !== null ? `${rate}%` : '—'}
                            </p>
                            <p>Success rate</p>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })
              )}
            </div>
          </TabsContent>

          {/* ── LOGS tab ── */}
          <TabsContent value="logs">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle>
                  Error logs
                  <span className="ml-2 text-xs font-normal text-muted-foreground">from your own account, last 100 generations</span>
                </CardTitle>
              </CardHeader>
              <CardContent>
                {logsError ? (
                  <div role="alert"><ErrorState title="Could not load error logs" message={logsError} onRetry={loadData} /></div>
                ) : errorLogs.length === 0 ? (
                  <EmptyState icon={CheckCircle} title="No errors recorded." />
                ) : (
                  <div className="divide-y divide-border">
                    {errorLogs.map((log) => (
                      <div key={log.id} className="py-3 flex items-start gap-4">
                        <div className="w-2 h-2 rounded-full flex-shrink-0 mt-1.5 bg-destructive" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-medium text-foreground">
                              {log.provider_slug}
                            </span>
                            <Badge variant="outline" className="text-xs capitalize">{log.content_type}</Badge>
                            <Badge variant="outline" className="text-xs capitalize">{log.platform}</Badge>
                            {log.is_fallback && (
                              <Badge variant="warning">
                                fallback #{log.attempt_number}
                              </Badge>
                            )}
                          </div>
                          {log.error_message && (
                            <p className="mt-0.5 break-all text-xs text-destructive">{log.error_message}</p>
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
          </TabsContent>
        </Tabs>
        </LoadingSwap>
      </div>
    </PageContainer>
  );
}
