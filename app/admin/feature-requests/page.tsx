'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Lightbulb, RefreshCw } from 'lucide-react';
import {
  listFeatureRequests, REQUEST_AREAS, setFeatureRequestStatus,
  type FeatureRequest, type RequestStatus,
} from '@/lib/feature-requests';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { SkeletonList } from '@/components/ux/skeleton';

const STATUSES: { id: RequestStatus; label: string }[] = [
  { id: 'new', label: 'New' }, { id: 'planned', label: 'Planned' },
  { id: 'done', label: 'Done' }, { id: 'declined', label: 'Declined' },
];

const BADGE: Record<RequestStatus, string> = {
  new: 'bg-primary text-primary-foreground',
  planned: 'bg-info-soft text-info',
  done: 'bg-secondary text-foreground',
  declined: 'bg-secondary text-muted-foreground',
};

export default function AdminFeatureRequestsPage() {
  const { toast } = useToast();
  const [rows, setRows] = useState<FeatureRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | RequestStatus>('all');
  const [savingId, setSavingId] = useState<string | null>(null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    const result = await listFeatureRequests(filter === 'all' ? null : filter);
    if (request !== latest.current) return;
    setLoadError(result.error);
    setRows(result.error ? [] : result.rows);
    setLoading(false);
  }, [filter]);

  useEffect(() => { load(); }, [load]);

  const change = async (row: FeatureRequest, status: RequestStatus) => {
    setSavingId(row.id);
    const error = await setFeatureRequestStatus(row.id, status);
    setSavingId(null);
    if (error) { toast({ title: 'Could not update request', description: error, variant: 'destructive' }); return; }
    load();
  };

  const areaLabel = (id: string) => REQUEST_AREAS.find((a) => a.id === id)?.label ?? id;

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Feature requests"
        description={<>Ideas sent from the app.{rows.length === 200 && ' Showing the newest 200.'}</>}
        actions={
          <Button variant="outline" onClick={load} pending={loading} disabled={loading}>
            <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" /> Refresh
          </Button>
        }
      />
      <div className="mb-6">
        <Select value={filter} onValueChange={(v) => setFilter(v as 'all' | RequestStatus)}>
          <SelectTrigger aria-label="Filter by status" className="h-10 w-44 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All requests</SelectItem>
            {STATUSES.map((s) => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardContent className="p-0">
          <LoadingSwap loading={loading} skeleton={<div role="status" aria-label="Loading"><SkeletonList /></div>}>
            {loadError ? (
              <div role="alert"><ErrorState title="Could not load requests" message={loadError} onRetry={load} /></div>
            ) : rows.length === 0 ? (
              <EmptyState icon={Lightbulb} title="No requests found." />
            ) : (
              <div className="divide-y divide-border/70">
                {rows.map((r) => (
                  <div key={r.id} className="px-5 py-5 sm:px-6">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words text-base font-semibold text-foreground">{r.title}</p>
                        <p className="break-all text-xs text-muted-foreground">
                          {r.user_name || 'Unknown'}{r.user_email && <>, <a href={`mailto:${encodeURIComponent(r.user_email)}`} className="text-primary hover:underline">{r.user_email}</a></>}
                          {r.workspace_name && ` · ${r.workspace_name}`} · {areaLabel(r.area)}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-xs text-muted-foreground">
                          {new Date(r.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                        </span>
                        <Badge className={`text-xs capitalize ${BADGE[r.status]}`}>{r.status}</Badge>
                      </div>
                    </div>
                    {r.details && <p className="mt-3 max-w-[70ch] whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">{r.details}</p>}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {STATUSES.filter((s) => s.id !== r.status).map((s) => (
                        <Button key={s.id} variant="outline" size="sm" disabled={savingId !== null} onClick={() => change(r, s.id)}>
                          Mark as {s.label.toLowerCase()}
                        </Button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </LoadingSwap>
        </CardContent>
      </Card>
    </PageContainer>
  );
}
