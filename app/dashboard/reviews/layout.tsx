'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { SlidingIndicator } from '@/components/ux/sliding-indicator';
import { Star, Users, Megaphone, FileText, BarChart3, Settings } from 'lucide-react';

const TABS = [
  { href: '/dashboard/reviews',            label: 'Overview',   icon: Star },
  { href: '/dashboard/reviews/customers',  label: 'Customers',  icon: Users },
  { href: '/dashboard/reviews/campaigns',  label: 'Campaigns',  icon: Megaphone },
  { href: '/dashboard/reviews/templates',  label: 'Templates',  icon: FileText },
  { href: '/dashboard/reviews/analytics',  label: 'Analytics',  icon: BarChart3 },
];

export default function ReviewsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="flex flex-col h-full">
      <div className="border-b border-border bg-card sticky top-0 z-10">
        <nav aria-label="Review Center sections" className="group/slide relative isolate flex gap-1 overflow-x-auto scrollbar-none px-4 sm:px-6 lg:px-8">
          {TABS.map((t) => {
            const active = pathname === t.href;
            return (
              <Link key={t.href} href={t.href} aria-current={active ? 'page' : undefined}
                className={`flex min-h-[44px] items-center gap-2 px-3 py-3 text-sm font-medium border-b-2 whitespace-nowrap transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${active ? 'border-primary text-primary group-data-[slide=ready]/slide:border-transparent' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
                <t.icon aria-hidden="true" className={`w-4 h-4 ${active ? 'text-primary' : 'text-muted-foreground'}`} />{t.label}
              </Link>
            );
          })}
          <SlidingIndicator className="rounded-none">
            <span className="absolute inset-x-0 bottom-0 h-0.5 bg-primary" />
          </SlidingIndicator>
        </nav>
      </div>
      <div className="flex-1 overflow-auto">{children}</div>
    </div>
  );
}
