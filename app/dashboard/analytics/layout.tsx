'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { SlidingIndicator } from '@/components/ux/sliding-indicator';
import { BarChart3, FileText, Users, Swords, LayoutGrid } from 'lucide-react';

const TABS = [
  { href: '/dashboard/analytics',             label: 'Overview',    icon: BarChart3 },
  { href: '/dashboard/analytics/content',     label: 'Content',     icon: FileText },
  { href: '/dashboard/analytics/audience',    label: 'Audience',    icon: Users },
  { href: '/dashboard/analytics/competitors', label: 'Competitors', icon: Swords },
  { href: '/dashboard/analytics/custom',      label: 'Custom',      icon: LayoutGrid },
];

export default function AnalyticsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="flex flex-col h-full">
      {/* Sub-nav */}
      <div className="sticky top-0 z-10 border-b border-border bg-background px-4 sm:px-6 lg:px-8">
        <nav className="group/slide relative isolate mx-auto flex max-w-7xl gap-1 overflow-x-auto scrollbar-none" aria-label="Analytics sections">
          {TABS.map((tab) => {
            const active = pathname === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[48px] items-center gap-2 whitespace-nowrap border-b-2 px-4 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  active
                    ? 'border-primary text-primary group-data-[slide=ready]/slide:border-transparent'
                    : 'border-transparent text-muted-foreground hover:border-border hover:text-foreground'
                }`}
              >
                <tab.icon className={`h-4 w-4 ${active ? 'text-primary' : 'text-muted-foreground'}`} />
                {tab.label}
              </Link>
            );
          })}
          <SlidingIndicator className="rounded-none">
            <span className="absolute inset-x-0 bottom-0 h-0.5 bg-primary" />
          </SlidingIndicator>
        </nav>
      </div>
      <div className="flex-1 overflow-auto">
        {children}
      </div>
    </div>
  );
}
