'use client';

import { Suspense, useState } from 'react';
import { notFound, useParams, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { Segmented, segmentItem } from '@/components/ux/segmented';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { AnalyticsSkeleton, ErrorState, platformColor, platformLabel } from '@/components/analytics/analytics-shared';
import { NetworkReport } from '@/components/analytics/network-report';
import { EmptyState } from '@/components/ux/states';
import { useToast } from '@/hooks/use-toast';
import { callEdge } from '@/lib/social';
import { EMAIL_NOT_CONNECTED, useEmailConnected } from '@/lib/email';
import { toDateInput } from '@/lib/real-analytics';
import { isNetwork, NETWORK_RANGES, SECTIONS, validateCustomRange, type NetworkId, type NetworkRange, type RangeErrors } from '@/lib/network-analytics';
import { formatDate } from '@/lib/localisation';
import { useLocalisation } from '@/lib/use-localisation';
import { useNetworkAnalytics } from '@/lib/use-network-analytics';
import { BarChart3, Download, Mail, SlidersHorizontal } from 'lucide-react';

const dateInput = 'h-10 min-w-0 flex-1 rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export default function NetworkAnalyticsPage() {
  const { network } = useParams<{ network: string }>();
  if (!isNetwork(network)) {
    // Other networks have no figures yet: say so instead of showing an empty report.
    return <ConnectState network={network} />;
  }
  return <Suspense fallback={<PageContainer><AnalyticsSkeleton /></PageContainer>}><NetworkAnalytics network={network} /></Suspense>;
}

function ConnectState({ network }: { network: string }) {
  const label = platformLabel(network);
  if (label === network && !/^[a-z_]+$/.test(network)) notFound();
  return (
    <PageContainer>
      <PageHeader title={`${label} analytics`} />
      <EmptyState icon={BarChart3} title={`${label} analytics are not available yet`}
        description="Figures are read from Facebook, Instagram and YouTube. Connect one of them to see its report."
        actionLabel="Connect an account" actionHref="/dashboard/accounts" />
    </PageContainer>
  );
}

