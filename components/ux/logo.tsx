import Image from 'next/image';
import Link from 'next/link';
import { cn } from '@/lib/utils';

const SIZES = {
  sm: { px: 28, text: 'text-base' },
  md: { px: 32, text: 'text-lg' },
  lg: { px: 40, text: 'text-2xl' },
} as const;

interface LogoProps {
  href?: string;
  /** Use light on dark teal surfaces. */
  tone?: 'default' | 'light';
  size?: keyof typeof SIZES;
  className?: string;
}

export function Logo({ href, tone = 'default', size = 'md', className }: LogoProps) {
  const { px, text } = SIZES[size];
  const classes = cn(
    'inline-flex items-center gap-2.5 font-bold tracking-tight',
    text,
    tone === 'light' ? 'text-white' : 'text-foreground',
    href && 'rounded-md',
    className
  );
  const content = (
    <>
      <Image src="/logo.png" alt="" width={px} height={px} className="shrink-0" />
      <span>SocioVik</span>
    </>
  );
  return href ? (
    <Link href={href} className={classes}>
      {content}
    </Link>
  ) : (
    <span className={classes}>{content}</span>
  );
}
