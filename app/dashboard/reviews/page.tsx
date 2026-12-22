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
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { useAiAssist } from '@/components/ai/use-ai-assist';
import { Users, FileText, Megaphone, TrendingUp, Plus, ArrowRight, Sparkles } from 'lucide-react';

export default function ReviewsPage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const [stats, setStats] = useState({
    customers: 0, campaigns: 0, ...reviewFigures([], { total: 0, sent: 0, reviewed: 0, pending: 0 }),
  });
  const [recentCampaigns, setRecentCampaigns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const assist = useAiAssist('review_reply');
  const [reviewText, setReviewText] = useState('');
  const [rating, setRating] = useState(5);
  const [replyText, setReplyText] = useState('');
  const draftReply = async () => {
    const res = await assist.run({
      prompt: reviewText.trim().slice(0, 2000), rating, platform: 'general',
      context: workspace?.name ? `Reply on behalf of ${workspace.name}.` : undefined,
    });
    if (res?.text) setReplyText(res.text);
  };

  useEffect(() => {
    const load = async () => {
      if (!workspace) { setLoading(false); return; }
      const ws = workspace.id;
      try {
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
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : 'Could not load reviews');
      } finally {
        setLoading(false);
      }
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
    { label: 'Customers',    value: stats.customers,        tone: 'primary' as const },
    { label: 'Sent',         value: stats.sent,         tone: 'info' as const },
    { label: 'Reviews',      value: stats.reviewed ?? 'n/a', hint: stats.reviewed === null ? NOT_TRACKED : undefined,         tone: 'success' as const },
    { label: 'Pending',      value: stats.pending ?? 'n/a', hint: stats.pending === null ? NOT_TRACKED : undefined,        tone: 'warning' as const },
    { label: 'Review rate',  value: stats.reviewRate === null ? 'n/a' : `${stats.reviewRate}%`, hint: stats.reviewRate === null ? NOT_TRACKED : undefined,  tone: 'default' as const },
    { label: 'Campaigns',    value: stats.campaigns,    tone: 'default' as const },
  ];

  const QUICK_ACTIONS = [
    { href: '/dashboard/reviews/customers', label: 'Import customers', hint: 'Upload a CSV or add people', icon: Users },
    { href: '/dashboard/reviews/campaigns', label: 'New campaign',     hint: 'Ask customers for a review', icon: Megaphone },
    { href: '/dashboard/reviews/templates', label: 'Create template',  hint: 'Write the message once', icon: FileText },
    { href: '/dashboard/reviews/analytics', label: 'View analytics',   hint: 'See how requests perform', icon: TrendingUp },
  ];

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Review center"
        description={
          <>
            Manage customers, templates and review campaigns
          </>
        }
        actions={
          <Button asChild>
            <Link href="/dashboard/reviews/campaigns"><Plus className="w-4 h-4 mr-1.5" />New campaign</Link>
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
            <StatCard key={k.label} label={k.label} value={k.value} hint={k.hint} tone={k.tone} loading={loading} />
          ))}
        </StatGrid>

        {/* Quick actions */}
        <section>
          <SectionHeading title="Quick actions" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 stagger">
            {QUICK_ACTIONS.map((a) => (
              <Link key={a.href} href={a.href}
                className="group lift flex min-h-[44px] items-center gap-4 rounded-xl border border-border/70 bg-card p-4 shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <a.icon className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">{a.label}</p>
                  <p className="text-xs text-muted-foreground">{a.hint}</p>
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* Reply to a review */}
        <Card>
          <CardHeader><CardTitle>Reply to a review</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
              <div className="space-y-1.5">
                <Label htmlFor="review-text">Review</Label>
                <Textarea id="review-text" value={reviewText} onChange={(e) => setReviewText(e.target.value)} placeholder="Paste the customer's review" className="min-h-[88px]" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="review-rating">Stars</Label>
                <select id="review-rating" value={rating} onChange={(e) => setRating(Number(e.target.value))}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="review-reply">Your reply</Label>
              <Textarea id="review-reply" value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder="Write a reply or use AI reply" className="min-h-[88px]" />
            </div>
            <Button variant="outline" pending={assist.loading} disabled={assist.loading || !reviewText.trim()} onClick={draftReply}>
              <Sparkles className="mr-1.5 h-4 w-4" aria-hidden="true" />AI reply · {assist.cost} tokens
            </Button>
          </CardContent>
        </Card>

        {/* Recent campaigns */}
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>Recent campaigns</CardTitle>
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
              <EmptyState icon={Megaphone} title="No campaigns yet" description="Create a campaign to start asking customers for reviews." actionLabel="Create first campaign" actionHref="/dashboard/reviews/campaigns" />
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
          <h2 className="mb-5 text-lg font-semibold text-foreground">How review automation works</h2>
          <ol className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { step: '1', title: 'Import customers',  desc: 'Upload a CSV or add customers' },
              { step: '2', title: 'Create template',   desc: 'Write WhatsApp/Email/SMS message' },
              { step: '3', title: 'Launch campaign',   desc: 'Create a review request for your customers' },
              { step: '4', title: 'Collect reviews',   desc: 'Track conversions once sending is connected' },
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
