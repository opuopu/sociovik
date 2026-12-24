'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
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
import { CalendarClock, RefreshCw } from 'lucide-react';

type Status = 'new' | 'contacted';

interface DemoRequestRow {
  id: string;
  created_at: string;
  name: string;
  email: string;
  company: string;
  phone: string;
  team_size: string | null;
  message: string;
  slot_start: string | null;
  timezone: string | null;
  status: Status;
  email_status: 'pending' | 'sent' | 'failed';
  email_error: string | null;
}

const PAGE_SIZE = 200;

const STATUS_BADGE: Record<Status, string> = {
  new: 'bg-primary text-primary-foreground',
  contacted: 'bg-secondary text-muted-foreground',
};

const when = (value: string) => new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

export default function AdminDemoRequestsPage() {
  const { toast } = useToast();
  const [rows, setRows] = useState<DemoRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | Status>('all');
  const [savingId, setSavingId] = useState<string | null>(null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    let query = supabase
      .from('demo_requests')
      .select('id, created_at, name, email, company, phone, team_size, message, slot_start, timezone, status, email_status, email_error')
      .order('created_at', { ascending: false })
      .limit(PAGE_SIZE);
    if (filter !== 'all') query = query.eq('status', filter);
    const { data, error } = await query;
    if (request !== latest.current) return;
    setLoadError(error ? error.message : null);
    setRows(error ? [] : ((data ?? []) as DemoRequestRow[]));
    setLoading(false);
  }, [filter]);

  useEffect(() => { load(); }, [load]);

  const change = async (row: DemoRequestRow, status: Status) => {
    setSavingId(row.id);
    const { data, error } = await supabase.from('demo_requests').update({ status }).eq('id', row.id).select('id');
    setSavingId(null);
    // Without access the update matches no rows and returns no error.
    if (error || !data?.length) {
      toast({
        title: 'Could not update request',
        description: error?.message ?? 'The request was not found or you do not have access.',
        variant: 'destructive',
      });
      return;
    }
    load();
  };

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Demo requests"
        description={<>Sent from the Request a demo page.{rows.length === PAGE_SIZE && ` Showing the newest ${PAGE_SIZE}.`}</>}
        actions={
          <Button variant="outline" onClick={load} pending={loading} disabled={loading}>
            <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" /> Refresh
          </Button>
        }
      />

      <div className="mb-6">
        <Select value={filter} onValueChange={(v) => setFilter(v as 'all' | Status)}>
          <SelectTrigger aria-label="Filter by status" className="h-10 w-44 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All requests</SelectItem>
            <SelectItem value="new">New</SelectItem>
            <SelectItem value="contacted">Contacted</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardContent className="p-0">
          <LoadingSwap loading={loading} skeleton={<div role="status" aria-label="Loading"><SkeletonList /></div>}>
            {loadError ? (
              <div role="alert"><ErrorState title="Could not load requests" message={loadError} onRetry={load} /></div>
            ) : rows.length === 0 ? (
              <EmptyState icon={CalendarClock} title="No requests found." />
            ) : (
              <div className="divide-y divide-border/70">
                {rows.map((r) => (
                  <div key={r.id} className="px-5 py-5 sm:px-6">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words text-base font-semibold text-foreground">
                          {r.name}{r.company && ` · ${r.company}`}
                        </p>
                        <p className="break-all text-xs text-muted-foreground">
                          <a href={`mailto:${encodeURIComponent(r.email)}`} className="text-primary hover:underline">{r.email}</a>
                          {r.phone && <>, <a href={`tel:${r.phone.replace(/[^\d+]/g, '')}`} className="text-primary hover:underline">{r.phone}</a></>}
                          {r.team_size && ` · Team size: ${r.team_size}`}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-xs text-muted-foreground">{when(r.created_at)}</span>
                        <Badge className={`text-xs capitalize ${STATUS_BADGE[r.status]}`}>{r.status}</Badge>
                      </div>
                    </div>
                    {r.slot_start && (
                      <p className="mt-3 text-sm text-foreground">
                        Wanted time: {when(r.slot_start)} (your time){r.timezone && ` · visitor is in ${r.timezone.replace(/_/g, ' ')}`}
                      </p>
                    )}
                    {r.message && <p className="mt-3 max-w-[70ch] whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">{r.message}</p>}
                    {r.email_status !== 'sent' && (
                      <p className="mt-3 break-words text-sm text-destructive">
                        {r.email_status === 'failed' ? 'The team email failed' : 'The team email is not confirmed'}
                        {r.email_error && `: ${r.email_error}`}
                      </p>
                    )}
                    <div className="mt-3">
                      <Button variant="outline" size="sm" disabled={savingId !== null} onClick={() => change(r, r.status === 'new' ? 'contacted' : 'new')}>
                        {r.status === 'new' ? 'Mark contacted' : 'Mark as new'}
                      </Button>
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
