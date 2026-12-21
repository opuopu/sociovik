'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

const ACTIVE = '[data-state="active"],[data-state="on"],[aria-current="page"],[aria-pressed="true"],[aria-checked="true"]';

interface SlidingIndicatorProps {
  /** Styles the moving shape. It has the size of the active item. */
  className?: string;
  /** Extra marks inside the shape, for example a line along one edge. */
  children?: React.ReactNode;
  /** Finds the active item. The default covers tabs, toggles, current links and pressed buttons. */
  selector?: string;
}

/**
 * A shape that slides to the active item of its parent. The parent needs
 * `group/slide relative isolate`, and it gets data-slide="ready" once the shape is placed.
 * Items keep their own active style until then, so the active item is marked without scripts too.
 */
export function SlidingIndicator({ className, children, selector = ACTIVE }: SlidingIndicatorProps) {
  const ref = React.useRef<HTMLSpanElement>(null);

  React.useEffect(() => {
    const shape = ref.current;
    const parent = shape?.parentElement;
    if (!shape || !parent || !('ResizeObserver' in window)) return;
    let last: HTMLElement | null = null;

    const place = () => {
      const item = parent.querySelector<HTMLElement>(selector);
      if (!item || !item.offsetWidth) {
        last = null;
        parent.removeAttribute('data-slide');
        shape.style.opacity = '0';
        return;
      }
      // Slide only between two items. The first placement and size changes are instant.
      const slide = last !== null && last !== item;
      if (last !== item) sizes.observe(item);
      if (last && last !== item) sizes.unobserve(last);
      shape.style.transitionDuration = slide ? '' : '0s';
      last = item;

      let left = item.offsetLeft;
      let top = item.offsetTop;
      for (let box = item.offsetParent; box instanceof HTMLElement && box !== parent && parent.contains(box); box = box.offsetParent) {
        left += box.offsetLeft;
        top += box.offsetTop;
      }
      shape.style.width = `${item.offsetWidth}px`;
      shape.style.height = `${item.offsetHeight}px`;
      shape.style.transform = `translate(${left}px, ${top}px)`;
      shape.style.opacity = '1';
      parent.setAttribute('data-slide', 'ready');
    };

    // Size reports also arrive right after a slide starts; those must not cut it short.
    let box = '';
    const sizes = new ResizeObserver(() => {
      const next = `${parent.clientWidth}x${parent.clientHeight}:${last?.offsetWidth}x${last?.offsetHeight}:${last?.offsetLeft},${last?.offsetTop}`;
      if (next === box) return;
      box = next;
      place();
    });
    const remember = () => {
      box = `${parent.clientWidth}x${parent.clientHeight}:${last?.offsetWidth}x${last?.offsetHeight}:${last?.offsetLeft},${last?.offsetTop}`;
    };

    const changes = new MutationObserver(() => { place(); remember(); });
    place();
    remember();
    sizes.observe(parent);
    changes.observe(parent, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-state', 'aria-current', 'aria-pressed', 'aria-checked', 'aria-selected'],
    });
    return () => {
      sizes.disconnect();
      changes.disconnect();
      parent.removeAttribute('data-slide');
    };
  }, [selector]);

  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute left-0 top-0 -z-10 !m-0 opacity-0 transition-[transform,width,height] duration-250 ease-out-soft',
        className
      )}
    >
      {children}
    </span>
  );
}
