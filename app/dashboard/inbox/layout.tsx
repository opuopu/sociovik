'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Inbox, MessageSquare, AtSign, Star, CheckSquare, Settings, Search } from 'lucide-react';

const TABS = [
  { href: '/dashboard/inbox',                label: 'All',       icon: Inbox },
  { href: '/dashboard/inbox?type=message',   label: 'Messages',  icon: MessageSquare },
  { href: '/dashboard/inbox?type=comment',   label: 'Comments',  icon: MessageSquare },
  { href: '/dashboard/inbox?type=mention',   label: 'Mentions',  icon: AtSign },
  { href: '/dashboard/inbox?type=review',    label: 'Reviews',   icon: Star },
];

export default function InboxLayout({ children }: { children: React.ReactNode }) {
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
