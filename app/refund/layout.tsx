import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Refund Policy',
  description: 'Read SocioVik refund policy for subscriptions and token purchases.',
  alternates: { canonical: '/refund' },
};

export default function RefundLayout({ children }: { children: React.ReactNode }) {
  return children;
}
