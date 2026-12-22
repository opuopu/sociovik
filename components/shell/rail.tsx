import type { ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import type { NavGroup } from './nav';
import { focusOnDark } from './nav-link';

const railItem = (active: boolean) =>
  cn(
    'group/rail relative flex w-full flex-col items-center gap-1.5 rounded-lg px-0.5 py-2.5 text-center text-xs leading-tight tracking-tight transition-colors duration-150 data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-foreground',
    focusOnDark,
    active
      ? 'bg-sidebar-accent font-semibold text-sidebar-foreground'
      : 'font-medium text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-sidebar-foreground'
  );

function RailMark({ icon: Icon, label, active }: { icon: LucideIcon; label: string; active: boolean }) {
  return (
    <>
      {active && <span aria-hidden="true" className="absolute inset-y-2 left-0 w-[3px] animate-scale-in rounded-full bg-brand" />}
      <Icon aria-hidden="true" className="h-5 w-5 flex-shrink-0" />
      <span className="max-w-full">{label}</span>
    </>
  );
}

/** The narrow dark menu on large screens: an icon with a short name under it. */
export function Rail({ label, footer, children }: { label: string; footer?: ReactNode; children: ReactNode }) {
  return (
    <aside className="hidden w-24 flex-shrink-0 flex-col bg-sidebar text-sidebar-foreground lg:flex">
      <div className="flex h-14 flex-shrink-0 items-center justify-center">
        <Link href="/" aria-label="SocioVik home" className={cn('rounded-lg', focusOnDark)}>
          <Image src="/brand/sociovik-v.svg" alt="" width={34} height={34} unoptimized />
        </Link>
      </div>
      <nav
        aria-label={label}
        className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 py-2 [scrollbar-color:hsl(var(--sidebar-border))_transparent] [scrollbar-width:thin]"
      >
        {children}
      </nav>
      {footer && <div className="flex-shrink-0 border-t border-sidebar-border p-2">{footer}</div>}
    </aside>
  );
}

interface RailLinkProps {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
}

export function RailLink({ href, label, icon, active }: RailLinkProps) {
  return (
    <Link href={href} aria-current={active ? 'page' : undefined} className={railItem(active)}>
      <RailMark icon={icon} label={label} active={active} />
    </Link>
  );
}

/** A group opens its pages in a small menu beside the rail. A group with one page is a plain link. */
export function RailGroup({ group, activeHref }: { group: NavGroup; activeHref?: string }) {
  const active = group.items.some((item) => item.href === activeHref);

  if (group.items.length === 1) {
    const [item] = group.items;
    return <RailLink href={item.href} label={item.label} icon={group.icon} active={active} />;
  }

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button" className={railItem(active)}>
          <RailMark icon={group.icon} label={group.label} active={active} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="start" sideOffset={12} className="w-56 rounded-xl p-1.5 shadow-float">
        <DropdownMenuLabel className="px-2.5 py-1.5 text-xs font-medium text-muted-foreground">{group.label}</DropdownMenuLabel>
        {group.items.map((item) => {
          const current = item.href === activeHref;
          return (
            <DropdownMenuItem key={item.href} asChild>
              <Link
                href={item.href}
                aria-current={current ? 'page' : undefined}
                className={cn('cursor-pointer rounded-lg px-2.5 py-2.5 text-sm font-medium', current && 'bg-accent font-semibold text-accent-foreground')}
              >
                {item.label}
              </Link>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
