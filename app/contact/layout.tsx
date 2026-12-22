import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/page-seo';

export const metadata: Metadata = pageMetadata({
  title: "Contact SocioVik | Get Help with Plans, Billing and Publishing",
  description:
    "Contact SocioVik for help choosing a plan, resolving a billing issue or fixing a failed post. Find the right email address for your question or send a message.",
  path: '/contact',
  keywords: [
    "Contact SocioVik",
    "technical support",
    "billing issue",
    "support and billing",
    "support hours",
    "privacy and data requests",
    "general enquiries",
    "legal questions and grievances",
    "Grievance Officer",
    "failed post",
    "order ID",
    "choosing a plan",
    "send a message",
    "company details",
    "which team can help",
  ],
});

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return children;
}
