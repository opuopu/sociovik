'use client';

import * as React from 'react';

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? React.useEffect : React.useLayoutEffect;

const DURATION = 700;

// One plain number, with at most a sign or currency before it and a short unit after it.
const NUMBER = /^([^\w.]*)(\d[\d,]*(?:\.\d+)?)(\s?[%A-Za-z+]{0,3})$/;

// Numbers already counted on this page, so a refetch does not play them again.
let page = '';
const played = new Set<string>();

interface CountUpProps {
  value: React.ReactNode;
  /** Names the number on its page, so it counts once even if it is mounted again. */
  id?: string;
  /** Shown instead of the value, for example while it loads. */
  placeholder?: React.ReactNode;
}

/**
 * Counts up to a number once. The final value is always the real text: the count is only
 * drawn over it, so the width, screen readers and the HTML never see the steps.
 * Anything that is not a single number is shown as it is.
 */
export function CountUp({ value, id, placeholder }: CountUpProps) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const done = React.useRef(false);
  const waiting = placeholder !== undefined && placeholder !== null && placeholder !== false;
  const text = typeof value === 'number' || typeof value === 'string' ? String(value) : null;

  useIsomorphicLayoutEffect(() => {
    const node = ref.current;
    const match = text === null || waiting ? null : NUMBER.exec(text);
    if (!node || !match || done.current) return;
    const [, before, digits, after] = match;
    const target = Number(digits.replace(/,/g, ''));
    // Zero is often a starting value, so the real number may still follow.
    if (!target || /^0\d/.test(digits)) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    if (page !== window.location.pathname) {
      page = window.location.pathname;
      played.clear();
    }
    if (id && played.has(id)) return;
    if (id) played.add(id);

    const decimals = digits.split('.')[1]?.length ?? 0;
    const format = new Intl.NumberFormat(/\d,\d\d,/.test(digits) ? 'en-IN' : 'en-US', {
      useGrouping: digits.includes(','),
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    const draw = (n: number) => node.setAttribute('data-count', `${before}${format.format(n)}${after}`);

    let frame = 0;
    let start = 0;
    const step = (now: number) => {
      start ||= now;
      const t = Math.min(1, (now - start) / DURATION);
      if (t === 1) {
        done.current = true;
        node.removeAttribute('data-count');
        return;
      }
      draw(target * (1 - Math.pow(1 - t, 3)));
      frame = requestAnimationFrame(step);
    };
    draw(0);
    frame = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(frame);
      node.removeAttribute('data-count');
      if (id && !done.current) played.delete(id);
    };
  }, [text, id, waiting]);

  if (waiting) return <>{placeholder}</>;
  if (text === null) return <>{value}</>;
  return (
    <span ref={ref} className="count-up">
      <span>{text}</span>
    </span>
  );
}
