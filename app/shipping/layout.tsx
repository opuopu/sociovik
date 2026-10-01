import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Shipping Policy',
  description: 'Read SocioVik shipping and delivery policy for digital products and services.',
  alternates: { canonical: '/shipping' },
};

export default function ShippingLayout({ children }: { children: React.ReactNode }) {
  return children;
}
