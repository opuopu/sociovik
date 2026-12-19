'use client';

import Link from 'next/link';
import { LucideIcon, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SuccessTick } from '@/components/ux/success-tick';
import { cn } from '@/lib/utils';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  actionLabel?: string;
  actionHref?: string;
  onAction?: () => void;
  className?: string;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  actionHref,
  onAction,
  className,
}: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-14 text-center animate-fade-in', className)}>
      <div className="mb-4 flex animate-pop h-14 w-14 items-center justify-center rounded-full bg-accent">
        <Icon className="w-6 h-6 text-accent-foreground" aria-hidden="true" />
      </div>
      <p className="mb-1.5 text-base font-semibold text-foreground">{title}</p>
      {description && <p className="mb-5 max-w-sm text-sm leading-relaxed text-muted-foreground">{description}</p>}
      {actionLabel && (actionHref || onAction) && (
        <Button
          size="sm"
          asChild={!!actionHref}
          onClick={onAction}
        >
          {actionHref ? <Link href={actionHref}>{actionLabel}</Link> : actionLabel}
        </Button>
      )}
    </div>
  );
}

interface ErrorStateProps {
  icon?: LucideIcon;
  title?: string;
  message: string;
  onRetry?: () => void;
  className?: string;
}

export function ErrorState({
  icon: Icon,
  title = 'Something went wrong',
  message,
  onRetry,
  className,
}: ErrorStateProps) {
  const ResolvedIcon = Icon ?? AlertTriangle;
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-14 text-center animate-fade-in', className)}>
      <div className="mb-4 flex animate-pop h-14 w-14 items-center justify-center rounded-full bg-destructive-soft">
        <ResolvedIcon className="w-6 h-6 text-destructive" aria-hidden="true" />
      </div>
      <p className="mb-1.5 text-base font-semibold text-foreground">{title}</p>
      <p className="mb-5 max-w-sm text-sm leading-relaxed text-muted-foreground">{message}</p>
      {onRetry && (
        <Button size="sm" variant="outline" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

interface SuccessStateProps {
  icon?: LucideIcon;
  title: string;
  message?: string;
  actionLabel?: string;
  actionHref?: string;
  onAction?: () => void;
  className?: string;
}

export function SuccessState({
  icon: Icon,
  title,
  message,
  actionLabel,
  actionHref,
  onAction,
  className,
}: SuccessStateProps) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-14 text-center animate-fade-in', className)}>
      <div className="mb-4 flex animate-pop h-14 w-14 items-center justify-center rounded-full bg-success-soft">
        {Icon ? <Icon className="w-6 h-6 text-success" aria-hidden="true" /> : <SuccessTick className="h-8 w-8" />}
      </div>
      <p className="mb-1.5 text-base font-semibold text-foreground">{title}</p>
      {message && <p className="mb-5 max-w-sm text-sm leading-relaxed text-muted-foreground">{message}</p>}
      {actionLabel && (actionHref || onAction) && (
        <Button
          size="sm"
          asChild={!!actionHref}
          onClick={onAction}
        >
          {actionHref ? <Link href={actionHref}>{actionLabel}</Link> : actionLabel}
        </Button>
      )}
    </div>
  );
}
