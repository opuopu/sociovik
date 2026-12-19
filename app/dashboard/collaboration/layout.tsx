'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Activity, ListChecks, CheckSquare, MessageSquare } from 'lucide-react';

const TABS = [
  { href: '/dashboard/collaboration',            label: 'Activity',   icon: Activity },
  { href: '/dashboard/collaboration/tasks',      label: 'Tasks',      icon: ListChecks },
  { href: '/dashboard/collaboration/approvals',  label: 'Client Review Links', icon: CheckSquare },
  { href: '/dashboard/collaboration/activity',   label: 'Audit Log',  icon: MessageSquare },
];

export default function CollaborationLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="flex h-full flex-col">
      <div className="sticky top-0 z-10 border-b border-border bg-background">
        <nav aria-label="Collaboration" className="mx-auto flex w-full max-w-7xl gap-1 overflow-x-auto px-2 scrollbar-none sm:px-4 lg:px-6">
          {TABS.map((t) => {
            const active = pathname === t.href;
            return (
              <Link key={t.href} href={t.href} aria-current={active ? 'page' : undefined}
                className={`flex h-12 flex-shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm font-semibold transition-colors focus-visible:ring-inset focus-visible:ring-offset-0 ${active ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
                <t.icon className="h-4 w-4" aria-hidden="true" />{t.label}
              </Link>
            );
          })}
        </nav>
      </div>
      <div className="flex-1 overflow-auto">{children}</div>
    </div>
  );
}
