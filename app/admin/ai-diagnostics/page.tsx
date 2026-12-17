'use client';

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ServerKeysNotice } from '@/components/admin/server-keys-notice';
import { AlertCircle, CheckCircle, Clock, Loader2, RefreshCw } from 'lucide-react';

interface GenerationLog {
  id: string;
  provider_slug: string;
  model: string | null;
  latency_ms: number | null;
  status: string;
  error_message: string | null;
  created_at: string;
}

// The two services the server uses, as ai-generate records them.
const SERVICES = [
  { slug: 'llm', name: 'Text generation' },
  { slug: 'fal', name: 'Images, video and audio (fal.ai)' },
];

const LOG_LIMIT = 50;

export default function AIDiagnosticsPage() {
  const [logs, setLogs] = useState<Record<string, GenerationLog[]>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError('');
    const results = await Promise.all(SERVICES.map((service) =>
      supabase
        .from('ai_provider_logs')
        .select('id,provider_slug,model,latency_ms,status,error_message,created_at')
        .eq('provider_slug', service.slug)
        .order('created_at', { ascending: false })
        .limit(LOG_LIMIT)));
    const failed = results.find((res) => res.error);
    if (failed?.error) setError(failed.error.message);
    else setLogs(Object.fromEntries(SERVICES.map((service, i) => [service.slug, (results[i].data ?? []) as GenerationLog[]])));
    setLoading(false);
  }, []);

  useEffect(() => { loadLogs(); }, [loadLogs]);

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-white border-b border-gray-100 px-6 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-gray-900">AI Diagnostics</h1>
            <p className="text-sm text-gray-500">Results of recent generations from your own account</p>
          </div>
          <Button onClick={loadLogs} disabled={loading} variant="outline" size="sm" className="gap-1.5">
            <RefreshCw className="w-3.5 h-3.5" />Refresh
          </Button>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-6 py-6">
        <ServerKeysNotice />

        {loading ? (
          <div className="flex justify-center py-16"><Loader2 className="w-8 h-8 animate-spin text-blue-600" /></div>
        ) : error ? (
          <p role="alert" className="text-sm text-red-600">The results could not be loaded: {error}</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {SERVICES.map((service) => {
              const rows = logs[service.slug] ?? [];
              const last = rows[0];
              const succeeded = rows.filter((row) => row.status === 'success').length;
              const lastOk = last?.status === 'success';
              return (
                <Card key={service.slug} className="border-gray-100 shadow-none">
                  <CardContent className="p-5">
                    <h2 className="font-semibold text-gray-900 mb-3">{service.name}</h2>
                    {!last ? (
                      <p className="flex items-center gap-2 text-sm text-gray-500">
                        <Clock className="w-4 h-4" />No generations yet
                      </p>
                    ) : (
                      <>
                        <p className={`flex items-center gap-2 text-sm font-medium ${lastOk ? 'text-green-700' : 'text-red-600'}`}>
                          {lastOk ? <CheckCircle className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                          {lastOk ? 'The last generation succeeded' : 'The last generation failed'}
                        </p>
                        {!lastOk && last.error_message && (
                          <p className="text-xs text-red-600 mt-1 break-words">{last.error_message}</p>
                        )}
                        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                          <div>
                            <dt className="text-xs text-gray-500">Time</dt>
                            <dd className="text-gray-900">{new Date(last.created_at).toLocaleString('en-IN')}</dd>
                          </div>
                          <div>
                            <dt className="text-xs text-gray-500">Model</dt>
                            <dd className="text-gray-900 break-all">{last.model ?? 'Not recorded'}</dd>
                          </div>
                          <div>
                            <dt className="text-xs text-gray-500">Response time</dt>
                            <dd className="text-gray-900">{last.latency_ms ? `${last.latency_ms} ms` : 'Not recorded'}</dd>
                          </div>
                          <div>
                            <dt className="text-xs text-gray-500">Succeeded (last {rows.length})</dt>
                            <dd className="text-gray-900">{succeeded} of {rows.length}</dd>
                          </div>
                        </dl>
                      </>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
