'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ChevronDown, CreditCard, Lightbulb, LogOut, Plus, Settings, ShieldCheck, SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { roleLabel } from '@/lib/permissions';
import { PLAN_CONFIG } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { FeatureRequestButton } from '@/components/feature-request-dialog';
import { NotificationBell } from '@/components/notifications/notification-bell';
import { Logo } from '@/components/ux/logo';
import { WorkspaceSwitcher } from '@/components/workspace-switcher';
import { getTopBarLinks } from './nav';
import { focusOnLight } from './nav-link';

/** Tokens left, with a small bar. Opens the billing page. */
function TokenMeter({ tokens, total }: { tokens: number; total: number }) {
  const percent = total > 0 ? Math.min(100, Math.max(3, Math.round((tokens / total) * 100))) : 0;
  return (
    <Link
      href="/billing"
      className={cn('hidden h-10 items-center gap-3 rounded-lg px-3 text-xs transition-colors hover:bg-muted lg:flex', focusOnLight)}
    >
      <span className="whitespace-nowrap text-muted-foreground">
        <span className="font-semibold tabular-nums text-foreground">{tokens.toLocaleString('en-IN')}</span>
        {' '}of {total.toLocaleString('en-IN')} tokens
      </span>
      <span aria-hidden="true" className="h-1.5 w-16 overflow-hidden rounded-full bg-border">
        <span className="block h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${percent}%` }} />
      </span>
    </Link>
  );
}

/** These pages have their own button for a new post. */
const HAS_NEW_POST = /^\/dashboard\/(publish|schedule|drafts)(\/|$)/;

interface TopBarProps {
  /** The menu button and its drawer, shown on phones and tablets. */
  menu: ReactNode;
}

/**
 * Fixed white bar next to the sidebar. The sibling rule moves <main> below it, so every
 * layout that renders <Sidebar /> beside a <main> gets the bar without changes of its own.
 */
export function TopBar({ menu }: TopBarProps) {
  const pathname = usePathname();
  const { user, profile, signOut } = useAuth();
  const { role, isOwner, workspace, loading, canDo } = useWorkspace();
  const show = getTopBarLinks(role, {
    isOwner, noWorkspace: !loading && !workspace, canCreate: canDo('create_content'),
    getsNews: canDo('create_content') || canDo('approve_content') || canDo('connect_accounts'),
  });
  const onNotifications = pathname.startsWith('/dashboard/notifications');

  const initials = profile?.full_name
    ? profile.full_name.split(' ').filter(Boolean).map((n) => n[0]).join('').toUpperCase().slice(0, 2)
    : user?.email?.[0]?.toUpperCase() ?? 'U';

  const menuLinks: { href: string; label: string; icon: LucideIcon; visible: boolean }[] = [
    { href: '/billing',             label: 'Billing',            icon: CreditCard,        visible: show.billing },
    { href: '/settings',            label: 'Settings',           icon: Settings,          visible: true },
    { href: '/dashboard/workspace', label: 'Workspace settings', icon: SlidersHorizontal, visible: show.workspaceSettings },
    { href: '/admin/workspaces',    label: 'Admin panel',        icon: ShieldCheck,       visible: !!profile?.is_admin },
  ];

  return (
    <header className="fixed inset-x-0 top-0 z-30 flex h-14 items-center gap-2 overflow-hidden border-b border-border bg-background px-2 sm:px-4 lg:left-60 lg:px-8 scrollbar-thin [scrollbar-gutter:stable] [&~main]:mt-14">
      <div className="flex items-center gap-1 lg:hidden">
        {menu}
        <Logo href="/" />
      </div>
      <div className="hidden min-w-0 lg:block">
        <WorkspaceSwitcher />
      </div>

      <div className="ml-auto flex items-center gap-1 sm:gap-2">
        {show.billing && (
          <TokenMeter tokens={profile?.token_bank ?? 0} total={(PLAN_CONFIG[profile?.plan ?? 'free'] ?? PLAN_CONFIG.free).tokenBank} />
        )}
        {show.createPost && !HAS_NEW_POST.test(pathname) && (
          <Button size="sm" className="px-2.5 sm:px-3.5" asChild>
            <Link href="/dashboard/publish/compose" aria-label="Create post">
              <Plus className="h-4 w-4 sm:mr-1.5" aria-hidden="true" />
              <span className="hidden sm:inline">Create post</span>
            </Link>
          </Button>
        )}
        {user && (
          <FeatureRequestButton variant="ghost" size="sm" className="h-10 px-2.5 text-muted-foreground hover:text-foreground">
            <Lightbulb className="h-4 w-4 lg:mr-1.5" aria-hidden="true" />
            <span className="hidden lg:inline">Request a feature</span>
          </FeatureRequestButton>
        )}
        {show.notifications && user && (
          <NotificationBell key={user.id} userId={user.id} active={onNotifications} className={focusOnLight} />
        )}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Account menu"
              className={cn(
                'group flex h-10 items-center gap-1.5 rounded-full pl-1 pr-2 transition-colors hover:bg-muted data-[state=open]:bg-muted',
                focusOnLight
              )}
            >
              <Avatar className="h-8 w-8">
                <AvatarImage src={profile?.avatar_url} alt="" />
                <AvatarFallback className="bg-accent text-xs font-semibold text-accent-foreground">{initials}</AvatarFallback>
              </Avatar>
              <ChevronDown
                aria-hidden="true"
                className="h-4 w-4 text-muted-foreground transition-transform duration-200 ease-out-soft group-data-[state=open]:rotate-180"
              />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={8} className="w-64 max-w-[calc(100vw-1rem)] rounded-xl p-1.5 shadow-float">
            <div className="px-2 py-2">
              <p className="truncate text-sm font-semibold text-foreground">{profile?.full_name || 'User'}</p>
              <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
              {role && <p className="mt-1 text-xs font-medium text-accent-foreground">{roleLabel(role, isOwner)}</p>}
            </div>
            <DropdownMenuSeparator />
            {menuLinks.filter((link) => link.visible).map((link) => {
              const active = pathname.startsWith(link.href);
              return (
                <DropdownMenuItem key={link.href} asChild>
                  <Link
                    href={link.href}
                    aria-current={active ? 'page' : undefined}
                    className={cn('cursor-pointer rounded-lg py-2', active && 'font-semibold')}
                  >
                    <link.icon className="mr-2.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />{link.label}
                  </Link>
                </DropdownMenuItem>
              );
            })}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={signOut} className="cursor-pointer rounded-lg py-2 text-destructive focus:text-destructive">
              <LogOut className="mr-2.5 h-4 w-4" aria-hidden="true" />Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
