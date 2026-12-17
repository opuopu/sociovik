'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { ROLE_LABELS, ROLE_COLORS } from '@/lib/permissions';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { PLAN_CONFIG } from '@/lib/supabase';
import {
  LayoutDashboard, Zap, Calendar, BarChart3, Globe, CreditCard,
  Settings, LogOut, Library, FileText, Clock, Sparkles, ShieldCheck,
  Send, X, Menu, Users, UserCheck,
  FolderOpen, Bell, Image, FileBarChart, CheckSquare,
  Building, Users2, Layers, Star, MessageSquare, ListChecks,
  Inbox, Mail, MessagesSquare,
} from 'lucide-react';
import { WorkspaceSwitcher } from './workspace-switcher';
import { useState, useEffect } from 'react';

// ── Per-role nav definitions ─────────────────────────────────────────────────

const NAV_MASTER_ADMIN = [
  {
    label: 'Overview',
    items: [
      { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, exact: true },
    ],
  },
  {
    label: 'Platform',
    items: [
      { href: '/admin/workspaces', label: 'Workspaces', icon: Layers },
      { href: '/admin/users',      label: 'Users',      icon: Users2 },
      { href: '/admin/messages', label: 'Messages', icon: Mail },
      { href: '/admin/ai-settings', label: 'AI Studio', icon: Sparkles },
    ],
  },
  {
    label: 'Content',
    items: [
      { href: '/dashboard/projects', label: 'Projects', icon: FolderOpen },
      { href: '/dashboard/schedule', label: 'Calendar',  icon: Calendar },
      { href: '/dashboard/library',  label: 'Content',   icon: Library },
      { href: '/dashboard/accounts', label: 'Social Accounts', icon: Globe },
      { href: '/dashboard/publish',  label: 'Publish Hub', icon: Send },
    ],
  },
  {
    label: 'Insights',
    items: [
      { href: '/dashboard/analytics', label: 'Analytics', icon: BarChart3 },
      { href: '/dashboard/reports',   label: 'Reports',   icon: FileBarChart },
    ],
  },
];

const NAV_ADMIN = [
  {
    label: 'Overview',
    items: [
      { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, exact: true },
    ],
  },
  {
    label: 'Workspace',
    items: [
      { href: '/dashboard/accounts',  label: 'Social Accounts', icon: Globe },
      { href: '/dashboard/clients',   label: 'Clients',         icon: Building },
      { href: '/dashboard/team',      label: 'Team',            icon: Users },
      { href: '/dashboard/projects',  label: 'Projects',        icon: FolderOpen },
    ],
  },
  {
    label: 'AI Engine',
    items: [
      { href: '/dashboard/generate', label: 'AI Studio',      icon: Sparkles },
      { href: '/dashboard/library',  label: 'Content',        icon: Library },
      { href: '/dashboard/media',    label: 'Media Library',  icon: Image },
    ],
  },
  {
    label: 'Publishing',
    items: [
      { href: '/dashboard/schedule',  label: 'Calendar',   icon: Calendar },
      { href: '/dashboard/publish',   label: 'Publish Hub', icon: Send },
      { href: '/dashboard/approvals', label: 'Approvals',  icon: CheckSquare },
    ],
  },
  {
    label: 'Insights',
    items: [
      { href: '/dashboard/analytics', label: 'Analytics', icon: BarChart3 },
      { href: '/dashboard/reports',   label: 'Reports',   icon: FileBarChart },
    ],
  },
  {
    label: 'Engagement',
    items: [
      { href: '/dashboard/inbox',         label: 'Unified Inbox',  icon: Inbox },
      { href: '/dashboard/reviews',        label: 'Review Center',  icon: Star },
    ],
  },
  {
    label: 'Collaboration',
    items: [
      { href: '/dashboard/collaboration',          label: 'Activity',   icon: MessagesSquare },
      { href: '/dashboard/collaboration/tasks',     label: 'Tasks',      icon: ListChecks },
      { href: '/dashboard/collaboration/approvals', label: 'Client Links',  icon: CheckSquare },
    ],
  },
  {
    label: 'Settings',
    items: [
      { href: '/dashboard/workspace',     label: 'Workspace',    icon: Settings },
      { href: '/dashboard/notifications', label: 'Inbox',        icon: Bell },
    ],
  },
];

