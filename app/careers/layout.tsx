import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/page-seo';

export const metadata: Metadata = pageMetadata({
  title: "SocioVik Careers | Build Social Media Tools for Creative Teams",
  description:
    "Explore SocioVik Careers and see how we build social media tools. Learn what we look for in applicants, how to share your work and where to check open roles.",
  path: '/careers',
  keywords: [
    "SocioVik Careers",
    "open roles",
    "customer support",
    "social media tools",
    "product and design",
    "engineering",
    "marketing",
    "job title",
    "work arrangement",
    "client work",
    "where can I work from",
    "what we look for",
    "before you apply",
    "can I share client work",
    "how to share your work",
  ],
});

export default function CareersLayout({ children }: { children: React.ReactNode }) {
  return children;
}
