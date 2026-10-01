'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/hooks/use-toast';
import {
  Zap, Activity, AlertCircle, CheckCircle, Clock, BarChart3,
  RefreshCw, Loader2, XCircle, Eye, EyeOff, Save, Key, Cpu, Trash2,
} from 'lucide-react';

interface Provider {
  id: string;
  name: string;
  slug: string;
  description: string;
  is_enabled: boolean;
  is_default: boolean;
  supports_text: boolean;
  supports_image: boolean;
  health_status: 'healthy' | 'degraded' | 'down' | 'unknown';
  last_tested_at: string | null;
  last_error: string | null;
  response_time_ms: number | null;
  total_requests: number;
  total_tokens_consumed: number;
  error_count: number;
  success_count: number;
  avg_latency_ms: number | null;
  model_id: string | null;
  api_key: string | null;
  routing_priority: number;
  supported_content_types: string[];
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

const healthColors: Record<string, string> = {
  healthy: 'text-green-600 bg-green-50',
  degraded: 'text-yellow-600 bg-yellow-50',
  down: 'text-red-600 bg-red-50',
  unknown: 'text-gray-500 bg-gray-100',
};

const healthIcons: Record<string, React.ElementType> = {
  healthy: CheckCircle,
  degraded: AlertCircle,
  down: XCircle,
  unknown: Clock,
};

// ── API Key field ─────────────────────────────────────────────────────────────

function ApiKeyField({ provider, onSaved }: { provider: Provider; onSaved: () => void }) {
  const { toast } = useToast();
  const [value, setValue] = useState('');
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const save = async () => {
    if (!value.trim()) return;
    setSaving(true);
    const { error } = await supabase.from('ai_providers').update({ api_key: value.trim() }).eq('id', provider.id);
    setSaving(false);
    if (error) {
      toast({ title: 'Error saving key', description: error.message, variant: 'destructive' });
    } else {
      toast({ title: `API key saved for ${provider.name}` });
      setValue('');
      onSaved();
    }
  };

  const deleteKey = async () => {
    setDeleting(true);
    const { error } = await supabase.from('ai_providers').update({ api_key: null }).eq('id', provider.id);
    setDeleting(false);
    if (error) {
      toast({ title: 'Error deleting key', description: error.message, variant: 'destructive' });
    } else {
      toast({ title: `API key removed for ${provider.name}` });
      onSaved();
    }
  };

  return (
    <div className="mt-3 pt-3 border-t border-gray-100">
      <div className="flex items-center justify-between mb-1.5">
        <p className="text-xs text-gray-500 flex items-center gap-1.5">
          <Key className="w-3 h-3" />
          API Key
          {provider.api_key ? (
            <span className="text-green-600 font-medium">— configured</span>
          ) : provider.is_enabled ? (
            <span className="text-red-500 font-medium">— missing</span>
          ) : (
            <span className="text-gray-400 font-medium">— disabled</span>
          )}
        </p>
        {provider.api_key && (
          <button
            onClick={deleteKey}
            disabled={deleting}
            className="flex items-center gap-1 text-[10px] text-red-400 hover:text-red-600 transition-colors"
          >
            {deleting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
            Delete key
          </button>
        )}
      </div>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Input
            type={show ? 'text' : 'password'}
            placeholder={provider.api_key ? 'Enter new key to replace...' : 'Paste API key...'}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="h-8 text-xs pr-8 font-mono"
          />
          <button
            onClick={() => setShow(!show)}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
            type="button"
          >
            {show ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>
        </div>
        <Button
          size="sm"
          className="h-8 text-xs gap-1.5 bg-blue-600 hover:bg-blue-700 text-white"
          onClick={save}
          disabled={saving || !value.trim()}
        >
          {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
          Save
        </Button>
      </div>
    </div>
  );
}

// ── Model field ───────────────────────────────────────────────────────────────

function ModelField({ provider, onSaved }: { provider: Provider; onSaved: () => void }) {
  const { toast } = useToast();
  const [value, setValue] = useState(provider.model_id ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => { setValue(provider.model_id ?? ''); }, [provider.model_id]);

  const save = async () => {
    if (!value.trim()) return;
    setSaving(true);
    const { error } = await supabase.from('ai_providers').update({ model_id: value.trim() }).eq('id', provider.id);
    setSaving(false);
    if (error) {
      toast({ title: 'Error saving model', description: error.message, variant: 'destructive' });
    } else {
      toast({ title: `Model updated for ${provider.name}` });
      onSaved();
    }
  };

  const isDirty = value !== (provider.model_id ?? '');

  return (
    <div className="mt-2">
      <p className="text-xs text-gray-500 mb-1.5 flex items-center gap-1.5">
        <Cpu className="w-3 h-3" />Model ID
      </p>
      <div className="flex gap-2">
        <Input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="e.g. gpt-4o-mini, gemini-1.5-flash..."
          className="h-8 text-xs font-mono flex-1"
        />
        <Button
          size="sm"
          variant="outline"
          className="h-8 text-xs gap-1.5"
          onClick={save}
          disabled={saving || !isDirty}
        >
          {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
          Update
        </Button>
      </div>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function AdminAISettingsPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [providers, setProviders] = useState<Provider[]>([]);
  const [logs, setLogs] = useState<ProviderLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [testingProvider, setTestingProvider] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState('providers');
  // Track which providers have been tested this session — only show errors for those
  const [testedInSession, setTestedInSession] = useState<Set<string>>(new Set());

  useEffect(() => { loadData(); }, []);

  const loadData = async () => {
    setLoading(true);
    const [provRes, logRes] = await Promise.all([
      supabase.from('ai_providers').select('*').order('routing_priority', { ascending: true }).order('name'),
      supabase.from('ai_provider_logs').select('*').order('created_at', { ascending: false }).limit(100),
    ]);
    if (provRes.error) console.error('[ai-settings] load error:', provRes.error.message);
    setProviders(provRes.data ?? []);
    setLogs(logRes.data ?? []);
    setLoading(false);
  };

  const toggleProvider = async (provider: Provider) => {
    if (provider.is_default) return;
    const updated = !provider.is_enabled;
    const { error } = await supabase.from('ai_providers').update({ is_enabled: updated }).eq('id', provider.id);
    if (error) { toast({ title: 'Error', description: error.message, variant: 'destructive' }); return; }
    setProviders((prev) => prev.map((p) => p.id === provider.id ? { ...p, is_enabled: updated } : p));
    toast({ title: updated ? `${provider.name} enabled` : `${provider.name} disabled` });
  };

  const setDefaultProvider = async (provider: Provider) => {
    const { error: clearErr } = await supabase.from('ai_providers').update({ is_default: false }).neq('id', provider.id);
    if (clearErr) { toast({ title: 'Error', description: clearErr.message, variant: 'destructive' }); return; }
    const { error } = await supabase.from('ai_providers').update({ is_default: true, is_enabled: true }).eq('id', provider.id);
    if (error) { toast({ title: 'Error', description: error.message, variant: 'destructive' }); return; }
    setProviders((prev) => prev.map((p) => ({ ...p, is_default: p.id === provider.id })));
    toast({ title: 'Default provider updated', description: `${provider.name} is now the default fallback.` });
  };

  const testProviderHealth = async (provider: Provider) => {
    setTestingProvider(provider.id);
    // Mark as tested so error banner becomes visible
    setTestedInSession((prev) => { const s = new Set(Array.from(prev)); s.add(provider.slug); return s; });

    // Pre-flight: missing API key (only for enabled providers)
    if (!provider.api_key && provider.is_enabled) {
      setTestingProvider(null);
      setProviders((prev) => prev.map((p) =>
        p.id === provider.id ? { ...p, health_status: 'down', last_error: `Missing API Key for ${provider.name} — paste it below and click Save first` } : p
      ));
      toast({ title: `${provider.name} — Not configured`, description: 'Paste an API key below and click Save before testing.', variant: 'destructive' });
      return;
    }

    // Pre-flight: disabled provider
    if (!provider.is_enabled) {
      setTestingProvider(null);
      toast({ title: `${provider.name} is disabled`, description: 'Enable the provider first.' });
      return;
    }

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Not authenticated');

      const isImageOnly = provider.supports_image && !provider.supports_text;
      const contentType = isImageOnly ? 'image_variation' : 'post';
      const testPrompt = isImageOnly
        ? 'A vibrant social media product image with clean white background.'
        : 'Write a one-sentence test message.';

      const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/ai-generate`, {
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
      });

      let data: Record<string, unknown> = {};
      try { data = await res.json(); } catch { data = {}; }

      const latency = (data.latency as number) ?? 0;
      const health: Provider['health_status'] = (res.ok && data.success) ? 'healthy' : 'down';
      const errMsg = health === 'down' ? ((data.error as string) ?? 'Unknown error') : null;

      // Edge function already updated the provider in DB — sync local state only
      setProviders((prev) => prev.map((p) =>
        p.id === provider.id
          ? { ...p, health_status: health, last_tested_at: new Date().toISOString(), last_error: errMsg, response_time_ms: latency || null }
          : p
      ));

      toast({
        title: health === 'healthy' ? `${provider.name} — Connected` : `${provider.name} — Failed`,
        description: health === 'healthy' ? `Response in ${latency}ms` : errMsg ?? 'Unknown error',
        variant: health === 'healthy' ? 'default' : 'destructive',
      });
    } catch (err: any) {
      const errMsg: string = err.message;
      setProviders((prev) => prev.map((p) => p.id === provider.id ? { ...p, health_status: 'down', last_error: errMsg } : p));
      const { error: dbErr } = await supabase.from('ai_providers').update({
        health_status: 'down',
        last_tested_at: new Date().toISOString(),
        last_error: errMsg,
      }).eq('id', provider.id);
      if (dbErr) console.error('[ai-settings] update:', dbErr.message);
      toast({ title: 'Health check failed', description: errMsg, variant: 'destructive' });
    } finally {
      setTestingProvider(null);
    }
  };

  const totalRequests = providers.reduce((s, p) => s + (p.total_requests ?? 0), 0);
  const totalTokens   = providers.reduce((s, p) => s + (p.total_tokens_consumed ?? 0), 0);
  const totalErrors   = providers.reduce((s, p) => s + (p.error_count ?? 0), 0);
  const errorLogs     = logs.filter((l) => l.status === 'error');
  const fallbackLogs  = logs.filter((l) => l.is_fallback);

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
            <p className="text-sm text-gray-500">Provider registry, API keys, model management, usage stats</p>
          </div>
          <Button onClick={loadData} variant="outline" size="sm" className="gap-2">
            <RefreshCw className="w-3.5 h-3.5" />Refresh
          </Button>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-6 py-6">
        {/* Stats */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          {[
            { label: 'Total Requests',    value: totalRequests.toLocaleString(), icon: Activity,     color: 'text-blue-600 bg-blue-50'  },
            { label: 'Tokens Consumed',   value: totalTokens.toLocaleString(),   icon: Zap,          color: 'text-green-600 bg-green-50' },
            { label: 'Active Providers',  value: providers.filter((p) => p.is_enabled).length, icon: CheckCircle, color: 'text-teal-600 bg-teal-50' },
            { label: 'Fallback Triggers', value: fallbackLogs.length,            icon: AlertCircle,  color: 'text-orange-500 bg-orange-50' },
          ].map((s) => (
            <Card key={s.label} className="border-gray-100 shadow-none">
              <CardContent className="p-4">
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center mb-2 ${s.color}`}>
                  <s.icon className="w-4 h-4" />
                </div>
                <p className="text-xl font-bold text-gray-900">{s.value}</p>
                <p className="text-xs text-gray-500">{s.label}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="mb-6 bg-gray-100">
            <TabsTrigger value="providers">Providers</TabsTrigger>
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

          {/* ── PROVIDERS tab ── */}
          <TabsContent value="providers">
            <div className="space-y-3">
              {providers.map((provider) => {
                const HealthIcon = healthIcons[provider.health_status ?? 'unknown'] ?? Clock;
                const rate = successRate(provider);
                return (
                  <Card key={provider.id} className={`border shadow-none ${provider.is_default ? 'border-blue-200 bg-blue-50/20' : 'border-gray-100'}`}>
                    <CardContent className="p-5">
                      <div className="flex flex-col lg:flex-row lg:items-start gap-4">
                        {/* Identity */}
                        <div className="flex items-start gap-3 flex-1 min-w-0">
                          <div className="w-10 h-10 bg-white rounded-xl border border-gray-100 flex items-center justify-center text-xl flex-shrink-0 shadow-sm">
                            {PROVIDER_ICONS[provider.slug] ?? '🤖'}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-gray-900">{provider.name}</span>
                              {provider.is_default && <Badge className="text-xs bg-blue-600 text-white">Default</Badge>}
                              <Badge variant="outline" className="text-[10px]">Priority {provider.routing_priority}</Badge>
                              {provider.supports_image && !provider.supports_text && <Badge variant="secondary" className="text-xs">Image only</Badge>}
                            </div>
                            <p className="text-xs text-gray-500 truncate mt-0.5">{provider.description}</p>

                            {/* Content types this provider handles */}
                            {provider.supported_content_types?.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-2">
                                {provider.supported_content_types.map((ct) => (
                                  <span key={ct} className="px-1.5 py-0.5 bg-gray-100 text-gray-500 rounded text-[10px] font-mono">{ct}</span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Health + stats */}
                        <div className="flex flex-col items-end gap-2 flex-shrink-0">
                          <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${healthColors[provider.health_status ?? 'unknown']}`}>
                            <HealthIcon className="w-3.5 h-3.5" />
                            {(provider.health_status ?? 'unknown').charAt(0).toUpperCase() + (provider.health_status ?? 'unknown').slice(1)}
                            {provider.response_time_ms && <span className="ml-1 opacity-75">· {provider.response_time_ms}ms</span>}
                          </div>
                          {rate !== null && (
                            <span className={`text-xs font-semibold ${rate >= 90 ? 'text-green-600' : rate >= 70 ? 'text-yellow-600' : 'text-red-500'}`}>
                              {rate}% success rate
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Controls */}
                      <div className="flex items-center gap-3 mt-4 pt-3 border-t border-gray-100 flex-wrap">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs gap-1.5"
                          onClick={() => testProviderHealth(provider)}
                          disabled={testingProvider === provider.id}
                        >
                          {testingProvider === provider.id
                            ? <Loader2 className="w-3 h-3 animate-spin" />
                            : <Activity className="w-3 h-3" />
                          }
                          Test
                        </Button>
                        {!provider.is_default && provider.is_enabled && (
                          <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setDefaultProvider(provider)}>
                            Set default
                          </Button>
                        )}
                        <div className="flex items-center gap-2 ml-auto">
                          <span className="text-xs text-gray-500">{provider.is_enabled ? 'Enabled' : 'Disabled'}</span>
                          <Switch
                            checked={provider.is_enabled}
                            onCheckedChange={() => toggleProvider(provider)}
                            disabled={provider.is_default}
                            className="data-[state=checked]:bg-blue-600"
                          />
                        </div>
                      </div>

                      {/* Status messages — only visible after user-triggered Test */}
                      {testedInSession.has(provider.slug) && provider.last_error && (
                        <div className="mt-3 flex items-start gap-2 text-xs text-red-600 bg-red-50 rounded-lg p-2.5">
                          <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                          <span className="break-words">{provider.last_error}</span>
                        </div>
                      )}
                      {testedInSession.has(provider.slug) && provider.health_status === 'healthy' && (
                        <div className="mt-3 flex items-center gap-2 text-xs text-green-700 bg-green-50 rounded-lg p-2.5">
                          <CheckCircle className="w-3.5 h-3.5 flex-shrink-0" />
                          <span>Connected — provider is responding correctly</span>
                        </div>
                      )}
                      {!provider.api_key && provider.is_enabled && (
                        <div className="mt-3 flex items-center gap-2 text-xs text-amber-700 bg-amber-50 rounded-lg p-2.5">
                          <Key className="w-3.5 h-3.5 flex-shrink-0" />
                          <span>Not configured — paste an API key below to activate this provider</span>
                        </div>
                      )}
                      {provider.slug === 'flux' && !provider.is_enabled && (
                        <div className="mt-3 flex items-center gap-2 text-xs text-gray-600 bg-gray-50 rounded-lg p-2.5">
                          <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                          <span>Vertex AI Required — Imagen generation needs a Vertex AI service account, not an AI Studio key</span>
                        </div>
                      )}

                      {/* Model editing */}
                      <ModelField provider={provider} onSaved={loadData} />

                      {/* API Key */}
                      <ApiKeyField provider={provider} onSaved={loadData} />

                      {/* Last tested */}
                      {provider.last_tested_at && (
                        <div className="mt-2 flex items-center gap-1.5 text-xs text-gray-400">
                          <Clock className="w-3 h-3" />
                          Last tested: {new Date(provider.last_tested_at).toLocaleString('en-IN')}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </TabsContent>

          {/* ── USAGE tab ── */}
          <TabsContent value="usage">
            <div className="space-y-4">
              {providers.filter((p) => (p.total_requests ?? 0) > 0).length === 0 ? (
                <Card className="border-gray-100 shadow-none">
                  <CardContent className="py-16 text-center">
                    <BarChart3 className="w-10 h-10 text-gray-300 mx-auto mb-3" />
                    <p className="text-sm text-gray-400">No usage data yet. Generate content to see stats.</p>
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
                  Error & fallback logs
                  <span className="ml-2 text-xs font-normal text-gray-400">last 100 entries</span>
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
