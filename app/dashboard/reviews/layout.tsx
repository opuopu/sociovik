import { SectionTabs } from '@/components/shell/section-tabs';

const TABS = [
  { href: '/dashboard/reviews',           label: 'Overview' },
  { href: '/dashboard/reviews/customers', label: 'Customers' },
  { href: '/dashboard/reviews/campaigns', label: 'Campaigns' },
  { href: '/dashboard/reviews/templates', label: 'Templates' },
  { href: '/dashboard/reviews/analytics', label: 'Analytics' },
];

export default function ReviewsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SectionTabs label="Review Center sections" tabs={TABS} />
      {children}
    </>
  );
}
