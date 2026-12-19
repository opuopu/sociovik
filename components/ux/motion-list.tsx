'use client';

import * as React from 'react';

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';

/** More changes than this at once means a refetch or a filter, which should not animate. */
const MAX_CHANGES = 3;

interface Box { left: number; top: number; width: number; height: number }

function watch(list: HTMLElement) {
  const items = () =>
    Array.from(list.children).filter((n): n is HTMLElement => n instanceof HTMLElement && !n.hasAttribute('data-leaving'));
  // Offsets ignore scrolling and running animations.
  const measure = () =>
    new Map<HTMLElement, Box>(
      items().map((n) => [n, { left: n.offsetLeft, top: n.offsetTop, width: n.offsetWidth, height: n.offsetHeight }])
    );
  let boxes = measure();

  const leave = (item: HTMLElement, box: Box) => {
    const copy = item.cloneNode(true) as HTMLElement;
    copy.setAttribute('data-leaving', '');
    copy.setAttribute('aria-hidden', 'true');
    copy.setAttribute('inert', '');
    copy.removeAttribute('id');
    copy.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    Object.assign(copy.style, {
      position: 'absolute', margin: '0', pointerEvents: 'none', animation: 'none',
      left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`,
    });
    list.appendChild(copy);
    const out = copy.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(0.97)' }], { duration: 180, easing: 'ease-in', fill: 'forwards' });
    out.onfinish = out.oncancel = () => copy.remove();
  };

  const onChange = () => {
    const before = boxes;
    boxes = measure();
    const now = Array.from(boxes.keys());
    const added = now.filter((n) => !before.has(n));
    const removed = Array.from(before.keys()).filter((n) => !boxes.has(n));
    if (added.length > MAX_CHANGES || removed.length > MAX_CHANGES) return;
    // Every item was swapped for another, as when a page of results changes.
    if (added.length && removed.length && added.length === now.length) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    removed.forEach((n) => leave(n, before.get(n)!));
    added.forEach((n) =>
      n.animate([{ opacity: 0, transform: 'translateY(-8px) scale(0.98)' }, { opacity: 1, transform: 'none' }], { duration: 250, easing: EASE })
    );
    now.forEach((n) => {
      const from = before.get(n);
      const to = boxes.get(n)!;
      if (!from || (from.left === to.left && from.top === to.top)) return;
      n.animate(
        [{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }, { transform: 'none' }],
        { duration: 250, easing: EASE }
      );
    });
  };

  const changes = new MutationObserver(onChange);
  changes.observe(list, { childList: true });
  const sizes = new ResizeObserver(() => { boxes = measure(); });
  sizes.observe(list);
  return () => {
    changes.disconnect();
    sizes.disconnect();
    list.querySelectorAll(':scope > [data-leaving]').forEach((n) => n.remove());
  };
}

interface MotionListProps extends React.HTMLAttributes<HTMLElement> {
  as?: 'div' | 'ul' | 'ol';
}

/**
 * A list whose items fade in when added, fade out when removed, and slide to close the gap.
 * Give every item a stable key. State is never delayed: a removed item is gone at once and
 * only a copy fades out.
 */
export function MotionList({ as = 'div', className, children, ...props }: MotionListProps) {
  const ref = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    const list = ref.current;
    if (!list || !('ResizeObserver' in window) || !list.animate) return;
    return watch(list);
  }, []);
  return React.createElement(as, { ...props, ref, className: className ? `relative ${className}` : 'relative' }, children);
}