const NAV_MANAGER = [
  {
    label: 'Overview',
    items: [
      { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, exact: true },
    ],
  },
  {
    label: 'Workspace',
    items: [
      { href: '/dashboard/accounts', label: 'Social Accounts', icon: Globe },
      { href: '/dashboard/clients',  label: 'Clients',         icon: Building },
      { href: '/dashboard/projects', label: 'Projects',        icon: FolderOpen },
    ],
  },
  {
    label: 'AI Engine',
    items: [
      { href: '/dashboard/generate', label: 'AI Studio', icon: Sparkles },
      { href: '/dashboard/library',  label: 'Content',   icon: Library },
    ],
  },
  {
    label: 'Publishing',
    items: [
      { href: '/dashboard/schedule',  label: 'Calendar',   icon: Calendar },
      { href: '/dashboard/publish',   label: 'Publish Hub', icon: Send },
      { href: '/dashboard/approvals', label: 'Approvals',  icon: CheckSquare },
    ],
  },
  {
    label: 'Insights',
    items: [
      { href: '/dashboard/analytics', label: 'Analytics', icon: BarChart3 },
      { href: '/dashboard/reports',   label: 'Reports',   icon: FileBarChart },
    ],
  },
  {
    label: 'Engagement',
    items: [
      { href: '/dashboard/inbox',   label: 'Unified Inbox', icon: Inbox },
      { href: '/dashboard/reviews', label: 'Review Center', icon: Star },
    ],
  },
  {
    label: 'Collaboration',
    items: [
      { href: '/dashboard/collaboration',          label: 'Activity',  icon: MessagesSquare },
      { href: '/dashboard/collaboration/tasks',     label: 'Tasks',     icon: ListChecks },
      { href: '/dashboard/collaboration/approvals', label: 'Client Links', icon: CheckSquare },
    ],
  },
  {
    label: 'More',
    items: [
      { href: '/dashboard/notifications', label: 'Notifications', icon: Bell },
    ],
  },
];

const NAV_CONTENT_CREATOR = [
  {
    label: 'Overview',
    items: [
      { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, exact: true },
    ],
  },
  {
    label: 'AI Engine',
    items: [
      { href: '/dashboard/generate', label: 'AI Studio', icon: Sparkles },
      { href: '/dashboard/library',  label: 'Content',   icon: Library },
      { href: '/dashboard/drafts',   label: 'Drafts',    icon: FileText },
      { href: '/dashboard/history',  label: 'History',   icon: Clock },
    ],
  },
  {
    label: 'Work',
    items: [
      { href: '/dashboard/projects',                label: 'Projects',      icon: FolderOpen },
      { href: '/dashboard/schedule',                label: 'Calendar',      icon: Calendar },
      { href: '/dashboard/media',                   label: 'Media Library', icon: Image },
      { href: '/dashboard/collaboration/approvals', label: 'Client Links',     icon: CheckSquare },
      { href: '/dashboard/inbox',                   label: 'Inbox',         icon: Inbox },
    ],
  },
  {
    label: 'More',
    items: [
      { href: '/dashboard/notifications', label: 'Notifications', icon: Bell },
    ],
  },
];

const NAV_CLIENT = [
  {
    label: 'Overview',
    items: [
      { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, exact: true },
    ],
  },
  {
    label: 'My Content',
    items: [
      { href: '/dashboard/accounts',  label: 'Accounts',  icon: Globe },
      { href: '/dashboard/approvals', label: 'Approvals', icon: CheckSquare },
    ],
  },
];

const BOTTOM_NAV_DEFAULT = [
  { href: '/billing',  label: 'Billing',  icon: CreditCard },
  { href: '/settings', label: 'Settings', icon: Settings },
];

const BOTTOM_NAV_CLIENT = [
  { href: '/settings', label: 'Settings', icon: Settings },
];

// ── Sidebar ──────────────────────────────────────────────────────────────────

