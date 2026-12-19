'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CheckSquare, Link as LinkIcon } from 'lucide-react';
import { useWorkspace, type WorkspaceRole } from '@/lib/workspace-context';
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
    <nav aria-label="Approvals" className="group/slide relative isolate flex w-full gap-1 rounded-xl bg-border/50 p-1 sm:inline-flex sm:w-auto">
      {tabs.map((t) => {
        const active = pathname === t.href;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-center text-sm font-semibold transition-colors sm:flex-none sm:px-4',
              active ? 'bg-card text-foreground shadow-card group-data-[slide=ready]/slide:bg-transparent group-data-[slide=ready]/slide:shadow-none' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <t.icon className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden="true" />
            {t.label}
          </Link>
        );
      })}
      <SlidingIndicator className="rounded-lg bg-card shadow-card" />
    </nav>
  );
}
