'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

interface RevealProps {
  children: React.ReactNode;
  className?: string;
  /** Milliseconds to wait once the content scrolls into view. */
  delay?: number;
  /** The direct children enter one after another instead of all together. */
  stagger?: boolean;
}

/**
 * Content is rendered visible. Only once scripts run, and only when it sits below
 * the screen, is it hidden until it scrolls into view.
 */
export function Reveal({ children, className, delay = 0, stagger = false }: RevealProps) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [state, setState] = React.useState<'idle' | 'hidden' | 'shown'>('idle');

  React.useEffect(() => {
    const node = ref.current;
    if (!node || !('IntersectionObserver' in window)) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (node.getBoundingClientRect().top < window.innerHeight) return;

    setState('hidden');
    const observer = new IntersectionObserver(([entry]) => {
      // The second test covers a jump past the content, for example from an anchor link.
      if (entry.isIntersecting || entry.boundingClientRect.top < 0) {
        setState('shown');
        observer.disconnect();
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      data-reveal={state}
      className={cn(
        state === 'hidden' && 'translate-y-6 opacity-0 print:translate-y-0 print:opacity-100',
        state === 'shown' && (stagger ? 'stagger' : 'transition-[opacity,transform] duration-500 ease-out-soft'),
        className
      )}
      style={state === 'shown' && delay && !stagger ? { transitionDelay: `${delay}ms` } : undefined}
    >
      {children}
    </div>
  );
}
