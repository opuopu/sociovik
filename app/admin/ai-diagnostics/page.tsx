'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';
import {
  CheckCircle, XCircle, Clock, AlertCircle, Activity,
  RefreshCw, Loader2, Key, Shield, Star, Zap, GitBranch,
} from 'lucide-react';

interface Provider {
  id: string;
  name: string;
  slug: string;
  is_enabled: boolean;
  is_default: boolean;
  supports_text: boolean;
  supports_image: boolean;
  health_status: 'healthy' | 'degraded' | 'down' | 'unknown';
  last_tested_at: string | null;
  last_error: string | null;
  response_time_ms: number | null;
  model_id: string | null;
  api_key: string | null;
  routing_priority: number;
  total_requests: number;
  success_count: number;
  error_count: number;
  supported_content_types: string[];
}

const PROVIDER_ICONS: Record<string, string> = {
  claude: '🧠',
  openai: '🤖',
  gemini: '✨',
  openrouter: '🔀',
  flux: '🖼️',
};

const statusConfig: Record<string, { label: string; color: string; dot: string; pulse: boolean }> = {
  healthy:  { label: 'Connected',  color: 'text-green-700 bg-green-50 border-green-200',  dot: 'bg-green-500',  pulse: true  },
  degraded: { label: 'Degraded',   color: 'text-yellow-700 bg-yellow-50 border-yellow-200', dot: 'bg-yellow-500', pulse: false },
  down:     { label: 'Error',      color: 'text-red-700 bg-red-50 border-red-200',        dot: 'bg-red-500',    pulse: false },
  unknown:  { label: 'Not Tested', color: 'text-gray-600 bg-gray-100 border-gray-200',    dot: 'bg-gray-400',   pulse: false },
};

interface TestResult {
  health: 'healthy' | 'down';
  latency: number;
  error: string | null;
  usedFallback?: boolean;
  failedProviders?: string[];
}

function classifyError(raw: string, status?: number): string {
  if (!raw) return `Unknown error${status ? ` (HTTP ${status})` : ''}`;
  const r = raw.toLowerCase();
  if (r.includes('missing api key') || r.includes('configure it')) return raw;
  if (r.includes('invalid api key') || status === 401) return raw;
  if (r.includes('billing required') || status === 402) return raw;
  if (r.includes('quota exceeded') || r.includes('quota')) return raw;
  if (r.includes('rate limit') || status === 429) return raw;
  if (r.includes('model not found') || r.includes('invalid model') || status === 404) return raw;
  if (r.includes('timeout') || status === 503 || status === 504) return raw;
  if (r.includes('provider disabled') || r.includes('content blocked')) return raw;
  if (r.includes('insufficient tokens')) return 'Insufficient tokens — add tokens to test';
  return raw;
}

