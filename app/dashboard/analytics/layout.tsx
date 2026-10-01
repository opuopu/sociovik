'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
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
      <div className="border-b border-gray-100 bg-white px-6 lg:px-8 sticky top-0 z-10">
        <nav className="flex gap-1 overflow-x-auto scrollbar-none" aria-label="Analytics sections">
          {TABS.map((tab) => {
            const active = pathname === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={`flex items-center gap-2 px-4 py-3.5 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
                  active
                    ? 'border-blue-600 text-blue-700'
                    : 'border-transparent text-gray-500 hover:text-gray-900 hover:border-gray-200'
                }`}
              >
                <tab.icon className={`w-4 h-4 ${active ? 'text-blue-600' : 'text-gray-400'}`} />
                {tab.label}
              </Link>
            );
          })}
        </nav>
      </div>
      <div className="flex-1 overflow-auto">
        {children}
      </div>
    </div>
  );
}