function NetworkAnalytics({ network }: { network: NetworkId }) {
  const a = useNetworkAnalytics(network, useSearchParams());
  const { toast } = useToast();
  const emailConnected = useEmailConnected();
  const [sending, setSending] = useState(false);
  const loc = useLocalisation();
  const [rangeErrors, setRangeErrors] = useState<RangeErrors>({});
  const setDraft = (d: typeof a.draft) => { setRangeErrors({}); a.setDraft(d); };
  const apply = () => {
    if (a.draft.range === 'custom') {
      const errors = validateCustomRange(a.draft.start, a.draft.end);
      setRangeErrors(errors);
      if (errors.start || errors.end) return;
    } else setRangeErrors({});
    a.analyze();
  };
  const label = platformLabel(network);

  const emailReport = async () => {
    if (!a.applied) return;
    setSending(true);
    const res = await callEdge('send-email', {
      action: 'network-report', accountId: a.applied.accountId, range: a.applied.range,
      start: a.applied.start || toDateInput(a.windows!.current.start), end: a.applied.end || toDateInput(a.windows!.current.end),
    });
    setSending(false);
    toast(res.error
      ? { title: 'Report not sent', description: res.error, variant: 'destructive' }
      : { title: 'Report sent', description: 'A link was sent to your email address.', variant: 'success' });
  };

  const actions = (
    <>
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm"><SlidersHorizontal className="mr-1.5 h-4 w-4" />Edit</Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-72 space-y-1">
          <p className="mb-1 text-sm font-semibold text-foreground">Sections to show</p>
          {SECTIONS.map((s) => (
            <label key={s.id} className="flex cursor-pointer items-center gap-2.5 rounded-md px-1 py-1.5 text-sm hover:bg-secondary">
              <Checkbox checked={!a.hidden.includes(s.id)} onCheckedChange={() => a.toggleSection(s.id)} />
              {s.label}
            </label>
          ))}
          {a.hidden.length > 0 && <Button variant="ghost" size="sm" className="mt-1 w-full" onClick={a.showAll}>Show all sections</Button>}
          {a.prefsError && <p className="pt-1 text-xs text-destructive">{a.prefsError}</p>}
        </PopoverContent>
      </Popover>
      <Popover>
        <PopoverTrigger asChild>
          <Button size="sm" disabled={!a.applied}><Download className="mr-1.5 h-4 w-4" />Share</Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-64 space-y-2">
          <Button variant="outline" size="sm" className="w-full justify-start" onClick={() => window.print()}>
            <Download className="mr-2 h-4 w-4" />Download PDF
          </Button>
          <Button variant="outline" size="sm" className="w-full justify-start" disabled={!emailConnected || sending} onClick={emailReport}>
            <Mail className="mr-2 h-4 w-4" />{sending ? 'Sending…' : 'Email me the report'}
          </Button>
          {!emailConnected && <p className="text-xs text-muted-foreground">{EMAIL_NOT_CONNECTED}.</p>}
          <p className="text-xs text-muted-foreground">The email holds a link to this report. Use Download PDF to save the figures.</p>
        </PopoverContent>
      </Popover>
    </>
  );

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title={<span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ backgroundColor: platformColor(network) }} aria-hidden="true" />{label} analytics</span>}
        description="Figures read from the network, with the change against the period before"
        actions={<div className="print:hidden flex flex-wrap items-center gap-2">{actions}</div>}
      />
      <LoadingSwap loading={a.loading} skeleton={<AnalyticsSkeleton stats={4} />}>
        {() => a.error ? <ErrorState message={a.error} onRetry={a.reload} /> : a.accounts.length === 0 ? (
          <EmptyState icon={BarChart3} title={`No ${label} account to analyse`}
            description={`Connect a ${label} account, or ask for access to one, to see its report.`}
            actionLabel="Connect an account" actionHref="/dashboard/accounts" />
        ) : (
          <div className="space-y-6">
            <div className="flex flex-col gap-3 rounded-xl border border-border/70 bg-card p-4 shadow-card print:hidden lg:flex-row lg:items-end">
              <div className="min-w-0 flex-1 space-y-1.5">
                <label htmlFor="net-account" className="text-xs font-medium text-muted-foreground">Account</label>
                <Select value={a.draft.accountId} onValueChange={(v) => setDraft({ ...a.draft, accountId: v })}>
                  <SelectTrigger id="net-account" aria-label="Account"><SelectValue placeholder="Choose an account" /></SelectTrigger>
                  <SelectContent>
                    {a.accounts.map((acc) => (
                      <SelectItem key={acc.id} value={acc.id}>{acc.account_display_name || acc.account_username || label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-muted-foreground">Period</span>
                <Segmented label="Date range" className="w-full lg:w-fit">
                  {NETWORK_RANGES.map((r) => (
                    <button key={r.id} type="button" aria-pressed={a.draft.range === r.id}
                      onClick={() => setDraft({ ...a.draft, range: r.id as NetworkRange })} className={segmentItem(a.draft.range === r.id)}>
                      {r.label.replace('Last ', '').replace(' days', 'd')}
                    </button>
                  ))}
                </Segmented>
              </div>
              {a.draft.range === 'custom' && (
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <input type="date" value={a.draft.start} onChange={(e) => setDraft({ ...a.draft, start: e.target.value })} className={dateInput}
                      aria-label="Start date" aria-invalid={!!rangeErrors.start} aria-describedby={rangeErrors.start ? 'net-start-err' : undefined} />
                    <span className="text-sm text-muted-foreground">to</span>
                    <input type="date" value={a.draft.end} onChange={(e) => setDraft({ ...a.draft, end: e.target.value })} className={dateInput}
                      aria-label="End date" aria-invalid={!!rangeErrors.end} aria-describedby={rangeErrors.end ? 'net-end-err' : undefined} />
                  </div>
                  {rangeErrors.start && <p id="net-start-err" role="alert" className="text-xs text-destructive">{rangeErrors.start}</p>}
                  {rangeErrors.end && <p id="net-end-err" role="alert" className="text-xs text-destructive">{rangeErrors.end}</p>}
                </div>
              )}
              <Button onClick={apply} disabled={!a.draft.accountId}>Analyze</Button>
            </div>

            {a.applied && a.windows && a.account ? (
              <>
                <p className="text-sm text-muted-foreground">
                  {a.account.account_display_name || a.account.account_username}: {formatDate(a.windows.current.start, loc)} to{' '}
                  {formatDate(a.windows.current.end, loc)}
                </p>
                {a.hidden.length === SECTIONS.length ? (
                  <EmptyState icon={SlidersHorizontal} title="All sections are hidden" description="Use Edit to choose the sections you want to see." />
                ) : (
                  <NetworkReport posts={a.posts} metrics={a.metrics} accountId={a.applied.accountId}
                    followers={a.series} followersFailed={a.seriesFailed} network={network}
                    insights={a.insights} insightsLoading={a.insightsLoading} insightsFailed={a.insightsFailed}
                    current={a.windows.current} previous={a.windows.previous} hidden={a.hidden} />
                )}
                {a.truncated && <p className="text-xs text-muted-foreground">Only the newest 5,000 posts are included.</p>}
              </>
            ) : null}
          </div>
        )}
      </LoadingSwap>
    </PageContainer>
  );
}
