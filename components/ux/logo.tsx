import Image from 'next/image';
import Link from 'next/link';
import localFont from 'next/font/local';
import { cn } from '@/lib/utils';

// The wordmark files are 613 x 139 units, so the width follows the height.
const RATIO = 613 / 139;
const SIZES = {
  sm: 24,
  md: 28,
  lg: 36,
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
    <Image src={src} alt="SocioVik" width={Math.round(height * RATIO)} height={height} priority unoptimized />
  );
  return href ? (
    <Link href={href} className={classes} aria-label="SocioVik home">
      {content}
    </Link>
  ) : (
    <span className={classes}>{content}</span>
  );
}

const manrope = localFont({
  src: '../../app/fonts/Manrope-Regular.ttf',
  weight: '400',
  display: 'swap',
});

/** White V plus the word "SocioVik", for the dark dashboard sidebar. */
export function DashboardLogo({ className }: { className?: string }) {
  return (
    <Link
      href="/dashboard"
      aria-label="SocioVik dashboard"
      className={cn(
        'inline-flex items-center gap-2.5 rounded-lg text-sidebar-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-foreground',
        className
      )}
    >
      <Image src="/brand/sociovik-v-white.svg" alt="" width={28} height={28} className="h-7 w-7 shrink-0" priority unoptimized />
      <span className={cn(manrope.className, 'text-xl font-normal leading-none text-white')}>SocioVik</span>
    </Link>
  );
}

/** The V on its own, for narrow places such as the dashboard rail. */
export function LogoMark({ size = 34, className }: { size?: number; className?: string }) {
  return <Image src="/brand/sociovik-v.svg" alt="SocioVik" width={size} height={size} className={cn('shrink-0', className)} unoptimized />;
}
