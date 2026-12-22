import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Connect an app',
  description: 'Allow an app to use your SocioVik account.',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function AuthorizeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
