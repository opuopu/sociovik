import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'FAQ',
  description:
    'Answers to common questions about SocioVik — pricing, AI generation, social platform integrations, scheduling, and team management.',
  alternates: { canonical: '/faq' },
  openGraph: {
    title: 'SocioVik FAQ — Frequently Asked Questions',
    description: 'Answers about pricing, AI generation, integrations, scheduling, and team management.',
    url: 'https://www.sociovik.com/faq',
  },
};

export default function FaqLayout({ children }: { children: React.ReactNode }) {
  return children;
}
