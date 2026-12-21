'use client';

import { useEffect, useId, useState } from 'react';
import { usePathname } from 'next/navigation';
import { ChevronDown, Menu, X } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { PLAN_CONFIG } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { Logo } from '@/components/ux/logo';
import { Collapse } from '@/components/ux/collapse';
import { SlidingIndicator } from '@/components/ux/sliding-indicator';
import { PlanBadge } from '@/components/ux/plan-badge';
import { MobileDrawer } from './shell/mobile-drawer';
import { findActive, getNavGroups, type NavGroup } from './shell/nav';
import { Rail, RailGroup } from './shell/rail';
import { ShellNavLink, focusOnDark, focusOnLight, iconButtonOnDark } from './shell/nav-link';
import { TopBar } from './shell/top-bar';
import { WorkspaceSwitcher } from './workspace-switcher';

interface NavSectionProps {
  group: NavGroup;
  activeHref?: string;
  open: boolean;
  onToggle: () => void;
  onNavigate?: () => void;
}

function NavSection({ group, activeHref, open, onToggle, onNavigate }: NavSectionProps) {
  const listId = useId();
  const containsCurrent = group.items.some((item) => item.href === activeHref);

  if (group.items.length === 1) {
    const [item] = group.items;
    return (
      <ShellNavLink
        href={item.href}
        label={item.label}
        icon={group.icon}
        active={item.href === activeHref}
        onNavigate={onNavigate}
      />
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={listId}
        className={cn(
          'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-foreground',
          focusOnDark,
          containsCurrent ? 'font-semibold text-sidebar-foreground' : 'font-medium text-sidebar-muted'
        )}
      >
        <group.icon aria-hidden="true" className="h-[18px] w-[18px] flex-shrink-0" />
        <span className="flex-1 truncate">{group.label}</span>
        <ChevronDown
          aria-hidden="true"
          className={cn('h-4 w-4 flex-shrink-0 transition-transform duration-250 ease-out-soft', open && 'rotate-180')}
        />
      </button>
      {/* The small margin and padding keep focus rings inside the clipped area. */}
      <Collapse id={listId} open={open} clipClassName="-mx-1 px-1">
        <div className="group/slide relative isolate space-y-0.5 py-0.5">
          {group.items.map((item) => (
            <ShellNavLink
              key={item.href}
              href={item.href}
              label={item.label}
              active={item.href === activeHref}
              onNavigate={onNavigate}
            />
          ))}
          <SlidingIndicator className="rounded-lg bg-sidebar-accent">
            <span className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-brand" />
          </SlidingIndicator>
        </div>
      </Collapse>
    </div>
  );
}

/** The full menu, shown in the drawer on phones and tablets. */
function DrawerContent({ onClose }: { onClose: () => void }) {
  const pathname  = usePathname();
  const { profile } = useAuth();
  const { role, canDo } = useWorkspace();

  const plan       = profile?.plan ?? 'free';
  const planConfig = PLAN_CONFIG[plan] ?? PLAN_CONFIG.free;
  const tokenBank  = profile?.token_bank ?? 0;
  const maxTokens  = planConfig.tokenBank;
  const tokenPct   = maxTokens > 0 ? Math.round((tokenBank / maxTokens) * 100) : 0;

  const navGroups   = getNavGroups(role, canDo);
  const active      = findActive(navGroups, pathname);
  const activeGroup = active?.group;

  // Groups the user opened or closed by hand. Any other group is open only if it holds the current page.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});

  // Arriving in a group opens it, even if it was closed by hand earlier.
  useEffect(() => {
    if (!activeGroup) return;
    setToggled(({ [activeGroup]: _, ...rest }) => rest);
  }, [activeGroup]);

  return (
    <div className="flex h-full w-full flex-col bg-sidebar text-sidebar-foreground">
      {/* Logo */}
      <div className="flex h-14 flex-shrink-0 items-center justify-between pl-5 pr-3">
        <Logo href="/" tone="light" />
        <button type="button" onClick={onClose} className={iconButtonOnDark} aria-label="Close menu">
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-shrink-0 px-3 pb-4 pt-2">
        <WorkspaceSwitcher tone="sidebar" />
      </div>

      {/* Navigation */}
      <nav
        className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 pb-4 pt-1 [scrollbar-color:hsl(var(--sidebar-border))_transparent] [scrollbar-width:thin]"
        aria-label="Dashboard navigation"
      >
        {navGroups.map((group) => {
          const open = toggled[group.label] ?? group.label === activeGroup;
          return (
            <NavSection
              key={group.label}
              group={group}
              activeHref={active?.href}
              open={open}
              onToggle={() => setToggled((prev) => ({ ...prev, [group.label]: !open }))}
              onNavigate={onClose}
            />
          );
        })}
      </nav>

      {/* Token Bank (hidden for clients) */}
      {role !== 'client' && (
        <div className="flex-shrink-0 border-t border-sidebar-border px-5 py-4">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold">Token bank</span>
            <PlanBadge plan={plan} />
          </div>
          <div className="mb-2 h-1.5 w-full overflow-hidden rounded-full bg-sidebar-foreground/20">
            <div
              className="h-full rounded-full bg-sidebar-foreground transition-[width] duration-300"
              style={{ width: `${Math.max(2, tokenPct)}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-xs tabular-nums">
            <span className="font-semibold">{tokenBank.toLocaleString('en-IN')}</span>
            <span className="text-sidebar-muted">{maxTokens.toLocaleString('en-IN')}</span>
          </div>
        </div>
      )}
    </div>
  );
}

/** App navigation: narrow dark menu plus the white top bar. Render it directly beside <main>. */
export function Sidebar() {
  const pathname = usePathname();
  const { role, canDo } = useWorkspace();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => { setMobileOpen(false); }, [pathname]);

  const navGroups = getNavGroups(role, canDo);
  const active = findActive(navGroups, pathname);

  return (
    <>
      <Rail label="Dashboard navigation">
        {navGroups.map((group) => <RailGroup key={group.label} group={group} activeHref={active?.href} />)}
      </Rail>

      <TopBar
        menu={
          <MobileDrawer
            open={mobileOpen}
            onOpenChange={setMobileOpen}
            title="Menu"
            closeFrom={1024}
            trigger={
              <button
                type="button"
                aria-label="Open menu"
                className={cn(
                  'inline-flex h-10 w-10 items-center justify-center rounded-lg text-foreground transition-colors hover:bg-muted',
                  focusOnLight
                )}
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </button>
            }
          >
            <DrawerContent onClose={() => setMobileOpen(false)} />
          </MobileDrawer>
        }
      />
    </>
  );
}
