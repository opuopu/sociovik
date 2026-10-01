'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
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
      <div className="border-b border-gray-100 bg-white sticky top-0 z-10">
        <nav className="flex gap-0.5 overflow-x-auto scrollbar-none px-4">
          {TABS.map((t) => {
            const active = pathname === t.href;
            return (
              <Link key={t.href} href={t.href}
                className={`flex items-center gap-1.5 px-3 py-3.5 text-xs font-medium border-b-2 whitespace-nowrap transition-colors ${active ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-500 hover:text-gray-900'}`}>
                <t.icon className={`w-3.5 h-3.5 ${active ? 'text-blue-600' : 'text-gray-400'}`} />{t.label}
              </Link>
            );
          })}
        </nav>
      </div>
      <div className="flex-1 overflow-auto">{children}</div>
    </div>
  );
}
