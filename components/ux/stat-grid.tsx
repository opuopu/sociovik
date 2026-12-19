import * as React from 'react';
import { cn } from '@/lib/utils';

const COLUMNS = {
  2: '',
  3: 'sm:grid-cols-3',
  4: 'xl:grid-cols-4',
  5: 'lg:grid-cols-5',
  6: 'md:grid-cols-3 2xl:grid-cols-6',
} as const;

// An odd last card fills the row, up to the width where all columns show.
const LAST_CARD = {
  2: '[&>:last-child:nth-child(odd)]:col-span-2',
  3: '[&>:last-child:nth-child(odd)]:col-span-2 sm:[&>:last-child:nth-child(odd)]:col-span-1',
  4: '[&>:last-child:nth-child(odd)]:col-span-2 xl:[&>:last-child:nth-child(odd)]:col-span-1',
  5: '[&>:last-child:nth-child(odd)]:col-span-2 lg:[&>:last-child:nth-child(odd)]:col-span-1',
  6: '[&>:last-child:nth-child(odd)]:col-span-2 md:[&>:last-child:nth-child(odd)]:col-span-1',
} as const;

interface StatGridProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Cards beside each other on large screens. Phones always show two. */
  columns: keyof typeof COLUMNS;
}

/** A row of StatCards. */
export function StatGrid({ columns, className, children, ...props }: StatGridProps) {
  return (
    <div
      className={cn('stagger grid grid-cols-2 gap-3 sm:gap-4', COLUMNS[columns], LAST_CARD[columns], className)}
      {...props}
    >
      {children}
    </div>
  );
}
