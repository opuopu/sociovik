'use client';

import { LegalPage } from '@/components/legal/legal-page';
import { Button } from '@/components/ui/button';
import Link from 'next/link';

const sections = [
  {
    title: '1. Refund Eligibility',
    content: 'SocioVik offers refunds within 7 days of the initial purchase of any paid subscription plan. Refund requests submitted after 7 days of the billing date will not be eligible for a refund, except in cases of technical failure on our end.',
  },
  {
    title: '2. How to Request a Refund',
    content: 'To request a refund, contact us at support@sociovik.com with your registered email address, order ID, and reason for the refund request. Refund requests are typically processed within 5–7 business days.',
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
    content: 'For any refund-related questions, email support@sociovik.com or use our Contact page. We aim to resolve all refund queries within 3 business days.',
  },
];

export default function RefundPage() {
  return (
    <LegalPage title="Refund Policy" updated="Last updated: June 1, 2026" sections={sections}>
      <div className="mt-12 border-t border-border pt-8">
        <Button size="lg" asChild>
          <Link href="/contact">Contact billing support</Link>
        </Button>
      </div>
    </LegalPage>
  );
}
