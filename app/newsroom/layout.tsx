import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/page-seo';

export const metadata: Metadata = pageMetadata({
  title: "SocioVik Newsroom | Social Media Blog, Guides & Product Updates",
  description:
    "Visit the SocioVik Newsroom for social media tips, product updates and practical guides to planning content and managing client approvals. Browse our guides.",
  path: '/newsroom',
  keywords: [
    "SocioVik Newsroom",
    "social media blog",
    "product updates",
    "social media tips",
    "planning content",
    "managing client approvals",
    "company news",
    "media enquiries",
    "release notes",
    "product announcements",
    "weekly report",
    "campaign goal",
    "one shoot, three stories",
    "what to send a client",
    "practical guides",
  ],
});

export default function NewsroomLayout({ children }: { children: React.ReactNode }) {
  return children;
}
