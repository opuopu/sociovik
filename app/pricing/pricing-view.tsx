'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Reveal } from '@/components/ux/reveal';
import { Collapse } from '@/components/ux/collapse';
import { Segmented, segmentItem } from '@/components/ux/segmented';
import { ClosingCta, HERO_OVERLAP, PageHero, Wrap } from '@/components/marketing/sections';
import type { CmsContent } from '@/lib/cms-server';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { GST_NOTE } from '@/lib/gst';
import {
  COMPARISON_ROWS, DEFAULT_PLAN_LIMITS, TRIAL_CTA, TRIAL_NOTE, YEARLY_SAVING,
  formatLimit, formatRupees, parsePlanLimits, priceView,
  type BillingInterval, type PaidPlan, type PlanLimits,
} from '@/lib/pricing';
import { CheckCircle, ArrowRight, ChevronDown } from 'lucide-react';

const TAGLINES: Record<PaidPlan, string> = {
  essential: 'For creators and small businesses getting organised.',
  premium: 'For growing teams that publish every day.',
  ultimate: 'For agencies running many brands and clients.',
};

/** The five facts each card lists, from plan_limits. */
function cardFeatures(l: PlanLimits): string[] {
  return [
    `${formatLimit(l.social_accounts)} social accounts`,
    l.team_members === 1 ? '1 team member' : `${formatLimit(l.team_members)} team members`,
    `${formatLimit(l.workspaces)} workspaces`,
    `${formatLimit(l.monthly_ai_tokens)} AI tokens a month`,
    `${formatLimit(l.storage_gb, 'gb')} storage`,
  ];
}

const ENTERPRISE_FEATURES = [
  'Everything in Agency',
  'Limits set to fit your organisation',
  'Help with setup and onboarding',
  'Priority support',
];

const faqs = [
  {
    q: 'How does the free trial work?',
    a: 'Every new account gets 14 days free on the plan you pick, with no credit card. When the trial ends you choose a plan to keep publishing and using AI. Your posts, accounts and data are kept.',
  },
  {
    q: 'Do prices include GST?',
    a: 'No. Prices are shown before tax, and 18% GST is added at checkout. The checkout shows the plan price, the GST and the total before you pay.',
  },
  {
    q: 'How much do I save with yearly billing?',
    a: 'Yearly billing costs 20% less than paying month by month. You pay for the full year at once.',
  },
  {
    q: 'What are AI tokens?',
    a: 'AI tokens pay for AI captions, images and videos. Each plan adds its monthly tokens to your token bank, and unused tokens carry over up to the bank limit.',
  },
  {
    q: 'Can I change my plan?',
    a: 'Yes, you can move to a higher plan at any time and it takes effect immediately. Moving to a lower plan is not available online yet. Please contact us.',
  },
  {
    q: 'What payment methods are accepted?',
    a: 'All major credit and debit cards, UPI, net banking and wallets, through Razorpay.',
  },
];

// Plain text only: non-strings are ignored and the value is rendered as a text node.
function cmsText(v: unknown, max = 300): string | null {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
}

