'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { NOT_TRACKED, SENT_STATUSES, campaignSent, reviewFigures } from '@/lib/review-stats';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { SectionHeading } from '@/components/ux/section-heading';
import { StatCard } from '@/components/ux/stat-card';
import { StatGrid } from '@/components/ux/stat-grid';
import { Skeleton } from '@/components/ux/skeleton';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import {
  Star, Users, Megaphone, Send, CheckCircle, Clock, Eye,
  MousePointer, TrendingUp, Plus, AlertTriangle, ArrowRight, Sparkles,
} from 'lucide-react';

export default function ReviewsPage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const [stats, setStats] = useState({
    customers: 0, campaigns: 0, ...reviewFigures([], { total: 0, sent: 0, reviewed: 0, pending: 0 }),
  });
  const [recentCampaigns, setRecentCampaigns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      if (!workspace) { setLoading(false); return; }
      const ws = workspace.id;
      const allRequests = () =>
        supabase.from('review_requests').select('id', { count: 'exact', head: true }).eq('workspace_id', ws);
      const [custRes, campCountRes, campRes, sendsRes, totalRes, sentRes, reviewedRes, pendingRes] = await Promise.all([
        supabase.from('review_customers').select('id', { count: 'exact', head: true }).eq('workspace_id', ws),
        supabase.from('review_campaigns').select('id', { count: 'exact', head: true }).eq('workspace_id', ws),
        supabase.from('review_campaigns').select('*').eq('workspace_id', ws).order('created_at', { ascending: false }).limit(5),
        supabase.from('review_campaigns').select('channel, sent_count, send_started_at').eq('workspace_id', ws),
        allRequests(),
        allRequests().in('status', SENT_STATUSES),
        allRequests().eq('status', 'reviewed'),
        allRequests().eq('status', 'pending'),
      ]);
      const err = custRes.error ?? campCountRes.error ?? campRes.error ?? sendsRes.error ?? totalRes.error ?? sentRes.error ?? reviewedRes.error ?? pendingRes.error;
      setLoadError(err ? err.message : null);
      setStats({
        customers: custRes.count ?? 0,
        campaigns: campCountRes.count ?? 0,
        ...reviewFigures(sendsRes.data ?? [], {
          total: totalRes.count ?? 0,
          sent: sentRes.count ?? 0,
          reviewed: reviewedRes.count ?? 0,
          pending: pendingRes.count ?? 0,
        }),
      });
      setRecentCampaigns(campRes.data ?? []);
      setLoading(false);
    };
    load();
  }, [workspace]);

  const STATUS_COLORS: Record<string, string> = {
    active: 'bg-success-soft text-success',
    draft: 'bg-muted text-muted-foreground',
    paused: 'bg-warning-soft text-warning',
    completed: 'bg-info-soft text-info',
    scheduled: 'bg-accent text-accent-foreground',
  };

  const KPI_CARDS = [
    { label: 'Customers',    value: stats.customers, icon: Users,        tone: 'primary' as const },
    { label: 'Sent',         value: stats.sent,      icon: Send,         tone: 'info' as const },
    { label: 'Reviews',      value: stats.reviewed ?? 'n/a', hint: stats.reviewed === null ? NOT_TRACKED : undefined, icon: Star,         tone: 'success' as const },
    { label: 'Pending',      value: stats.pending ?? 'n/a', hint: stats.pending === null ? NOT_TRACKED : undefined, icon: Clock,        tone: 'warning' as const },
    { label: 'Review Rate',  value: stats.reviewRate === null ? 'n/a' : `${stats.reviewRate}%`, hint: stats.reviewRate === null ? NOT_TRACKED : undefined, icon: TrendingUp,  tone: 'default' as const },
    { label: 'Campaigns',    value: stats.campaigns, icon: Megaphone,    tone: 'default' as const },
  ];

  const QUICK_ACTIONS = [
    { href: '/dashboard/reviews/customers', label: 'Import Customers', hint: 'Upload a CSV or add people', icon: Users },
    { href: '/dashboard/reviews/campaigns', label: 'New Campaign',     hint: 'Ask customers for a review', icon: Megaphone },
    { href: '/dashboard/reviews/templates', label: 'Create Template',  hint: 'Write the message once', icon: Sparkles },
    { href: '/dashboard/reviews/analytics', label: 'View Analytics',   hint: 'See how requests perform', icon: TrendingUp },
  ];

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Review Center"
        description={
          <>
            Manage customers, templates and review campaigns
          </>
        }
        actions={
          <Button asChild>
            <Link href="/dashboard/reviews/campaigns"><Plus className="w-4 h-4 mr-1.5" />New Campaign</Link>
          </Button>
        }
      />

      <div className="space-y-6">
        {loadError && (
          <div className="rounded-xl border border-border/70 bg-card shadow-card">
            <ErrorState title="Could not load some figures" message={loadError} className="py-8" />
          </div>
        )}
        {/* KPIs */}
        <StatGrid columns={6} role="group" aria-label="Review figures">
          {KPI_CARDS.map((k) => (
            <StatCard key={k.label} label={k.label} value={k.value} hint={k.hint} icon={k.icon} tone={k.tone} loading={loading} />
          ))}
        </StatGrid>

        {/* Quick actions */}
        <section>
          <SectionHeading title="Quick Actions" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 stagger">
            {QUICK_ACTIONS.map((a) => (
              <Link key={a.href} href={a.href}
                className="group lift flex min-h-[44px] items-center gap-4 rounded-xl border border-border/70 bg-card p-4 shadow-card transition-shadow duration-200 hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground transition-transform duration-200 group-hover:scale-105">
                  <a.icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">{a.label}</p>
                  <p className="text-xs text-muted-foreground">{a.hint}</p>
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* Recent campaigns */}
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>Recent Campaigns</CardTitle>
            <Button variant="ghost" size="sm" className="text-primary" asChild>
              <Link href="/dashboard/reviews/campaigns">View all <ArrowRight className="w-4 h-4 ml-1" /></Link>
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <LoadingSwap loading={loading} skeleton={
              <div className="divide-y divide-border/70">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex items-center gap-4 px-6 py-4">
                    <div className="flex-1 space-y-2"><Skeleton className="h-4 w-40" /><Skeleton className="h-3 w-24" /></div>
                    <Skeleton className="h-6 w-16 rounded-full" />
                  </div>
                ))}
              </div>
            }>
            {() => recentCampaigns.length === 0 ? (
              <EmptyState icon={Megaphone} title="No campaigns yet" description="Create a campaign to start asking customers for reviews." actionLabel="Create First Campaign" actionHref="/dashboard/reviews/campaigns" />
            ) : (
              <div className="divide-y divide-border/70">
                {recentCampaigns.map((c) => (
                  <div key={c.id} className="flex items-center gap-4 px-6 py-4 transition-colors hover:bg-muted/60">
                    <div className="flex-1 min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{c.name}</p>
                      <p className="text-xs capitalize text-muted-foreground">{c.channel} · {new Date(c.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</p>
                    </div>
                    <div className="hidden sm:flex gap-8 text-center">
                      {[['Sent', campaignSent(c)], ['Opened', 'n/a'], ['Reviewed', 'n/a']].map(([l, v]) => (
                        <div key={l}><p className="text-sm font-bold text-foreground tabular-nums">{v}</p><p className="text-xs text-muted-foreground">{l}</p></div>
                      ))}
                    </div>
                    <Badge className={`border-transparent capitalize ${STATUS_COLORS[c.status] ?? STATUS_COLORS.draft}`}>{c.status}</Badge>
                  </div>
                ))}
              </div>
            )}
            </LoadingSwap>
          </CardContent>
        </Card>

        {/* How it works */}
        <section className="rounded-xl bg-secondary p-6">
          <h2 className="mb-5 text-lg font-semibold text-foreground">How Review Automation Works</h2>
          <ol className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { step: '1', title: 'Import Customers',  desc: 'Upload a CSV or add customers' },
              { step: '2', title: 'Create Template',   desc: 'Write WhatsApp/Email/SMS message' },
              { step: '3', title: 'Launch Campaign',   desc: 'Create a review request for your customers' },
              { step: '4', title: 'Collect Reviews',   desc: 'Track conversions once sending is connected' },
            ].map((s) => (
              <li key={s.step} className="flex items-start gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">{s.step}</div>
                <div>
                  <p className="text-sm font-semibold text-foreground">{s.title}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{s.desc}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </PageContainer>
  );
}
