'use client';

import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import Link from 'next/link';

const sections = [
  {
    title: '1. Refund Eligibility',
    content: 'SocioVik offers refunds within 7 days of the initial purchase of any paid subscription plan. Refund requests submitted after 7 days of the billing date will not be eligible for a refund, except in cases of technical failure on our end.',
  },
  {
    title: '2. How to Request a Refund',
    content: 'To request a refund, contact us at billing@sociovik.com with your registered email address, order ID, and reason for the refund request. Refund requests are typically processed within 5–7 business days.',
  },
  {
    title: '3. Conditions for Refund',
    content: 'Refunds may be granted if: (a) you have not used more than 10% of your monthly token allowance, (b) the Service experienced significant downtime due to our fault, or (c) you were charged incorrectly. Refunds will not be issued for simply changing your mind after more than 7 days.',
  },
  {
    title: '4. Subscription Cancellations',
    content: 'You can cancel your subscription at any time from the Billing page. Cancellation stops future charges but does not automatically trigger a refund for the current billing period. You will retain access to paid features until the end of the current billing cycle.',
  },
  {
    title: '5. Non-Refundable Items',
    content: 'One-time token top-ups and add-ons are non-refundable once consumed. Annual plan upgrades are partially refundable on a pro-rata basis within the first 30 days.',
  },
  {
    title: '6. Refund Processing',
    content: 'Approved refunds are processed through the original payment method via Razorpay. Bank transfers may take 5–10 business days to appear in your account depending on your bank.',
  },
  {
    title: '7. Contact for Refund Queries',
    content: 'For any refund-related questions, email billing@sociovik.com or use our Contact page. We aim to resolve all refund queries within 3 business days.',
  },
];

export default function RefundPage() {
  return (
    <div className="min-h-screen bg-white">
      <Navbar />

      <section className="pt-28 pb-12 px-4 sm:px-6 lg:px-8 text-center">
        <div className="max-w-2xl mx-auto">
          <Badge variant="secondary" className="mb-6 bg-blue-50 text-blue-700 border-blue-100">Legal</Badge>
          <h1 className="text-5xl font-bold text-gray-900 mb-4">Refund Policy</h1>
          <p className="text-gray-400 text-sm">Last updated: June 1, 2026</p>
        </div>
      </section>

      <section className="pb-24 px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl mx-auto space-y-8">
          {sections.map((section) => (
            <div key={section.title}>
              <h2 className="text-lg font-semibold text-gray-900 mb-3">{section.title}</h2>
              <p className="text-gray-500 text-sm leading-relaxed">{section.content}</p>
            </div>
          ))}
          <div className="pt-4 border-t border-gray-100">
            <Button className="bg-blue-600 hover:bg-blue-700 text-white" asChild>
              <Link href="/contact">Contact billing support</Link>
            </Button>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}
