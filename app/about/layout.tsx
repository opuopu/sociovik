import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/page-seo';

export const metadata: Metadata = pageMetadata({
  title: "About SocioVik | Social Media Tools for Creators and Agencies",
  description:
    "Learn about SocioVik and how our social media tools help creators, founders and agencies take posts from a first draft to client approval. Start a free trial.",
  path: '/about',
  keywords: [
    "About SocioVik",
    "social media tools",
    "creators and agencies",
    "client approval",
    "publishing schedule",
    "Edworld Advertising Private Limited",
    "Gurugram, Haryana, India",
    "Edwin Philips",
    "founder and CEO",
    "review their campaign",
    "workspaces and roles",
    "social media tools for creators",
    "first draft",
    "why we built SocioVik",
    "who’s behind SocioVik",
  ],
});

export default function AboutLayout({ children }: { children: React.ReactNode }) {
  return children;
}
