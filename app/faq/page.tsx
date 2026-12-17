'use client';

import { useState } from 'react';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ChevronDown, ChevronUp } from 'lucide-react';
import Link from 'next/link';

const faqs = [
  {
    category: 'Getting Started',
    questions: [
      {
        q: 'What is SocioVik?',
        a: 'SocioVik is an AI-powered social media management platform that helps creators, marketers, and businesses generate content, schedule posts, and track performance on their connected social accounts.',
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

export default function FAQPage() {
  const [open, setOpen] = useState<string | null>(null);

  const toggle = (key: string) => setOpen(open === key ? null : key);

  return (
    <div className="min-h-screen bg-white">
      <Navbar />

      <section className="pt-28 pb-16 px-4 sm:px-6 lg:px-8 text-center">
        <div className="max-w-2xl mx-auto">
          <Badge variant="secondary" className="mb-6 bg-blue-50 text-blue-700 border-blue-100">FAQ</Badge>
          <h1 className="text-5xl font-bold text-gray-900 mb-4">Frequently asked questions</h1>
          <p className="text-xl text-gray-500">Can&apos;t find what you&apos;re looking for? <Link href="/contact" className="text-blue-600 hover:underline">Contact us</Link>.</p>
        </div>
      </section>

      <section className="pb-24 px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl mx-auto space-y-10">
          {faqs.map((section) => (
            <div key={section.category}>
              <h2 className="text-lg font-bold text-gray-900 mb-4">{section.category}</h2>
              <div className="space-y-2">
                {section.questions.map((item) => {
                  const key = `${section.category}-${item.q}`;
                  const isOpen = open === key;
                  return (
                    <div key={item.q} className="border border-gray-100 rounded-xl overflow-hidden">
                      <button
                        className="w-full flex items-center justify-between px-5 py-4 text-left bg-white hover:bg-gray-50 transition-colors"
                        onClick={() => toggle(key)}
                      >
                        <span className="font-medium text-gray-900 text-sm">{item.q}</span>
                        {isOpen ? (
                          <ChevronUp className="w-4 h-4 text-gray-400 flex-shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-gray-400 flex-shrink-0" />
                        )}
                      </button>
                      {isOpen && (
                        <div className="px-5 pb-4 text-sm text-gray-500 leading-relaxed bg-white border-t border-gray-50">
                          {item.a}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="py-16 bg-blue-50 px-4 sm:px-6 lg:px-8 text-center">
        <div className="max-w-xl mx-auto">
          <h2 className="text-2xl font-bold text-gray-900 mb-3">Still have questions?</h2>
          <p className="text-gray-500 mb-6">Our support team is here to help you get the most out of SocioVik.</p>
          <Button className="bg-blue-600 hover:bg-blue-700 text-white" asChild>
            <Link href="/contact">Contact support</Link>
          </Button>
        </div>
      </section>

      <Footer />
    </div>
  );
}
