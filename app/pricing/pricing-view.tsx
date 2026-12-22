'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Reveal } from '@/components/ux/reveal';
import { Collapse } from '@/components/ux/collapse';
import { ClosingCta, HERO_OVERLAP, PageHero, Wrap } from '@/components/marketing/sections';
import type { CmsContent } from '@/lib/cms-server';
import { useAuth } from '@/lib/auth-context';
import { GST_NOTE } from '@/lib/gst';
import { CheckCircle, Zap, ArrowRight, ChevronDown } from 'lucide-react';

const plans = [
  {
    id: 'free',
    name: 'Free',
    priceINR: 0,
    period: 'forever',
    tokenType: 'Fast Tokens: 150/day',
    tokenBank: '150',
    badge: null,
    features: [
      '150 Fast Tokens per day',
      'Token Bank: 150',
      'Public creations',
      'Presets enabled',
      'Basic quality output',
      '1 personal collection',
    ],
    cta: 'Get started free',
    ctaHref: '/signup',
    highlight: false,
  },
  {
    id: 'essential',
    name: 'Essential',
    priceINR: 999,
    period: '/month',
    tokenType: 'Fast Tokens: 8,500/month',
    tokenBank: '25,500',
    badge: null,
    features: [
      '8,500 Fast Tokens/month',
      'Token Bank: 25,500',
      'Private creations',
      'Enhanced quality',
      'Unlimited collections',
    ],
    cta: 'Get Essential',
    ctaHref: '/signup',
    highlight: false,
  },
  {
    id: 'premium',
    name: 'Premium',
    priceINR: 2499,
    period: '/month',
    tokenType: 'Fast Tokens: 25,000/month',
    tokenBank: '75,000',
    badge: 'Most Popular',
    features: [
      '25,000 Fast Tokens/month',
      'Token Bank: 75,000',
      'Private creations',
      'Enhanced quality',
      'Unlimited collections',
    ],
    cta: 'Get Premium',
    ctaHref: '/signup',
    highlight: true,
  },
  {
    id: 'ultimate',
    name: 'Ultimate',
    priceINR: 4999,
    period: '/month',
    tokenType: 'Fast Tokens: 60,000/month',
    tokenBank: '180,000',
    badge: 'Best Value',
    features: [
      '60,000 Fast Tokens/month',
      'Token Bank: 180,000',
      'Private creations',
      'Enhanced quality',
      'Unlimited collections',
    ],
    cta: 'Get Ultimate',
    ctaHref: '/signup',
    highlight: false,
  },
];

