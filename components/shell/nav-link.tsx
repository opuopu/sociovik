import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Focus ring for controls on dark teal, where the default blue ring is hard to see. */
export const focusOnDark =
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-foreground focus-visible:ring-offset-0';

/** Focus ring for controls on white. */
export const focusOnLight =
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

/** Square icon button used on dark teal. */
export const iconButtonOnDark = cn(
  'inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground',
  focusOnDark
);

interface ShellNavLinkProps {
  href: string;
  label: string;
  /** Links inside a group have no icon; they line up with the group's label instead. */
  icon?: LucideIcon;
  active: boolean;
  onNavigate?: () => void;
}

export function ShellNavLink({ href, label, icon: Icon, active, onNavigate }: ShellNavLinkProps) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group/link relative flex items-center gap-3 rounded-lg py-2.5 pr-3 text-sm transition-colors duration-150',
        Icon ? 'pl-3' : 'pl-[42px] lg:py-2',
        focusOnDark,
        active
          ? 'bg-sidebar-accent font-semibold text-sidebar-foreground group-data-[slide=ready]/slide:bg-transparent'
          : 'font-medium text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-sidebar-foreground'
      )}
    >
      {active && <span aria-hidden="true" className="absolute inset-y-2 left-0 w-[3px] animate-scale-in rounded-full bg-brand group-data-[slide=ready]/slide:hidden" />}
      {Icon && <Icon aria-hidden="true" className="h-[18px] w-[18px] flex-shrink-0 transition-transform duration-200 ease-out-soft group-hover/link:scale-110" />}
      <span className="truncate">{label}</span>
    </Link>
  );
}
