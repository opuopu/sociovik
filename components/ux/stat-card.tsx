import * as React from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { CountUp } from '@/components/ux/count-up';
import { Skeleton } from '@/components/ux/skeleton';

// Most figures are plain. Colour is kept for the ones that ask for attention.
const VALUE_COLOR = {
  default: 'text-foreground',
  primary: 'text-foreground',
  brand: 'text-brand',
  success: 'text-foreground',
  warning: 'text-foreground',
  info: 'text-foreground',
  destructive: 'text-destructive',
} as const;

export type StatCardTone = keyof typeof VALUE_COLOR;

interface StatCardProps {
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: StatCardTone;
  href?: string;
  loading?: boolean;
  className?: string;
}

export function StatCard({
  label,
  value,
  hint,
  tone = 'default',
  href,
  loading = false,
  className,
}: StatCardProps) {
  const card = cn(
    // Labels of one and two lines share a row, so on phones the label grows and the values line up.
    'flex min-w-0 flex-col rounded-xl border border-border/70 bg-card p-4 text-card-foreground shadow-card sm:p-5',
    href && 'lift',
    className
  );
  const body = (
    <>
      <div className="break-words max-sm:grow text-sm font-medium text-muted-foreground">{label}</div>
      <div className={cn('mt-2 break-words text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl', VALUE_COLOR[tone])}>
        <CountUp
          value={value}
          id={typeof label === 'string' ? label : undefined}
          placeholder={loading && <Skeleton className="h-9 w-24" />}
        />
      </div>
      {hint && !loading && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
      {hint && loading && <Skeleton className="mt-2 h-3 w-32" />}
    </>
  );

  if (href) {
    return (
      <Link href={href} className={card} aria-busy={loading || undefined}>
        {body}
      </Link>
    );
  }
  return (
    <div className={card} aria-busy={loading || undefined}>
      {body}
    </div>
  );
}
