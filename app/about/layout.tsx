import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'About Us',
  description:
    'SocioVik is an AI-powered social media management platform helping 50,000+ creators and businesses create, schedule, and publish content across all platforms.',
  alternates: { canonical: '/about' },
  openGraph: {
    title: 'About SocioVik — AI-Powered Social Media Management',
    description: 'Helping 50,000+ creators and businesses grow their social presence with AI.',
    url: 'https://www.sociovik.com/about',
  },
};

export default function AboutLayout({ children }: { children: React.ReactNode }) {
  return children;
}
