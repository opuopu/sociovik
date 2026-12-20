'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CheckSquare, Link as LinkIcon } from 'lucide-react';
import { useWorkspace, type WorkspaceRole } from '@/lib/workspace-context';
import { segmentItem, segmentThumb, segmentTrack } from '@/components/ux/segmented';
import { SlidingIndicator } from '@/components/ux/sliding-indicator';
import { cn } from '@/lib/utils';

// Follows the menu in components/shell/nav.ts. Content creators open team approvals
// from their dashboard, where they submit drafts. This only hides links; it is not access control.
const TABS: { href: string; label: string; icon: typeof CheckSquare; roles: WorkspaceRole[] }[] = [
  { href: '/dashboard/approvals', label: 'Team approvals', icon: CheckSquare, roles: ['master_admin', 'admin', 'manager', 'content_creator', 'client'] },
  { href: '/dashboard/collaboration/approvals', label: 'Client review links', icon: LinkIcon, roles: ['master_admin', 'admin', 'manager', 'content_creator'] },
];

export function ApprovalsTabs() {
  const pathname = usePathname();
  const { role } = useWorkspace();
  const tabs = TABS.filter((t) => role !== null && t.roles.includes(role));
  if (tabs.length < 2) return null;

  return (
    <nav aria-label="Approvals" className={cn(segmentTrack, 'w-full sm:w-fit')}>
      {tabs.map((t) => {
        const active = pathname === t.href;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? 'page' : undefined}
            className={segmentItem(active, 'flex-1 gap-2 sm:flex-none')}
          >
            <t.icon className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden="true" />
            {t.label}
          </Link>
        );
      })}
      <SlidingIndicator className={segmentThumb} />
    </nav>
  );
}
