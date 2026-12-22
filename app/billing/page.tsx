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
import { GST_NOTE, gstBreakdown } from '@/lib/gst';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { SkeletonList } from '@/components/ux/skeleton';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { Spinner } from '@/components/ux/spinner';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { CheckCircle, CreditCard, ArrowUpRight, Zap, Clock, Shield } from 'lucide-react';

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

const planBorderStyle: Record<Plan, string> = {
  free: 'border-border',
  essential: 'border-border',
  premium: 'border-primary ring-1 ring-primary',
  ultimate: 'border-border',
};

export default function BillingPage() {
  const { user, profile, refreshProfile } = useAuth();
  const { toast } = useToast();
  const [subscription, setSubscription] = useState<any>(null);
  const [billingHistory, setBillingHistory] = useState<any[]>([]);
  const [historyState, setHistoryState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [processingPlan, setProcessingPlan] = useState<Plan | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);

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

  const loadRazorpay = () =>
    new Promise<boolean>((resolve) => {
      if (window.Razorpay) return resolve(true);
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });

  const handlePlanUpgrade = async (plan: Plan) => {
    if (plan === 'free' || !user) return;
    if (!PAYMENTS_ENABLED) {
      toast({ title: PAYMENTS_OFF_MESSAGE });
      return;
    }
    // Guard: never charge for current plan
    if (plan === currentPlan) {
      toast({ title: 'Already on this plan', description: `You are currently on the ${PLAN_CONFIG[plan].name} plan.` });
      return;
    }
    setProcessingPlan(plan);

    try {
      const loaded = await loadRazorpay();
      if (!loaded) {
        toast({ title: 'Payment unavailable', description: 'Could not load payment gateway.', variant: 'destructive' });
        return;
      }

      // The server sets the price and creates the order.
      const order = await callPayments('create-checkout', { plan });
      if (!order.orderId || !order.keyId) throw new Error('The payment order could not be created.');
      if (order.amount !== PLAN_CONFIG[plan].price || order.currency !== 'INR') {
        throw new Error('The price has changed. Refresh this page and try again. You have not been charged.');
      }

      const options = {
        key: order.keyId,
        order_id: order.orderId,
        amount: order.amount,
        currency: order.currency,
        name: 'SocioVik',
        description: `${PLAN_CONFIG[plan].name} Plan — Monthly, ${GST_NOTE}`,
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
        modal: { ondismiss: () => setProcessingPlan(null) },
      };

      const rzp = new window.Razorpay(options);
      rzp.open();
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setProcessingPlan(null);
    }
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

  const currentPlan = (profile?.plan ?? 'free') as Plan;
  const paidHistory = billingHistory.filter((h) => h.plan !== 'free');
  const currentPlanConfig = PLAN_CONFIG[currentPlan];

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
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-accent">
                <Zap className="h-6 w-6 text-accent-foreground" aria-hidden="true" />
              </div>
              <div>
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <span className="text-xl font-bold text-foreground">{currentPlanConfig.name} Plan</span>
                  <Badge variant="success">Active</Badge>
                </div>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {currentPlan === 'free'
                    ? '150 Fast Tokens/day · Token Bank: 150 · Free forever'
                    : `${currentPlanConfig.monthlyTokens.toLocaleString()} Fast Tokens/month · Token Bank: ${currentPlanConfig.tokenBank.toLocaleString()} · ${formatCharge(currentPlanConfig.price)}/month ${GST_NOTE}`}
                </p>
              </div>
            </div>
            <div className="shrink-0 sm:text-right">
              <p className="text-sm text-muted-foreground">Token bank</p>
              <p className="text-4xl font-bold tabular-nums text-foreground">{(profile?.token_bank ?? 0).toLocaleString()}</p>
            </div>
          </div>

          {subscription?.current_period_end && (
            <div className="mt-5 flex items-center gap-2 border-t pt-4 text-sm text-muted-foreground">
              <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
              Next renewal: {new Date(subscription.current_period_end).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
            </div>
          )}

          {currentPlan !== 'free' && (
            <div className="mt-5 border-t pt-2">
              <button onClick={() => setConfirmCancel(true)} disabled={cancelling} className="min-h-[40px] rounded-md text-sm font-semibold text-destructive underline-offset-4 hover:underline disabled:opacity-50">
                {cancelling ? 'Cancelling...' : 'Cancel subscription'}
              </button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Plan selector */}
      <div className="mb-6">
        <h2 className="mb-3 text-lg font-semibold text-foreground">Available plans</h2>
        {!PAYMENTS_ENABLED && (
          <div className="mb-6 flex items-center gap-3 rounded-xl bg-warning-soft p-4 text-sm font-medium text-warning">
            <CreditCard className="h-4 w-4 shrink-0" aria-hidden="true" />
            {PAYMENTS_OFF_MESSAGE}
          </div>
        )}
        <div className="stagger grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {planOrder.map((plan) => {
            const config = PLAN_CONFIG[plan];
            const isCurrent = plan === currentPlan;
            const isHighlighted = plan === 'premium';
            const isProcessing = processingPlan === plan;
            const isDowngrade = !isCurrent && planOrder.indexOf(plan) < planOrder.indexOf(currentPlan);

            return (
              <div
                key={plan}
                className={`relative flex flex-col rounded-xl border p-6 shadow-card ${planBorderStyle[plan]} ${isCurrent ? 'bg-accent/50' : 'bg-card'}`}
              >
                {isHighlighted && !isCurrent && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                    <Badge>Popular</Badge>
                  </div>
                )}
                <h3 className="mb-2 font-semibold text-foreground">{config.name}</h3>
                <div className="mb-2 flex items-baseline gap-1">
                  <span className="text-3xl font-bold tabular-nums text-foreground">
                    {formatCharge(config.price)}
                  </span>
                  {plan !== 'free' && <span className="text-sm text-muted-foreground">/mo</span>}
                </div>
                {plan !== 'free' && (
                  <p className="mb-2 text-xs text-muted-foreground">
                    {GST_NOTE} <span className="tabular-nums">({gstBreakdown(config.price)})</span>
                  </p>
                )}
                <p className="mb-1 text-sm text-muted-foreground">
                  {plan === 'free' ? '150 Fast Tokens/day' : `${config.monthlyTokens.toLocaleString()} Fast Tokens/mo`}
                </p>
                <p className="mb-5 text-sm font-semibold text-accent-foreground">Token Bank: {config.tokenBank.toLocaleString()}</p>
                <ul className="mb-6 flex-1 space-y-2.5">
                  {config.features.slice(0, 5).map((f) => (
                    <li key={f} className="flex items-start gap-2 text-sm text-muted-foreground">
                      <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                      {f}
                    </li>
                  ))}
                </ul>
                <Button
                  onClick={() => !isCurrent && handlePlanUpgrade(plan)}
                  disabled={!PAYMENTS_ENABLED || isCurrent || isDowngrade || plan === 'free' || processingPlan !== null}
                  className="w-full px-3"
                  pending={isProcessing}
                  variant={isHighlighted && !isCurrent ? 'default' : 'outline'}
                >
                  {isCurrent ? (
                    'Current plan'
                  ) : plan === 'free' ? (
                    'Free forever'
                  ) : isDowngrade ? (
                    'Contact us to change'
                  ) : (
                    <>Upgrade <ArrowUpRight className="ml-1 h-4 w-4" aria-hidden="true" /></>
                  )}
                </Button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Security notice */}
      {PAYMENTS_ENABLED && (
        <div className="mb-6 flex items-center gap-3 rounded-xl bg-muted p-4 text-sm text-muted-foreground">
          <Shield className="h-4 w-4 shrink-0" aria-hidden="true" />
          Payments are securely processed by Razorpay. We never store your card details.
        </div>
      )}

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
                    <p className="text-sm font-semibold text-foreground">{PLAN_CONFIG[record.plan as Plan]?.name} Plan</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {new Date(record.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge variant={record.status === 'active' ? 'success' : 'neutral'}>
                      {record.status}
                    </Badge>
                    <span className="text-sm font-semibold tabular-nums text-foreground">
                      {formatCharge(record.amount ?? 0, record.currency ?? 'INR')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
          </LoadingSwap>
        </CardContent>
      </Card>

      <AlertDialog open={confirmCancel} onOpenChange={(open) => !cancelling && setConfirmCancel(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel your subscription?</AlertDialogTitle>
            <AlertDialogDescription>
              You move to the Free plan immediately and your token bank is set to 150. This cannot be undone.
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
