import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'About Us',
  description:
    'SocioVik is an AI-powered social media management platform that helps creators and businesses create, schedule, and publish content.',
  alternates: { canonical: '/about' },
  openGraph: {
    title: 'About SocioVik — AI-Powered Social Media Management',
    description: 'Create, schedule, and publish social media content with AI.',
    url: 'https://www.sociovik.com/about',
  },
};

export default function AboutLayout({ children }: { children: React.ReactNode }) {
  return children;
}
