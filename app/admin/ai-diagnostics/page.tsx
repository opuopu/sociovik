'use client';

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ServerKeysNotice } from '@/components/admin/server-keys-notice';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { ErrorState } from '@/components/ux/states';
import { SkeletonCard } from '@/components/ux/skeleton';
import { AlertCircle, CheckCircle, Clock, RefreshCw } from 'lucide-react';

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
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="AI Diagnostics"
        description="Results of recent generations from your own account"
        actions={
          <Button onClick={loadLogs} pending={loading} disabled={loading} variant="outline" size="sm" className="gap-1.5">
            <RefreshCw className="h-4 w-4" aria-hidden="true" />Refresh
          </Button>
        }
      />

      <ServerKeysNotice />

      <LoadingSwap loading={loading} skeleton={<div role="status" aria-label="Loading" className="grid grid-cols-1 gap-5 md:grid-cols-2"><SkeletonCard /><SkeletonCard /></div>}>
      {error ? (
        <Card role="alert"><ErrorState title="The results could not be loaded" message={error} onRetry={loadLogs} /></Card>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {SERVICES.map((service) => {
            const rows = logs[service.slug] ?? [];
            const last = rows[0];
            const succeeded = rows.filter((row) => row.status === 'success').length;
            const lastOk = last?.status === 'success';
            return (
              <Card key={service.slug}>
                <CardContent className="p-5 sm:p-6">
                  <h2 className="mb-3 text-lg font-semibold text-foreground">{service.name}</h2>
                  {!last ? (
                    <p className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Clock className="h-4 w-4" aria-hidden="true" />No generations yet
                    </p>
                  ) : (
                    <>
                      <p className={`flex items-center gap-2 text-sm font-medium ${lastOk ? 'text-success' : 'text-destructive'}`}>
                        {lastOk ? <CheckCircle className="h-4 w-4" aria-hidden="true" /> : <AlertCircle className="h-4 w-4" aria-hidden="true" />}
                        {lastOk ? 'The last generation succeeded' : 'The last generation failed'}
                      </p>
                      {!lastOk && last.error_message && (
                        <p className="mt-1 break-words text-xs text-destructive">{last.error_message}</p>
                      )}
                      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                        <div>
                          <dt className="text-xs text-muted-foreground">Time</dt>
                          <dd className="text-foreground">{new Date(last.created_at).toLocaleString('en-IN')}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-muted-foreground">Model</dt>
                          <dd className="break-all text-foreground">{last.model ?? 'Not recorded'}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-muted-foreground">Response time</dt>
                          <dd className="text-foreground">{last.latency_ms ? `${last.latency_ms} ms` : 'Not recorded'}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-muted-foreground">Succeeded (last {rows.length})</dt>
                          <dd className="text-foreground">{succeeded} of {rows.length}</dd>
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
      </LoadingSwap>
    </PageContainer>
  );
}
