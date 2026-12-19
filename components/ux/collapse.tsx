import * as React from 'react';
import { cn } from '@/lib/utils';

interface CollapseProps extends React.HTMLAttributes<HTMLDivElement> {
  open: boolean;
  /** Styles the clipped area. Negative margin plus padding here leaves room for focus rings. */
  clipClassName?: string;
}

/** Opens and closes to the height of its content. Closed content cannot be focused or read out. */
export function Collapse({ open, className, clipClassName, children, ...props }: CollapseProps) {
  return (
    <div
      className={cn(
        'grid transition-[grid-template-rows,opacity,visibility] duration-250 ease-out-soft',
        open ? 'visible grid-rows-[1fr] opacity-100' : 'invisible grid-rows-[0fr] opacity-0',
        className
      )}
      {...props}
    >
      <div className={cn('min-h-0 min-w-0 overflow-hidden', clipClassName)}>{children}</div>
    </div>
  );
}
