'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { adminAccess } from '@/lib/permissions';
import Link from 'next/link';
import { LayoutDashboard, Settings, ArrowLeft, ShieldAlert, Activity, FileText, Layers, Users2, Mail, Menu, X } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Logo } from '@/components/ux/logo';
import { Spinner } from '@/components/ux/spinner';
import { MobileDrawer } from '@/components/shell/mobile-drawer';
import { ShellNavLink, focusOnDark, iconButtonOnDark } from '@/components/shell/nav-link';
import { cn } from '@/lib/utils';

const adminNav = [
  { href: '/admin/dashboard', label: 'Overview', icon: LayoutDashboard },
  { href: '/admin/workspaces', label: 'Workspaces', icon: Layers },
  { href: '/admin/users', label: 'Users', icon: Users2 },
  { href: '/admin/messages', label: 'Messages', icon: Mail },
  { href: '/admin/cms', label: 'Content', icon: FileText },
  { href: '/admin/ai-settings', label: 'AI Settings', icon: Settings },
  { href: '/admin/ai-diagnostics', label: 'Diagnostics', icon: Activity },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, profile, loading, profileSettledFor } = useAuth();
  const access = adminAccess({ loading, userId: user?.id, profileSettledFor, isAdmin: profile?.is_admin === true });
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [user, loading, router]);

  useEffect(() => { setMenuOpen(false); }, [pathname]);

  if (access === 'wait') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted">
        <Spinner className="h-8 w-8 text-primary" label="Loading" />
      </div>
    );
  }

  if (access === 'signed-out') return null;

  // Also reached when the profile could not be read
  if (access !== 'allowed') {
    return (
      <main id="main-content" className="flex min-h-screen items-center justify-center bg-muted p-4">
        <div className="w-full max-w-md rounded-xl bg-card p-8 text-center shadow-card">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-destructive/10">
            <ShieldAlert className="h-7 w-7 text-destructive" aria-hidden="true" />
          </div>
          <h1 className="mb-2 text-2xl font-bold text-foreground">Access Denied</h1>
          <p className="mb-6 text-muted-foreground">You don&apos;t have admin privileges to access this page.</p>
          <Button asChild>
            <Link href="/dashboard">Return to dashboard</Link>
          </Button>
        </div>
      </main>
    );
  }

  const isActive = (href: string) => pathname === href || pathname.startsWith(href + '/');
  const closeMenu = () => setMenuOpen(false);
  const adminTag = (
    <span className="rounded-full bg-sidebar-foreground px-2.5 py-0.5 text-xs font-semibold text-sidebar">Admin</span>
  );

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-muted supports-[height:100dvh]:h-[100dvh]">
      {/* Admin top bar */}
      <header className="z-40 flex-shrink-0 overflow-hidden bg-sidebar text-sidebar-foreground scrollbar-thin [scrollbar-gutter:stable]">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-2 sm:px-4 xl:px-8">
          <div className="xl:hidden">
            <MobileDrawer
              open={menuOpen}
              onOpenChange={setMenuOpen}
              title="Admin menu"
              closeFrom={1280}
              trigger={
                <button type="button" className={iconButtonOnDark} aria-label="Open menu">
                  <Menu className="h-5 w-5" aria-hidden="true" />
                </button>
              }
            >
              <div className="flex h-full flex-col text-sidebar-foreground">
                <div className="flex h-14 flex-shrink-0 items-center gap-3 pl-5 pr-3">
                  <Logo href="/" tone="light" />
                  {adminTag}
                  <button type="button" onClick={closeMenu} className={cn(iconButtonOnDark, 'ml-auto')} aria-label="Close menu">
                    <X className="h-5 w-5" aria-hidden="true" />
                  </button>
                </div>
                <nav aria-label="Admin navigation" className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-3">
                  {adminNav.map((item) => (
                    <ShellNavLink key={item.href} {...item} active={isActive(item.href)} onNavigate={closeMenu} />
                  ))}
                </nav>
                <div className="flex-shrink-0 border-t border-sidebar-border px-3 py-3">
                  <ShellNavLink href="/dashboard" label="User Dashboard" icon={ArrowLeft} active={false} onNavigate={closeMenu} />
                </div>
              </div>
            </MobileDrawer>
          </div>

          <Logo href="/" tone="light" />
          {adminTag}

          {/* Admin nav */}
          <nav aria-label="Admin navigation" className="ml-3 hidden items-center gap-1 xl:flex">
            {adminNav.map((item) => {
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-2 text-sm transition-colors',
                    focusOnDark,
                    active
                      ? 'bg-sidebar-accent font-semibold text-sidebar-foreground'
                      : 'font-medium text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-sidebar-foreground'
                  )}
                >
                  <item.icon className="h-4 w-4" aria-hidden="true" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          {/* Back to dashboard */}
          <Link
            href="/dashboard"
            className={cn(
              'ml-auto hidden items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-2 text-sm font-medium text-sidebar-muted transition-colors hover:text-sidebar-foreground sm:flex',
              focusOnDark
            )}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            User Dashboard
          </Link>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="page-scroller min-h-0 flex-1 overflow-y-auto scrollbar-thin focus:outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
      >
        {children}
      </main>
    </div>
  );
}
