'use client';

import Link from 'next/link';
import { useState, useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Logo } from '@/components/ux/logo';
import { useSeasonalTheme } from '@/components/ux/use-seasonal-theme';
import { cn } from '@/lib/utils';
import { Menu, X, LayoutDashboard, Settings, CreditCard, LogOut } from 'lucide-react';
import { focusOnLight } from './shell/nav-link';
import { WorkspaceSwitcher } from './workspace-switcher';
import { SiteMenu, SiteMenuList } from './marketing/site-menu';

const mobileItem = cn(
  'block w-full rounded-lg px-3 py-3 text-left text-base font-medium text-foreground transition-colors hover:bg-muted',
  focusOnLight
);

export function Navbar() {
  const { user, profile, signOut } = useAuth();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const winter = useSeasonalTheme() === 'winter';

  const isDashboard = pathname?.startsWith('/dashboard') || pathname?.startsWith('/admin');

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 10);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Close mobile menu on route change
  useEffect(() => { setMobileOpen(false); }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      // An open workspace menu or dialog handles Escape first.
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      setMobileOpen(false);
      toggleRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  // Links to a section of the current page do not change the route, so they close the menu themselves.
  const closeMobile = () => setMobileOpen(false);

  const initials = profile?.full_name
    ? profile.full_name.split(' ').filter(Boolean).map((n) => n[0]).join('').toUpperCase().slice(0, 2)
    : user?.email?.[0]?.toUpperCase() ?? 'U';

  return (
    <header className={cn(
      'fixed left-0 right-0 top-0 z-50 border-b bg-background transition-[border-color,box-shadow] duration-200',
      scrolled || mobileOpen ? 'border-border shadow-card' : 'border-transparent'
    )}>
      {/* The season's picture sits behind the bar only, so the open mobile menu stays white. */}
      <div className={cn(winter && "bg-[url('/seasonal/winter-header.webp')] bg-cover bg-center max-lg:bg-[position:40%_100%] bg-no-repeat motion-reduce:bg-[url('/seasonal/winter-header-still.webp')]")}>
        <div className="mx-auto max-w-screen-2xl px-4 sm:px-6 lg:px-8">
          {/* 99px and the header's 1px border make 100px. */}
          <div className="flex h-[99px] items-center justify-between gap-6 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:[&>*:first-child]:justify-self-start lg:gap-3 xl:gap-4">
            <Logo href="/" size="header" />

            {/* Public menu (hidden on dashboard) or workspace switcher */}
            {isDashboard && user ? (
              <div className="hidden items-center lg:flex lg:justify-self-center">
                <WorkspaceSwitcher />
              </div>
            ) : (
              <SiteMenu className="hidden lg:block lg:justify-self-center" />
            )}

            {/* Right: account or auth buttons */}
            <div className="hidden items-center gap-1 lg:flex lg:justify-self-end xl:gap-2">
              {user ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className={cn('flex items-center rounded-full transition-opacity hover:opacity-90', focusOnLight)}
                      aria-label="Account menu"
                    >
                      <Avatar className="h-10 w-10">
                        <AvatarImage src={profile?.avatar_url} alt="" />
                        <AvatarFallback className="bg-accent text-sm font-semibold text-accent-foreground">{initials}</AvatarFallback>
                      </Avatar>
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" sideOffset={8} className="w-60 rounded-xl p-1.5 shadow-float">
                    <div className="px-2 py-2">
                      <p className="truncate text-sm font-semibold text-foreground">{profile?.full_name || 'User'}</p>
                      <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                    </div>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild>
                      <Link href="/dashboard" className="cursor-pointer">
                        <LayoutDashboard className="mr-2 h-4 w-4" />Dashboard
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link href="/billing" className="cursor-pointer">
                        <CreditCard className="mr-2 h-4 w-4" />Billing
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link href="/settings" className="cursor-pointer">
                        <Settings className="mr-2 h-4 w-4" />Settings
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={signOut} className="cursor-pointer text-destructive focus:text-destructive">
                      <LogOut className="mr-2 h-4 w-4" />Sign out
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <>
                  <Button variant="ghost" className="lg:px-2.5 lg:text-[13px] xl:px-3 xl:text-sm" asChild>
                    <Link href="/login">Sign in</Link>
                  </Button>
                  <Button variant="outline" className="hidden xl:inline-flex xl:px-3" asChild>
                    <Link href="/request-demo">Request a demo</Link>
                  </Button>
                  <Button className="lg:px-3 lg:text-[13px] xl:text-sm" asChild>
                    <Link href="/signup">Start Free Trial</Link>
                  </Button>
                </>
              )}
            </div>

            {/* Mobile menu toggle */}
            <button
              ref={toggleRef}
              type="button"
              className={cn(
                '-mr-2 inline-flex h-11 w-11 items-center justify-center rounded-lg text-foreground transition-colors hover:bg-muted lg:hidden',
                focusOnLight
              )}
              onClick={() => setMobileOpen(!mobileOpen)}
              aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileOpen}
              aria-controls="mobile-nav"
            >
              {mobileOpen ? <X key="close" className="h-5 w-5 animate-scale-in" /> : <Menu key="open" className="h-5 w-5 animate-scale-in" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile nav */}
      {mobileOpen && (
        <div
          id="mobile-nav"
          className="max-h-[calc(100dvh-100px)] overflow-y-auto border-t duration-250 ease-out-soft animate-in fade-in-0 slide-in-from-top-2 border-border bg-background px-3 pb-5 pt-2 lg:hidden"
          role="navigation"
          aria-label="Mobile navigation"
        >
          {isDashboard && user ? (
            <div className="px-1 py-2">
              <WorkspaceSwitcher />
            </div>
          ) : (
            <SiteMenuList onNavigate={closeMobile} />
          )}
          <div className="pt-4">
            {user ? (
              <>
                <Link href="/dashboard" onClick={closeMobile} className={mobileItem}>Dashboard</Link>
                <button type="button" onClick={signOut} className={cn(mobileItem, 'text-destructive')}>Sign out</button>
              </>
            ) : (
              <div className="flex flex-col gap-2 px-1 pt-2">
                <Button variant="outline" size="lg" asChild><Link href="/login" onClick={closeMobile}>Sign in</Link></Button>
                <Button size="lg" asChild><Link href="/signup" onClick={closeMobile}>Start Free Trial</Link></Button>
                <Button variant="ghost" size="lg" asChild><Link href="/request-demo" onClick={closeMobile}>Request a demo</Link></Button>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
