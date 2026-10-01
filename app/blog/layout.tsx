import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Blog',
  description:
    'Insights, tips, and strategies on social media management, AI content creation, and digital marketing from the SocioVik team.',
  alternates: { canonical: '/blog' },
  openGraph: {
    title: 'SocioVik Blog — Social Media Insights & AI Content Tips',
    description: 'Strategies on social media management, AI content creation, and digital marketing.',
    url: 'https://www.sociovik.com/blog',
  },
};

export default function BlogLayout({ children }: { children: React.ReactNode }) {
  return children;
}
