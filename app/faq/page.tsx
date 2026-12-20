'use client';

import { useState } from 'react';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Reveal } from '@/components/ux/reveal';
import { Button } from '@/components/ui/button';
import { Collapse } from '@/components/ux/collapse';
import { ClosingCta, PageHero, Wrap } from '@/components/marketing/sections';
import { ArrowDown, ChevronDown } from 'lucide-react';
import Link from 'next/link';

const faqs = [
  {
    category: 'Getting Started',
    questions: [
      {
        q: 'What is SocioVik?',
        a: 'SocioVik is a social media management platform with built-in AI that helps creators, marketers, and businesses generate content, schedule posts, and track performance on their connected social accounts.',
      },
      {
        q: 'Is there a free plan?',
        a: 'Yes! Our Free plan gives you 150 tokens daily to generate content. No credit card required to sign up.',
      },
      {
        q: 'Which social media platforms are supported?',
        a: 'You can connect Facebook, Instagram, YouTube and Telegram today. LinkedIn, X, Threads, Pinterest and TikTok are coming soon.',
      },
    ],
  },
  {
    category: 'AI & Content Generation',
    questions: [
      {
        q: 'How does AI generation work?',
        a: 'SocioVik uses AI models to write captions and post copy and to create images. The models are set up by SocioVik, so there is nothing for you to configure.',
      },
      {
        q: 'What is a token?',
        a: 'Tokens are the unit of AI usage in SocioVik. Each content generation consumes tokens. Free users get 150 daily tokens; paid plans get monthly token banks.',
      },
      {
        q: 'Can I generate images with AI?',
        a: 'Yes. SocioVik can generate images with AI. Each generation uses tokens from your balance.',
      },
    ],
  },
  {
    category: 'Billing & Plans',
    questions: [
      {
        q: 'What payment methods are accepted?',
        a: 'We accept all major credit/debit cards, UPI, net banking, and wallets through our secure Razorpay payment gateway.',
      },
      {
        q: 'Can I cancel my subscription at any time?',
        a: 'Yes, you can cancel your subscription at any time from the Billing page. Your access will continue until the end of the billing period.',
      },
      {
        q: 'Do unused tokens roll over?',
        a: 'Yes. On paid plans, unused tokens stay in your token balance when your plan renews. Daily tokens on the Free plan reset every 24 hours.',
      },
    ],
  },
  {
    category: 'Privacy & Security',
    questions: [
      {
        q: 'Is my content safe with SocioVik?',
        a: 'Your social account access tokens are stored encrypted, and your data is protected by access rules so it is visible only to you and the people you invite to your workspace.',
      },
      {
        q: 'Do you store my social media passwords?',
        a: 'No. SocioVik uses OAuth for social media connections. We never see or store your social media passwords — only secure access tokens that you can revoke at any time.',
      },
    ],
  },
];

const topicId = (category: string) => `faq-${category.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

export default function FAQPage() {
  const [open, setOpen] = useState<string | null>(null);

  const toggle = (key: string) => setOpen(open === key ? null : key);

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main id="main-content">
        <PageHero
          title="Frequently asked questions"
          lead={<>Can&apos;t find what you&apos;re looking for? <Link href="/contact" className="font-semibold text-white underline underline-offset-4 hover:no-underline">Contact us</Link>.</>}
          aside={
            <nav aria-label="FAQ topics">
              <ul className="divide-y divide-sidebar-border border-y border-sidebar-border">
                {faqs.map((section) => (
                  <li key={section.category}>
                    <a href={`#${topicId(section.category)}`} className="group flex min-h-[3.25rem] items-center justify-between gap-4 rounded-lg py-2 text-lg font-semibold">
                      {section.category}
                      <ArrowDown className="h-5 w-5 text-sidebar-foreground transition-transform duration-200 ease-out-soft group-hover:translate-y-1" aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          }
        />

        <Wrap className="space-y-16 py-16 sm:space-y-20 sm:py-24">
          {faqs.map((section) => (
            <section key={section.category} id={topicId(section.category)} className="scroll-mt-24">
              <Reveal className="grid gap-4 lg:grid-cols-12 lg:gap-16">
                <h2 className="text-2xl font-bold leading-tight text-foreground lg:col-span-4 lg:pt-3">{section.category}</h2>
                <div className="divide-y divide-border border-y border-border lg:col-span-8">
                  {section.questions.map((item) => {
                    const key = `${section.category}-${item.q}`;
                    const isOpen = open === key;
                    const panelId = `faq-panel-${key.replace(/[^a-zA-Z0-9]+/g, '-')}`;
                    return (
                      <div key={item.q}>
                        <h3>
                          <button
                            type="button"
                            className="flex min-h-[3rem] w-full items-center justify-between gap-4 rounded-lg px-1 py-4 text-left transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() => toggle(key)}
                            aria-expanded={isOpen}
                            aria-controls={panelId}
                          >
                            <span className="text-base font-semibold sm:text-lg">{item.q}</span>
                            <ChevronDown
                              className={`h-5 w-5 flex-shrink-0 transition-transform duration-250 ease-out-soft ${isOpen ? 'rotate-180 text-primary' : 'text-muted-foreground'}`}
                              aria-hidden="true"
                            />
                          </button>
                        </h3>
                        <Collapse open={isOpen} id={panelId} role="region">
                          <p className="max-w-2xl px-1 pb-6 text-base leading-7 text-muted-foreground">{item.a}</p>
                        </Collapse>
                      </div>
                    );
                  })}
                </div>
              </Reveal>
            </section>
          ))}
        </Wrap>

        <ClosingCta
          title="Still have questions?"
          text="Our support team is here to help you get the most out of SocioVik."
          actions={
            <Button size="lg" asChild>
              <Link href="/contact">Contact support</Link>
            </Button>
          }
        />
      </main>

      <Footer />
    </div>
  );
}
