'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

interface LoadingSwapProps {
  loading: boolean;
  /** Same rough size as the content, so nothing jumps. */
  skeleton: React.ReactNode;
  /** Use a function when the content needs data that is missing while loading. */
  children: React.ReactNode | (() => React.ReactNode);
  className?: string;
}

/** Shows a skeleton, then fades it out over the content as that fades in. */
export function LoadingSwap({ loading, skeleton, children, className }: LoadingSwapProps) {
  const [leaving, setLeaving] = React.useState(false);
  const [wasLoading, setWasLoading] = React.useState(loading);

  if (wasLoading !== loading) {
    setWasLoading(loading);
    setLeaving(!loading);
  }

  React.useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setLeaving(false), 220);
    return () => clearTimeout(timer);
  }, [leaving]);

  return (
    <div className={cn('relative', className)} aria-busy={loading || undefined}>
      {loading ? (
        <div key="skeleton">{skeleton}</div>
      ) : (
        <div key="content" className={leaving ? 'animate-fade-in' : undefined}>
          {typeof children === 'function' ? children() : children}
        </div>
      )}
      {leaving && (
        <div
          key="leaving"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden animate-fade-out opacity-0 motion-reduce:hidden"
        >
          {skeleton}
        </div>
      )}
    </div>
  );
}
