'use client';

import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ServerKeysNotice } from '@/components/admin/server-keys-notice';
import { CheckCircle, BarChart3, RefreshCw, Loader2 } from 'lucide-react';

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

const PROVIDER_ICONS: Record<string, string> = {
  claude: '🧠',
  openai: '🤖',
  gemini: '✨',
  openrouter: '🔀',
  flux: '🖼️',
};

// ── Main page ─────────────────────────────────────────────────────────────────

export default function AdminAISettingsPage() {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [logs, setLogs] = useState<ProviderLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('usage');
  useEffect(() => { loadData(); }, []);

  const loadData = async () => {
    setLoading(true);
    const [provRes, logRes] = await Promise.all([
      supabase.from('ai_providers').select('id,name,slug,total_requests,total_tokens_consumed,success_count,avg_latency_ms,model_id').order('name'),
      supabase.from('ai_provider_logs').select('*').order('created_at', { ascending: false }).limit(100),
    ]);
    if (provRes.error) console.error('[ai-settings] load error:', provRes.error.message);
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

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-white border-b border-gray-100 px-6 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-gray-900">AI Engine Settings</h1>
            <p className="text-sm text-gray-500">Usage totals and error logs</p>
          </div>
          <Button onClick={loadData} variant="outline" size="sm" className="gap-2">
            <RefreshCw className="w-3.5 h-3.5" />Refresh
          </Button>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-6 py-6">
        <ServerKeysNotice />

        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="mb-6 bg-gray-100">
            <TabsTrigger value="usage">Usage Stats</TabsTrigger>
            <TabsTrigger value="logs">
              Error Logs
              {errorLogs.length > 0 && (
                <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-red-100 text-red-600 text-[10px] font-bold">
                  {errorLogs.length}
                </span>
              )}
            </TabsTrigger>
          </TabsList>

          {/* ── USAGE tab ── */}
          <TabsContent value="usage">
            <p className="text-xs text-gray-500 mb-4">
              Totals from the earlier provider setup. New generations are not added to them.
            </p>
            <div className="space-y-4">
              {providers.filter((p) => (p.total_requests ?? 0) > 0).length === 0 ? (
                <Card className="border-gray-100 shadow-none">
                  <CardContent className="py-16 text-center">
                    <BarChart3 className="w-10 h-10 text-gray-300 mx-auto mb-3" />
                    <p className="text-sm text-gray-400">No earlier usage data.</p>
                  </CardContent>
                </Card>
              ) : (
                providers.map((provider) => {
                  const pct = totalRequests > 0 ? Math.round(((provider.total_requests ?? 0) / totalRequests) * 100) : 0;
                  const rate = successRate(provider);
                  return (
                    <Card key={provider.id} className="border-gray-100 shadow-none">
                      <CardContent className="p-5">
                        <div className="flex items-center justify-between mb-3">
                          <div className="flex items-center gap-2">
                            <span className="text-lg">{PROVIDER_ICONS[provider.slug] ?? '🤖'}</span>
                            <span className="font-semibold text-gray-900">{provider.name}</span>
                            {provider.model_id && (
                              <span className="text-xs text-gray-400 font-mono">{provider.model_id}</span>
                            )}
                          </div>
                          <span className="text-sm text-gray-500">{pct}% of usage</span>
                        </div>
                        <div className="w-full h-1.5 bg-gray-100 rounded-full mb-4">
                          <div className="h-full bg-blue-500 rounded-full transition-all" style={{ width: `${pct}%` }} />
                        </div>
                        <div className="grid grid-cols-4 gap-4 text-center text-xs text-gray-500">
                          <div>
                            <p className="text-base font-bold text-gray-900">{(provider.total_requests ?? 0).toLocaleString()}</p>
                            <p>Requests</p>
                          </div>
                          <div>
                            <p className="text-base font-bold text-gray-900">{(provider.total_tokens_consumed ?? 0).toLocaleString()}</p>
                            <p>Tokens</p>
                          </div>
                          <div>
                            <p className="text-base font-bold text-gray-900">{provider.avg_latency_ms ?? 0}ms</p>
                            <p>Avg latency</p>
                          </div>
                          <div>
                            <p className={`text-base font-bold ${rate !== null ? (rate >= 90 ? 'text-green-600' : rate >= 70 ? 'text-yellow-600' : 'text-red-500') : 'text-gray-400'}`}>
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
            <Card className="border-gray-100 shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold text-gray-900">
                  Error logs
                  <span className="ml-2 text-xs font-normal text-gray-400">from your own account, last 100 generations</span>
                </CardTitle>
              </CardHeader>
              <CardContent>
                {errorLogs.length === 0 ? (
                  <div className="py-12 text-center">
                    <CheckCircle className="w-10 h-10 text-green-300 mx-auto mb-3" />
                    <p className="text-sm text-gray-400">No errors recorded.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-gray-100">
                    {errorLogs.map((log) => (
                      <div key={log.id} className="py-3 flex items-start gap-4">
                        <div className="w-2 h-2 rounded-full flex-shrink-0 mt-1.5 bg-red-500" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-medium text-gray-900">
                              {PROVIDER_ICONS[log.provider_slug] ?? '🤖'} {log.provider_slug}
                            </span>
                            <Badge variant="outline" className="text-xs capitalize">{log.content_type}</Badge>
                            <Badge variant="outline" className="text-xs capitalize">{log.platform}</Badge>
                            {log.is_fallback && (
                              <Badge className="text-xs bg-orange-100 text-orange-700 border-0">
                                fallback #{log.attempt_number}
                              </Badge>
                            )}
                          </div>
                          {log.error_message && (
                            <p className="text-xs text-red-500 mt-0.5 break-all">{log.error_message}</p>
                          )}
                        </div>
                        <div className="text-right flex-shrink-0">
                          <p className="text-xs text-gray-500">{log.latency_ms}ms</p>
                          <p className="text-xs text-gray-400">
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
      </div>
    </div>
  );
}