const faqs = [
  {
    q: 'What are Fast Tokens?',
    a: 'Fast Tokens are used for priority AI generations — every content generation costs 50 tokens. Free plan gets 150 tokens/day (3 generations/day). Paid plans get a monthly token bank that renews on your billing date.',
  },
  {
    q: 'What is the Token Bank?',
    a: 'The Token Bank is your total token balance. For paid plans, unused tokens accumulate up to the bank limit. For example, Essential has an 8,500/month allocation and a 25,500 bank cap — so you can save up to 3 months of tokens.',
  },
  {
    q: 'Can I upgrade or downgrade my plan?',
    a: 'Yes, you can upgrade at any time and the new plan takes effect immediately. Moving to a lower paid plan is not available online yet. Please contact us.',
  },
  {
    q: 'Do prices include GST?',
    a: 'Yes. All prices include 18% GST. Nothing is added at checkout, so you pay exactly the price shown.',
  },
  {
    q: 'What payment methods are accepted?',
    a: 'We accept all major credit/debit cards, UPI, net banking, and digital wallets via Razorpay.',
  },
  {
    q: 'Do tokens roll over?',
    a: 'Yes! For paid plans, unused tokens roll over up to your Token Bank cap. For the Free plan, tokens reset daily at midnight.',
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

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main id="main-content">
        <PageHero
          title={heading ?? 'Pricing'}
          lead={subheading ?? 'Every plan includes AI content generation.'}
          overlap
          aside={
            <div className="flex gap-4 border-l-2 border-sidebar-border pl-6">
              <Zap className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
              <div>
                <p className="mb-1 text-lg font-semibold">How tokens work</p>
                <p className="leading-relaxed text-sidebar-foreground">
                  Every AI generation costs <span className="font-semibold text-white">50 tokens</span>. Free users get 150 tokens/day (3 generations). Paid plans get a monthly allocation with a rollover Token Bank.{' '}
                  <span className="font-semibold text-white">Unused tokens carry over up to your bank cap.</span>
                </p>
              </div>
            </div>
          }
        />

        {/* Pricing cards */}
        <section className="pb-20 sm:pb-28">
          <Wrap className={HERO_OVERLAP}>
            <div className="stagger grid grid-cols-1 gap-6 [--stagger-step:90ms] sm:grid-cols-2 lg:grid-cols-4">
              {plans.map((plan) => (
                <div
                  key={plan.id}
                  className={`relative flex flex-col rounded-xl border bg-card p-6 ${
                    plan.highlight
                      ? 'border-primary shadow-card-hover ring-1 ring-primary'
                      : 'shadow-card'
                  }`}
                >
                  {plan.badge && (
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                      <Badge
                        className={`whitespace-nowrap px-3 ${plan.highlight ? '' : 'bg-accent-foreground text-white hover:bg-accent-foreground'}`}
                      >
                        {plan.badge}
                      </Badge>
                    </div>
                  )}

                  <h2 className="mb-2 text-lg font-semibold text-foreground">{plan.name}</h2>

                  <div className="mb-6">
                    <div className="flex items-baseline gap-1">
                      <span className="text-4xl font-bold tabular-nums text-foreground">
                        {`₹${plan.priceINR.toLocaleString('en-IN')}`}
                      </span>
                      <span className="text-sm text-muted-foreground">{plan.period}</span>
                    </div>
                    {plan.priceINR > 0 && <p className="mt-1 text-xs text-muted-foreground">{GST_NOTE}</p>}
                    <p className="mt-3 text-sm text-muted-foreground">{plan.tokenType}</p>
                    <p className="mt-0.5 text-sm font-semibold text-accent-foreground">Token Bank: {plan.tokenBank}</p>
                  </div>

                  <ul className="mb-8 flex-1 space-y-3">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-start gap-2.5 text-sm">
                        <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                        <span className="text-muted-foreground">{f}</span>
                      </li>
                    ))}
                  </ul>

                  <Button asChild variant={plan.highlight ? 'default' : 'outline'} className="h-11 w-full px-3">
                    <Link href={plan.id !== 'free' && user ? '/billing' : plan.ctaHref}>
                      {plan.cta}
                      <ArrowRight className="ml-1.5 h-4 w-4" aria-hidden="true" />
                    </Link>
                  </Button>
                </div>
              ))}
            </div>

            {/* Comparison table. Phones skip it: the cards above list the same facts. */}
            <Reveal className="mt-20 hidden md:block">
              <h2 className="mb-8 text-3xl font-bold text-foreground sm:text-4xl">Full plan comparison</h2>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[40rem] border-collapse text-sm">
                  <thead>
                    <tr className="border-b">
                      <th className="w-40 py-4 pr-4 text-left font-medium text-muted-foreground">Feature</th>
                      <th className="px-4 py-4 text-center font-semibold text-foreground">Free</th>
                      <th className="px-4 py-4 text-center font-semibold text-foreground">Essential</th>
                      <th className="rounded-t-lg bg-accent px-4 py-4 text-center font-semibold text-accent-foreground">Premium</th>
                      <th className="px-4 py-4 text-center font-semibold text-foreground">Ultimate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {[
                      ['Price', '₹0', '₹999/mo', '₹2,499/mo', '₹4,999/mo'],
                      ['Fast Tokens', '150/day', '8,500/mo', '25,000/mo', '60,000/mo'],
                      ['Token Bank', '150', '25,500', '75,000', '180,000'],
                      ['Private creations', '✗', '✓', '✓', '✓'],
                      ['Enhanced quality', '✗', '✓', '✓', '✓'],
                      ['Collections', '1', 'Unlimited', 'Unlimited', 'Unlimited'],
                    ].map(([feature, ...values]) => (
                      <tr key={feature}>
                        <td className="py-4 pr-4 text-muted-foreground">{feature}</td>
                        {values.map((v, i) => (
                          <td
                            key={i}
                            className={`px-4 py-4 text-center ${i === 2 ? 'bg-accent' : ''} ${
                              v === '✓' ? 'font-semibold text-success' :
                              v === '✗' ? 'text-muted-foreground' :
                              i === 2 ? 'font-semibold text-accent-foreground' : 'text-foreground'
                            }`}
                          >
                            {v}
                            {feature === 'Price' && i > 0 && (
                              <span className="block text-xs font-normal text-muted-foreground">{GST_NOTE}</span>
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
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
            title="Start on the free plan"
            text="Create an account and upgrade when you need more tokens."
            actions={
              <>
                <Button asChild size="lg">
                  <Link href="/signup">Start for free</Link>
                </Button>
                <Button asChild size="lg" variant="outline">
                  <Link href="/dashboard">View dashboard</Link>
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
