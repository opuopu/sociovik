import { SectionTabs } from '@/components/shell/section-tabs';

const TABS = [
  { href: '/dashboard/collaboration',           label: 'Activity' },
  { href: '/dashboard/collaboration/tasks',     label: 'Tasks' },
  { href: '/dashboard/collaboration/approvals', label: 'Client Review Links' },
  { href: '/dashboard/collaboration/activity',  label: 'Audit Log' },
];

export default function CollaborationLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SectionTabs label="Collaboration" tabs={TABS} />
      {children}
    </>
  );
}
