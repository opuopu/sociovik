'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { PAGE_WIDTH } from '@/components/ux/page-container';
import { SlidingIndicator } from '@/components/ux/sliding-indicator';
import { cn } from '@/lib/utils';

interface SectionTabsProps {
  /** Read by screen readers as the name of the navigation. */
  label: string;
  tabs: { href: string; label: string }[];
  /** The href of the open tab. Without it, the tab of the current path is open. */
  activeHref?: string;
  /** For pages without side margins, such as the inbox. Lines up with a 16px panel padding. */
  fullBleed?: boolean;
}

/**
 * Tabs under the top bar. The first label starts on the content edge of PageContainer.
 * The bar sticks to the top of <main>, so it must not sit in a scrolling or clipped wrapper.
 */
export function SectionTabs({ label, tabs, activeHref, fullBleed }: SectionTabsProps) {
  const pathname = usePathname();
  const current = activeHref ?? pathname;
  const navRef = useRef<HTMLElement>(null);

  // Brings the open tab into view sideways only; the page itself must not move.
  useEffect(() => {
    const nav = navRef.current;
    const item = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !item) return;
    nav.scrollLeft = item.offsetLeft - (nav.clientWidth - item.offsetWidth) / 2;
  }, [current]);

  return (
    <div className="sticky top-0 z-20 flex-shrink-0 border-b border-border bg-background">
      <nav
        ref={navRef}
        aria-label={label}
        className={cn('overflow-x-auto scrollbar-none', fullBleed ? 'w-full' : PAGE_WIDTH, 'px-0 sm:px-0 lg:px-0')}
      >
        {/* The side padding is inside the scrolling area, so the last tab keeps its margin too. */}
        <div className={cn('group/slide relative isolate flex h-12 w-max gap-6 px-4', !fullBleed && 'sm:px-6 lg:px-8')}>
          {tabs.map((tab) => {
            const active = current === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative flex h-12 flex-shrink-0 items-center whitespace-nowrap text-sm font-semibold transition-colors focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:ring-offset-0',
                  active
                    ? 'text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-primary group-data-[slide=ready]/slide:after:hidden'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {tab.label}
              </Link>
            );
          })}
          <SlidingIndicator>
            <span className="absolute inset-x-0 bottom-0 h-0.5 bg-primary" />
          </SlidingIndicator>
        </div>
      </nav>
    </div>
  );
}
