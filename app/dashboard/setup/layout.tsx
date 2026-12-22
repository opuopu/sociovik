'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { RouteGuard } from '@/components/route-guard';
import { PAGE_WIDTH } from '@/components/ux/page-container';
import { cn } from '@/lib/utils';

const TABS = [
  { href: '/dashboard/setup/queue-templates', label: 'Queue templates' },
  { href: '/dashboard/setup/custom-fields',   label: 'Custom fields' },
  { href: '/dashboard/setup/mention-groups',  label: 'Mention groups' },
  { href: '/dashboard/setup/tags',            label: 'Post tags' },
  { href: '/dashboard/setup/url-shortening',  label: 'URL shortening' },
];

export default function SetupLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <RouteGuard require="create_content">
      {/* The tabs wrap onto a second line on narrow screens, so none of them is hidden. */}
      <div className="sticky top-0 z-20 flex-shrink-0 border-b border-border bg-background">
        <nav aria-label="Setup sections" className={cn(PAGE_WIDTH, 'flex flex-wrap gap-x-6 px-4 sm:px-6 lg:px-8')}>
          {TABS.map((tab) => {
            const active = pathname === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative flex h-11 items-center whitespace-nowrap text-sm font-semibold transition-colors focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  active
                    ? 'text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-primary'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>
      </div>
      {children}
    </RouteGuard>
  );
}
