'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { supabase, PLAN_CONFIG, Plan } from '@/lib/supabase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { CheckCircle, Loader2, CreditCard, ArrowUpRight, Zap, Clock, Shield } from 'lucide-react';

declare global {
  interface Window {
    Razorpay: any;
  }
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

  useEffect(() => {
    if (!user) return;
    const load = async () => {
      const { data: sub } = await supabase
        .from('subscriptions')
        .select('*')
        .eq('user_id', user.id)
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      setSubscription(sub);

      const { data: history } = await supabase
        .from('subscriptions')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(10);
      setBillingHistory(history ?? []);
    };
    load();
  }, [user]);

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

      const planConfig = PLAN_CONFIG[plan];
      const amountINR = planConfig.priceINR * 100; // paise

      const options = {
        key: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
        amount: amountINR,
        currency: 'INR',
        name: 'SocioVik',
        description: `${planConfig.name} Plan — Monthly`,
        prefill: { email: user.email },
        theme: { color: '#2563eb' },
        handler: async (response: any) => {
          try {
            if (subscription) {
              await supabase
                .from('subscriptions')
                .update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
                .eq('id', subscription.id);
            }

            const now = new Date();
            const periodEnd = new Date(now);
            periodEnd.setMonth(periodEnd.getMonth() + 1);

            await supabase.from('subscriptions').insert({
              user_id: user.id,
              razorpay_subscription_id: response.razorpay_payment_id,
              plan,
              status: 'active',
              amount: amountINR,
              currency: 'INR',
              billing_cycle: 'monthly',
              current_period_start: now.toISOString(),
              current_period_end: periodEnd.toISOString(),
            });

            // On upgrade: ADD the new plan's tokens to existing bank (don't wipe existing balance)
            // On downgrade or same plan: set to plan's base token bank
            const { data: currentProfile } = await supabase
              .from('users_profile')
              .select('token_bank, plan')
              .eq('id', user.id)
              .single();

            const isUpgrade = currentProfile && planConfig.tokenBank > (currentProfile.token_bank ?? 0);
            const newTokenBank = isUpgrade
              ? (currentProfile?.token_bank ?? 0) + planConfig.tokenBank  // Add new tokens on top
              : planConfig.tokenBank;                                        // Reset to plan base on downgrade

            await supabase.from('users_profile').update({
              plan,
              token_bank: newTokenBank,
              tokens_used_this_month: 0,
              last_monthly_reset: now.toISOString(),
            }).eq('id', user.id);

            await refreshProfile();
            toast({ title: 'Plan upgraded!', description: `Welcome to ${planConfig.name}!` });
            window.location.reload();
          } catch (err: any) {
            toast({ title: 'Error processing payment', description: err.message, variant: 'destructive' });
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
    if (!subscription || !user) return;
    try {
      await supabase.from('subscriptions').update({ status: 'cancelled', cancelled_at: new Date().toISOString() }).eq('id', subscription.id);
      await supabase.from('users_profile').update({ plan: 'free', token_bank: 150 }).eq('id', user.id);
      await refreshProfile();
      toast({ title: 'Subscription cancelled', description: 'You have been moved to the Free plan.' });
      setSubscription(null);
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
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
                    : `${currentPlanConfig.monthlyTokens.toLocaleString()} Fast Tokens/month · Token Bank: ${currentPlanConfig.tokenBank.toLocaleString()} · $${currentPlanConfig.priceUSD}/month`}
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
              <button onClick={handleCancelSubscription} className="text-sm text-red-500 hover:text-red-700 hover:underline">
                Cancel subscription
              </button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Plan selector */}
      <div className="mb-8">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">Available plans</h2>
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
                    {plan === 'free' ? '$0' : `$${config.priceUSD}`}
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
                  disabled={isCurrent || plan === 'free' || isProcessing}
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
                    'Downgrade'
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
      <div className="mb-8 flex items-center gap-3 p-4 bg-gray-50 rounded-xl border border-gray-100 text-sm text-gray-500">
        <Shield className="w-4 h-4 text-gray-400 flex-shrink-0" />
        Payments are securely processed by Razorpay. We never store your card details.
      </div>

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
                      ${PLAN_CONFIG[record.plan as Plan]?.priceUSD ?? 0}/mo
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
