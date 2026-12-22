import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/page-seo';

export const metadata: Metadata = pageMetadata({
  title: "SocioVik Privacy Policy | Personal Data, AI and Cookie Choices",
  description:
    "Read the SocioVik Privacy Policy to see how we handle personal data, AI prompts and connected accounts. Review your cookie choices and request your data today.",
  path: '/privacy',
  keywords: [
    "SocioVik Privacy Policy",
    "personal data",
    "AI prompts",
    "cookie choices",
    "workspace access",
    "account deletion",
    "social accounts",
    "authorization tokens",
    "analytics cookies",
    "privacy contact",
    "how long do we keep information",
    "what information do we collect",
    "who can see workspace content",
    "how can you exercise your rights",
    "where is information processed",
  ],
});

export default function PrivacyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
