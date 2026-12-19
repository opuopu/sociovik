'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Inbox, MessageSquare, MessageCircle, AtSign, Star } from 'lucide-react';
import { SlidingIndicator } from '@/components/ux/sliding-indicator';

// The type is a value of inbox_conversations.message_type; the page filters by it.
const TABS = [
  { type: 'all',     href: '/dashboard/inbox',              label: 'All',      icon: Inbox },
  { type: 'message', href: '/dashboard/inbox?type=message', label: 'Messages', icon: MessageSquare },
  { type: 'comment', href: '/dashboard/inbox?type=comment', label: 'Comments', icon: MessageCircle },
  { type: 'mention', href: '/dashboard/inbox?type=mention', label: 'Mentions', icon: AtSign },
  { type: 'review',  href: '/dashboard/inbox?type=review',  label: 'Reviews',  icon: Star },
];

function InboxTabs() {
  const current = useSearchParams().get('type') ?? 'all';
  return (
    <nav aria-label="Inbox sections" className="group/slide relative isolate flex gap-1 overflow-x-auto px-2 scrollbar-none sm:px-4">
      {TABS.map((t) => {
        const active = current === t.type;
        return (
          <Link key={t.href} href={t.href} aria-current={active ? 'page' : undefined}
            className={`flex h-12 flex-shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
              active
                ? 'border-primary text-primary group-data-[slide=ready]/slide:border-transparent'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}>
            <t.icon className="hidden h-4 w-4 sm:block" aria-hidden="true" />{t.label}
          </Link>
        );
      })}
      <SlidingIndicator>
        <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-primary" />
      </SlidingIndicator>
    </nav>
  );
}

/** Fills the area below the top bar. The page scrolls inside its own columns. */
export default function InboxLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="h-[49px] flex-shrink-0 border-b border-border bg-background">
        <Suspense fallback={null}><InboxTabs /></Suspense>
      </div>
      <div className="min-h-0 flex-1">
        <Suspense fallback={null}>{children}</Suspense>
      </div>
    </div>
  );
}
