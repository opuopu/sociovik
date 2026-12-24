'use client';

import { LegalPage } from '@/components/legal/legal-page';
import { Button } from '@/components/ui/button';

const details = [
  { label: 'Service operator', value: 'Edworld Advertising Private Limited' },
  { label: 'Principal place of business', value: '1104, Tower 3J, Orris Aster Court, Narsinghpur, Sector 85, Gurugram, Haryana 122012, India' },
  { label: 'GSTIN', value: '06AAICE2238D1Z0' },
  { label: 'Legal contact', value: 'legal@sociovik.com' },
];

const sections = [
  {
    title: '1. Accepting these terms',
    content: 'By using SocioVik, you agree to these terms. If you do not agree, do not use the service. If you act for an organization, you must have authority to accept these terms on its behalf.\n\nSocioVik sets no platform-wide minimum age. You must have legal capacity to accept these terms or have a parent or legal guardian act for you where required. Connected networks set their own age requirements.',
  },
  {
    title: '2. The service',
    content: 'SocioVik provides tools for creating, reviewing, scheduling, publishing and analyzing social media content. Available features depend on your plan and the connected network. We may change, suspend or discontinue features.',
  },
  {
    title: '3. Account access',
    content: 'Keep your sign-in details private and tell us promptly if you suspect unauthorized use. Only connect accounts you have permission to manage. Review access when a teammate leaves or a client relationship ends.',
  },
  {
    title: '4. Acceptable use',
    content: 'You must not use SocioVik to create or distribute unlawful, harmful, defamatory or infringing content. Follow the rules of each connected network. Do not impersonate others, bypass access controls or use contact lists without the necessary permissions.\n\nWe may suspend or terminate accounts that violate these rules.',
  },
  {
    title: '5. Your content and AI output',
    content: 'You retain your rights in content you provide. As between you and SocioVik, you own the AI output generated for you to the extent permitted by law. You grant us a limited license to process your content solely to provide the service, including publishing it as directed.\n\nCheck facts, permissions and brand claims before publishing. AI output may contain errors or resemble material created for others.',
  },
  {
    title: '6. Our software and brand',
    content: 'SocioVik retains its rights in the service, code, branding and underlying systems. Your subscription gives you access under these terms. It does not transfer ownership of the software.',
  },
  {
    title: '7. Trials, fees and renewal',
    content: 'The free trial lasts 14 days and does not need a credit card. When it ends, publishing and AI features stop until you choose a paid plan; your data is kept.\n\nPlan prices include 18% GST, so you pay exactly the price shown. You pay in advance for one month or one year through Razorpay. Each payment covers that period only, and you renew from Billing if you want to continue. We give 30 days’ notice of price changes.',
  },
  {
    title: '8. Cancellation and refunds',
    content: 'To cancel, open Billing and submit a cancellation request. Cancellation takes effect at month-end. For questions about your next renewal or the last day of access, email support@sociovik.com.\n\nSubscription payments are non-refundable except where applicable law requires otherwise. If you spot a duplicate or incorrect charge, email support@sociovik.com with your account email and order ID. Never send your full card number.',
  },
  {
    title: '9. Connected services and privacy',
    content: 'Third-party networks may change their permissions, formats or availability. Check the publishing status of time-sensitive posts. Our Privacy Policy explains how we handle account information, AI prompts and social connections.',
  },
  {
    title: '10. Liability',
    content: 'To the extent permitted by law, SocioVik excludes liability for indirect, incidental, special or consequential losses arising from your use of the service, including lost revenue, lost data or interruptions. This exclusion does not apply where the law prohibits it.',
  },
  {
    title: '11. Governing law and disputes',
    content: 'Indian law governs these terms. Subject to mandatory rights under applicable law, the courts in Gurugram, Haryana, India have exclusive jurisdiction over disputes arising from these terms.',
  },
  {
    title: '12. Changes and notices',
    content: 'We may update these terms. We will notify you of significant changes by email or in the service. Where permitted by law, continued use after the changes take effect means you accept them.\n\nFor questions about these terms or to raise a grievance, contact DEEPAK SINGH RAWAT, Grievance Officer, at legal@sociovik.com.',
  },
];

export default function TermsPage() {
  return (
    <LegalPage title="SocioVik Terms of Use" details={details} sections={sections}>
      <div className="mt-12 border-t border-border pt-8">
        <Button size="lg" asChild>
          <a href="mailto:legal@sociovik.com">Contact the Legal Team</a>
        </Button>
      </div>
    </LegalPage>
  );
}
