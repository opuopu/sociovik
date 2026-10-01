import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Create Your Free Account',
  description: 'Start your free SocioVik account today. 150 free AI tokens daily, no credit card required.',
  alternates: { canonical: '/signup' },
  robots: { index: false, follow: false },
};

export default function SignupLayout({ children }: { children: React.ReactNode }) {
  return children;
}
