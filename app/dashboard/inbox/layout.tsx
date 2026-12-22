'use client';

import { Suspense } from 'react';
import { RouteGuard } from '@/components/route-guard';

/** Fills the area below the top bar. The page scrolls inside its own columns. The type filter is in the page itself. */
export default function InboxLayout({ children }: { children: React.ReactNode }) {
  return (
    <RouteGuard require="view_inbox">
    <div data-full-bleed className="flex h-full flex-col overflow-hidden">
      <div className="min-h-0 flex-1">
        <Suspense fallback={null}>{children}</Suspense>
      </div>
    </div>
    </RouteGuard>
  );
}
