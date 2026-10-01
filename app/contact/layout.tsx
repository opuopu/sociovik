import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Contact Us',
  description: 'Get in touch with the SocioVik team. We are here to help with sales, support, and partnerships.',
  alternates: { canonical: '/contact' },
  openGraph: {
    title: 'Contact SocioVik — Support, Sales & Partnerships',
    description: 'Get in touch with the SocioVik team for sales, support, and partnerships.',
    url: 'https://www.sociovik.com/contact',
  },
};

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return children;
}
