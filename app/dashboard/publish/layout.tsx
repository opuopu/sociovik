import { RouteGuard } from '@/components/route-guard';
import { SectionTabs } from '@/components/shell/section-tabs';

const TABS = [
  { href: '/dashboard/publish',             label: 'Planner' },
  { href: '/dashboard/publish/posts',       label: 'All posts' },
  { href: '/dashboard/publish/compose',     label: 'Compose' },
  { href: '/dashboard/publish/import',      label: 'Bulk import' },
  { href: '/dashboard/schedule',            label: 'Calendar' },
  { href: '/dashboard/drafts',              label: 'Drafts' },
  { href: '/dashboard/publish/queue',       label: 'Queue' },
  { href: '/dashboard/publish/scheduled',   label: 'Scheduled' },
  { href: '/dashboard/publish/published',   label: 'Published' },
  { href: '/dashboard/publish/failed',      label: 'Failed' },
  { href: '/dashboard/media',               label: 'Assets' },
  { href: '/dashboard/publish/collections', label: 'Collections' },
  { href: '/dashboard/publish/templates',   label: 'Templates' },
];

export default function PublishLayout({ children }: { children: React.ReactNode }) {
  return (
    <RouteGuard require="create_content">
      <SectionTabs label="Publish hub sections" tabs={TABS} />
      {children}
    </RouteGuard>
  );
}
