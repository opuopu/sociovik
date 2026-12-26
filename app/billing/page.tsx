'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { supabase, PLAN_CONFIG, Plan } from '@/lib/supabase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { GST_NOTE, GST_PERCENT, gstBreakdown } from '@/lib/gst';
import {
  DEFAULT_PLAN_LIMITS, PAID_PLANS, YEARLY_SAVING, LOCKED_TITLE, LOCKED_TEXT,
  checkServerPrice, formatLimit, formatRupees, parsePlanLimits, planDisplayName, priceView, trialDaysText,
  type BillingInterval, type PaidPlan, type PlanLimits, type ServerPrice,
} from '@/lib/pricing';
import { usePlanAccess } from '@/lib/use-plan-access';
import { Segmented, segmentItem } from '@/components/ux/segmented';
import Link from 'next/link';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { SkeletonList } from '@/components/ux/skeleton';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { Spinner } from '@/components/ux/spinner';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { InvoiceList } from '@/components/billing/invoice-list';
import { TaxDetailsCard } from '@/components/billing/tax-details-card';
import { CheckCircle, CreditCard, ArrowUpRight, Zap, Clock, Shield, Lock } from 'lucide-react';

declare global {
  interface Window {
    Razorpay: any;
  }
}

const PAYMENTS_ENABLED = process.env.NEXT_PUBLIC_PAYMENTS_ENABLED === 'true';
const PAYMENTS_OFF_MESSAGE = 'Online payment is not available yet';

// Plans, subscriptions and credits are changed only by the server.
async function callPayments(route: 'create-checkout' | 'cancel', body: Record<string, unknown> = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Your session has expired. Please sign in again.');
  const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/razorpay-payments/${route}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
      Apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    },
    body: JSON.stringify(body),
  });
  const data: any = await res.json().catch(() => null);
  if (!res.ok || !data || data.error) {
    throw new Error(data?.error ?? data?.message ?? `Request failed (HTTP ${res.status})`);
  }
  return data;
}

// Amounts are in the smallest unit (paise), as charged.
function formatCharge(amount: number, currency = 'INR') {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency', currency, minimumFractionDigits: amount % 100 === 0 ? 0 : 2,
  }).format(amount / 100);
}

const planOrder: Plan[] = ['free', 'essential', 'premium', 'ultimate'];

/** An order the server created, waiting for the customer to confirm the amounts. */
interface PendingCheckout {
  plan: PaidPlan;
  /** GST included, from the plan price shown (the server checked the bill against it). */
  perMonth: number;
  order: { orderId: string; keyId: string } & ServerPrice;
}

const cycleText = (cycle: unknown) => (cycle === 'yearly' ? 'Billed yearly' : 'Billed monthly');

