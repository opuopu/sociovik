import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Request a Demo',
  description: 'Choose a day and a time for a 30-minute demo of SocioVik with our team.',
  alternates: { canonical: '/request-demo' },
  openGraph: {
    title: 'Request a demo of SocioVik',
    description: 'Choose a day and a time for a 30-minute demo with our team.',
    url: 'https://www.sociovik.com/request-demo',
  },
};

export default function RequestDemoLayout({ children }: { children: React.ReactNode }) {
  return children;
}
