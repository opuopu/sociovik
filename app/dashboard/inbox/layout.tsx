'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { RouteGuard } from '@/components/route-guard';
import { SectionTabs } from '@/components/shell/section-tabs';

// The type is a value of inbox_conversations.message_type; the page filters by it.
const TABS = [
  { type: 'all',     href: '/dashboard/inbox',              label: 'All' },
  { type: 'message', href: '/dashboard/inbox?type=message', label: 'Messages' },
  { type: 'comment', href: '/dashboard/inbox?type=comment', label: 'Comments' },
  { type: 'mention', href: '/dashboard/inbox?type=mention', label: 'Mentions' },
  { type: 'review',  href: '/dashboard/inbox?type=review',  label: 'Reviews' },
];

function InboxTabs() {
  const current = useSearchParams().get('type') ?? 'all';
  return (
    <SectionTabs
      label="Inbox sections"
      tabs={TABS}
      activeHref={TABS.find((t) => t.type === current)?.href ?? ''}
      fullBleed
    />
  );
}

/** Fills the area below the top bar. The page scrolls inside its own columns. */
export default function InboxLayout({ children }: { children: React.ReactNode }) {
  return (
    <RouteGuard require="view_inbox">
    <div data-full-bleed className="flex h-full flex-col overflow-hidden">
      {/* Keeps the height of the tabs while they load */}
      <div className="h-[49px] flex-shrink-0 bg-background">
        <Suspense fallback={null}><InboxTabs /></Suspense>
      </div>
      <div className="min-h-0 flex-1">
        <Suspense fallback={null}>{children}</Suspense>
      </div>
    </div>
    </RouteGuard>
  );
}