export default function BillingPage() {
  const { user, profile, refreshProfile } = useAuth();
  const { toast } = useToast();
  const access = usePlanAccess();
  const [subscription, setSubscription] = useState<any>(null);
  const [billingHistory, setBillingHistory] = useState<any[]>([]);
  const [historyState, setHistoryState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [processingPlan, setProcessingPlan] = useState<Plan | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [billingInterval, setBillingInterval] = useState<BillingInterval>('monthly');
  const [limits, setLimits] = useState<PlanLimits[]>(DEFAULT_PLAN_LIMITS);
  const [pending, setPending] = useState<PendingCheckout | null>(null);

  const loadBilling = async (userId: string) => {
    const [subRes, historyRes] = await Promise.all([
      supabase
        .from('subscriptions')
        .select('*')
        .eq('user_id', userId)
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('subscriptions')
        .select('*')
        .eq('user_id', userId)
        .neq('status', 'pending') // checkouts that were not paid
        .order('created_at', { ascending: false })
        .limit(10),
    ]);
    if (!historyRes.error) {
      setBillingHistory(historyRes.data ?? []);
      setHistoryState('ready');
    }
    const error = subRes.error ?? historyRes.error;
    if (error) throw new Error(error.message);
    setSubscription(subRes.data);
    return subRes.data;
  };

  const loadPage = (userId: string) => {
    setHistoryState('loading');
    loadBilling(userId).catch((err: any) => {
      setHistoryState((state) => (state === 'ready' ? state : 'error'));
      toast({ title: 'Could not load billing details', description: err.message, variant: 'destructive' });
    });
  };

  useEffect(() => {
    if (user) loadPage(user.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    let live = true;
    supabase.from('plan_limits').select('*').order('sort_order').then(({ data, error }) => {
      if (live && !error) setLimits(parsePlanLimits(data));
    });
    return () => { live = false; };
  }, []);

  // A yearly subscriber sees yearly prices first.
  useEffect(() => {
    if (subscription?.billing_cycle === 'yearly') setBillingInterval('yearly');
  }, [subscription?.billing_cycle]);

  const loadRazorpay = () =>
    new Promise<boolean>((resolve) => {
      if (window.Razorpay) return resolve(true);
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });

  const currentPlan = (profile?.plan ?? 'free') as Plan;
  const currentCycle: BillingInterval = subscription?.billing_cycle === 'yearly' ? 'yearly' : 'monthly';

  // Step 1: the server creates the order and returns the amounts; the customer confirms them.
  const handlePlanUpgrade = async (plan: PaidPlan) => {
    if (!user) return;
    if (!PAYMENTS_ENABLED) {
      toast({ title: PAYMENTS_OFF_MESSAGE });
      return;
    }
    // Guard: never charge for the current plan
    if (plan === currentPlan && billingInterval === currentCycle) {
      toast({ title: 'Already on this plan', description: `You are currently on the ${PLAN_CONFIG[plan].name} plan.` });
      return;
    }
    const shown = limits.find((l) => l.plan_key === plan);
    if (!shown) return;
    setProcessingPlan(plan);
    try {
      const order = await callPayments('create-checkout', { plan, interval: billingInterval });
      if (!order.orderId || !order.keyId) throw new Error('The payment order could not be created.');
      const view = priceView(shown, billingInterval);
      const price = checkServerPrice(order, view.billed, billingInterval);
      if (!price) {
        throw new Error('The price has changed. Refresh this page and try again. You have not been charged.');
      }
      setPending({ plan, perMonth: view.perMonth, order: { orderId: order.orderId, keyId: order.keyId, ...price } });
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setProcessingPlan(null);
    }
  };

  // Step 2: open Razorpay with the confirmed order.
  const openPayment = async () => {
    if (!pending || !user) return;
    const { plan, order } = pending;
    setPending(null);
    const loaded = await loadRazorpay();
    if (!loaded) {
      toast({ title: 'Payment unavailable', description: 'Could not load payment gateway.', variant: 'destructive' });
      return;
    }
    const rzp = new window.Razorpay({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amount,
      currency: 'INR',
      name: 'SocioVik',
      description: `${PLAN_CONFIG[plan].name} plan, ${order.interval === 'yearly' ? 'yearly' : 'monthly'}, incl. ${GST_PERCENT}% GST`,
      prefill: { email: user.email },
      theme: { color: '#1F60C9' },
      handler: async () => {
        toast({
          title: 'Payment submitted',
          description: 'Your plan will change once the payment is confirmed. Refresh this page in a minute.',
        });
        try {
          await refreshProfile();
          await loadBilling(user.id);
        } catch (err: any) {
          toast({ title: 'Could not refresh billing details', description: err.message, variant: 'destructive' });
        }
      },
    });
    rzp.open();
  };

  const handleCancelSubscription = async () => {
    if (!user || cancelling) return;
    setCancelling(true);
    try {
      await callPayments('cancel');
      // Read the saved state back instead of assuming the change was made.
      let stillActive: any;
      try {
        stillActive = await loadBilling(user.id);
        await refreshProfile();
      } catch {
        toast({ title: 'Cancellation sent', description: 'The result could not be loaded. Refresh this page to check it.' });
        return;
      }
      if (stillActive) {
        toast({ title: 'Subscription is still active', description: 'The cancellation was not completed. Please try again or contact support.', variant: 'destructive' });
      } else {
        toast({ title: 'Subscription cancelled', description: 'Your subscription is no longer active.', variant: 'success' });
      }
    } catch (err: any) {
      toast({ title: 'Could not cancel subscription', description: err.message, variant: 'destructive' });
    } finally {
      setCancelling(false);
      setConfirmCancel(false);
    }
  };

  const paidHistory = billingHistory.filter((h) => h.plan !== 'free');
  const currentPlanConfig = PLAN_CONFIG[currentPlan] ?? PLAN_CONFIG.free;
  const isPaid = currentPlan !== 'free';
  const currentLimits = limits.find((l) => l.plan_key === currentPlan);
  const yearly = billingInterval === 'yearly';

  // Title, badge and line under it for the current plan card.
  const status = isPaid
    ? {
        title: `${currentPlanConfig.name} plan`,
        badge: <Badge variant="success">Active</Badge>,
        line: currentLimits
          ? `${formatLimit(currentLimits.monthly_ai_tokens)} AI tokens a month · ${cycleText(subscription?.billing_cycle)} · ${formatRupees(priceView(currentLimits, currentCycle).perMonth)}/month ${GST_NOTE}`
          : cycleText(subscription?.billing_cycle),
      }
    : access?.state === 'trial'
      ? {
          title: 'Free trial',
          badge: <Badge variant="info">{trialDaysText(access.trialDaysLeft)}</Badge>,
          line: `You are trying the ${planDisplayName(access.plan)} plan. Choose a plan before the trial ends to keep publishing and using AI.`,
        }
      : access?.state === 'member'
        ? {
            title: 'Team plan',
            badge: <Badge variant="success">Active</Badge>,
            line: 'You work under the plan of your team owner. Choose a plan of your own to use your own workspace.',
          }
        : access?.state === 'locked'
          ? { title: LOCKED_TITLE, badge: <Badge variant="warning">No plan</Badge>, line: LOCKED_TEXT }
          : { title: 'No plan', badge: null, line: 'Choose a plan to publish and use AI.' };

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader title="Billing & subscription" description="Manage your plan, payments, and billing history." />

      {/* Current plan */}
      <Card className="mb-6">
        <CardHeader className="pb-4">
          <CardTitle>Current plan</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
            <div className="flex items-center gap-4">
              <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${access?.state === 'locked' && !isPaid ? 'bg-warning-soft' : 'bg-accent'}`}>
                {access?.state === 'locked' && !isPaid
                  ? <Lock className="h-6 w-6 text-warning" aria-hidden="true" />
                  : <Zap className="h-6 w-6 text-accent-foreground" aria-hidden="true" />}
              </div>
              <div>
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <span className="text-xl font-bold text-foreground">{status.title}</span>
                  {status.badge}
                </div>
                <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">{status.line}</p>
              </div>
            </div>
            <div className="shrink-0 sm:text-right">
              <p className="text-sm text-muted-foreground">Token bank</p>
              <p className="text-4xl font-bold tabular-nums text-foreground">{(profile?.token_bank ?? 0).toLocaleString('en-IN')}</p>
            </div>
          </div>

          {subscription?.current_period_end && (
            <div className="mt-5 flex items-center gap-2 border-t pt-4 text-sm text-muted-foreground">
              <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
              Next renewal: {new Date(subscription.current_period_end).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
            </div>
          )}

          {isPaid && (
            <div className="mt-5 border-t pt-2">
              <button onClick={() => setConfirmCancel(true)} disabled={cancelling} className="min-h-[40px] rounded-md text-sm font-semibold text-destructive underline-offset-4 hover:underline disabled:opacity-50">
                {cancelling ? 'Cancelling...' : 'Cancel subscription'}
              </button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* State and GSTIN for tax invoices */}
      {user && <TaxDetailsCard userId={user.id} />}

      {/* Plan selector */}
      <div className="mb-6">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-foreground">Available plans</h2>
            <p className="text-sm text-muted-foreground">
              Prices include {GST_PERCENT}% GST. Nothing is added at checkout.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Segmented label="Billing period">
              {(['monthly', 'yearly'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={billingInterval === value}
                  onClick={() => setBillingInterval(value)}
                  className={segmentItem(billingInterval === value)}
                >
                  {value === 'monthly' ? 'Monthly' : 'Yearly'}
                </button>
              ))}
            </Segmented>
            <Badge variant="success" className="whitespace-nowrap">{YEARLY_SAVING}</Badge>
          </div>
        </div>
        {!PAYMENTS_ENABLED && (
          <div className="mb-6 flex items-center gap-3 rounded-xl bg-warning-soft p-4 text-sm font-medium text-warning">
            <CreditCard className="h-4 w-4 shrink-0" aria-hidden="true" />
            {PAYMENTS_OFF_MESSAGE}
          </div>
        )}
        <div className="stagger grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {PAID_PLANS.map((plan) => {
            const planLimits = limits.find((l) => l.plan_key === plan);
            if (!planLimits) return null;
            const price = priceView(planLimits, billingInterval);
            const isCurrent = plan === currentPlan && billingInterval === currentCycle;
            const isHighlighted = plan === 'premium';
            const isProcessing = processingPlan === plan;
            const isDowngrade = planOrder.indexOf(plan) < planOrder.indexOf(currentPlan);

            return (
              <div
                key={plan}
                className={`relative flex flex-col rounded-xl border p-6 shadow-card ${isHighlighted ? 'border-primary ring-1 ring-primary' : 'border-border'} ${isCurrent ? 'bg-accent/50' : 'bg-card'}`}
              >
                {isHighlighted && !isCurrent && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                    <Badge>Most popular</Badge>
                  </div>
                )}
                <h3 className="mb-2 font-semibold text-foreground">{planLimits.display_name}</h3>
                <div className="flex items-baseline gap-1">
                  <span className="text-3xl font-bold tabular-nums text-foreground">{formatRupees(price.perMonth)}</span>
                  <span className="text-sm text-muted-foreground">/month</span>
                </div>
                <p className="mb-4 mt-1 text-xs text-muted-foreground">
                  {yearly ? (
                    <>Billed <span className="tabular-nums">{formatRupees(price.billed)}</span> yearly {GST_NOTE}</>
                  ) : (
                    <>Billed monthly {GST_NOTE}</>
                  )}
                </p>
                <ul className="mb-6 flex-1 space-y-2.5">
                  {[
                    `${formatLimit(planLimits.social_accounts)} social accounts`,
                    planLimits.team_members === 1 ? '1 team member' : `${formatLimit(planLimits.team_members)} team members`,
                    `${formatLimit(planLimits.workspaces)} workspaces`,
                    `${formatLimit(planLimits.monthly_ai_tokens)} AI tokens a month`,
                    `${formatLimit(planLimits.storage_gb, 'gb')} storage`,
                  ].map((f) => (
                    <li key={f} className="flex items-start gap-2 text-sm text-muted-foreground">
                      <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                      {f}
                    </li>
                  ))}
                </ul>
                <Button
                  onClick={() => !isCurrent && handlePlanUpgrade(plan)}
                  disabled={!PAYMENTS_ENABLED || isCurrent || isDowngrade || processingPlan !== null}
                  className="w-full px-3"
                  pending={isProcessing}
                  variant={isHighlighted && !isCurrent ? 'default' : 'outline'}
                >
                  {isCurrent ? (
                    'Current plan'
                  ) : isDowngrade ? (
                    'Contact us to change'
                  ) : (
                    <>{isPaid ? 'Upgrade' : 'Choose plan'} <ArrowUpRight className="ml-1 h-4 w-4" aria-hidden="true" /></>
                  )}
                </Button>
              </div>
            );
          })}

          <div className="relative flex flex-col rounded-xl border border-border bg-card p-6 shadow-card">
            <h3 className="mb-2 font-semibold text-foreground">Enterprise</h3>
            <p className="text-3xl font-bold text-foreground">Custom</p>
            <p className="mb-4 mt-1 text-xs text-muted-foreground">Priced for your organisation</p>
            <ul className="mb-6 flex-1 space-y-2.5">
              {['Everything in Agency', 'Limits set to fit your organisation', 'Help with setup and onboarding'].map((f) => (
                <li key={f} className="flex items-start gap-2 text-sm text-muted-foreground">
                  <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                  {f}
                </li>
              ))}
            </ul>
            <Button asChild variant="outline" className="w-full px-3">
              <Link href="/contact">Contact sales <ArrowUpRight className="ml-1 h-4 w-4" aria-hidden="true" /></Link>
            </Button>
          </div>
        </div>
      </div>

      {/* Security notice */}
      {PAYMENTS_ENABLED && (
        <div className="mb-6 flex items-center gap-3 rounded-xl bg-muted p-4 text-sm text-muted-foreground">
          <Shield className="h-4 w-4 shrink-0" aria-hidden="true" />
          Payments are securely processed by Razorpay. We never store your card details.
        </div>
      )}

      {/* Tax invoices, one per payment */}
      {user && <InvoiceList userId={user.id} />}

      {/* Billing history */}
      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="flex items-center gap-2.5">
            <CreditCard className="h-5 w-5 text-muted-foreground" aria-hidden="true" />Billing history
          </CardTitle>
        </CardHeader>
        <CardContent>
          <LoadingSwap loading={historyState === 'loading'} skeleton={<div role="status" aria-label="Loading billing history"><SkeletonList count={3} /></div>}>
          {historyState === 'error' ? (
            <div role="alert">
              <ErrorState
                title="Could not load billing history"
                message="Check your connection and try again."
                onRetry={() => user && loadPage(user.id)}
              />
            </div>
          ) : paidHistory.length === 0 ? (
            <EmptyState icon={CreditCard} title="No billing history yet" description="Payments for paid plans will appear here." />
          ) : (
            <div className="divide-y">
              {paidHistory.map((record) => (
                <div key={record.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                  <div>
                    <p className="text-sm font-semibold text-foreground">{planDisplayName(record.plan)} plan</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {new Date(record.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
                      {' · '}{cycleText(record.billing_cycle)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge variant={record.status === 'active' ? 'success' : 'neutral'}>
                      {record.status}
                    </Badge>
                    <span className="text-right">
                      <span className="block text-sm font-semibold tabular-nums text-foreground">
                        {formatCharge(record.amount ?? 0, record.currency ?? 'INR')}
                      </span>
                      {(record.currency ?? 'INR') === 'INR' && Number.isSafeInteger(record.amount) && record.amount > 0 && (
                        <span className="block text-xs tabular-nums text-muted-foreground">{gstBreakdown(record.amount)}</span>
                      )}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
          </LoadingSwap>
        </CardContent>
      </Card>

      {/* Checkout summary: amounts as the server will charge them */}
      <AlertDialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending ? `${PLAN_CONFIG[pending.plan].name} plan, ${pending.order.interval === 'yearly' ? 'yearly' : 'monthly'}` : 'Checkout'}
            </AlertDialogTitle>
            <AlertDialogDescription>Check the amount, the period and how to cancel before you pay.</AlertDialogDescription>
          </AlertDialogHeader>
          {pending && (
            <dl className="divide-y rounded-xl border text-sm">
              {pending.order.interval === 'yearly' && (
                <div className="flex items-center justify-between gap-4 px-4 py-3">
                  <dt className="text-muted-foreground">Price per month</dt>
                  <dd className="tabular-nums text-foreground">{formatRupees(pending.perMonth)}</dd>
                </div>
              )}
              <div className="flex items-center justify-between gap-4 px-4 py-3">
                <dt className="text-muted-foreground">Billing period</dt>
                <dd className="text-foreground">{pending.order.interval === 'yearly' ? '12 months (365 days)' : '1 month (30 days)'}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 px-4 py-3">
                <dt className="text-muted-foreground">Charged</dt>
                <dd className="text-foreground">Today, {new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</dd>
              </div>
              <div className="flex items-start justify-between gap-4 px-4 py-3">
                <dt className="font-semibold text-foreground">
                  Total
                  <span className="block text-xs font-normal tabular-nums text-muted-foreground">
                    Includes {formatRupees(pending.order.gstAmount)} GST ({GST_PERCENT}%)
                  </span>
                </dt>
                <dd className="text-base font-bold tabular-nums text-foreground">{formatRupees(pending.order.amount)}</dd>
              </div>
            </dl>
          )}
          {pending && (
            <p className="text-sm text-muted-foreground">
              The price already includes GST; nothing is added to it. Your paid plan starts today, and any free trial days
              left end now. To cancel, open Billing and choose Cancel subscription.
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Back</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); openPayment(); }}>
              {pending ? `Pay ${formatRupees(pending.order.amount)}` : 'Pay'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmCancel} onOpenChange={(open) => !cancelling && setConfirmCancel(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel your subscription?</AlertDialogTitle>
            <AlertDialogDescription>
              Your plan ends immediately. Publishing and AI stop until you choose a plan again; your posts and data are kept. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={cancelling}>Keep subscription</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); handleCancelSubscription(); }}
              disabled={cancelling}
              className="bg-destructive text-destructive-foreground hover:bg-destructive-hover"
            >
              {cancelling ? <Spinner className="h-4 w-4 text-current" label="Cancelling subscription" /> : 'Cancel subscription'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageContainer>
  );
}
