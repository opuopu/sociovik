'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { CheckCircle, Zap, ArrowRight, HelpCircle } from 'lucide-react';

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
    q: 'What payment methods are accepted?',
    a: 'We accept all major credit/debit cards, UPI, net banking, and digital wallets via Razorpay.',
  },
  {
    q: 'Do tokens roll over?',
    a: 'Yes! For paid plans, unused tokens roll over up to your Token Bank cap. For the Free plan, tokens reset daily at midnight.',
  },
];

function useCms(slug: string): Record<string, unknown> {
  const [content, setContent] = useState<Record<string, unknown>>({});
  useEffect(() => {
    let alive = true;
    supabase
      .from('cms_pages')
      .select('content')
      .eq('slug', slug)
      .eq('is_published', true)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive || error || !data) return;
        const c = data.content;
        if (c && typeof c === 'object' && !Array.isArray(c)) setContent(c as Record<string, unknown>);
      });
    return () => { alive = false; };
  }, [slug]);
  return content;
}

// Plain text only: non-strings are ignored and the value is rendered as a text node.
function cmsText(v: unknown, max = 300): string | null {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
}

export default function PricingPage() {
  const { user } = useAuth();
  const cms = useCms('pricing');
  const heading = cmsText(cms.heading, 120);
  const subheading = cmsText(cms.subheading, 300);
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  return (
    <div className="min-h-screen bg-white">
      <Navbar />

      {/* Hero */}
      <section className="pt-24 pb-12 px-4 text-center">
        <div className="max-w-3xl mx-auto">
          <Badge className="mb-4 bg-blue-50 text-blue-700 border-blue-100 text-xs px-3 py-1">Pricing</Badge>
          <h1 className="text-4xl sm:text-5xl font-bold text-gray-900 mb-4 leading-tight">
            {heading ?? 'Pricing'}
          </h1>
          <p className="text-lg text-gray-500 max-w-xl mx-auto">
            {subheading ?? 'Every plan includes AI content generation.'}
          </p>
        </div>
      </section>

      {/* Token explainer */}
      <section className="pb-8 px-4">
        <div className="max-w-4xl mx-auto">
          <div className="bg-blue-50 border border-blue-100 rounded-2xl p-5 flex flex-col sm:flex-row items-start sm:items-center gap-4">
            <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center flex-shrink-0">
              <Zap className="w-5 h-5 text-white" />
            </div>
            <div>
              <p className="font-semibold text-gray-900 mb-1">How tokens work</p>
              <p className="text-sm text-gray-600">
                Every AI generation costs <span className="font-semibold text-blue-700">50 tokens</span>. Free users get 150 tokens/day (3 generations). Paid plans get a monthly allocation with a rollover Token Bank.{' '}
                <span className="text-blue-600 font-medium">Unused tokens carry over up to your bank cap.</span>
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Pricing cards */}
      <section className="pb-20 px-4">
        <div className="max-w-6xl mx-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {plans.map((plan) => (
              <div
                key={plan.id}
                className={`relative rounded-2xl border bg-white p-6 flex flex-col transition-all ${
                  plan.highlight
                    ? 'border-blue-500 ring-2 ring-blue-500 shadow-lg shadow-blue-100'
                    : 'border-gray-100 hover:border-gray-200 hover:shadow-md'
                }`}
              >
                {plan.badge && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                    <span className={`text-xs font-semibold px-3 py-1 rounded-full ${plan.highlight ? 'bg-blue-600 text-white' : 'bg-gray-900 text-white'}`}>
                      {plan.badge}
                    </span>
                  </div>
                )}

                <h3 className="text-sm font-semibold text-gray-500 mb-1">{plan.name}</h3>

                <div className="mb-4">
                  <div className="flex items-end gap-1">
                    <span className="text-3xl font-bold text-gray-900">
                      {`₹${plan.priceINR.toLocaleString('en-IN')}`}
                    </span>
                    <span className="text-sm text-gray-400 pb-1">{plan.period}</span>
                  </div>
                  <p className="text-xs text-gray-500 mt-1">{plan.tokenType}</p>
                  <p className="text-xs text-blue-600 font-medium">Token Bank: {plan.tokenBank}</p>
                </div>

                <ul className="space-y-2.5 flex-1 mb-6">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-sm">
                      <CheckCircle className="w-4 h-4 text-green-500 flex-shrink-0 mt-0.5" />
                      <span className="text-gray-600">{f}</span>
                    </li>
                  ))}
                </ul>

                <Link href={plan.id !== 'free' && user ? '/billing' : plan.ctaHref}>
                  <Button
                    className={`w-full h-10 font-medium ${
                      plan.highlight
                        ? 'bg-blue-600 hover:bg-blue-700 text-white'
                        : plan.id === 'free'
                        ? 'bg-gray-100 hover:bg-gray-200 text-gray-900'
                        : 'bg-gray-900 hover:bg-gray-800 text-white'
                    }`}
                  >
                    {plan.cta}
                    <ArrowRight className="w-4 h-4 ml-1.5" />
                  </Button>
                </Link>
              </div>
            ))}
          </div>

          {/* Comparison table */}
          <div className="mt-14 overflow-x-auto">
            <h2 className="text-xl font-bold text-gray-900 mb-6 text-center">Full plan comparison</h2>
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className="text-left py-3 pr-4 text-gray-500 font-medium w-40">Feature</th>
                  <th className="text-center py-3 px-4 text-gray-700 font-semibold">Free</th>
                  <th className="text-center py-3 px-4 text-gray-700 font-semibold">Essential</th>
                  <th className="text-center py-3 px-4 text-blue-600 font-semibold">Premium</th>
                  <th className="text-center py-3 px-4 text-gray-700 font-semibold">Ultimate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {[
                  ['Price', '₹0', '₹999/mo', '₹2,499/mo', '₹4,999/mo'],
                  ['Fast Tokens', '150/day', '8,500/mo', '25,000/mo', '60,000/mo'],
                  ['Token Bank', '150', '25,500', '75,000', '180,000'],
                  ['Private creations', '✗', '✓', '✓', '✓'],
                  ['Enhanced quality', '✗', '✓', '✓', '✓'],
                  ['Collections', '1', 'Unlimited', 'Unlimited', 'Unlimited'],
                ].map(([feature, ...values]) => (
                  <tr key={feature}>
                    <td className="py-3 pr-4 text-gray-600">{feature}</td>
                    {values.map((v, i) => (
                      <td
                        key={i}
                        className={`text-center py-3 px-4 ${
                          v === '✓' ? 'text-green-600 font-medium' :
                          v === '✗' ? 'text-gray-300' :
                          i === 2 ? 'text-blue-700 font-semibold' : 'text-gray-700'
                        }`}
                      >
                        {v}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="py-20 px-4 bg-gray-50">
        <div className="max-w-2xl mx-auto">
          <h2 className="text-2xl font-bold text-gray-900 text-center mb-10">Frequently asked questions</h2>
          <div className="space-y-3">
            {faqs.map((faq, i) => (
              <div key={i} className="bg-white rounded-xl border border-gray-100 overflow-hidden">
                <button
                  className="w-full flex items-center justify-between px-5 py-4 text-left gap-3"
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                >
                  <span className="font-medium text-gray-900 text-sm">{faq.q}</span>
                  <HelpCircle className={`w-4 h-4 flex-shrink-0 transition-colors ${openFaq === i ? 'text-blue-600' : 'text-gray-400'}`} />
                </button>
                {openFaq === i && (
                  <div className="px-5 pb-4 text-sm text-gray-600 leading-relaxed border-t border-gray-50">
                    <p className="pt-3">{faq.a}</p>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-20 px-4 text-center">
        <div className="max-w-xl mx-auto">
          <h2 className="text-3xl font-bold text-gray-900 mb-4">Ready to grow your social presence?</h2>
          <p className="text-gray-500 mb-8">Create an account and try SocioVik on the free plan.</p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link href="/signup">
              <Button className="h-11 px-8 bg-blue-600 hover:bg-blue-700 text-white font-medium">
                Start for free
              </Button>
            </Link>
            <Link href="/dashboard">
              <Button variant="outline" className="h-11 px-8">
                View dashboard
              </Button>
            </Link>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}
