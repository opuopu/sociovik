import * as React from 'react';
import { SlidingIndicator } from '@/components/ux/sliding-indicator';
import { cn } from '@/lib/utils';

/** One look for every segmented control: 40px high, grey track, white active item. TabsList uses it too. */
export const segmentTrack =
  'group/slide relative isolate flex h-10 w-fit max-w-full items-center justify-start overflow-x-auto scrollbar-none rounded-lg bg-border/50 p-1 text-muted-foreground';

export const segmentThumb = 'rounded-md bg-background shadow-sm';

export function segmentItem(active: boolean, className?: string) {
  return cn(
    'inline-flex h-8 min-w-8 shrink-0 items-center justify-center whitespace-nowrap rounded-md px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-4',
    active
      ? 'bg-background text-primary shadow-sm group-data-[slide=ready]/slide:bg-transparent group-data-[slide=ready]/slide:shadow-none'
      : 'text-muted-foreground hover:text-foreground',
    className
  );
}

/** The items are buttons with aria-pressed, or links with aria-current, styled with segmentItem. */
export function Segmented({ label, className, children }: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div role="group" aria-label={label} className={cn(segmentTrack, className)}>
      {children}
      <SlidingIndicator className={segmentThumb} />
    </div>
  );
}
