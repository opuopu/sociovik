import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Integrations',
  description:
    'Connect SocioVik with Twitter, Instagram, LinkedIn, Facebook, YouTube, TikTok, and more. Manage all your social platforms from one dashboard.',
  alternates: { canonical: '/integrations' },
  openGraph: {
    title: 'SocioVik Integrations — Connect All Your Social Platforms',
    description: 'Manage Twitter, Instagram, LinkedIn, Facebook, YouTube, TikTok from one dashboard.',
    url: 'https://www.sociovik.com/integrations',
  },
};

export default function IntegrationsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
