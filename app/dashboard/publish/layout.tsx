'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard, Edit3, Calendar, FileText, AlignLeft,
  Clock, CheckCircle, XCircle, Image, FolderOpen, Layers, ChevronRight,
} from 'lucide-react';
import { SlidingIndicator } from '@/components/ux/sliding-indicator';

const TABS = [
  { href: '/dashboard/publish',              label: 'Planner',     icon: LayoutDashboard },
  { href: '/dashboard/publish/compose',      label: 'Compose',     icon: Edit3 },
  { href: '/dashboard/schedule',             label: 'Calendar',    icon: Calendar },
  { href: '/dashboard/drafts',               label: 'Drafts',      icon: FileText },
  { href: '/dashboard/publish/queue',        label: 'Queue',       icon: AlignLeft },
  { href: '/dashboard/publish/scheduled',    label: 'Scheduled',   icon: Clock },
  { href: '/dashboard/publish/published',    label: 'Published',   icon: CheckCircle },
  { href: '/dashboard/publish/failed',       label: 'Failed',      icon: XCircle },
  { href: '/dashboard/media',               label: 'Assets',      icon: Image },
  { href: '/dashboard/publish/collections', label: 'Collections', icon: FolderOpen },
  { href: '/dashboard/publish/templates',   label: 'Templates',   icon: Layers },
];

export default function PublishLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="flex flex-col h-full">
      <div className="sticky top-0 z-10 border-b border-border bg-background">
        <nav className="group/slide relative isolate flex gap-1 overflow-x-auto scrollbar-none px-2 sm:px-4" aria-label="Publish Hub sections">
          {TABS.map((tab) => {
            const active = pathname === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[48px] items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${
                  active
                    ? 'border-primary text-primary group-data-[slide=ready]/slide:border-transparent'
                    : 'border-transparent text-muted-foreground hover:border-border hover:text-foreground'
                }`}
              >
                <tab.icon className={`h-4 w-4 ${active ? 'text-primary' : 'text-muted-foreground'}`} aria-hidden="true" />
                {tab.label}
              </Link>
            );
          })}
          <SlidingIndicator className="pointer-events-none">
            <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-primary" />
          </SlidingIndicator>
        </nav>
      </div>
      <div className="flex-1 overflow-auto">
        {children}
      </div>
    </div>
  );
}