export default function AIDiagnosticsPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [providers, setProviders] = useState<Provider[]>([]);
  const [loading, setLoading] = useState(true);
  const [testingAll, setTestingAll] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [lastResults, setLastResults] = useState<Record<string, TestResult>>({});
  // Only show errors for providers tested this session
  const [testedInSession, setTestedInSession] = useState<Set<string>>(new Set());

  useEffect(() => { loadProviders(); }, []);

  const loadProviders = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('ai_providers')
      .select('id,name,slug,is_enabled,is_default,supports_text,supports_image,health_status,last_tested_at,last_error,response_time_ms,model_id,api_key,routing_priority,total_requests,success_count,error_count,supported_content_types')
      .order('routing_priority', { ascending: true })
      .order('name');
    if (error) console.error('[ai-diagnostics] load error:', error.message);
    setProviders(data ?? []);
    setLoading(false);
  };

  // Pick a content type that matches what the provider actually supports
  const testContentType = (p: Provider) =>
    p.supports_image && !p.supports_text ? 'image_variation' : 'post';

  const runTest = async (provider: Provider): Promise<TestResult> => {
    // Mark as tested this session before running
    setTestedInSession((prev) => { const s = new Set(Array.from(prev)); s.add(provider.slug); return s; });

    // Pre-flight: missing API key (only for enabled providers)
    if (!provider.api_key && provider.is_enabled) {
      const errMsg = `Missing API Key — paste it in Admin > AI Settings first`;
      setProviders((prev) => prev.map((p) => p.id === provider.id ? { ...p, health_status: 'down', last_error: errMsg } : p));
      return { health: 'down', latency: 0, error: errMsg };
    }

    // Pre-flight: disabled
    if (!provider.is_enabled) {
      return { health: 'down', latency: 0, error: 'Provider is disabled' };
    }

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error('Not authenticated — please sign in again');

    const contentType = testContentType(provider);
    const testPrompt = provider.supports_image && !provider.supports_text
      ? 'A vibrant social media product image with clean white background.'
      : 'Write a one-sentence test message for a social media post.';

    let responseText = '';
    let data: Record<string, unknown> = {};

    try {
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/ai-generate`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${session.access_token}`,
            'Content-Type': 'application/json',
            Apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
          },
          body: JSON.stringify({
            prompt: testPrompt,
            contentType,
            platform: 'general',
            provider: provider.slug,
            userId: user?.id,
            testMode: true, // no failover, no token deduction
          }),
        }
      );

      responseText = await res.text();
      try { data = JSON.parse(responseText); } catch { data = { raw: responseText }; }

      const latency = (data as any).latency ?? 0;
      const success = res.ok && (data as any).success === true;
      const errMsg = success ? null : classifyError((data as any).error ?? responseText, res.status);

      // Edge function already updated the provider's health in DB — just sync local state
      setProviders((prev) => prev.map((p) =>
        p.id === provider.id
          ? { ...p, health_status: success ? 'healthy' : 'down', last_tested_at: new Date().toISOString(), last_error: errMsg, response_time_ms: latency || null }
          : p
      ));

      return { health: success ? 'healthy' : 'down', latency, error: errMsg };
    } catch (fetchErr: any) {
      const errMsg = fetchErr.message.includes('fetch') ? 'Provider Timeout — network request failed' : fetchErr.message;

      setProviders((prev) => prev.map((p) =>
        p.id === provider.id
          ? { ...p, health_status: 'down', last_tested_at: new Date().toISOString(), last_error: errMsg }
          : p
      ));

      // Persist failure via admin policy
      const { error: dbErr } = await supabase.from('ai_providers').update({
        health_status: 'down',
        last_tested_at: new Date().toISOString(),
        last_error: errMsg,
      }).eq('id', provider.id);
      if (dbErr) console.error('[diagnostics] update:', dbErr.message);

      return { health: 'down', latency: 0, error: errMsg };
    }
  };

  const testOne = async (provider: Provider) => {
    setTestingId(provider.id);
    try {
      const result = await runTest(provider);
      setLastResults((prev) => ({ ...prev, [provider.slug]: result }));
      toast({
        title: result.health === 'healthy' ? `${provider.name} — Connected` : `${provider.name} — Failed`,
        description: result.health === 'healthy'
          ? `${result.latency}ms response time`
          : result.error ?? 'Unknown error',
        variant: result.health === 'healthy' ? 'default' : 'destructive',
      });
    } catch (err: any) {
      toast({ title: 'Test error', description: err.message, variant: 'destructive' });
    } finally {
      setTestingId(null);
    }
  };

  const testAll = async () => {
    setTestingAll(true);
    let healthy = 0;
    let failed = 0;
    for (const provider of providers.filter((p) => p.is_enabled)) {
      setTestingId(provider.id);
      try {
        const r = await runTest(provider);
        setLastResults((prev) => ({ ...prev, [provider.slug]: r }));
        if (r.health === 'healthy') healthy++; else failed++;
      } catch { failed++; }
    }
    setTestingId(null);
    setTestingAll(false);
    toast({ title: 'Diagnostics complete', description: `${healthy} healthy, ${failed} failed` });
  };

  const toggleEnabled = async (provider: Provider) => {
    if (provider.is_default) return;
    const updated = !provider.is_enabled;
    const { error } = await supabase.from('ai_providers').update({ is_enabled: updated }).eq('id', provider.id);
    if (error) { toast({ title: 'Error', description: error.message, variant: 'destructive' }); return; }
    setProviders((prev) => prev.map((p) => p.id === provider.id ? { ...p, is_enabled: updated } : p));
    toast({ title: updated ? `${provider.name} enabled` : `${provider.name} disabled` });
  };

  const setDefault = async (provider: Provider) => {
    const { error: c } = await supabase.from('ai_providers').update({ is_default: false }).neq('id', provider.id);
    if (c) { toast({ title: 'Error', description: c.message, variant: 'destructive' }); return; }
    const { error: s } = await supabase.from('ai_providers').update({ is_default: true, is_enabled: true }).eq('id', provider.id);
    if (s) { toast({ title: 'Error', description: s.message, variant: 'destructive' }); return; }
    setProviders((prev) => prev.map((p) => ({ ...p, is_default: p.id === provider.id, is_enabled: p.id === provider.id ? true : p.is_enabled })));
    toast({ title: 'Default provider updated', description: `${provider.name} is now the default.` });
  };

  const successRate = (p: Provider): number | null => {
    const reqs = p.total_requests ?? 0;
    if (reqs === 0) return null;
    return Math.round(((p.success_count ?? 0) / reqs) * 100);
  };

  const healthySummary  = providers.filter((p) => p.health_status === 'healthy').length;
  const errorSummary    = providers.filter((p) => p.health_status === 'down').length;
  const untestedSummary = providers.filter((p) => p.health_status === 'unknown').length;

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b border-gray-100 px-6 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-gray-900">AI Diagnostics</h1>
            <p className="text-sm text-gray-500">Provider status, routing order, API key checks, live health tests</p>
          </div>
          <div className="flex items-center gap-3">
            <Button onClick={loadProviders} variant="outline" size="sm" className="gap-1.5">
              <RefreshCw className="w-3.5 h-3.5" />Refresh
            </Button>
            <Button
              onClick={testAll}
              disabled={testingAll || testingId !== null}
              size="sm"
              className="bg-blue-600 hover:bg-blue-700 text-white gap-1.5"
            >
              {testingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
              Test All Providers
            </Button>
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-6 py-6">
        {/* Summary */}
        <div className="grid grid-cols-3 gap-4 mb-6">
          {[
            { label: 'Healthy',    value: healthySummary,  icon: CheckCircle, color: 'bg-green-50 text-green-600' },
            { label: 'Errors',     value: errorSummary,    icon: XCircle,     color: 'bg-red-50 text-red-500'    },
            { label: 'Not Tested', value: untestedSummary, icon: Clock,       color: 'bg-gray-100 text-gray-500' },
          ].map((s) => (
            <div key={s.label} className="bg-white border border-gray-100 rounded-xl p-4 flex items-center gap-3">
              <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${s.color}`}>
                <s.icon className="w-5 h-5" />
              </div>
              <div>
                <p className="text-2xl font-bold text-gray-900">{s.value}</p>
                <p className="text-xs text-gray-500">{s.label}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Provider table */}
        <Card className="border-gray-100 shadow-none overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50/50">
                  {['Provider / Model', 'Status', 'API Key', 'Success Rate', 'Active', 'Default', 'Last Test', 'Response', 'Actions'].map((h, i) => (
                    <th
                      key={h}
                      className={`px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wider ${i === 8 ? 'text-right pr-5' : 'text-left'} ${i === 0 ? 'pl-5' : ''}`}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {providers.map((provider) => {
                  const sc = statusConfig[provider.health_status ?? 'unknown'];
                  const isTesting = testingId === provider.id;
                  const rate = successRate(provider);

                  return (
                    <tr key={provider.id} className={`transition-colors hover:bg-gray-50/50 ${provider.is_default ? 'bg-blue-50/30' : ''}`}>
                      {/* Provider / Model */}
                      <td className="pl-5 pr-4 py-4">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 bg-white rounded-xl border border-gray-100 flex items-center justify-center text-lg shadow-sm flex-shrink-0">
                            {PROVIDER_ICONS[provider.slug] ?? '🤖'}
                          </div>
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-gray-900">{provider.name}</span>
                              {provider.is_default && <Star className="w-3 h-3 text-blue-500 fill-blue-500" />}
                              <span className="text-[10px] text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded">P{provider.routing_priority}</span>
                            </div>
                            {provider.model_id && (
                              <span className="text-[10px] text-gray-400 font-mono">{provider.model_id}</span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Status */}
                      <td className="px-4 py-4">
                        <div>
                          <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${sc.color}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${sc.dot} ${sc.pulse ? 'animate-pulse' : ''}`} />
                            {sc.label}
                          </div>
                          {/* Only show error text after user-triggered test */}
                          {testedInSession.has(provider.slug) && provider.last_error && (
                            <p className="text-[10px] text-red-500 mt-1 max-w-[180px] break-words leading-tight">{provider.last_error}</p>
                          )}
                        </div>
                      </td>

                      {/* API Key */}
                      <td className="px-4 py-4">
                        <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${provider.api_key ? 'text-green-700 bg-green-50' : 'text-red-600 bg-red-50'}`}>
                          <Key className="w-3 h-3" />
                          {provider.api_key ? 'Present' : 'Missing'}
                        </div>
                      </td>

                      {/* Success Rate */}
                      <td className="px-4 py-4">
                        {rate !== null ? (
                          <div className="flex items-center gap-2">
                            <div className="w-16 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${rate >= 90 ? 'bg-green-500' : rate >= 70 ? 'bg-yellow-500' : 'bg-red-500'}`}
                                style={{ width: `${rate}%` }}
                              />
                            </div>
                            <span className={`text-xs font-semibold ${rate >= 90 ? 'text-green-600' : rate >= 70 ? 'text-yellow-600' : 'text-red-500'}`}>
                              {rate}%
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs text-gray-400">—</span>
                        )}
                      </td>

                      {/* Active */}
                      <td className="px-4 py-4">
                        <Switch
                          checked={provider.is_enabled}
                          onCheckedChange={() => toggleEnabled(provider)}
                          disabled={provider.is_default}
                          className="data-[state=checked]:bg-blue-600"
                        />
                      </td>

                      {/* Default */}
                      <td className="px-4 py-4">
                        {provider.is_default ? (
                          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200">
                            <Zap className="w-3 h-3" />Default
                          </div>
                        ) : (
                          <button
                            onClick={() => setDefault(provider)}
                            disabled={!provider.is_enabled}
                            className="text-xs text-gray-400 hover:text-blue-600 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            Set default
                          </button>
                        )}
                      </td>

                      {/* Last Test */}
                      <td className="px-4 py-4 text-xs text-gray-500">
                        {provider.last_tested_at ? (
                          <>
                            <p className="text-gray-700">
                              {new Date(provider.last_tested_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                            </p>
                            <p className="text-gray-400">
                              {new Date(provider.last_tested_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                            </p>
                          </>
                        ) : (
                          <span className="text-gray-400">Never</span>
                        )}
                      </td>

                      {/* Response Time */}
                      <td className="px-4 py-4">
                        {provider.response_time_ms ? (
                          <span className={`text-xs font-semibold ${
                            provider.response_time_ms < 1000 ? 'text-green-600'
                            : provider.response_time_ms < 3000 ? 'text-yellow-600'
                            : 'text-red-500'
                          }`}>
                            {provider.response_time_ms}ms
                          </span>
                        ) : (
                          <span className="text-xs text-gray-400">—</span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="px-4 pr-5 py-4 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs gap-1.5"
                          onClick={() => testOne(provider)}
                          disabled={isTesting || testingAll}
                        >
                          {isTesting
                            ? <Loader2 className="w-3 h-3 animate-spin" />
                            : <Activity className="w-3 h-3" />
                          }
                          {isTesting ? 'Testing...' : 'Test'}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Routing map legend */}
        <div className="mt-6 bg-white border border-gray-100 rounded-xl p-4">
          <h3 className="text-xs font-semibold text-gray-700 mb-3 flex items-center gap-1.5">
            <GitBranch className="w-3.5 h-3.5" />Auto-Routing Map (failover order)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {[
              { label: 'Text (post / caption / hashtags / ad copy / etc.)', chain: ['Claude → P1', 'OpenAI → P2', 'Gemini → P3', 'OpenRouter → P4'] },
              { label: 'Video Concepts',                                     chain: ['Claude → P1', 'OpenAI → P2', 'Gemini → P3'] },
              { label: 'Image Generation / Variations',                      chain: ['Flux → P1', 'NanoBanana → P2'] },
              { label: 'Image Upscaling',                                    chain: ['NanoBanana → P1'] },
            ].map((row) => (
              <div key={row.label} className="flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] text-gray-500 mb-1">{row.label}</p>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {row.chain.map((step, i) => (
                      <div key={step} className="flex items-center gap-1">
                        <span className="text-xs font-mono bg-gray-100 text-gray-600 px-2 py-0.5 rounded">{step}</span>
                        {i < row.chain.length - 1 && <span className="text-xs text-gray-300">→</span>}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Legend */}
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-gray-400">
          <div className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />Connected = last test passed</div>
          <div className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-red-500" />Error = exact provider error shown above</div>
          <div className="flex items-center gap-1.5"><span className="text-[10px] font-mono bg-gray-100 px-1.5 rounded">P1</span> = routing priority (lower = tried first)</div>
          <div className="flex items-center gap-1.5"><Shield className="w-3 h-3" />API keys stored encrypted</div>
        </div>
      </div>
    </div>
  );
}
