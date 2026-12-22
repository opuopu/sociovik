import { RouteGuard } from '@/components/route-guard';
import { SectionTabs } from '@/components/shell/section-tabs';

const TABS = [
  { href: '/dashboard/analytics',             label: 'Overview' },
  { href: '/dashboard/analytics/content',     label: 'Content' },
  { href: '/dashboard/analytics/audience',    label: 'Audience' },
  { href: '/dashboard/analytics/competitors', label: 'Competitors' },
  { href: '/dashboard/analytics/custom',      label: 'Custom' },
  { href: '/dashboard/analytics/facebook',    label: 'Facebook' },
  { href: '/dashboard/analytics/instagram',   label: 'Instagram' },
  { href: '/dashboard/analytics/youtube',     label: 'YouTube' },
];

export default function AnalyticsLayout({ children }: { children: React.ReactNode }) {
  return (
    <RouteGuard require="view_analytics">
      <SectionTabs label="Analytics sections" tabs={TABS} />
      {children}
    </RouteGuard>
  );
}
