import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

interface SpinnerProps {
  /** Styles the icon, for example its size or colour. */
  className?: string;
  /** Announced to screen readers. Leave out when nearby text already says it is loading. */
  label?: string;
}

export function Spinner({ className, label }: SpinnerProps) {
  const icon = <Loader2 className={cn('h-5 w-5 animate-spin text-primary', className)} aria-hidden="true" />;
  if (!label) return icon;
  return (
    <span role="status" className="inline-flex">
      {icon}
      <span className="sr-only">{label}</span>
    </span>
  );
}
