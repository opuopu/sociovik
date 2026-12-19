import * as React from 'react';
import { cn } from '@/lib/utils';
import { IconSlot, type IconProp } from '@/components/ux/icon-slot';

interface PageHeaderProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: IconProp;
  actions?: React.ReactNode;
  /** Shown under the title row, for example tabs or filters. */
  children?: React.ReactNode;
  className?: string;
}

export function PageHeader({ title, description, icon, actions, children, className }: PageHeaderProps) {
  return (
    <header className={cn('mb-6 lg:mb-8', className)}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          {icon && (
            <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground sm:flex">
              <IconSlot icon={icon} className="h-6 w-6" />
            </div>
          )}
          <div className="min-w-0">
            <h1 className="break-words text-2xl font-bold text-foreground">{title}</h1>
            {description && (
              <div className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">{description}</div>
            )}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">{actions}</div>}
      </div>
      {children && <div className="mt-5">{children}</div>}
    </header>
  );
}
