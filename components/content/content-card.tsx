import * as React from 'react';
import { cn } from '@/lib/utils';

interface ContentCardProps {
  /** Small chips shown at the top, for example platform and type. */
  badges?: React.ReactNode;
  /** Sits left of the badges, for example a checkbox. */
  leading?: React.ReactNode;
  title?: React.ReactNode;
  children?: React.ReactNode;
  /** Quiet meta line under the body, such as date and counts. */
  meta?: React.ReactNode;
  /** Action buttons. Always visible, also on touch. */
  actions?: React.ReactNode;
  highlighted?: boolean;
  className?: string;
}

export function ContentCard({ badges, leading, title, children, meta, actions, highlighted, className }: ContentCardProps) {
  return (
    <article
      className={cn(
        'flex flex-col rounded-xl border bg-card p-4 text-card-foreground shadow-card transition-shadow hover:shadow-card-hover sm:p-5',
        highlighted ? 'border-primary/40' : 'border-border/70',
        className
      )}
    >
      {(badges || leading) && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {leading}
          {badges}
        </div>
      )}
      {title && <h3 className="mb-1 truncate text-base font-semibold text-foreground">{title}</h3>}
      <div className="min-w-0 flex-1">{children}</div>
      {meta && <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">{meta}</div>}
      {actions && (
        <div className="-mb-1 -ml-2 mt-3 flex flex-wrap items-center gap-1 border-t border-border/70 pt-3">{actions}</div>
      )}
    </article>
  );
}

interface ContentActionProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  icon: React.ReactNode;
  tone?: 'default' | 'success' | 'destructive';
  /** Show the label next to the icon. */
  showLabel?: boolean;
}

const TONES = {
  default: 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
  success: 'text-muted-foreground hover:bg-success-soft hover:text-success',
  destructive: 'text-muted-foreground hover:bg-destructive-soft hover:text-destructive',
} as const;

const ACTION_BASE =
  'inline-flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50';

export function actionClass(tone: keyof typeof TONES = 'default') {
  return cn(ACTION_BASE, TONES[tone]);
}

export function ContentAction({ label, icon, tone = 'default', showLabel, className, ...props }: ContentActionProps) {
  return (
    <button type="button" title={label} aria-label={label} className={cn(actionClass(tone), className)} {...props}>
      {icon}
      {showLabel && <span>{label}</span>}
    </button>
  );
}
