import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/page-seo';

export const metadata: Metadata = pageMetadata({
  title: "SocioVik Terms of Use | Accounts, Subscriptions and Publishing",
  description:
    "Read the SocioVik Terms of Use for details on account access, content rights and automatic renewals. Review cancellation terms and our no-refund policy today.",
  path: '/terms',
  keywords: [
    "SocioVik Terms of Use",
    "automatic renewals",
    "account access",
    "content rights",
    "cancellation and refunds",
    "acceptable use",
    "AI output",
    "free trial",
    "paid subscriptions",
    "subscription payments",
    "legal capacity",
    "governing law and disputes",
    "third-party networks",
    "Grievance Officer",
    "changes and notices",
  ],
});

export default function TermsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
