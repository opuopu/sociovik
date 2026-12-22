import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/page-seo';

export const metadata: Metadata = pageMetadata({
  title: "SocioVik Help Center | Account Setup, Scheduling and Billing",
  description:
    "Visit the SocioVik Help Center to connect your accounts, schedule social media posts and fix publishing errors. Find step-by-step answers or contact support.",
  path: '/help',
  keywords: [
    "SocioVik Help Center",
    "scheduling and publishing",
    "teams and approvals",
    "plans and billing",
    "AI content",
    "connect Instagram",
    "cancel subscription",
    "billing issues",
    "connect a social account",
    "schedule social media posts",
    "why didn’t my scheduled post publish",
    "how do I disconnect an account",
    "when does cancellation take effect",
    "are subscription payments refundable",
    "how do I get a client’s approval",
  ],
});

export default function HelpLayout({ children }: { children: React.ReactNode }) {
  return children;
}
