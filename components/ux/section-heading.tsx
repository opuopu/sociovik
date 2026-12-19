import * as React from 'react';
import { cn } from '@/lib/utils';

/** Heading above a card or list. Always 40px high, so sections side by side start on one line. */
export function SectionHeading({ title, action, className }: {
  title: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('mb-3 flex min-h-10 items-center justify-between gap-3', className)}>
      <h2 className="flex min-w-0 items-center gap-2 text-lg font-semibold text-foreground">{title}</h2>
      {action}
    </div>
  );
}
