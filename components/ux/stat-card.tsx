import * as React from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { IconSlot, type IconProp } from '@/components/ux/icon-slot';
import { CountUp } from '@/components/ux/count-up';
import { Skeleton } from '@/components/ux/skeleton';

const TONES = {
  default: { icon: 'bg-accent text-accent-foreground', value: 'text-foreground' },
  primary: { icon: 'bg-primary/10 text-primary', value: 'text-foreground' },
  brand: { icon: 'bg-destructive-soft text-destructive', value: 'text-brand' },
  success: { icon: 'bg-success-soft text-success', value: 'text-foreground' },
  warning: { icon: 'bg-warning-soft text-warning', value: 'text-foreground' },
  info: { icon: 'bg-info-soft text-info', value: 'text-foreground' },
  destructive: { icon: 'bg-destructive-soft text-destructive', value: 'text-destructive' },
} as const;

export type StatCardTone = keyof typeof TONES;

interface StatCardProps {
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: IconProp;
  tone?: StatCardTone;
  href?: string;
  loading?: boolean;
  className?: string;
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = 'default',
  href,
  loading = false,
  className,
}: StatCardProps) {
  const styles = TONES[tone];
  const card = cn(
    'block min-w-0 rounded-xl border border-border/70 bg-card p-4 text-card-foreground shadow-card sm:p-5',
    // Without an icon or hint, labels of one and two lines share a row, so the values line up at the bottom.
    !icon && !hint && 'flex flex-col',
    href && 'lift group/stat',
    className
  );
  const body = (
    <>
      {/* Room for two label lines beside an icon, so the values of a row stay on one line. */}
      <div className={cn('flex items-start justify-between gap-2 sm:gap-3', icon ? 'min-h-10' : 'grow')}>
        <div className="min-w-0 break-words text-sm font-medium text-muted-foreground">{label}</div>
        {icon && (
          <div className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-transform duration-200 ease-out-soft group-hover/stat:scale-105 max-[359px]:hidden sm:h-10 sm:w-10', styles.icon)}>
            <IconSlot icon={icon} className="h-4 w-4 sm:h-5 sm:w-5" />
          </div>
        )}
      </div>
      <div className={cn('mt-2 break-words text-2xl font-bold tabular-nums tracking-tight sm:text-3xl', styles.value)}>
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
