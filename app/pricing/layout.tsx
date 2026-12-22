import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Pricing',
  description:
    'SocioVik plans for creators, teams and agencies: Essential, Professional, Agency and Enterprise. Monthly or yearly billing, 14-day free trial, no credit card required.',
  alternates: { canonical: '/pricing' },
  openGraph: {
    title: 'SocioVik Pricing — Plans for Every Team',
    description: 'Essential, Professional, Agency and Enterprise plans. Try any plan free for 14 days.',
    url: 'https://www.sociovik.com/pricing',
  },
};

export default function PricingLayout({ children }: { children: React.ReactNode }) {
  return children;
}