export function PricingView({ cms }: { cms: CmsContent }) {
  const { user } = useAuth();
  const heading = cmsText(cms.heading, 120);
  const subheading = cmsText(cms.subheading, 300);
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [interval, setBillingInterval] = useState<BillingInterval>('monthly');
  const [plans, setPlans] = useState<PlanLimits[]>(DEFAULT_PLAN_LIMITS);

  // Limits and prices come from plan_limits; the defaults hold the same numbers until it loads.
  useEffect(() => {
    let live = true;
    supabase
      .from('plan_limits')
      .select('*')
      .order('sort_order')
      .then(({ data, error }) => {
        if (live && !error) setPlans(parsePlanLimits(data));
      });
    return () => { live = false; };
  }, []);

  const yearly = interval === 'yearly';
  const ctaHref = (plan: PaidPlan) => (user ? '/billing' : `/signup?plan=${plan}`);
  const ctaLabel = user ? 'Choose this plan' : TRIAL_CTA;

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main id="main-content">
        <PageHero
          title={heading ?? 'Pricing'}
          lead={subheading ?? 'One workspace for planning, publishing and reporting. Try any plan free for 14 days.'}
          overlap
          aside={
            <div className="rounded-xl bg-card p-5 text-foreground shadow-card">
              <p className="mb-3 text-sm font-semibold">Billing</p>
              <Segmented label="Billing period">
                {(['monthly', 'yearly'] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={interval === value}
                    onClick={() => setBillingInterval(value)}
                    className={segmentItem(interval === value)}
                  >
                    {value === 'monthly' ? 'Monthly' : 'Yearly'}
                  </button>
                ))}
              </Segmented>
              <p className="mt-3 text-sm text-muted-foreground">
                <span className="font-semibold text-success">{YEARLY_SAVING}</span> with yearly billing.
              </p>
              <p className="mt-4 border-t pt-4 text-sm leading-relaxed text-muted-foreground">
                {TRIAL_NOTE} Prices exclude GST; 18% GST is added at checkout.
              </p>
            </div>
          }
        />

        {/* Pricing cards */}
        <section className="pb-20 sm:pb-28">
          <Wrap className={HERO_OVERLAP}>
            <div className="stagger grid grid-cols-1 gap-6 [--stagger-step:90ms] sm:grid-cols-2 lg:grid-cols-4">
              {plans.map((plan) => {
                const highlight = plan.plan_key === 'premium';
                const price = priceView(plan, interval);
                return (
                  <div
                    key={plan.plan_key}
                    className={`relative flex flex-col rounded-xl border bg-card p-6 ${
                      highlight ? 'border-primary shadow-card-hover ring-1 ring-primary' : 'shadow-card'
                    }`}
                  >
                    {highlight && (
                      <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                        <Badge className="whitespace-nowrap px-3">Most popular</Badge>
                      </div>
                    )}

                    <h2 className="text-lg font-semibold text-foreground">{plan.display_name}</h2>
                    <p className="mt-1 min-h-[2.5rem] text-sm leading-snug text-muted-foreground">{TAGLINES[plan.plan_key]}</p>

                    <div className="mb-6 mt-4">
                      <div className="flex items-baseline gap-1">
                        <span className="text-4xl font-bold tabular-nums text-foreground">{formatRupees(price.perMonth)}</span>
                        <span className="text-sm text-muted-foreground">/month</span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {yearly ? (
                          <>Billed <span className="tabular-nums">{formatRupees(price.billed)}</span> yearly {GST_NOTE}</>
                        ) : (
                          <>Billed monthly {GST_NOTE}</>
                        )}
                      </p>
                    </div>

                    <ul className="mb-8 flex-1 space-y-3">
                      {cardFeatures(plan).map((f) => (
                        <li key={f} className="flex items-start gap-2.5 text-sm">
                          <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                          <span className="text-muted-foreground">{f}</span>
                        </li>
                      ))}
                    </ul>

                    <Button asChild variant={highlight ? 'default' : 'outline'} className="h-11 w-full px-3">
                      <Link href={ctaHref(plan.plan_key)}>
                        {ctaLabel}
                        <ArrowRight className="ml-1.5 h-4 w-4" aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                );
              })}

              {/* Enterprise: sold by the team, not bought online */}
              <div className="relative flex flex-col rounded-xl border bg-card p-6 shadow-card">
                <h2 className="text-lg font-semibold text-foreground">Enterprise</h2>
                <p className="mt-1 min-h-[2.5rem] text-sm leading-snug text-muted-foreground">For large teams with their own needs.</p>
                <div className="mb-6 mt-4">
                  <span className="text-4xl font-bold text-foreground">Custom</span>
                  <p className="mt-1 text-xs text-muted-foreground">Priced for your organisation</p>
                </div>
                <ul className="mb-8 flex-1 space-y-3">
                  {ENTERPRISE_FEATURES.map((f) => (
                    <li key={f} className="flex items-start gap-2.5 text-sm">
                      <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                      <span className="text-muted-foreground">{f}</span>
                    </li>
                  ))}
                </ul>
                <Button asChild variant="outline" className="h-11 w-full px-3">
                  <Link href="/contact">
                    Contact sales
                    <ArrowRight className="ml-1.5 h-4 w-4" aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            </div>

            {/* Comparison table. Phones skip it: the cards above list the main facts. */}
            <Reveal className="mt-20 hidden md:block">
              <h2 className="mb-8 text-3xl font-bold text-foreground sm:text-4xl">Full plan comparison</h2>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[44rem] border-collapse text-sm">
                  <thead>
                    <tr className="border-b">
                      <th className="w-52 py-4 pr-4 text-left font-medium text-muted-foreground">Feature</th>
                      {plans.map((plan) => (
                        <th
                          key={plan.plan_key}
                          className={`px-4 py-4 text-center font-semibold ${
                            plan.plan_key === 'premium' ? 'rounded-t-lg bg-accent text-accent-foreground' : 'text-foreground'
                          }`}
                        >
                          {plan.display_name}
                        </th>
                      ))}
                      <th className="px-4 py-4 text-center font-semibold text-foreground">Enterprise</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    <tr>
                      <td className="py-4 pr-4 text-muted-foreground">{yearly ? 'Price per month, billed yearly' : 'Price per month'}</td>
                      {plans.map((plan) => {
                        const price = priceView(plan, interval);
                        const hl = plan.plan_key === 'premium';
                        return (
                          <td key={plan.plan_key} className={`px-4 py-4 text-center tabular-nums ${hl ? 'bg-accent font-semibold text-accent-foreground' : 'text-foreground'}`}>
                            {formatRupees(price.perMonth)}
                            <span className="block text-xs font-normal text-muted-foreground">
                              {yearly ? `${formatRupees(price.billed)}/year ${GST_NOTE}` : GST_NOTE}
                            </span>
                          </td>
                        );
                      })}
                      <td className="px-4 py-4 text-center text-foreground">Custom</td>
                    </tr>
                    {COMPARISON_ROWS.map((row) => (
                      <tr key={row.label}>
                        <td className="py-4 pr-4 text-muted-foreground">{row.label}</td>
                        {plans.map((plan) => {
                          const hl = plan.plan_key === 'premium';
                          return (
                            <td key={plan.plan_key} className={`px-4 py-4 text-center tabular-nums ${hl ? 'bg-accent font-semibold text-accent-foreground' : 'text-foreground'}`}>
                              {row.value(plan)}
                            </td>
                          );
                        })}
                        <td className="px-4 py-4 text-center text-foreground">Custom</td>
                      </tr>
                    ))}
                    <tr>
                      <td className="py-4 pr-4 text-muted-foreground">Free trial</td>
                      {plans.map((plan) => {
                        const hl = plan.plan_key === 'premium';
                        return (
                          <td key={plan.plan_key} className={`px-4 py-4 text-center ${hl ? 'bg-accent font-semibold text-accent-foreground' : 'text-foreground'}`}>
                            14 days
                          </td>
                        );
                      })}
                      <td className="px-4 py-4 text-center text-foreground">On request</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </Reveal>
          </Wrap>
        </section>

        {/* FAQ */}
        <section className="bg-muted py-20 sm:py-28">
          <Wrap>
            <Reveal className="grid gap-8 lg:grid-cols-12 lg:gap-16">
              <h2 className="text-3xl font-bold leading-tight text-foreground sm:text-4xl lg:col-span-4">Frequently asked questions</h2>
              <div className="space-y-3 lg:col-span-8">
                {faqs.map((faq, i) => (
                  <div key={i} className="overflow-hidden rounded-xl bg-card shadow-card">
                    <button
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-5 py-4 text-left focus-visible:outline-offset-[-2px]"
                      onClick={() => setOpenFaq(openFaq === i ? null : i)}
                      aria-expanded={openFaq === i}
                    >
                      <span className="font-semibold text-foreground">{faq.q}</span>
                      <ChevronDown
                        className={`h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-250 ease-out-soft ${openFaq === i ? 'rotate-180' : ''}`}
                        aria-hidden="true"
                      />
                    </button>
                    <Collapse open={openFaq === i}>
                      <p className="px-5 pb-5 leading-relaxed text-muted-foreground">{faq.a}</p>
                    </Collapse>
                  </div>
                ))}
              </div>
            </Reveal>
          </Wrap>
        </section>

        {/* CTA */}
        <div className="pt-20 sm:pt-28">
          <ClosingCta
            title="Try SocioVik free for 14 days"
            text="No credit card required. Choose a plan when your trial ends."
            actions={
              <>
                <Button asChild size="lg">
                  <Link href={user ? '/billing' : '/signup'}>{user ? 'Choose a plan' : TRIAL_CTA}</Link>
                </Button>
                <Button asChild size="lg" variant="outline">
                  <Link href="/contact">Contact sales</Link>
                </Button>
              </>
            }
          />
        </div>
      </main>

      <Footer />
    </div>
  );
}
