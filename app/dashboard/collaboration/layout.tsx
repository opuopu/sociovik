import { SectionTabs } from '@/components/shell/section-tabs';

const TABS = [
  { href: '/dashboard/collaboration',           label: 'Activity' },
  { href: '/dashboard/collaboration/tasks',     label: 'Tasks' },
  { href: '/dashboard/collaboration/approvals', label: 'Client review links' },
  { href: '/dashboard/collaboration/activity',  label: 'Audit log' },
];

export default function CollaborationLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SectionTabs label="Collaboration" tabs={TABS} />
      {children}
    </>
  );
}
