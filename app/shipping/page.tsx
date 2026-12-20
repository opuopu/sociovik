'use client';

import { LegalPage } from '@/components/legal/legal-page';

const intro = {
  title: 'SocioVik is a digital service',
  content: 'SocioVik is a software-as-a-service (SaaS) platform. All products, subscriptions, and features are delivered digitally — there is no physical shipping involved.',
};

const sections = [
  {
    title: 'Digital Delivery',
    content: 'Upon successful payment, your subscription or plan upgrade is activated immediately. Access to premium features, increased token limits, and other paid benefits are available instantly in your account dashboard. No waiting, no shipping fees.',
  },
  {
    title: 'Service Availability',
    content: 'SocioVik is available globally via web browser at sociovik.com. As a cloud-based platform, the Service is accessible 24/7 from any device with an internet connection.',
  },
  {
    title: 'Confirmation',
    content: 'After a successful purchase, you will receive a confirmation email at your registered email address. This email serves as your receipt and contains details of your subscription. If you do not receive this email within a few minutes, please check your spam folder or contact us at billing@sociovik.com.',
  },
];

export default function ShippingPage() {
  return <LegalPage title="Shipping Policy" updated="Last updated: June 1, 2026" intro={intro} sections={sections} />;
}
