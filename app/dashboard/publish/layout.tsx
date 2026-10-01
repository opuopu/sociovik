'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard, Edit3, Calendar, FileText, AlignLeft,
  Clock, CheckCircle, XCircle, Image, FolderOpen, Layers, ChevronRight,
} from 'lucide-react';

const TABS = [
  { href: '/dashboard/publish',              label: 'Planner',     icon: LayoutDashboard },
  { href: '/dashboard/publish/compose',      label: 'Compose',     icon: Edit3 },
  { href: '/dashboard/schedule',             label: 'Calendar',    icon: Calendar },
  { href: '/dashboard/drafts',               label: 'Drafts',      icon: FileText },
  { href: '/dashboard/publish/queue',        label: 'Queue',       icon: AlignLeft },
  { href: '/dashboard/publish/scheduled',    label: 'Scheduled',   icon: Clock },
  { href: '/dashboard/publish/published',    label: 'Published',   icon: CheckCircle },
  { href: '/dashboard/publish/failed',       label: 'Failed',      icon: XCircle },
  { href: '/dashboard/media',               label: 'Assets',      icon: Image },
  { href: '/dashboard/publish/collections', label: 'Collections', icon: FolderOpen },
  { href: '/dashboard/publish/templates',   label: 'Templates',   icon: Layers },
];

export default function PublishLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="flex flex-col h-full">
      <div className="border-b border-gray-100 bg-white sticky top-0 z-10">
        <nav className="flex gap-0.5 overflow-x-auto scrollbar-none px-4" aria-label="Publish Hub sections">
          {TABS.map((tab) => {
            const active = pathname === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={`flex items-center gap-1.5 px-3 py-3.5 text-xs font-medium border-b-2 whitespace-nowrap transition-colors ${
                  active
                    ? 'border-blue-600 text-blue-700'
                    : 'border-transparent text-gray-500 hover:text-gray-900 hover:border-gray-200'
                }`}
              >
                <tab.icon className={`w-3.5 h-3.5 ${active ? 'text-blue-600' : 'text-gray-400'}`} />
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
