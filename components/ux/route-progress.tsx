'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

const START_EVENT = 'route-progress:start';

// A template is mounted again when the top-level section changes, so the start is remembered here.
let pending = false;

/** Call just before router.push() or router.replace(). Link clicks are picked up on their own. */
export function startRouteProgress() {
  if (typeof window === 'undefined') return;
  pending = true;
  window.dispatchEvent(new Event(START_EVENT));
}

/** True for a plain click on a link that opens another page of this site in the same tab. */
function opensPage(e: MouseEvent) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  const link = e.target instanceof Element ? e.target.closest('a') : null;
  if (!link?.href || link.hasAttribute('download') || (link.target && link.target !== '_self')) return false;
  const url = new URL(link.href, window.location.href);
  return url.origin === window.location.origin && url.pathname !== window.location.pathname;
}

export function RouteProgress() {
  const pathname = usePathname();
  const [phase, setPhase] = useState<'idle' | 'loading' | 'done'>('idle');

  useEffect(() => {
    const start = () => setPhase('loading');
    const onClick = (e: MouseEvent) => { if (opensPage(e)) startRouteProgress(); };
    window.addEventListener(START_EVENT, start);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener(START_EVENT, start);
      document.removeEventListener('click', onClick, true);
    };
  }, []);

  useEffect(() => {
    if (!pending) return;
    pending = false;
    setPhase('done');
  }, [pathname]);

  useEffect(() => {
    if (phase === 'idle') return;
    // The longer limit covers a click that never led to a new page.
    const timer = setTimeout(() => {
      pending = false;
      setPhase(phase === 'done' ? 'idle' : 'done');
    }, phase === 'done' ? 450 : 10000);
    return () => clearTimeout(timer);
  }, [phase]);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-[90] h-[3px] motion-reduce:hidden print:hidden">
      <div
        className={cn(
          'h-full origin-left bg-brand',
          phase === 'idle' && 'scale-x-0 opacity-0',
          phase === 'loading' &&
            'scale-x-90 opacity-100 [transition:transform_8s_cubic-bezier(0.05,0.75,0.1,1),opacity_120ms_80ms]',
          phase === 'done' && 'scale-x-100 opacity-0 [transition:transform_200ms_ease-out,opacity_220ms_180ms]'
        )}
      />
    </div>
  );
}