export function Sidebar() {
  const pathname  = usePathname();
  const { user, profile, signOut } = useAuth();
  const { role } = useWorkspace();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => { setMobileOpen(false); }, [pathname]);

  const initials = profile?.full_name
    ? profile.full_name.split(' ').filter(Boolean).map((n) => n[0]).join('').toUpperCase().slice(0, 2)
    : user?.email?.[0]?.toUpperCase() ?? 'U';

  const plan       = profile?.plan ?? 'free';
  const planConfig = PLAN_CONFIG[plan] ?? PLAN_CONFIG.free;
  const tokenBank  = profile?.token_bank ?? 0;
  const maxTokens  = planConfig.tokenBank;
  const tokenPct   = maxTokens > 0 ? Math.round((tokenBank / maxTokens) * 100) : 0;

  const isActive = (href: string, exact = false) => {
    if (exact) return pathname === href;
    return pathname === href || (href !== '/dashboard' && pathname.startsWith(href));
  };

  const planBadgeStyle: Record<string, string> = {
    free:      'bg-gray-100 text-gray-500',
    essential: 'bg-blue-50 text-blue-700',
    premium:   'bg-blue-600 text-white',
    ultimate:  'bg-gray-900 text-white',
  };

  const navGroups = (() => {
    switch (role) {
      case 'master_admin':   return NAV_MASTER_ADMIN;
      case 'admin':          return NAV_ADMIN;
      case 'manager':        return NAV_MANAGER;
      case 'content_creator': return NAV_CONTENT_CREATOR;
      case 'client':         return NAV_CLIENT;
      default:               return NAV_ADMIN;
    }
  })();

  const bottomNavItems = role === 'client' ? BOTTOM_NAV_CLIENT : BOTTOM_NAV_DEFAULT;
  const roleColors = role ? ROLE_COLORS[role] : null;
  const roleLabel  = role ? ROLE_LABELS[role] : null;

  const SidebarContent = () => (
    <aside className="flex flex-col h-full bg-white border-r border-gray-100 w-56 flex-shrink-0">
      {/* Logo */}
      <div className="px-4 py-4 border-b border-gray-100 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2 font-bold text-lg text-blue-600">
          <div className="w-7 h-7 bg-blue-600 rounded-lg flex items-center justify-center">
            <Zap className="w-4 h-4 text-white" />
          </div>
          SocioVik
        </Link>
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1 rounded-md text-gray-400 hover:text-gray-600 focus:outline-none focus:ring-2 focus:ring-blue-500"
          aria-label="Close menu"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Workspace switcher + role badge */}
      <div className="px-3 pt-3 pb-1 space-y-1.5">
        <WorkspaceSwitcher />
        {roleColors && roleLabel && (
          <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md ${roleColors.bg}`}>
            <UserCheck className={`w-3 h-3 ${roleColors.text}`} />
            <span className={`text-[10px] font-semibold ${roleColors.text}`}>{roleLabel}</span>
          </div>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-2 overflow-y-auto space-y-4 scrollbar-thin" aria-label="Dashboard navigation">
        {navGroups.map((group) => (
          <div key={group.label}>
            <p className="px-2 mb-1 text-[10px] font-semibold text-gray-400 uppercase tracking-wider">{group.label}</p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = isActive(item.href, (item as any).exact);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm font-medium transition-colors ${
                      active ? 'bg-blue-50 text-blue-700' : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                    }`}
                  >
                    <item.icon className={`w-4 h-4 flex-shrink-0 ${active ? 'text-blue-600' : 'text-gray-400'}`} />
                    <span className="truncate">{item.label}</span>
                    {active && <span className="ml-auto w-1.5 h-1.5 rounded-full bg-blue-500 flex-shrink-0" />}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Token Bank (hidden for clients) */}
      {role !== 'client' && (
        <div className="px-3 mb-2">
          <div className="p-3 bg-gray-50 rounded-xl border border-gray-100">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-gray-600">Token Bank</span>
              <Badge className={`text-[10px] px-1.5 py-0 h-4 font-medium ${planBadgeStyle[plan] ?? planBadgeStyle.free}`}>
                {planConfig.name}
              </Badge>
            </div>
            <div className="w-full h-1.5 bg-gray-200 rounded-full mb-1.5">
              <div className="h-full bg-blue-500 rounded-full transition-all" style={{ width: `${Math.max(2, tokenPct)}%` }} />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-gray-600 font-medium">{tokenBank.toLocaleString('en-IN')}</span>
              <span className="text-xs text-gray-400">{maxTokens.toLocaleString('en-IN')}</span>
            </div>
          </div>
        </div>
      )}

      {/* Bottom nav */}
      <div className="px-3 py-2 border-t border-gray-100 space-y-0.5">
        {profile?.is_admin && (
          <Link
            href="/admin/workspaces"
            className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm font-medium transition-colors ${
              pathname.startsWith('/admin') ? 'bg-amber-50 text-amber-700' : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
            }`}
          >
            <ShieldCheck className={`w-4 h-4 ${pathname.startsWith('/admin') ? 'text-amber-600' : 'text-gray-400'}`} />
            Admin Panel
          </Link>
        )}
        {bottomNavItems.map((item) => {
          const active = pathname === item.href || pathname.startsWith(item.href);
          return (
            <Link key={item.href} href={item.href}
              className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm font-medium transition-colors ${
                active ? 'bg-blue-50 text-blue-700' : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
              }`}
            >
              <item.icon className={`w-4 h-4 ${active ? 'text-blue-600' : 'text-gray-400'}`} />
              {item.label}
            </Link>
          );
        })}
      </div>

      {/* User profile */}
      <div className="px-3 py-3 border-t border-gray-100">
        <div className="flex items-center gap-2.5">
          <Avatar className="w-8 h-8 flex-shrink-0">
            <AvatarImage src={profile?.avatar_url} />
            <AvatarFallback className="bg-blue-100 text-blue-700 text-xs font-semibold">{initials}</AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-gray-900 truncate">{profile?.full_name || 'User'}</p>
            <p className="text-xs text-gray-400 truncate">{user?.email}</p>
          </div>
          <button
            onClick={signOut}
            className="p-1.5 rounded-md text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      {/* Mobile hamburger */}
      <button
        onClick={() => setMobileOpen(true)}
        className="lg:hidden fixed top-4 left-4 z-40 p-2 bg-white rounded-lg border border-gray-200 shadow-sm text-gray-600 hover:text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
        aria-label="Open menu"
      >
        <Menu className="w-4 h-4" />
      </button>

      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 bg-black/40 z-40" onClick={() => setMobileOpen(false)} />
      )}

      <div className={`lg:hidden fixed inset-y-0 left-0 z-50 transition-transform ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <SidebarContent />
      </div>

      <div className="hidden lg:flex">
        <SidebarContent />
      </div>
    </>
  );
}
