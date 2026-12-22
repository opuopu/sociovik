import Image from 'next/image';
import Link from 'next/link';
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

/** The V on its own, for narrow places such as the dashboard rail. */
export function LogoMark({ size = 34, className }: { size?: number; className?: string }) {
  return <Image src="/brand/sociovik-v.svg" alt="SocioVik" width={size} height={size} className={cn('shrink-0', className)} unoptimized />;
}
