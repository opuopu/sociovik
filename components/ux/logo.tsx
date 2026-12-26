import Image from 'next/image';
import Link from 'next/link';
import { cn } from '@/lib/utils';

// The brand kit wordmark is 1093 x 352 units with space around it, so the width follows the height.
const RATIO = 1093 / 352;
const SIZES = {
  sm: 36,
  md: 44,
  lg: 56,
  /** The public header: 44px, growing to 52px once there is room beside the menu. */
  header: 52,
} as const;

interface LogoProps {
  href?: string;
  /** Use light on dark surfaces. */
  tone?: 'default' | 'light';
  size?: keyof typeof SIZES;
  className?: string;
}

export function Logo({ href, tone = 'default', size = 'md', className }: LogoProps) {
  const height = SIZES[size];
  const src = tone === 'light' ? '/brand/sociovik-inverse.svg' : '/brand/sociovik-colour.svg';
  const classes = cn('inline-flex shrink-0 items-center', href && 'rounded-md', className);
  const content = (
    <Image
      src={src}
      alt="SocioVik"
      width={Math.round(height * RATIO)}
      height={height}
      className={size === 'header' ? 'h-10 w-auto sm:h-11 xl:h-[52px]' : undefined}
      priority
      unoptimized
    />
  );
  return href ? (
    <Link href={href} className={classes} aria-label="SocioVik home">
      {content}
    </Link>
  ) : (
    <span className={classes}>{content}</span>
  );
}

/** The white wordmark, for the dark dashboard sidebar. */
export function DashboardLogo({ className }: { className?: string }) {
  return (
    <Link
      href="/dashboard"
      aria-label="SocioVik dashboard"
      className={cn(
        'inline-flex items-center rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-foreground',
        className
      )}
    >
      <Image src="/brand/sociovik-inverse.svg" alt="SocioVik" width={Math.round(44 * RATIO)} height={44} className="-ml-2 shrink-0" priority unoptimized />
    </Link>
  );
}

/** The round mark on its own, for narrow places such as the dashboard rail. */
export function LogoMark({ size = 34, className }: { size?: number; className?: string }) {
  return <Image src="/brand/sociovik-v.svg" alt="SocioVik" width={size} height={size} className={cn('shrink-0', className)} unoptimized />;
}
