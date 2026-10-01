'use client';

import { LucideIcon, AlertTriangle, CheckCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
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
    <div className={cn('flex flex-col items-center justify-center py-12 text-center px-6', className)}>
      <div className="w-12 h-12 bg-blue-50 rounded-xl flex items-center justify-center mb-3">
        <Icon className="w-6 h-6 text-blue-400" aria-hidden="true" />
      </div>
      <p className="text-sm font-medium text-gray-700 mb-1">{title}</p>
      {description && <p className="text-xs text-gray-400 max-w-sm mb-4">{description}</p>}
      {actionLabel && (actionHref || onAction) && (
        <Button
          size="sm"
          className="bg-blue-600 hover:bg-blue-700 text-white h-8 text-xs"
          asChild={!!actionHref}
          onClick={onAction}
        >
          {actionHref ? <a href={actionHref}>{actionLabel}</a> : actionLabel}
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
    <div className={cn('flex flex-col items-center justify-center py-12 text-center px-6', className)}>
      <div className="w-12 h-12 bg-red-50 rounded-xl flex items-center justify-center mb-3">
        <ResolvedIcon className="w-6 h-6 text-red-400" aria-hidden="true" />
      </div>
      <p className="text-sm font-medium text-gray-700 mb-1">{title}</p>
      <p className="text-xs text-gray-400 max-w-sm mb-4">{message}</p>
      {onRetry && (
        <Button size="sm" variant="outline" className="h-8 text-xs" onClick={onRetry}>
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
  const ResolvedIcon = Icon ?? CheckCircle;
  return (
    <div className={cn('flex flex-col items-center justify-center py-12 text-center px-6', className)}>
      <div className="w-12 h-12 bg-green-50 rounded-xl flex items-center justify-center mb-3">
        <ResolvedIcon className="w-6 h-6 text-green-500" aria-hidden="true" />
      </div>
      <p className="text-sm font-medium text-gray-700 mb-1">{title}</p>
      {message && <p className="text-xs text-gray-400 max-w-sm mb-4">{message}</p>}
      {actionLabel && (actionHref || onAction) && (
        <Button
          size="sm"
          className="bg-blue-600 hover:bg-blue-700 text-white h-8 text-xs"
          asChild={!!actionHref}
          onClick={onAction}
        >
          {actionHref ? <a href={actionHref}>{actionLabel}</a> : actionLabel}
        </Button>
      )}
    </div>
  );
}
