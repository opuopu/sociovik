import { cn } from '@/lib/utils';

interface SuccessTickProps {
  /** Sets size and colour, for example "h-8 w-8 text-success". */
  className?: string;
  /** Announced to screen readers. Leave out when nearby text already says it worked. */
  label?: string;
}

/** A circle and tick that draw themselves once. Finished and visible without animation. */
export function SuccessTick({ className, label }: SuccessTickProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn('h-6 w-6 shrink-0 fill-none stroke-current text-success', className)}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="10" pathLength={1} className="tick-ring" />
      <path d="m7.5 12.5 3 3 6-6.5" pathLength={1} className="tick-mark" />
    </svg>
  );
}
