import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Pricing',
  description:
    'Choose the SocioVik plan that fits your team. Free, Essential, Premium, and Ultimate plans with AI tokens, scheduling, analytics, and multi-platform publishing.',
  alternates: { canonical: '/pricing' },
  openGraph: {
    title: 'SocioVik Pricing — Plans for Every Team',
    description: 'Free, Essential, Premium, and Ultimate plans with AI tokens and multi-platform publishing.',
    url: 'https://www.sociovik.com/pricing',
  },
};

export default function PricingLayout({ children }: { children: React.ReactNode }) {
  return children;
}
