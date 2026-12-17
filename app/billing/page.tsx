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
import { CheckCircle, Loader2, CreditCard, ArrowUpRight, Zap, Clock, Shield } from 'lucide-react';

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
  free: 'border-gray-200',
  essential: 'border-blue-200',
  premium: 'border-blue-500 ring-2 ring-blue-100',
  ultimate: 'border-gray-800',
};

export default function BillingPage() {
  const { user, profile, refreshProfile } = useAuth();
  const { toast } = useToast();
  const [subscription, setSubscription] = useState<any>(null);
  const [billingHistory, setBillingHistory] = useState<any[]>([]);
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
    const error = subRes.error ?? historyRes.error;
    if (error) throw new Error(error.message);
    setSubscription(subRes.data);
    setBillingHistory(historyRes.data ?? []);
    return subRes.data;
  };

  useEffect(() => {
    if (!user) return;
    loadBilling(user.id).catch((err: any) => {
      toast({ title: 'Could not load billing details', description: err.message, variant: 'destructive' });
    });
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
        description: `${PLAN_CONFIG[plan].name} Plan — Monthly`,
        prefill: { email: user.email },
        theme: { color: '#2563eb' },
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
        toast({ title: 'Subscription cancelled', description: 'Your subscription is no longer active.' });
      }
    } catch (err: any) {
      toast({ title: 'Could not cancel subscription', description: err.message, variant: 'destructive' });
    } finally {
      setCancelling(false);
      setConfirmCancel(false);
    }
  };

  const currentPlan = (profile?.plan ?? 'free') as Plan;
  const currentPlanConfig = PLAN_CONFIG[currentPlan];

  return (
    <div className="p-6 lg:p-8 max-w-5xl">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900">Billing & Subscription</h1>
        <p className="text-gray-500 mt-1">Manage your plan, payments, and billing history.</p>
      </div>

      {/* Current plan */}
      <Card className="border-gray-100 shadow-none mb-8">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold text-gray-900">Current plan</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 bg-blue-100 rounded-xl flex items-center justify-center">
                <Zap className="w-6 h-6 text-blue-600" />
              </div>
              <div>
                <div className="flex items-center gap-2 mb-0.5">
                  <span className="text-lg font-bold text-gray-900">{currentPlanConfig.name} Plan</span>
                  <Badge className="bg-green-50 text-green-700 border-green-100 text-xs">Active</Badge>
                </div>
                <p className="text-sm text-gray-500">
                  {currentPlan === 'free'
                    ? '150 Fast Tokens/day · Token Bank: 150 · Free forever'
                    : `${currentPlanConfig.monthlyTokens.toLocaleString()} Fast Tokens/month · Token Bank: ${currentPlanConfig.tokenBank.toLocaleString()} · ${formatCharge(currentPlanConfig.price)}/month`}
                </p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-sm text-gray-500">Token bank</p>
              <p className="text-xl font-bold text-gray-900">{(profile?.token_bank ?? 0).toLocaleString()}</p>
            </div>
          </div>

          {subscription?.current_period_end && (
            <div className="mt-4 pt-4 border-t border-gray-100 flex items-center gap-2 text-sm text-gray-500">
              <Clock className="w-4 h-4" />
              Next renewal: {new Date(subscription.current_period_end).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
            </div>
          )}

          {currentPlan !== 'free' && (
            <div className="mt-4 pt-4 border-t border-gray-100">
              <button onClick={() => setConfirmCancel(true)} disabled={cancelling} className="text-sm text-red-500 hover:text-red-700 hover:underline disabled:opacity-50">
                {cancelling ? 'Cancelling...' : 'Cancel subscription'}
              </button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Plan selector */}
      <div className="mb-8">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">Available plans</h2>
        {!PAYMENTS_ENABLED && (
          <div className="mb-5 flex items-center gap-3 p-4 bg-amber-50 rounded-xl border border-amber-100 text-sm text-amber-700">
            <CreditCard className="w-4 h-4 flex-shrink-0" />
            {PAYMENTS_OFF_MESSAGE}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {planOrder.map((plan) => {
            const config = PLAN_CONFIG[plan];
            const isCurrent = plan === currentPlan;
            const isHighlighted = plan === 'premium';
            const isProcessing = processingPlan === plan;
            const isDowngrade = !isCurrent && planOrder.indexOf(plan) < planOrder.indexOf(currentPlan);

            return (
              <div
                key={plan}
                className={`relative rounded-xl border bg-white p-5 flex flex-col ${planBorderStyle[plan]} ${isCurrent ? 'opacity-70' : ''}`}
              >
                {isHighlighted && !isCurrent && (
                  <div className="absolute -top-2.5 left-1/2 -translate-x-1/2">
                    <Badge className="bg-blue-600 text-white text-xs px-2">Popular</Badge>
                  </div>
                )}
                <h3 className="font-bold text-gray-900 mb-1">{config.name}</h3>
                <div className="flex items-end gap-1 mb-1">
                  <span className="text-2xl font-bold text-gray-900">
                    {formatCharge(config.price)}
                  </span>
                  {plan !== 'free' && <span className="text-xs text-gray-500 pb-1">/mo</span>}
                </div>
                <p className="text-xs text-gray-500 mb-1">
                  {plan === 'free' ? '150 Fast Tokens/day' : `${config.monthlyTokens.toLocaleString()} Fast Tokens/mo`}
                </p>
                <p className="text-xs text-blue-600 font-medium mb-4">Token Bank: {config.tokenBank.toLocaleString()}</p>
                <ul className="space-y-1.5 flex-1 mb-4">
                  {config.features.slice(0, 5).map((f) => (
                    <li key={f} className="flex items-start gap-1.5 text-xs text-gray-600">
                      <CheckCircle className="w-3.5 h-3.5 text-green-500 flex-shrink-0 mt-0.5" />
                      {f}
                    </li>
                  ))}
                </ul>
                <Button
                  size="sm"
                  onClick={() => !isCurrent && handlePlanUpgrade(plan)}
                  disabled={!PAYMENTS_ENABLED || isCurrent || isDowngrade || plan === 'free' || processingPlan !== null}
                  className={`w-full h-8 text-xs ${isHighlighted && !isCurrent ? 'bg-blue-600 hover:bg-blue-700 text-white' : ''}`}
                  variant={isHighlighted && !isCurrent ? 'default' : 'outline'}
                >
                  {isProcessing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : isCurrent ? (
                    'Current plan'
                  ) : plan === 'free' ? (
                    'Free forever'
                  ) : isDowngrade ? (
                    'Contact us to change'
                  ) : (
                    <>Upgrade <ArrowUpRight className="w-3 h-3 ml-1" /></>
                  )}
                </Button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Security notice */}
      {PAYMENTS_ENABLED && (
        <div className="mb-8 flex items-center gap-3 p-4 bg-gray-50 rounded-xl border border-gray-100 text-sm text-gray-500">
          <Shield className="w-4 h-4 text-gray-400 flex-shrink-0" />
          Payments are securely processed by Razorpay. We never store your card details.
        </div>
      )}

      {/* Billing history */}
      <Card className="border-gray-100 shadow-none">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold text-gray-900 flex items-center gap-2">
            <CreditCard className="w-4 h-4" />Billing history
          </CardTitle>
        </CardHeader>
        <CardContent>
          {billingHistory.filter((h) => h.plan !== 'free').length === 0 ? (
            <div className="text-center py-8 text-sm text-gray-400">No billing history yet</div>
          ) : (
            <div className="divide-y divide-gray-100">
              {billingHistory.filter((h) => h.plan !== 'free').map((record) => (
                <div key={record.id} className="py-3 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-gray-900">{PLAN_CONFIG[record.plan as Plan]?.name} Plan</p>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {new Date(record.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge className={`text-xs ${record.status === 'active' ? 'bg-green-50 text-green-700 border-green-100' : 'bg-gray-100 text-gray-500'}`}>
                      {record.status}
                    </Badge>
                    <span className="text-sm font-semibold text-gray-900">
                      {formatCharge(record.amount ?? 0, record.currency ?? 'INR')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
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
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              {cancelling ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Cancel subscription'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
